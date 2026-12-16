import { describe, expect, it } from 'vitest';
import { DEG, IDENTITY, angleBetween, conj, fromAxisAngle, mul, type Quat } from '../core/math/quat';
import { MIN_JERK_PEAK_VEL, minJerk } from './headMotion';
import { Rng } from './rng';
import { GATES, IDEAL, MPU6050_NOMINAL, percentile, runBudget, runSession } from './runBudget';
import { MPU6050_RECOMMENDED } from './budgetPlan';
import { MPU6050_SPEC, VirtualImu, type ImuSpec } from './sensorModel';

const PERFECT_SPEC: ImuSpec = {
  ...MPU6050_SPEC,
  gyroNoiseDps: 0,
  gyroScaleTol: 0,
  gyroCrossTol: 0,
  gyroGSensDpsPerG: 0,
  accelNoiseG: 0,
  accelScaleTol: 0,
  accelCrossTol: 0,
  accelOffsetTolG: [0, 0, 0],
};

/** 讓虛擬 IMU 以 rateDps 繞世界 z 軸轉 totalDeg，回傳估計姿態轉了多少度 */
function spin(spec: ImuSpec, gyroScale: number | null, totalDeg: number, rateDps = 90): number {
  const imu = new VirtualImu(new Rng('spin'), { spec, boot: 'flat', driftDps: 0, gyroScale, fusionTauS: 1, handMotionDps: 0 }, [0, 0, 1]);
  const dt = 0.005;
  let q0: Quat | null = null;
  const steps = Math.round(totalDeg / rateDps / dt);
  let est: Quat = IDENTITY;
  for (let i = 0; i <= steps + 200; i++) {
    const deg = Math.min(i, steps) * rateDps * dt;
    est = imu.update(fromAxisAngle([0, 0, 1], (deg * Math.PI) / 180), [0, 0, 0], dt);
    if (i === 0) q0 = est;
  }
  return angleBetween(q0!, est) * DEG;
}

describe('頭部動作', () => {
  it('最小加加速度曲線：0→1、單調、峰值速度 1.875', () => {
    expect(minJerk(0)).toBe(0);
    expect(minJerk(1)).toBe(1);
    let prev = 0;
    let peak = 0;
    for (let i = 1; i <= 1000; i++) {
      const v = minJerk(i / 1000);
      expect(v).toBeGreaterThanOrEqual(prev);
      peak = Math.max(peak, (v - prev) * 1000);
      prev = v;
    }
    expect(peak).toBeCloseTo(MIN_JERK_PEAK_VEL, 2);
  });
});

describe('虛擬 IMU', () => {
  it('完美的感測器：轉 90° 就量到 90°', () => {
    expect(spin(PERFECT_SPEC, null, 90)).toBeCloseTo(90, 1);
  });

  it('陀螺儀刻度誤差 2% → 轉 90° 量到 90 ± 1.8°', () => {
    expect(Math.abs(spin(PERFECT_SPEC, 0.02, 90) - 90)).toBeCloseTo(1.8, 1);
  });

  it('理想模式直接輸出真實姿態', () => {
    const imu = new VirtualImu(new Rng(1), { spec: null, boot: 'flat', driftDps: 0, gyroScale: null, fusionTauS: 1, handMotionDps: 0 }, [0, 0, 1]);
    const q = fromAxisAngle([1, 2, 3], 0.4);
    expect(angleBetween(imu.update(q, [0, 0, 0], 0.005), q)).toBeLessThan(1e-12);
  });

  it('只有平放開機（或存好的校正）才會校正加速度計，精度欄位和韌體一致', () => {
    const acc = (boot: 'flat' | 'upright' | 'stored' | 'handheld') =>
      new VirtualImu(new Rng(2), { spec: MPU6050_SPEC, boot, driftDps: 0, gyroScale: null, fusionTauS: 1, handMotionDps: 1 }, [0, 1, 0]).accuracy;
    expect(acc('flat')).toBe(3);
    expect(acc('stored')).toBe(3);
    expect(acc('upright')).toBe(2);
    expect(acc('handheld')).toBe(2);
  });
});

describe('採購前模擬（真正的量測程式）', () => {
  it('同一個種子，結果完全相同', () => {
    const a = runSession(MPU6050_NOMINAL, 'det', { rom: ['rotationLeft'], jpe: false });
    const b = runSession(MPU6050_NOMINAL, 'det', { rom: ['rotationLeft'], jpe: false });
    expect(a.rom.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });

  it('自我檢查：理想感測器的誤差 ≤ 0.5°，也不會誤判無效', () => {
    const s = runBudget(IDEAL, 4, 'selfcheck');
    expect(s.timedOut).toBe(0);
    expect(s.rom!.worstP95).toBeLessThan(0.5);
    expect(s.jpe!.p95Vec).toBeLessThan(0.5);
    expect(s.rom!.invalidPct).toBe(0);
    expect(s.jpe!.invalidPct).toBe(0);
    expect(s.mount.failPct).toBe(0);
  }, 60_000);

  it('零點變化越大，閉眼歸位誤差越大', () => {
    const p95 = (driftDps: number) => runBudget({ ...MPU6050_RECOMMENDED, driftDps }, 6, 'mono', { rom: false }).jpe!.p95Vec;
    const a = p95(0);
    const b = p95(0.15);
    const c = p95(0.4);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  }, 60_000);

  it('開機時拿在手上：誤差遠超過門檻（使用說明必須寫「放桌上開機」）', () => {
    const s = runBudget({ ...MPU6050_RECOMMENDED, boot: 'handheld' }, 6, 'hand', { rom: false });
    expect(s.jpe!.p95Vec).toBeGreaterThan(GATES.jpeP95Deg * 2);
  }, 60_000);

  it('MPU6050 建議做法通過採購門檻', () => {
    const s = runBudget(MPU6050_RECOMMENDED, 12, 'gate');
    expect(s.timedOut).toBe(0);
    expect(s.rom!.worstP95).toBeLessThanOrEqual(GATES.romP95Deg);
    expect(s.jpe!.p95Vec).toBeLessThanOrEqual(GATES.jpeP95Deg);
    expect(s.rom!.invalidPct).toBeLessThanOrEqual(GATES.invalidPct);
    expect(s.jpe!.invalidPct).toBeLessThanOrEqual(GATES.invalidPct);
  }, 120_000);
});

describe('統計', () => {
  it('百分位數', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([0, 10], 0.95)).toBeCloseTo(9.5);
    expect(percentile([NaN, 1], 0.5)).toBe(1);
  });

  it('conj 與 mul 的約定：相對姿態', () => {
    const a = fromAxisAngle([0, 0, 1], 0.3);
    const b = fromAxisAngle([0, 0, 1], 0.5);
    expect(angleBetween(mul(conj(a), b), fromAxisAngle([0, 0, 1], 0.2))).toBeLessThan(1e-12);
  });
});
