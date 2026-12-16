// 活動度計分：每個方向取正式且有效的嘗試平均，並算常模百分比與左右不對稱。
import { DEFAULT_CLINICAL_CONFIG, ROM_DIRECTIONS, normFor, type ClinicalConfig, type RomDirection } from '../normative';
import type { RomTrial } from './romMachine';

export interface RomDirectionResult {
  direction: RomDirection;
  /** 正式且有效的數值 */
  values: number[];
  mean: number | null;
  max: number | null;
  /** 平均值佔常模的百分比 */
  pctNorm: number | null;
  /** 有效數值的全距超過 10° */
  inconsistent: boolean;
  validCount: number;
  invalidCount: number;
  skipped: boolean;
  /** 沒有任何有效數值（略過或全部無效） */
  missing: boolean;
}

export interface AsymmetryResult {
  leftDeg: number;
  rightDeg: number;
  diffDeg: number;
  /** |左 − 右| / 較大值 × 100 */
  diffPct: number;
  flagged: boolean;
}

export interface RomResult {
  directions: Record<RomDirection, RomDirectionResult>;
  asymmetry: { lateral: AsymmetryResult | null; rotation: AsymmetryResult | null };
}

const INCONSISTENT_RANGE_DEG = 10;

export function scoreRom(
  trials: readonly RomTrial[],
  skipped: readonly RomDirection[] = [],
  cfg: ClinicalConfig = DEFAULT_CLINICAL_CONFIG,
): RomResult {
  const directions = {} as Record<RomDirection, RomDirectionResult>;
  for (const dir of ROM_DIRECTIONS) {
    const measured = trials.filter((t) => t.direction === dir && !t.practice);
    const valid = measured.filter((t) => t.valid);
    const values = valid.map((t) => t.value);
    const mean = values.length ? round1(values.reduce((a, b) => a + b, 0) / values.length) : null;
    const max = valid.length ? Math.max(...valid.map((t) => t.max)) : null;
    directions[dir] = {
      direction: dir,
      values,
      mean,
      max,
      pctNorm: mean === null ? null : round1((mean / normFor(dir, cfg.romNorms)) * 100),
      inconsistent: values.length >= 2 && Math.max(...values) - Math.min(...values) > INCONSISTENT_RANGE_DEG,
      validCount: valid.length,
      invalidCount: measured.length - valid.length,
      skipped: skipped.includes(dir),
      missing: mean === null,
    };
  }
  return {
    directions,
    asymmetry: {
      lateral: asymmetry(directions.lateralLeft.mean, directions.lateralRight.mean, cfg),
      rotation: asymmetry(directions.rotationLeft.mean, directions.rotationRight.mean, cfg),
    },
  };
}

export function asymmetry(left: number | null, right: number | null, cfg: ClinicalConfig = DEFAULT_CLINICAL_CONFIG): AsymmetryResult | null {
  if (left === null || right === null) return null;
  const diffDeg = round1(Math.abs(left - right));
  const larger = Math.max(left, right);
  const diffPct = larger > 0 ? round1((diffDeg / larger) * 100) : 0;
  return { leftDeg: left, rightDeg: right, diffDeg, diffPct, flagged: diffPct > cfg.asymmetryPct || diffDeg > cfg.asymmetryDeg };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
