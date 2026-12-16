import { describe, expect, it } from 'vitest';
import { checkTrunk, shoulderMetrics, type ShoulderPair } from './trunkCheck';

const base: ShoulderPair = { left: { x: 420, y: 400 }, right: { x: 220, y: 400 } };

describe('軀幹代償偵測', () => {
  it('肩膀不動 → 沒有代償', () => {
    const r = checkTrunk(base, { left: { x: 421, y: 401 }, right: { x: 219, y: 399 } });
    expect(r.compensated).toBe(false);
  });

  it('肩線傾斜 8° → roll', () => {
    const rad = (8 * Math.PI) / 180;
    const cur: ShoulderPair = { left: { x: 320 + 100 * Math.cos(rad), y: 400 + 100 * Math.sin(rad) }, right: { x: 320 - 100 * Math.cos(rad), y: 400 - 100 * Math.sin(rad) } };
    const r = checkTrunk(base, cur);
    expect(r.reasons).toEqual(['roll']);
    expect(r.rollChangeDeg).toBeCloseTo(8, 6);
  });

  it('肩寬變窄 15%（軀幹旋轉）→ width', () => {
    const r = checkTrunk(base, { left: { x: 405, y: 400 }, right: { x: 235, y: 400 } });
    expect(r.reasons).toEqual(['width']);
  });

  it('兩肩一起下移 0.15 肩寬（前彎）→ shift', () => {
    const r = checkTrunk(base, { left: { x: 420, y: 430 }, right: { x: 220, y: 430 } });
    expect(r.reasons).toEqual(['shift']);
    expect(r.shiftRatio).toBeCloseTo(0.15, 6);
  });

  it('shoulderMetrics', () => {
    const m = shoulderMetrics(base);
    expect(m.width).toBe(200);
    expect(m.mid).toEqual({ x: 320, y: 400 });
    expect(m.rollDeg).toBe(0);
  });
});
