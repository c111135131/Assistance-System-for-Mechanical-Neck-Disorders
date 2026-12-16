// 頭部姿態 → 臨床角度。
// 頭部座標：x 向前（鼻尖）、y 向左、z 向上，右手系。
// 正負號：旋轉向左為正；屈曲（低頭）為正、伸展為負；側彎向右為正。畫面上一律顯示方向名稱加正值。
import {
  DEG,
  RAD,
  X,
  Y,
  Z,
  angleBetween,
  angleBetween3,
  average,
  conj,
  cross3,
  dot3,
  fromColumns,
  fromMatrix3,
  mul,
  neg,
  normalize3,
  relative,
  rotateVec,
  scale3,
  sub3,
  toAxisAngle,
  type Mat3,
  type Quat,
} from './quat';

export interface ClinicalAngles {
  /** 旋轉，向左為正（度） */
  rotation: number;
  /** 屈曲，低頭為正；伸展為負（度） */
  flexion: number;
  /** 側彎，向右為正（度） */
  lateral: number;
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * 類傾角計定義：以歸零時的頭部座標為基準。
 * 屈曲、側彎看鼻尖／左耳方向相對於上方的高度，旋轉看鼻尖在水平面的方位，
 * 所以陀螺儀的水平飄移只會影響旋轉。
 */
export function clinicalAngles(qRel: Quat): ClinicalAngles {
  const f = rotateVec(qRel, X);
  const l = rotateVec(qRel, Y);
  return {
    rotation: Math.atan2(f[1], f[0]) * DEG,
    flexion: -Math.asin(clamp1(f[2])) * DEG,
    lateral: Math.asin(clamp1(l[2])) * DEG,
  };
}

/** 歸零：q_rel = q_WH0⁻¹ ⊗ q_WH */
export function tare(qNeutralWH: Quat, qWH: Quat): Quat {
  return relative(qNeutralWH, qWH);
}

/** 套用裝戴校正：q_WH = q_WS ⊗ q_SH */
export function applyMount(qWS: Quat, qSH: Quat): Quat {
  return mul(qWS, qSH);
}

/** 由臨床角度組出姿態（模擬來源與測試用）：Rz(旋轉) ⊗ Ry(屈曲) ⊗ Rx(側彎) */
export function quatFromAngles(rotationDeg: number, flexionDeg: number, lateralDeg = 0): Quat {
  const half = (d: number) => (d * RAD) / 2;
  const rz: Quat = [Math.cos(half(rotationDeg)), 0, 0, Math.sin(half(rotationDeg))];
  const ry: Quat = [Math.cos(half(flexionDeg)), 0, Math.sin(half(flexionDeg)), 0];
  const rx: Quat = [Math.cos(half(lateralDeg)), Math.sin(half(lateralDeg)), 0, 0];
  return mul(mul(rz, ry), rx);
}

// ---------- 兩步裝戴校正 ----------

export type MountResult =
  | { ok: true; qSH: Quat; nodDeg: number; axisTiltDeg: number }
  | { ok: false; reason: 'nod-too-small' | 'axis-not-horizontal'; nodDeg: number; axisTiltDeg: number };

export interface MountOptions {
  minNodDeg: number;
  maxAxisTiltDeg: number;
}

export const DEFAULT_MOUNT_OPTIONS: MountOptions = { minNodDeg: 20, maxAxisTiltDeg: 20 };

/**
 * 由「正中靜止」與「低頭停住」兩個感測器姿態（q_WS）求出感測器到頭部的轉換 q_SH。
 * 1. 正中時世界的上方在感測器座標中的方向 = 頭部 z 軸。
 * 2. 低頭的旋轉軸（感測器座標）= 頭部 y 軸（低頭是繞 +y 的正旋轉）。
 * 3. Gram–Schmidt 讓 y 與 z 垂直，x = y × z。
 */
export function solveMounting(
  qNeutralWS: Quat,
  qNodWS: Quat,
  opts: MountOptions = DEFAULT_MOUNT_OPTIONS,
): MountResult {
  const zS = normalize3(rotateVec(conj(qNeutralWS), Z));
  let qd = relative(qNeutralWS, qNodWS);
  if (qd[0] < 0) qd = neg(qd);
  const { axis, angle } = toAxisAngle(qd);
  const nodDeg = angle * DEG;
  const axisTiltDeg = Math.abs(90 - angleBetween3(axis, zS) * DEG);
  if (nodDeg < opts.minNodDeg) return { ok: false, reason: 'nod-too-small', nodDeg, axisTiltDeg };
  if (axisTiltDeg > opts.maxAxisTiltDeg)
    return { ok: false, reason: 'axis-not-horizontal', nodDeg, axisTiltDeg };
  const yS = normalize3(sub3(axis, scale3(zS, dot3(axis, zS))));
  const xS = cross3(yS, zS);
  return { ok: true, qSH: fromMatrix3(fromColumns(xS, yS, zS)), nodDeg, axisTiltDeg };
}

/** 檢查轉頭的旋轉軸是否接近頭部 z 軸；偏太多代表頭帶鬆動 */
export function turnAxisDeviationDeg(qBeforeWH: Quat, qAfterWH: Quat): number {
  const { axis } = toAxisAngle(relative(qBeforeWH, qAfterWH));
  const a = angleBetween3(axis, Z) * DEG;
  return Math.min(a, 180 - a);
}

/**
 * 校正失敗時的預設裝戴方向：板子平貼後腦、元件面朝後、板子的 +Y 朝上。
 * 感測器軸在頭部座標：x_S = −y_H、y_S = +z_H、z_S = −x_H。
 */
export const PRESET_BACK_OF_HEAD: Quat = (() => {
  const R_HS: Mat3 = fromColumns([0, -1, 0], [0, 0, 1], [-1, 0, 0]);
  return conj(fromMatrix3(R_HS));
})();

// ---------- 靜止視窗 ----------

export interface TimedQuat {
  t: number;
  q: Quat;
}

/**
 * 取最後 durationMs 的樣本，若涵蓋時間足夠且每筆與平均的夾角都 ≤ maxSpreadDeg，回傳平均姿態。
 */
export function stillAverage(
  samples: readonly TimedQuat[],
  durationMs: number,
  maxSpreadDeg: number,
): Quat | null {
  if (samples.length < 3) return null;
  const tEnd = samples[samples.length - 1].t;
  const win = samples.filter((s) => s.t >= tEnd - durationMs);
  if (win.length < 3 || tEnd - win[0].t < durationMs * 0.9) return null;
  const avg = average(win.map((s) => s.q));
  for (const s of win) if (angleBetween(avg, s.q) * DEG > maxSpreadDeg) return null;
  return avg;
}

// ---------- 鏡頭（MediaPipe Face Landmarker）----------

/**
 * Face Landmarker 的 4×4 轉換矩陣攤平成 16 個數字。依平移量所在位置判斷是 column-major
 * （平移在 12–14，與 three.js Matrix4.fromArray 相同）還是 row-major（平移在 3、7、11）。
 * 平移單位是公分，臉離鏡頭通常 30–80 cm，旋轉元素則不會超過 1。
 */
export function matrixDataToMat3(data: readonly number[]): { rot: Mat3; layout: 'column' | 'row' } {
  const colT = Math.max(Math.abs(data[12]), Math.abs(data[13]), Math.abs(data[14]));
  const rowT = Math.max(Math.abs(data[3]), Math.abs(data[7]), Math.abs(data[11]));
  const layout = colT >= rowT ? 'column' : 'row';
  const at = (r: number, c: number) => (layout === 'column' ? data[c * 4 + r] : data[r * 4 + c]);
  return {
    layout,
    rot: [
      [at(0, 0), at(0, 1), at(0, 2)],
      [at(1, 0), at(1, 1), at(1, 2)],
      [at(2, 0), at(2, 1), at(2, 2)],
    ],
  };
}

/**
 * 臉部標準模型座標：+X = 受測者左側（未鏡像影像的右邊）、+Y 向上、+Z 朝向鏡頭（臉的正前方）。
 * 頭部軸在臉部座標中：x_H = +Z_F、y_H = +X_F、z_H = +Y_F。
 */
const Q_FH: Quat = fromMatrix3(fromColumns(Z, X, Y));

/** 臉部轉換矩陣 → 頭部姿態 q_WH；正對鏡頭時為單位四元數 */
export function cameraMatrixToHeadQuat(data: readonly number[]): Quat {
  const qCF = fromMatrix3(matrixDataToMat3(data).rot);
  return mul(mul(conj(Q_FH), qCF), Q_FH);
}

/** 兩筆姿態的角速度（度/秒） */
export function angularSpeedDeg(a: TimedQuat, b: TimedQuat): number {
  const dt = (b.t - a.t) / 1000;
  if (dt <= 0) return 0;
  return (angleBetween(a.q, b.q) * DEG) / dt;
}

