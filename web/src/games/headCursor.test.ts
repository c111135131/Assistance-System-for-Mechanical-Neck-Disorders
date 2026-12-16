import { describe, expect, it } from 'vitest';
import { angularErrorDeg, cursorToAngles, headCursor, sanitizeRom } from './headCursor';
import type { RomProfile } from './types';

const rom: RomProfile = { flexion: 40, extension: 50, lateralLeft: 30, lateralRight: 40, rotationLeft: 60, rotationRight: 70 };
const a = (rotation: number, flexion: number, lateral = 0) => ({ rotation, flexion, lateral });

describe('頭部游標', () => {
  it('畫面邊緣 = 該方向 100% 自身 ROM', () => {
    expect(headCursor(a(60, 0), rom).x).toBeCloseTo(-1, 9); // 左轉到底 → 左邊緣
    expect(headCursor(a(-70, 0), rom).x).toBeCloseTo(1, 9); // 右轉到底 → 右邊緣
    expect(headCursor(a(0, 40), rom).y).toBeCloseTo(1, 9); // 低頭到底 → 下邊緣
    expect(headCursor(a(0, -50), rom).y).toBeCloseTo(-1, 9); // 抬頭到底 → 上邊緣
    expect(headCursor(a(-35, 0), rom).x).toBeCloseTo(0.5, 9);
  });

  it('超過自身 ROM 時停在邊緣', () => {
    expect(headCursor(a(-100, 90), rom)).toMatchObject({ x: 1, y: 1 });
  });

  it('側彎通道：右彎為正，各側用自己的 ROM', () => {
    expect(headCursor(a(0, 0, 20), rom).tilt).toBeCloseTo(0.5, 9);
    expect(headCursor(a(0, 0, -15), rom).tilt).toBeCloseTo(-0.5, 9);
  });

  it('游標位置與角度互為反函數', () => {
    for (const [r, f] of [
      [30, 10],
      [-20, -25],
      [0, 35],
    ]) {
      const c = headCursor(a(r, f), rom);
      const back = cursorToAngles(c, rom);
      expect(back.rotation).toBeCloseTo(r, 9);
      expect(back.flexion).toBeCloseTo(f, 9);
    }
  });

  it('角度誤差以度計', () => {
    const c1 = headCursor(a(-35, 0), rom);
    const c2 = headCursor(a(-31, 3), rom);
    expect(angularErrorDeg(c1, c2, rom)).toBeCloseTo(5, 9);
  });

  it('缺值用常模補，過小的 ROM 有下限', () => {
    const r = sanitizeRom({ flexion: 2, rotationLeft: NaN });
    expect(r.flexion).toBe(10);
    expect(r.rotationLeft).toBe(80);
    expect(sanitizeRom(null).extension).toBe(60);
  });
});
