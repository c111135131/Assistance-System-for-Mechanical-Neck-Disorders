// 濾波與靜止偵測。

/** One Euro 濾波器：慢動作時強平滑、快動作時低延遲（Casiez 2012）。遊戲游標用。 */
export class OneEuroFilter {
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev = 0;

  constructor(
    private minCutoff = 1.0,
    private beta = 0.02,
    private dCutoff = 1.0,
  ) {}

  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /** t：毫秒 */
  filter(x: number, t: number): number {
    if (this.xPrev === null) {
      this.xPrev = x;
      this.tPrev = t;
      return x;
    }
    const dt = Math.max((t - this.tPrev) / 1000, 1e-3);
    const dx = (x - this.xPrev) / dt;
    const aD = OneEuroFilter.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = OneEuroFilter.alpha(cutoff, dt);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = t;
    return xHat;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }
}

export interface TimedValue {
  t: number;
  v: number;
}

/** 最後 windowMs 內的平均值（樣本不足時回傳 null） */
export function windowMean(samples: readonly TimedValue[], windowMs: number): number | null {
  if (samples.length === 0) return null;
  const tEnd = samples[samples.length - 1].t;
  let sum = 0;
  let n = 0;
  for (let i = samples.length - 1; i >= 0 && samples[i].t >= tEnd - windowMs; i--) {
    sum += samples[i].v;
    n++;
  }
  return n > 0 ? sum / n : null;
}

/**
 * 靜止偵測：最後 holdMs 內每筆速度都低於 vThreshold（度/秒），且樣本涵蓋的時間夠長。
 * samples 的 v 是角速度。
 */
export function isStill(speeds: readonly TimedValue[], vThreshold: number, holdMs: number): boolean {
  if (speeds.length < 2) return false;
  const tEnd = speeds[speeds.length - 1].t;
  let tFirst = tEnd;
  for (let i = speeds.length - 1; i >= 0; i--) {
    const s = speeds[i];
    if (s.t < tEnd - holdMs) break;
    if (s.v >= vThreshold) return false;
    tFirst = s.t;
  }
  return tEnd - tFirst >= holdMs * 0.9;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function mean(values: readonly number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
}

/** 樣本標準差（n − 1） */
export function sd(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
}
