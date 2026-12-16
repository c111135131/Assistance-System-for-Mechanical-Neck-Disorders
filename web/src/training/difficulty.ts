// 難度規則：d 介於 0–1，畫面顯示 Lv1–Lv10。
// 以約 75% 成功率為目標的階梯法；疼痛規則優先於表現。
import type { NdiBand } from '../screening/ndi';

export const TARGET_PERFORMANCE = 0.75;
export const MAX_STEP = 0.1;
/** 訓練後疼痛比訓練前高這麼多分以上：降難度 */
export const PAIN_DROP_THRESHOLD = 2;
export const PAIN_DROP_AMOUNT = 0.2;
/** 訓練前疼痛達這個分數：建議休息 */
export const REST_PAIN = 7;
/** NDI 重度以上的難度上限 */
export const SEVERE_NDI_CAP = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * 下一次的難度。
 * - 疼痛 +2 以上：−0.2
 * - 疼痛 +1：維持，不升級
 * - 其他：step = clamp(0.4 × (表現 − 0.75), −0.1, 0.1)
 */
export function nextDifficulty(d: number, performance: number, painBefore: number, painAfter: number, cap = 1): number {
  const hi = clamp(cap, 0, 1);
  const delta = painAfter - painBefore;
  if (delta >= PAIN_DROP_THRESHOLD) return round3(clamp(d - PAIN_DROP_AMOUNT, 0, hi));
  if (delta === 1) return round3(clamp(d, 0, hi));
  const step = clamp(0.4 * (performance - TARGET_PERFORMANCE), -MAX_STEP, MAX_STEP);
  return round3(clamp(d + step, 0, hi));
}

export interface InitialDifficultyInput {
  ndiBand: NdiBand | null;
  nprs: number | null;
}

/** 第一次訓練的難度：0.3，NDI 中度以上再 −0.1，NPRS ≥ 5 再 −0.1 */
export function initialDifficulty({ ndiBand, nprs }: InitialDifficultyInput): number {
  let d = 0.3;
  if (ndiBand === 'moderate' || ndiBand === 'severe' || ndiBand === 'complete') d -= 0.1;
  if (nprs !== null && nprs >= 5) d -= 0.1;
  return round3(Math.max(0, d));
}

export interface CapInput {
  ndiBand: NdiBand | null;
}

/** 難度上限：NDI 重度以上 0.5 */
export function difficultyCap({ ndiBand }: CapInput): number {
  return ndiBand === 'severe' || ndiBand === 'complete' ? SEVERE_NDI_CAP : 1;
}

/** 畫面顯示的等級 Lv1–Lv10 */
export function levelOf(d: number): number {
  return 1 + Math.floor(clamp(d, 0, 1) * 9 + 1e-9);
}

export function shouldRest(painBefore: number): boolean {
  return painBefore >= REST_PAIN;
}

/** 最近 3 次都在 d ≥ 0.9 且表現 ≥ 0.8：建議重測活動度，新的量測值成為新的 100% */
export function shouldRetestRom(history: readonly { difficulty: number; performance: number }[]): boolean {
  if (history.length < 3) return false;
  return history.slice(-3).every((h) => h.difficulty >= 0.9 && h.performance >= 0.8);
}
