import { describe, expect, it } from 'vitest';
import { ACCEPTANCE, evaluateDrift, linearFit } from './acceptance';

const series = (dpm: number, bump = 0) =>
  Array.from({ length: 301 }, (_, i) => ({ t: i * 1000, v: (dpm / 60) * i + (i === 150 ? bump : 0) }));

describe('到貨驗收：靜置飄移', () => {
  it('直線斜率換算成 °/分', () => {
    expect(linearFit(series(3)).slope * 60_000).toBeCloseTo(3, 9);
  });

  it(`|飄移| ≤ ${ACCEPTANCE.driftDegPerMin} °/分 才通過`, () => {
    expect(evaluateDrift(series(-5)).pass).toBe(true);
    expect(evaluateDrift(series(7)).pass).toBe(false);
  });

  it('中途被碰到（偏離直線 > 2°）要重做', () => {
    const r = evaluateDrift(series(1, 5));
    expect(r.moved).toBe(true);
    expect(r.pass).toBe(false);
  });

  it('時間不夠不判定', () => {
    const r = evaluateDrift(series(1).slice(0, 100));
    expect(r.tooShort).toBe(true);
    expect(r.pass).toBe(false);
  });
});
