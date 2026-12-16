import { describe, expect, it } from 'vitest';
import {
  answerQuickCheck,
  continueDespitePain,
  finishGame,
  sessionRecord,
  setPainAfter,
  setPainBefore,
  startSession,
} from './sessionFlow';
import type { SessionResult } from '../games/types';

const result: SessionResult = { game: 'relocation', durationSec: 180, performance: 0.9, score: 800, metrics: { trials: 8 }, stoppedEarly: false };
const allNo = { newArmSymptoms: false, dizziness: false };

describe('訓練流程', () => {
  it('完整流程：檢查 → 疼痛 → 遊戲 → 疼痛 → 下次難度', () => {
    let s = startSession({ difficulty: 0.5, cap: 1, redFlagPositive: false });
    expect(s.step).toBe('quickCheck');
    s = answerQuickCheck(s, allNo);
    expect(s.step).toBe('painBefore');
    s = setPainBefore(s, 3);
    expect(s.step).toBe('play');
    s = finishGame(s, result);
    expect(s.step).toBe('painAfter');
    s = setPainAfter(s, 3);
    expect(s.step).toBe('done');
    expect(s.difficultyAfter).toBe(0.56);
    expect(sessionRecord(s)).toMatchObject({ game: 'relocation', painBefore: 3, painAfter: 3, difficultyBefore: 0.5, difficultyAfter: 0.56 });
  });

  it('紅旗陽性直接擋下', () => {
    const s = startSession({ difficulty: 0.5, cap: 1, redFlagPositive: true, redFlagReasons: ['外傷'] });
    expect(s.step).toBe('blocked');
    expect(s.blockedReasons).toEqual(['外傷']);
  });

  it('快速檢查任一題「是」就擋下；沒答完不前進', () => {
    let s = startSession({ difficulty: 0.5, cap: 1, redFlagPositive: false });
    expect(answerQuickCheck(s, { newArmSymptoms: false }).step).toBe('quickCheck');
    s = answerQuickCheck(s, { newArmSymptoms: false, dizziness: true });
    expect(s.step).toBe('blocked');
    expect(s.blockedReasons).toHaveLength(1);
  });

  it('疼痛 ≥ 7 建議休息，可選擇繼續', () => {
    let s = answerQuickCheck(startSession({ difficulty: 0.5, cap: 1, redFlagPositive: false }), allNo);
    s = setPainBefore(s, 7);
    expect(s.step).toBe('rest');
    s = continueDespitePain(s);
    expect(s.step).toBe('play');
    expect(s.continuedDespitePain).toBe(true);
  });

  it('疼痛增加 2 分：標記並降級', () => {
    let s = answerQuickCheck(startSession({ difficulty: 0.5, cap: 1, redFlagPositive: false }), allNo);
    s = setPainAfter(finishGame(setPainBefore(s, 2), result), 4);
    expect(s.painIncreased).toBe(true);
    expect(s.difficultyAfter).toBe(0.3);
  });

  it('起始難度不超過上限；無效的疼痛分數被忽略', () => {
    let s = startSession({ difficulty: 0.8, cap: 0.5, redFlagPositive: false });
    expect(s.difficultyBefore).toBe(0.5);
    s = answerQuickCheck(s, allNo);
    expect(setPainBefore(s, 11).step).toBe('painBefore');
    expect(setPainBefore(s, 2.5).step).toBe('painBefore');
    expect(sessionRecord(s)).toBeNull();
  });
});

describe('提前停止', () => {
  it('提前結束時不因表現降級，只看疼痛', () => {
    let s = startSession({ difficulty: 0.5, cap: 1, redFlagPositive: false });
    s = answerQuickCheck(s, { newArmSymptoms: false, dizziness: false });
    s = setPainBefore(s, 2);
    s = finishGame(s, { ...result, performance: 0, stoppedEarly: true });
    expect(setPainAfter(s, 2).difficultyAfter).toBe(0.5);
    expect(setPainAfter(s, 4).difficultyAfter).toBeCloseTo(0.3, 6);
  });
});

