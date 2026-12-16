import { describe, expect, it } from 'vitest';
import { figure8, makeSpline, pathPlan, pathPoint, plannedPathPoint, zigzag, type PathKind } from './paths';

const kinds: PathKind[] = ['figure8', 'zigzag', 'spline'];

describe('追蹤路徑', () => {
  it('8 字形符合 Lissajous 定義', () => {
    expect(figure8(0.5, 0.25)).toEqual({ x: 0.5, y: expect.closeTo(0, 9) });
    expect(figure8(0.5, 0.125).y).toBeCloseTo(0.25, 9);
  });

  it('連續（相鄰兩點距離很小）且不超出振幅', () => {
    const spline = makeSpline('seed-1', 0.5);
    for (const k of kinds) {
      let prev = pathPoint(k, 0.5, 0, spline);
      for (let i = 1; i <= 2000; i++) {
        const u = i / 1000; // 兩圈
        const p = pathPoint(k, 0.5, u, spline);
        expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(0.02);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(0.5 + 1e-9);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(0.5 + 1e-9);
        prev = p;
      }
    }
  });

  it('鋸齒來回：一圈結束回到起點', () => {
    const a = zigzag(0.6, 0);
    const b = zigzag(0.6, 1);
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(zigzag(0.6, 0.5).x).toBeCloseTo(0.6, 9);
  });

  it('同一個種子產生同一條曲線', () => {
    const s1 = makeSpline('abc', 0.5);
    const s2 = makeSpline('abc', 0.5);
    const s3 = makeSpline('abd', 0.5);
    expect(s1(0.37)).toEqual(s2(0.37));
    expect(s1(0.37)).not.toEqual(s3(0.37));
  });

  it('難度越高振幅越大、速度越快、路徑種類越多', () => {
    expect(pathPlan(0)).toEqual({ amplitude: 0.4, periodSec: 12 / 0.55, kinds: ['figure8', 'zigzag'] });
    const hard = pathPlan(1);
    expect(hard.amplitude).toBeCloseTo(0.6, 9);
    expect(hard.periodSec).toBeCloseTo(6 / 0.55);
    expect(hard.kinds).toContain('spline');
  });

  it('切換路徑時，蝴蝶位置和速度連續', () => {
    const plan = pathPlan(1);
    const spline = makeSpline('test', plan.amplitude);
    const at = (sec: number) => plannedPathPoint(plan, sec, 30, spline);
    for (const boundary of [30, 34, 60, 64]) {
      const before = at(boundary - 0.001);
      const now = at(boundary);
      const after = at(boundary + 0.001);
      expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(0.001);
      expect(Math.hypot(after.x - 2 * now.x + before.x, after.y - 2 * now.y + before.y)).toBeLessThan(0.00001);
    }
  });
});
