// NDI 頸部失能指數計分（Vernon & Mior 1991）：10 題，每題 0–5 分。
// 題目文字在 ndiItems.ts（有版權，見 docs/clinical/ndi-license-note.md）。

export type NdiBand = 'none' | 'mild' | 'moderate' | 'severe' | 'complete';

export const NDI_BAND_LABEL: Record<NdiBand, string> = {
  none: '無失能',
  mild: '輕度',
  moderate: '中度',
  severe: '重度',
  complete: '完全失能',
};

export interface NdiResult {
  /** 每題 0–5；null 代表不適用或未作答 */
  answers: (number | null)[];
  valid: boolean;
  /** 原始分數（0–50，缺 1 題時按比例換算回 50 分制） */
  raw: number | null;
  /** 百分比 0–100 */
  pct: number | null;
  band: NdiBand | null;
}

/** 分級切點採原始 50 分制：0–4 無、5–14 輕、15–24 中、25–34 重、≥35 完全 */
export function ndiBand(raw50: number): NdiBand {
  if (raw50 <= 4) return 'none';
  if (raw50 <= 14) return 'mild';
  if (raw50 <= 24) return 'moderate';
  if (raw50 <= 34) return 'severe';
  return 'complete';
}

export function scoreNdi(answers: readonly (number | null | undefined)[]): NdiResult {
  const norm = Array.from({ length: 10 }, (_, i) => {
    const v = answers[i];
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5 ? v : null;
  });
  const answered = norm.filter((v): v is number => v !== null);
  const missing = 10 - answered.length;
  if (missing > 1) return { answers: norm, valid: false, raw: null, pct: null, band: null };
  const sum = answered.reduce((a, b) => a + b, 0);
  const max = answered.length * 5;
  const pct = (sum / max) * 100;
  // 缺 1 題時以百分比換算回 50 分制再分級
  const raw = missing === 0 ? sum : Math.round(pct / 2);
  return { answers: norm, valid: true, raw, pct, band: ndiBand(raw) };
}

/** NPRS 疼痛 0–10 */
export function isValidNprs(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10;
}
