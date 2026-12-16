import { describe, expect, it } from 'vitest';
import { QUICK_CHECK_QUESTIONS, RED_FLAG_QUESTIONS, allAnswered, evaluateRedFlags } from './redFlags';

const allNo = Object.fromEntries(RED_FLAG_QUESTIONS.map((q) => [q.id, false]));

describe('紅旗問卷', () => {
  it('全部「否」→ 陰性', () => {
    expect(evaluateRedFlags(allNo)).toMatchObject({ positive: false, reasons: [] });
  });

  it('任一題「是」→ 陽性，並列出原因', () => {
    for (const q of RED_FLAG_QUESTIONS) {
      const r = evaluateRedFlags({ ...allNo, [q.id]: true });
      expect(r.positive).toBe(true);
      expect(r.reasons).toEqual([q.text]);
    }
  });

  it('全部作答才能送出', () => {
    expect(allAnswered(allNo)).toBe(true);
    const { trauma: _omit, ...partial } = allNo;
    expect(allAnswered(partial)).toBe(false);
  });

  it('訓練前快速檢查用同一套判定', () => {
    expect(evaluateRedFlags({ newArmSymptoms: false, dizziness: true }, QUICK_CHECK_QUESTIONS).positive).toBe(true);
    expect(evaluateRedFlags({ newArmSymptoms: false, dizziness: false }, QUICK_CHECK_QUESTIONS).positive).toBe(false);
  });

  it('題目 id 不重複', () => {
    const ids = [...RED_FLAG_QUESTIONS, ...QUICK_CHECK_QUESTIONS].map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
