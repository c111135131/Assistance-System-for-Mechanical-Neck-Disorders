import { describe, expect, it } from 'vitest';
import {
  ChinTuckCalibrator,
  HoldTracker,
  checkFrame,
  frameFromLandmarks,
  neutralFromFrames,
  retraction,
  targetRetraction,
  type ChinTuckFrame,
} from './chinTuckMetric';

/** 面向右邊的側面：耳 (400,300)、鼻 (460,310)、肩 (380,450) */
const base = (t = 0): ChinTuckFrame => ({
  t,
  ear: { x: 400, y: 300 },
  nose: { x: 460, y: 310 },
  shoulder: { x: 380, y: 450 },
  visibility: 0.95,
});

const map = (f: ChinTuckFrame, fn: (p: { x: number; y: number }) => { x: number; y: number }): ChinTuckFrame => ({
  ...f,
  ear: fn(f.ear),
  nose: fn(f.nose),
  shoulder: fn(f.shoulder),
});

/** 頭往後收 dx 像素（耳、鼻一起往後，肩不動） */
const tuck = (f: ChinTuckFrame, dx: number): ChinTuckFrame => ({
  ...f,
  ear: { x: f.ear.x - dx, y: f.ear.y },
  nose: { x: f.nose.x - dx, y: f.nose.y },
});

const cal = neutralFromFrames([base()])!;

describe('縮下巴指標', () => {
  it('正中時 r = 0；頭往後收時 r > 0', () => {
    expect(retraction(base(), cal)).toBeCloseTo(0, 9);
    const L0 = Math.hypot(20, 150);
    expect(retraction(tuck(base(), 15), cal)).toBeCloseTo(15 / L0, 6);
  });

  it('整個人前後平移（坐得離桌子近或遠）時 r ≈ 0', () => {
    expect(retraction(map(base(), (p) => ({ x: p.x + 40, y: p.y + 10 })), cal)).toBeCloseTo(0, 9);
    expect(retraction(map(base(), (p) => ({ x: p.x - 25, y: p.y })), cal)).toBeCloseTo(0, 9);
  });

  it('靠近或遠離鏡頭（整體縮放）時 r ≈ 0', () => {
    expect(retraction(map(base(), (p) => ({ x: p.x * 1.2, y: p.y * 1.2 })), cal)).toBeCloseTo(0, 9);
    expect(retraction(map(base(), (p) => ({ x: p.x * 0.8, y: p.y * 0.8 })), cal)).toBeCloseTo(0, 9);
  });

  it('面向左邊時結果相同', () => {
    const mirror = (f: ChinTuckFrame) => map(f, (p) => ({ x: 1000 - p.x, y: p.y }));
    const calL = neutralFromFrames([mirror(base())])!;
    expect(calL.s).toBe(-1);
    // 面向左時「往後」是 +x
    const tuckedL = map(mirror(base()), (p) => p);
    tuckedL.ear = { x: tuckedL.ear.x + 15, y: tuckedL.ear.y };
    tuckedL.nose = { x: tuckedL.nose.x + 15, y: tuckedL.nose.y };
    expect(retraction(tuckedL, calL)).toBeCloseTo(retraction(tuck(base(), 15), cal), 9);
  });

  it('低頭超過 15° 時這一幀不算；看不清楚時暫停', () => {
    const rot = (f: ChinTuckFrame, deg: number): ChinTuckFrame => {
      const a = (deg * Math.PI) / 180;
      const dx = f.nose.x - f.ear.x;
      const dy = f.nose.y - f.ear.y;
      // y 向下，順時針轉 = 鼻子往下 = 低頭
      return { ...f, nose: { x: f.ear.x + dx * Math.cos(a) - dy * Math.sin(a), y: f.ear.y + dx * Math.sin(a) + dy * Math.cos(a) } };
    };
    expect(checkFrame(rot(base(), 10), cal)).toEqual({ ok: true });
    expect(checkFrame(rot(base(), 20), cal)).toEqual({ ok: false, reason: 'pitch' });
    expect(checkFrame({ ...base(), visibility: 0.4 }, cal)).toEqual({ ok: false, reason: 'visibility' });
    expect(checkFrame(base(), cal, { minVisibility: 0.6, maxPitchDeg: 15, imuFlexionDeg: 18 })).toEqual({ ok: false, reason: 'pitch' });
  });

  it('目標 = 最大後收量的 60%–90%', () => {
    const c = { ...cal, rMax: 0.1 };
    expect(targetRetraction(c, 0)).toBeCloseTo(0.06, 9);
    expect(targetRetraction(c, 1)).toBeCloseTo(0.09, 9);
  });
});

describe('校正與維持判定', () => {
  it('正中 2 秒 → 收下巴 × 2 → 得到最大後收量', () => {
    const c = new ChinTuckCalibrator();
    let t = 0;
    const feed = (f: (t: number) => ChinTuckFrame, ms: number) => {
      for (const end = t + ms; t <= end; t += 33) c.push(f(t));
    };
    feed((tt) => base(tt), 2100);
    expect(c.phase).toBe('tuck');
    feed((tt) => tuck(base(tt), 20), 2100);
    expect(c.phase).toBe('relax');
    feed((tt) => base(tt), 1600);
    feed((tt) => tuck(base(tt), 20), 2100);
    expect(c.phase).toBe('done');
    expect(c.result!.rMax).toBeCloseTo(20 / Math.hypot(20, 150), 3);
  });

  it('沒有收下巴就校正失敗', () => {
    const c = new ChinTuckCalibrator();
    for (let t = 0; t < 9000; t += 33) c.push(base(t));
    expect(c.phase).toBe('failed');
  });

  it('遲滯：達 100% 開始、掉到 80% 以下才中斷', () => {
    const h = new HoldTracker();
    expect(h.update(0, 0.05, 0.1, true).holding).toBe(false);
    expect(h.update(100, 0.1, 0.1, true).started).toBe(true);
    expect(h.update(1100, 0.085, 0.1, true)).toMatchObject({ holding: true, heldMs: 1000 });
    // 看不清楚的時間不計入，也不中斷
    expect(h.update(2100, 0, 0.1, false)).toMatchObject({ holding: true, heldMs: 1000 });
    expect(h.update(2200, 0.079, 0.1, true)).toMatchObject({ holding: false, broke: true, heldMs: 0 });
  });
});

describe('MediaPipe 關鍵點轉換', () => {
  it('換成像素並挑可見度較高的一側', () => {
    const lms = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    lms[0] = { x: 0.6, y: 0.4, visibility: 0.9 };
    lms[8] = { x: 0.5, y: 0.4, visibility: 0.9 }; // 右耳
    lms[12] = { x: 0.48, y: 0.6, visibility: 0.8 }; // 右肩
    const f = frameFromLandmarks(lms, 1280, 720, 5)!;
    expect(f.ear).toEqual({ x: 640, y: 288 });
    expect(f.shoulder).toEqual({ x: 0.48 * 1280, y: 0.6 * 720 });
    expect(f.visibility).toBeCloseTo(0.8, 9);
    expect(frameFromLandmarks(null, 1280, 720, 0)).toBeNull();
  });
});
