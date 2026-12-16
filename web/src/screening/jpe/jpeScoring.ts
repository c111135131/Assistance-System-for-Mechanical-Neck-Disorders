// JPE 計分：每側的平均絕對誤差（AE）、恆定誤差（CE，帶正負號的水平誤差平均）、變異誤差（VE，標準差）。
import { mean, sd } from '../../core/math/filters';
import { DEFAULT_CLINICAL_CONFIG, type ClinicalConfig } from '../normative';
import type { JpeSide, JpeTrial } from './jpeMachine';

export interface JpeSideResult {
  side: JpeSide;
  validCount: number;
  invalidCount: number;
  meanAE: number | null;
  /** 正值 = 平均沒轉回來（不足），負值 = 轉過頭 */
  ce: number | null;
  ve: number | null;
  flagged: boolean;
}

export interface JpeResult {
  left: JpeSideResult;
  right: JpeSideResult;
  /** 兩側所有有效嘗試的平均 AE */
  meanAE: number | null;
  /** 任一側平均 AE 超過切點 */
  flagged: boolean;
  cutoffDeg: number;
}

export function scoreJpe(trials: readonly JpeTrial[], cfg: ClinicalConfig = DEFAULT_CLINICAL_CONFIG): JpeResult {
  const side = (s: JpeSide): JpeSideResult => {
    const all = trials.filter((t) => t.side === s);
    const valid = all.filter((t) => t.valid);
    const ae = valid.map((t) => t.ae);
    const h = valid.map((t) => t.h);
    const meanAE = ae.length ? round2(mean(ae)) : null;
    return {
      side: s,
      validCount: valid.length,
      invalidCount: all.length - valid.length,
      meanAE,
      ce: h.length ? round2(mean(h)) : null,
      ve: h.length ? round2(sd(h)) : null,
      flagged: meanAE !== null && meanAE > cfg.jpeCutoffDeg,
    };
  };
  const left = side('left');
  const right = side('right');
  const allAE = trials.filter((t) => t.valid).map((t) => t.ae);
  return {
    left,
    right,
    meanAE: allAE.length ? round2(mean(allAE)) : null,
    flagged: left.flagged || right.flagged,
    cutoffDeg: cfg.jpeCutoffDeg,
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
