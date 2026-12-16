// 虛擬 IMU：每次模擬抽一顆「規格書範圍內」的 MPU6050（各軸刻度、交叉軸、零點、重力敏感度都不同），
// 照韌體的開機偏移校正流程校正，再用陀螺儀＋加速度計的互補濾波（代替 DMP）輸出四元數。
// 規格出處：InvenSense PS-MPU-6000A Rev 3.1 第 12–13 頁（docs/hardware/00-design-budget.md）。
import { DEG, RAD, Z, cross3, conj, dot3, fromAxisAngle, mul, normalize, normalize3, rotateVec, type Quat, type Vec3 } from '../core/math/quat';
import type { Rng } from './rng';

export const GRAVITY = 9.80665;

type Rows = readonly [Vec3, Vec3, Vec3];

function matVec(m: Rows, v: Vec3): Vec3 {
  return [dot3(m[0], v), dot3(m[1], v), dot3(m[2], v)];
}

/** 一個型號的規格書數字（範圍值） */
export interface ImuSpec {
  name: string;
  /** 陀螺儀總雜訊（°/s rms，DLPF 100 Hz） */
  gyroNoiseDps: number;
  /** 刻度誤差 ±（比例） */
  gyroScaleTol: number;
  /** 交叉軸敏感度 ±（比例） */
  gyroCrossTol: number;
  /** 線加速度敏感度（°/s 每 g） */
  gyroGSensDpsPerG: number;
  /** 初始零點 ±（°/s） */
  gyroZroDps: number;
  /** 偏移暫存器的解析度（°/s）：±2000 °/s 時讀值 1 LSB = 1/16.4 °/s，暫存器 1 LSB = 半個讀值 LSB */
  gyroOffsetStepDps: number;
  /** 加速度計雜訊（g rms，400 µg/√Hz × √100 Hz） */
  accelNoiseG: number;
  accelScaleTol: number;
  accelCrossTol: number;
  /** 零點 ±（g）：X、Y ±50 mg，Z ±80 mg */
  accelOffsetTolG: Vec3;
  /** 偏移暫存器的解析度（g）：±16 g 格式，1 LSB = 8 個 ±2 g 讀值 LSB */
  accelOffsetStepG: number;
}

export const MPU6050_SPEC: ImuSpec = {
  name: 'MPU6050',
  gyroNoiseDps: 0.05,
  gyroScaleTol: 0.03,
  gyroCrossTol: 0.02,
  gyroGSensDpsPerG: 0.1,
  gyroZroDps: 20,
  gyroOffsetStepDps: 0.5 / 16.4,
  accelNoiseG: 400e-6 * Math.sqrt(100),
  accelScaleTol: 0.03,
  accelCrossTol: 0.02,
  accelOffsetTolG: [0.05, 0.05, 0.08],
  accelOffsetStepG: 8 / 16384,
};

/**
 * 開機時頭帶放在哪裡（韌體在開機時做偏移校正）：
 * - flat：晶片朝上平放桌上 → 陀螺儀＋加速度計都校正；但戴上後重力方向變了，陀螺儀的重力敏感度會讓零點偏掉
 * - upright：直立放在桌上（和戴在頭上同方向）→ 陀螺儀零點準，但加速度計沒校正
 * - stored：加速度計用之前平放校正後存進快閃記憶體的值，陀螺儀在直立靜止時校正（兩者的優點）
 * - handheld：拿在手上 → 只校正陀螺儀，而且手的慢慢晃動會被當成零點（韌體只要求峰對峰 < 5 °/s）
 */
export type BootPose = 'flat' | 'upright' | 'stored' | 'handheld';

export interface ImuOptions {
  /** null = 理想感測器（直接輸出真實姿態），用來檢查模擬本身 */
  spec: ImuSpec | null;
  boot: BootPose;
  /** 校正之後才出現的零點變化（溫度等），每軸 ± 這麼多 °/s。假設值，用掃描找上限 */
  driftDps: number;
  /** 固定的陀螺儀刻度誤差（每軸 ± 這麼多，正負號隨機）；null = 在規格範圍內均勻抽 */
  gyroScale: number | null;
  /** 傾斜修正的時間常數（秒）。DMP 的演算法沒有公開，用掃描找影響 */
  fusionTauS: number;
  /** handheld 時手的平均角速度上限（°/s）。假設值 */
  handMotionDps: number;
}

/** 讓向量 a 轉到 b 的最小旋轉 */
function fromTwoVectors(a: Vec3, b: Vec3): Quat {
  const an = normalize3(a);
  const bn = normalize3(b);
  const c = cross3(an, bn);
  const d = Math.max(-1, Math.min(1, dot3(an, bn)));
  const s = Math.hypot(c[0], c[1], c[2]);
  if (s < 1e-12) return d > 0 ? [1, 0, 0, 0] : fromAxisAngle([1, 0, 0], Math.PI);
  return fromAxisAngle([c[0] / s, c[1] / s, c[2] / s], Math.atan2(s, d));
}

function errorMatrix(rng: Rng, scale: (i: number) => number, crossTol: number): Rows {
  const row = (i: number): Vec3 => [0, 1, 2].map((j) => (i === j ? 1 + scale(i) : rng.symmetric(crossTol))) as unknown as Vec3;
  return [row(0), row(1), row(2)];
}

export class VirtualImu {
  /** 封包的「精度」欄位：和韌體相同，3 = 陀螺儀＋加速度計都校正、2 = 只有陀螺儀 */
  readonly accuracy: number;
  private readonly kp: number;
  private readonly gyroM: Rows;
  private readonly gyroG: Rows;
  /** 讀值裡的固定零點（°/s）：原始零點 − 偏移暫存器 + 校正後的變化 */
  private readonly gyroBias: Vec3;
  private readonly accelM: Rows;
  private readonly accelBias: Vec3;
  private q: Quat | null = null;
  private prevTruth: Quat | null = null;

  constructor(
    private rng: Rng,
    private opts: ImuOptions,
    /** 開機時世界的上方在感測器座標中的方向（upright／handheld 用；flat 時是 +Z） */
    bootUpSensor: Vec3,
  ) {
    const spec = opts.spec;
    this.kp = 1 / Math.max(opts.fusionTauS, 1e-3);
    if (!spec) {
      this.accuracy = 3;
      this.gyroM = this.accelM = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ];
      this.gyroG = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      this.gyroBias = this.accelBias = [0, 0, 0];
      return;
    }
    const gScale = (_: number) => (opts.gyroScale === null ? rng.symmetric(spec.gyroScaleTol) : rng.signed(opts.gyroScale));
    this.gyroM = errorMatrix(rng, gScale, spec.gyroCrossTol);
    this.gyroG = [0, 1, 2].map(() => [0, 1, 2].map(() => rng.symmetric(spec.gyroGSensDpsPerG))) as unknown as Rows;
    const zro: Vec3 = [rng.symmetric(spec.gyroZroDps), rng.symmetric(spec.gyroZroDps), rng.symmetric(spec.gyroZroDps)];
    this.accelM = errorMatrix(rng, () => rng.symmetric(spec.accelScaleTol), spec.accelCrossTol);
    const accelRaw: Vec3 = [rng.symmetric(spec.accelOffsetTolG[0]), rng.symmetric(spec.accelOffsetTolG[1]), rng.symmetric(spec.accelOffsetTolG[2])];

    // ---- 韌體的開機偏移校正（firmware/src/imu/Mpu6050Source.cpp calibrateOffsets）----
    // 陀螺儀在開機的姿勢校正；stored 也是直立開機
    const bootUp: Vec3 = opts.boot === 'flat' ? Z : normalize3(bootUpSensor);
    const hand: Vec3 =
      opts.boot === 'handheld'
        ? [rng.symmetric(opts.handMotionDps), rng.symmetric(opts.handMotionDps), rng.symmetric(opts.handMotionDps)]
        : [0, 0, 0];
    // 靜止時的陀螺儀平均讀值 = 刻度×手的晃動 + 重力敏感度 + 零點；寫進偏移暫存器（解析度有限）
    const gyroMean = matVec(this.gyroM, hand).map((v, i) => v + matVec(this.gyroG, bootUp)[i] + zro[i]);
    const gyroReg = gyroMean.map((v) => Math.round(v / spec.gyroOffsetStepDps) * spec.gyroOffsetStepDps);
    const drift = [0, 1, 2].map(() => rng.signed(opts.driftDps));
    this.gyroBias = [0, 1, 2].map((i) => zro[i] - gyroReg[i] + drift[i]) as unknown as Vec3;

    // 加速度計只在「晶片朝上平放」時校正：把讀值調成 (0, 0, 1 g)。stored 是之前平放時做的
    const accelMean = matVec(this.accelM, Z).map((v, i) => v + accelRaw[i]);
    const flat =
      (opts.boot === 'flat' || opts.boot === 'stored') &&
      Math.abs(accelMean[0]) < 0.1 &&
      Math.abs(accelMean[1]) < 0.1 &&
      Math.abs(accelMean[2] - 1) < 0.15;
    if (flat) {
      const target = [0, 0, 1];
      const reg = accelMean.map((v, i) => Math.round((v - target[i]) / spec.accelOffsetStepG) * spec.accelOffsetStepG);
      this.accelBias = [0, 1, 2].map((i) => accelRaw[i] - reg[i]) as unknown as Vec3;
      this.accuracy = 3;
    } else {
      this.accelBias = accelRaw;
      this.accuracy = 2;
    }
  }

  /**
   * 往前一個融合週期。qWS：感測器真實姿態；accWorld：感測器位置的線加速度（m/s²，世界座標）；dt：秒。
   * 回傳融合後的姿態（世界的水平方向任意，和真實的 DMP 一樣）。
   */
  update(qWS: Quat, accWorld: Vec3, dt: number): Quat {
    const spec = this.opts.spec;
    if (!spec) return qWS;
    // 真實角速度（感測器座標，rad/s）
    let omega: Vec3 = [0, 0, 0];
    if (this.prevTruth) {
      let d = mul(conj(this.prevTruth), qWS);
      if (d[0] < 0) d = [-d[0], -d[1], -d[2], -d[3]];
      const s = Math.hypot(d[1], d[2], d[3]);
      const ang = 2 * Math.atan2(s, d[0]);
      omega = s < 1e-12 ? [0, 0, 0] : [(d[1] / s) * (ang / dt), (d[2] / s) * (ang / dt), (d[3] / s) * (ang / dt)];
    }
    this.prevTruth = qWS;
    // 比力（加速度計量到的）= 線加速度 + 重力的反作用，單位 g
    const f = rotateVec(conj(qWS), [accWorld[0] / GRAVITY, accWorld[1] / GRAVITY, accWorld[2] / GRAVITY + 1]);

    const rng = this.rng;
    const gyroDps = matVec(this.gyroM, [omega[0] * DEG, omega[1] * DEG, omega[2] * DEG]).map(
      (v, i) => v + matVec(this.gyroG, f)[i] + this.gyroBias[i] + rng.normal(0, spec.gyroNoiseDps),
    );
    const acc = matVec(this.accelM, f).map((v, i) => v + this.accelBias[i] + rng.normal(0, spec.accelNoiseG)) as unknown as Vec3;

    if (!this.q) {
      // 第一筆：只用加速度決定傾斜
      this.q = fromTwoVectors(acc, Z);
      return this.q;
    }
    // 互補濾波（Mahony）：估計的上方 v 與量到的上方 â 的外積就是傾斜誤差
    const v = rotateVec(conj(this.q), Z);
    const e = cross3(normalize3(acc), v);
    const w: Vec3 = [gyroDps[0] * RAD + this.kp * e[0], gyroDps[1] * RAD + this.kp * e[1], gyroDps[2] * RAD + this.kp * e[2]];
    const wn = Math.hypot(w[0], w[1], w[2]);
    if (wn > 1e-12) this.q = normalize(mul(this.q, fromAxisAngle([w[0] / wn, w[1] / wn, w[2] / wn], wn * dt)));
    return this.q;
  }
}
