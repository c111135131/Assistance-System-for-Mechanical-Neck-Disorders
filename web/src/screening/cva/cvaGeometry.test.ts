import { describe, expect, it } from 'vitest';
import {
  anteriorSign,
  correctTilt,
  cvaDeg,
  extractSide,
  measureCva,
  pickSide,
  rotateAbout,
  summarizeCva,
  type Landmark,
  type Pt,
} from './cvaGeometry';
import { DEFAULT_C7_OFFSETS, estimateC7, fitC7Offsets } from './c7Estimator';

const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('CVA 幾何', () => {
  it('臉朝右：耳屏在 C7 前上方', () => {
    // v = (40, −50) → atan2(50, 40)
    close(cvaDeg({ x: 100, y: 100 }, { x: 60, y: 150 }, 1), (Math.atan2(50, 40) * 180) / Math.PI);
  });

  it('臉朝左（鏡像擺位）得到相同角度', () => {
    const right = cvaDeg({ x: 100, y: 100 }, { x: 60, y: 150 }, anteriorSign({ x: 130, y: 105 }, { x: 100, y: 100 }));
    const left = cvaDeg({ x: 500, y: 100 }, { x: 540, y: 150 }, anteriorSign({ x: 470, y: 105 }, { x: 500, y: 100 }));
    close(left, right);
  });

  it('頭越往前，CVA 越小', () => {
    const upright = cvaDeg({ x: 70, y: 90 }, { x: 60, y: 150 }, 1);
    const forward = cvaDeg({ x: 120, y: 110 }, { x: 60, y: 150 }, 1);
    expect(forward).toBeLessThan(upright);
  });

  it('非正方形畫面：要先換成像素才算得對', () => {
    // 像素空間的 45° 線；在 1280×720 的正規化座標裡 dx、dy 不相等
    const W = 1280,
      H = 720;
    const tragus = { x: 0.5 + 100 / W, y: 0.5 - 100 / H };
    const c7 = { x: 0.5, y: 0.5 };
    const m = measureCva({ tragus, c7, s: 1, width: W, height: H });
    expect(m.cvaDeg).toBeCloseTo(45, 1);
    const naive = cvaDeg(tragus, c7, 1);
    expect(Math.abs(naive - 45)).toBeGreaterThan(5);
  });

  it('鏡頭歪 5°：用垂直參考線校正後角度不變', () => {
    const W = 1000,
      H = 1000;
    const tragus: Pt = { x: 0.55, y: 0.4 };
    const c7: Pt = { x: 0.5, y: 0.47 };
    const truth = measureCva({ tragus, c7, s: 1, width: W, height: H }).cvaDeg;
    // 把整張圖繞 (0.5,0.5) 轉 5°，參考線原本是垂直的
    const rad = (5 * Math.PI) / 180;
    const rot = (p: Pt) => {
      const q = rotateAbout({ x: p.x * W, y: p.y * H }, { x: 500, y: 500 }, rad);
      return { x: q.x / W, y: q.y / H };
    };
    const ref: [Pt, Pt] = [rot({ x: 0.2, y: 0.1 }), rot({ x: 0.2, y: 0.9 })];
    const tilted = measureCva({ tragus: rot(tragus), c7: rot(c7), s: 1, width: W, height: H });
    expect(Math.abs(tilted.cvaDeg - truth)).toBeGreaterThan(3);
    const fixed = measureCva({ tragus: rot(tragus), c7: rot(c7), s: 1, width: W, height: H, verticalRef: ref });
    expect(fixed.cvaDeg).toBeCloseTo(truth, 1);
  });

  it('correctTilt 讓參考線變成垂直', () => {
    const [a, b] = correctTilt(
      [
        { x: 110, y: 0 },
        { x: 100, y: 100 },
      ],
      [
        { x: 110, y: 0 },
        { x: 100, y: 100 },
      ],
    );
    close(a.x, b.x, 1e-9);
  });

  it('選可見度高的一側，並判斷臉的朝向', () => {
    const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
    lm[0] = { x: 0.62, y: 0.3, visibility: 0.9 }; // 鼻
    lm[7] = { x: 0.5, y: 0.3, visibility: 0.95 }; // 左耳
    lm[11] = { x: 0.48, y: 0.55, visibility: 0.9 }; // 左肩
    lm[8] = { x: 0.52, y: 0.3, visibility: 0.2 };
    lm[12] = { x: 0.5, y: 0.55, visibility: 0.3 };
    expect(pickSide(lm)).toBe('left');
    const side = extractSide(lm, 640, 480)!;
    expect(side.s).toBe(1);
    expect(side.ear).toEqual({ x: 320, y: 144 });
    expect(side.visibility).toBe(0.9);
    expect(extractSide(null, 640, 480)).toBeNull();
  });

  it('多次量測取平均與標準差', () => {
    const base = { c7: { x: 0.5, y: 0.5 }, s: 1 as const, width: 1000, height: 1000 };
    const r = summarizeCva([
      measureCva({ ...base, tragus: { x: 0.55, y: 0.44 } }),
      measureCva({ ...base, tragus: { x: 0.56, y: 0.44 } }),
      measureCva({ ...base, tragus: { x: 0.54, y: 0.44 } }),
    ])!;
    expect(r.n).toBe(3);
    expect(r.meanDeg).toBeCloseTo(50.2, 0);
    expect(r.sdDeg).toBeGreaterThan(0);
    expect(summarizeCva([])).toBeNull();
  });
});

describe('C7 估計與擬合', () => {
  it('C7 在肩膀的後上方（依臉朝向）', () => {
    const ear = { x: 200, y: 100 };
    const shoulder = { x: 180, y: 200 };
    const right = estimateC7(ear, shoulder, 1);
    expect(right.x).toBeLessThan(shoulder.x);
    expect(right.y).toBeLessThan(shoulder.y);
    const left = estimateC7(ear, shoulder, -1);
    expect(left.x).toBeGreaterThan(shoulder.x);
  });

  it('擬合能還原產生資料用的係數', () => {
    const k = { kx: 0.3, ky: 0.25 };
    const samples = [
      { ear: { x: 200, y: 100 }, shoulder: { x: 180, y: 200 }, s: 1 as const },
      { ear: { x: 400, y: 120 }, shoulder: { x: 430, y: 230 }, s: -1 as const },
      { ear: { x: 300, y: 90 }, shoulder: { x: 290, y: 210 }, s: 1 as const },
    ].map((p) => ({ ...p, c7: estimateC7(p.ear, p.shoulder, p.s, k) }));
    const fit = fitC7Offsets(samples)!;
    close(fit.kx, 0.3, 1e-9);
    close(fit.ky, 0.25, 1e-9);
    expect(fitC7Offsets(samples.slice(0, 2))).toBeNull();
    expect(DEFAULT_C7_OFFSETS.kx).toBeGreaterThan(0);
  });
});
