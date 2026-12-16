import { describe, expect, it } from 'vitest';
import {
  difficultyCap,
  initialDifficulty,
  levelOf,
  nextDifficulty,
  shouldRest,
  shouldRetestRom,
} from './difficulty';

describe('nextDifficulty', () => {
  it('表現高於 75% 升級、低於降級', () => {
    expect(nextDifficulty(0.5, 0.9, 2, 2)).toBeGreaterThan(0.5);
    expect(nextDifficulty(0.5, 0.5, 2, 2)).toBeLessThan(0.5);
    expect(nextDifficulty(0.5, 0.75, 2, 2)).toBe(0.5);
  });

  it('每次最多 ±0.1', () => {
    expect(nextDifficulty(0.5, 1, 0, 0)).toBe(0.6);
    expect(nextDifficulty(0.5, 0, 0, 0)).toBe(0.4);
    expect(nextDifficulty(0.5, 0.8, 0, 0)).toBe(0.52);
  });

  it('疼痛增加 2 分以上：降 0.2，不管表現多好', () => {
    expect(nextDifficulty(0.5, 1, 2, 4)).toBe(0.3);
    expect(nextDifficulty(0.1, 1, 2, 6)).toBe(0);
  });

  it('疼痛增加 1 分：維持，不升級', () => {
    expect(nextDifficulty(0.5, 1, 2, 3)).toBe(0.5);
    expect(nextDifficulty(0.5, 0.2, 2, 3)).toBe(0.5);
  });

  it('疼痛下降時照表現調整', () => {
    expect(nextDifficulty(0.5, 1, 5, 3)).toBe(0.6);
  });

  it('不超過上限與 0–1', () => {
    expect(nextDifficulty(0.5, 1, 0, 0, 0.5)).toBe(0.5);
    expect(nextDifficulty(0.95, 1, 0, 0)).toBe(1);
    expect(nextDifficulty(0.02, 0, 0, 0)).toBe(0);
    expect(nextDifficulty(0.8, 0.75, 0, 0, 0.5)).toBe(0.5);
  });
});

describe('初始難度、上限、等級', () => {
  it('初始難度依 NDI 與疼痛', () => {
    expect(initialDifficulty({ ndiBand: 'mild', nprs: 2 })).toBe(0.3);
    expect(initialDifficulty({ ndiBand: 'moderate', nprs: 2 })).toBe(0.2);
    expect(initialDifficulty({ ndiBand: 'severe', nprs: 6 })).toBe(0.1);
    expect(initialDifficulty({ ndiBand: null, nprs: null })).toBe(0.3);
  });

  it('NDI 重度以上上限 0.5', () => {
    expect(difficultyCap({ ndiBand: 'mild' })).toBe(1);
    expect(difficultyCap({ ndiBand: null })).toBe(1);
    expect(difficultyCap({ ndiBand: 'severe' })).toBe(0.5);
    expect(difficultyCap({ ndiBand: 'complete' })).toBe(0.5);
  });

  it('等級 Lv1–Lv10', () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(0.11)).toBe(1);
    expect(levelOf(0.12)).toBe(2);
    expect(levelOf(1)).toBe(10);
    expect(levelOf(1.5)).toBe(10);
  });

  it('疼痛 ≥ 7 建議休息', () => {
    expect(shouldRest(6)).toBe(false);
    expect(shouldRest(7)).toBe(true);
  });

  it('最近 3 次 d ≥ 0.9 且表現 ≥ 0.8 時建議重測 ROM', () => {
    const good = { difficulty: 0.9, performance: 0.85 };
    expect(shouldRetestRom([good, good])).toBe(false);
    expect(shouldRetestRom([{ difficulty: 0.3, performance: 0.2 }, good, good, good])).toBe(true);
    expect(shouldRetestRom([good, good, { difficulty: 0.9, performance: 0.7 }])).toBe(false);
  });
});
