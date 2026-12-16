// 追蹤遊戲的目標路徑（正規化座標，x 右為正、y 下為正）。純函式，同一個種子永遠產生同一條路徑。
import { seededRandom } from '../training/random';

export type PathKind = 'figure8' | 'zigzag' | 'spline';

export interface PathPoint {
  x: number;
  y: number;
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 8 字形（Lissajous）：x = A sin t、y = (A/2) sin 2t；u 為圈數 */
export function figure8(A: number, u: number): PathPoint {
  const t = 2 * Math.PI * u;
  return { x: A * Math.sin(t), y: (A / 2) * Math.sin(2 * t) };
}

/** 鋸齒：在 5 個頂點間來回，u 為圈數（去程＋回程 = 1 圈） */
export function zigzag(A: number, u: number): PathPoint {
  const pts: PathPoint[] = [
    { x: -A, y: -A / 2 },
    { x: -A / 2, y: A / 2 },
    { x: 0, y: -A / 2 },
    { x: A / 2, y: A / 2 },
    { x: A, y: -A / 2 },
  ];
  const frac = ((u % 1) + 1) % 1;
  // 0–0.5 去程、0.5–1 回程
  const along = frac < 0.5 ? frac * 2 : (1 - frac) * 2;
  const segs = pts.length - 1;
  const pos = along * segs;
  const i = Math.min(segs - 1, Math.floor(pos));
  const k = ease(pos - i);
  return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k };
}

/** 以種子產生的封閉 Catmull-Rom 曲線；控制點在 0.8A 內，輸出截在 ±A */
export function makeSpline(seed: string, A: number, n = 6): (u: number) => PathPoint {
  const rnd = seededRandom(`${seed}|spline`);
  const ctrl: PathPoint[] = Array.from({ length: n }, (_, i) => {
    // 依角度排列，避免路徑自己打結
    const ang = (2 * Math.PI * i) / n + (rnd() - 0.5) * (Math.PI / n);
    const r = 0.8 * A * (0.45 + 0.55 * rnd());
    return { x: r * Math.cos(ang), y: r * Math.sin(ang) * 0.75 };
  });
  return (u: number) => {
    const frac = ((u % 1) + 1) % 1;
    const pos = frac * n;
    const i = Math.floor(pos);
    const t = pos - i;
    const p0 = ctrl[(i - 1 + n) % n];
    const p1 = ctrl[i % n];
    const p2 = ctrl[(i + 1) % n];
    const p3 = ctrl[(i + 2) % n];
    const cr = (a: number, b: number, c: number, d: number) =>
      0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    const clampA = (v: number) => Math.max(-A, Math.min(A, v));
    return { x: clampA(cr(p0.x, p1.x, p2.x, p3.x)), y: clampA(cr(p0.y, p1.y, p2.y, p3.y)) };
  };
}

/** 依難度決定的路徑參數 */
export interface PathPlan {
  amplitude: number;
  /** 一圈幾秒 */
  periodSec: number;
  kinds: PathKind[];
}

/** 保持原難度曲線，將每個難度的移動速率降為原本的 55%。 */
export function pathPlan(difficulty: number): PathPlan {
  const d = Math.max(0, Math.min(1, difficulty));
  return {
    amplitude: 0.4 + 0.2 * d,
    periodSec: 12 / (0.55 * (1 + d)),
    kinds: d < 0.5 ? ['figure8', 'zigzag'] : ['figure8', 'zigzag', 'spline'],
  };
}

export function pathPoint(kind: PathKind, A: number, u: number, spline?: (u: number) => PathPoint): PathPoint {
  if (kind === 'figure8') return figure8(A, u);
  if (kind === 'zigzag') return zigzag(A, u);
  return (spline ?? makeSpline('default', A))(u);
}

/** 在換路徑時，平滑接到下一條路徑上的移動目標。 */
export function plannedPathPoint(plan: PathPlan, elapsedSec: number, segmentSec: number, spline: (u: number) => PathPoint): PathPoint {
  const index = Math.min(plan.kinds.length - 1, Math.floor(elapsedSec / segmentSec));
  const u = elapsedSec / plan.periodSec;
  const point = pathPoint(plan.kinds[index], plan.amplitude, u, spline);
  const transitionSec = Math.min(4, segmentSec / 2);
  const sinceSwitch = elapsedSec - index * segmentSec;
  if (index === 0 || sinceSwitch >= transitionSec) return point;
  const previous = pathPoint(plan.kinds[index - 1], plan.amplitude, u, spline);
  const weight = ease(sinceSwitch / transitionSec);
  return {
    x: previous.x + (point.x - previous.x) * weight,
    y: previous.y + (point.y - previous.y) * weight,
  };
}
