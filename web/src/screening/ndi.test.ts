import { describe, expect, it } from 'vitest';
import { isValidNprs, ndiBand, scoreNdi } from './ndi';
import { NDI_ITEMS } from './ndiItems';

describe('NDI 計分', () => {
  it('全 0 → 0%；全 5 → 100%', () => {
    expect(scoreNdi(Array(10).fill(0))).toMatchObject({ valid: true, raw: 0, pct: 0, band: 'none' });
    expect(scoreNdi(Array(10).fill(5))).toMatchObject({ valid: true, raw: 50, pct: 100, band: 'complete' });
  });

  it('分級邊界 4/5、14/15、24/25、34/35', () => {
    expect([4, 5, 14, 15, 24, 25, 34, 35].map(ndiBand)).toEqual([
      'none',
      'mild',
      'mild',
      'moderate',
      'moderate',
      'severe',
      'severe',
      'complete',
    ]);
  });

  it('缺 1 題時以 /45 計算，並換算回 50 分制分級', () => {
    const r = scoreNdi([3, 3, 3, 3, 3, 3, 3, null, 3, 3]); // 27/45 = 60%
    expect(r.valid).toBe(true);
    expect(r.pct).toBeCloseTo(60, 9);
    expect(r.raw).toBe(30);
    expect(r.band).toBe('severe');
  });

  it('缺 2 題以上判為無效', () => {
    expect(scoreNdi([1, 1, 1, 1, 1, 1, 1, 1, null, undefined])).toMatchObject({ valid: false, raw: null, band: null });
  });

  it('超出範圍或非整數的答案視為未作答', () => {
    const r = scoreNdi([6, 2.5, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(r.valid).toBe(false);
    expect(r.answers.slice(0, 2)).toEqual([null, null]);
  });

  it('題目共 10 題、每題 6 個選項', () => {
    expect(NDI_ITEMS).toHaveLength(10);
    for (const item of NDI_ITEMS) expect(item.options).toHaveLength(6);
  });

  it('NPRS 0–10 整數', () => {
    expect([0, 10, 5].every(isValidNprs)).toBe(true);
    expect([-1, 11, 3.5, '3', null].some(isValidNprs)).toBe(false);
  });
});
