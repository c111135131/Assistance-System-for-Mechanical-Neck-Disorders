// 頭帶到貨驗收的判定。上限來自採購前模擬（docs/hardware/00-design-budget.md、docs/hardware/sim/summary.md）：
// 實測落在上限內，模擬算出的量測誤差就成立；超過時先查開機姿勢、固定與接線，不是零件不能用。

export const ACCEPTANCE = {
  /** 靜置測試長度（秒） */
  durationS: 300,
  /**
   * 靜置時的水平飄移上限（°/分）＝ 0.1 °/s。模擬中零點變化 0.1 °/s 時閉眼歸位 P95 1.10°，
   * 0.15 °/s 時 1.46° 已貼近 1.5° 的門檻，0.2 °/s 不合格；取 0.1 °/s 留餘裕。
   */
  driftDegPerMin: 6,
  /** 陀螺儀刻度誤差上限（%）：模擬中每軸 2% 仍合格、3% 不合格 */
  scalePct: 2,
  /** 測試中偏離直線超過這個角度，視為頭帶被碰到，要重做 */
  movedDeg: 2,
};

export interface TimedDeg {
  /** ms */
  t: number;
  /** 度 */
  v: number;
}

/** 最小平方法直線；slope 單位為「度／毫秒」 */
export function linearFit(points: readonly TimedDeg[]): { slope: number; intercept: number; maxResidual: number } {
  const n = points.length;
  if (n < 2) return { slope: 0, intercept: points[0]?.v ?? 0, maxResidual: 0 };
  const mt = points.reduce((a, p) => a + p.t, 0) / n;
  const mv = points.reduce((a, p) => a + p.v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const p of points) {
    sxy += (p.t - mt) * (p.v - mv);
    sxx += (p.t - mt) ** 2;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = mv - slope * mt;
  const maxResidual = Math.max(...points.map((p) => Math.abs(p.v - (intercept + slope * p.t))));
  return { slope, intercept, maxResidual };
}

export interface DriftResult {
  /** 水平飄移（°/分），正 = 往左 */
  dpm: number;
  /** 測試中被碰到 */
  moved: boolean;
  /** 資料不夠（少於九成時間） */
  tooShort: boolean;
  pass: boolean;
}

export function evaluateDrift(points: readonly TimedDeg[]): DriftResult {
  const span = points.length ? points[points.length - 1].t - points[0].t : 0;
  const tooShort = span < ACCEPTANCE.durationS * 1000 * 0.9;
  const fit = linearFit(points);
  const dpm = fit.slope * 60_000;
  const moved = fit.maxResidual > ACCEPTANCE.movedDeg;
  return { dpm, moved, tooShort, pass: !tooShort && !moved && Math.abs(dpm) <= ACCEPTANCE.driftDegPerMin };
}
