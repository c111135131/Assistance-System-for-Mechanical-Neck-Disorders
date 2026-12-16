import { describe, expect, it } from 'vitest';
import { DEG, angleBetween } from '../../core/math/quat';
import type { PoseSample } from '../../core/pose/types';
import { VirtualHeadbandSource } from './VirtualHeadbandSource';

/** 不開計時器，直接用指定的時間推進（emitPose 是 protected） */
function drive(src: VirtualHeadbandSource, fromMs: number, seconds: number, set?: (t: number) => void): void {
  const step = (src as unknown as { emitPose(now: number): void }).emitPose.bind(src);
  for (let t = fromMs; t <= fromMs + seconds * 1000; t += 1000 / 60) {
    set?.(t);
    step(t);
  }
}

describe('虛擬頭帶', () => {
  it('約 50 Hz 送達、精度欄位與韌體相同、轉頭時姿態跟著變', () => {
    const src = new VirtualHeadbandSource();
    const samples: PoseSample[] = [];
    src.onSample((s) => samples.push(s));
    const t0 = performance.now();
    drive(src, t0, 2);
    const still = samples.length;
    expect(still).toBeGreaterThan(85);
    expect(still).toBeLessThan(105);
    expect(samples.every((s) => s.quality === 1)).toBe(true); // 建議做法：陀螺儀＋加速度計都有校正
    const before = samples[samples.length - 1].q;
    drive(src, t0 + 2000, 1, () => (src.rotation = Math.min(60, src.rotation + 1)));
    const after = samples[samples.length - 1].q;
    expect(angleBetween(before, after) * DEG).toBeGreaterThan(55);
  });

  it('只校正陀螺儀的開機方式，精度欄位是 2/3', () => {
    const src = new VirtualHeadbandSource();
    src.reboot('upright');
    const samples: PoseSample[] = [];
    src.onSample((s) => samples.push(s));
    drive(src, performance.now(), 0.5);
    expect(samples.length).toBeGreaterThan(0);
    expect(samples[0].quality).toBeCloseTo(2 / 3);
  });
});
