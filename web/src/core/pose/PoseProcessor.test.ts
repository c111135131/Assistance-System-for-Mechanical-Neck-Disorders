import { describe, expect, it } from 'vitest';
import { quatFromAngles } from '../math/headAngles';
import { PoseProcessor } from './PoseProcessor';

function feed(p: PoseProcessor, rotationDeg: number, t: number) {
  return p.push({ tDevice: t, tLocal: t, q: quatFromAngles(rotationDeg, 0, 0), quality: 1 });
}

describe('PoseProcessor', () => {
  it('旋轉刻度修正只乘在旋轉角上', () => {
    const p = new PoseProcessor(false);
    p.rotationScale = 90 / 92;
    for (let t = 0; t <= 400; t += 20) feed(p, 0, t);
    p.tareNow();
    let a = feed(p, 0, 420)!;
    for (let i = 1; i <= 46; i++) a = feed(p, i, 420 + i * 20)!;
    expect(a.rotation).toBeCloseTo(45, 6);
    expect(Math.abs(a.flexion)).toBeLessThan(1e-9);
  });

  it('緩慢轉動 0.1°/s 時，角速度不會被 Q14 量化放大', () => {
    const p = new PoseProcessor(false);
    const q14 = (deg: number) => quatFromAngles(deg, 0, 0).map((c) => Math.round(c * 16384) / 16384) as unknown as [number, number, number, number];
    let last = 0;
    for (let t = 0; t <= 1000; t += 20) last = p.push({ tDevice: t, tLocal: t, q: q14(10 + 0.0001 * t), quality: 1 })!.speed;
    expect(last).toBeLessThan(0.5);
  });
});
