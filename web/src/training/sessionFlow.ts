// 一次訓練的流程（純狀態，不碰畫面）：
// 快速安全檢查（2 題）→ 訓練前疼痛 → [疼痛 ≥ 7 建議休息] → 遊戲 → 訓練後疼痛 → 算下一次難度。
import { QUICK_CHECK_QUESTIONS } from '../screening/redFlags';
import type { SessionResult } from '../games/types';
import { PAIN_DROP_THRESHOLD, nextDifficulty, shouldRest, TARGET_PERFORMANCE } from './difficulty';

export type SessionStep = 'blocked' | 'quickCheck' | 'painBefore' | 'rest' | 'play' | 'painAfter' | 'done';

export interface SessionFlowState {
  step: SessionStep;
  /** 被擋下的原因（紅旗陽性或快速檢查回答「是」） */
  blockedReasons: string[];
  quickCheck: Record<string, boolean>;
  painBefore: number | null;
  painAfter: number | null;
  result: SessionResult | null;
  difficultyBefore: number;
  difficultyAfter: number | null;
  cap: number;
  /** 訓練後疼痛增加 ≥ 2 分 */
  painIncreased: boolean;
  /** 疼痛 ≥ 7 仍選擇繼續 */
  continuedDespitePain: boolean;
}

export interface StartInput {
  difficulty: number;
  cap: number;
  /** 最近一次篩檢紅旗陽性且尚未解除 */
  redFlagPositive: boolean;
  redFlagReasons?: string[];
}

export function startSession({ difficulty, cap, redFlagPositive, redFlagReasons = [] }: StartInput): SessionFlowState {
  return {
    step: redFlagPositive ? 'blocked' : 'quickCheck',
    blockedReasons: redFlagPositive ? (redFlagReasons.length ? redFlagReasons : ['篩檢發現需要先就醫的警訊']) : [],
    quickCheck: {},
    painBefore: null,
    painAfter: null,
    result: null,
    difficultyBefore: Math.min(difficulty, cap),
    difficultyAfter: null,
    cap,
    painIncreased: false,
    continuedDespitePain: false,
  };
}

export function answerQuickCheck(s: SessionFlowState, answers: Record<string, boolean>): SessionFlowState {
  if (s.step !== 'quickCheck') return s;
  if (!QUICK_CHECK_QUESTIONS.every((q) => typeof answers[q.id] === 'boolean')) return { ...s, quickCheck: answers };
  const yes = QUICK_CHECK_QUESTIONS.filter((q) => answers[q.id]).map((q) => q.text);
  if (yes.length) return { ...s, quickCheck: answers, step: 'blocked', blockedReasons: yes };
  return { ...s, quickCheck: answers, step: 'painBefore' };
}

export function setPainBefore(s: SessionFlowState, nprs: number): SessionFlowState {
  if (s.step !== 'painBefore' || !validPain(nprs)) return s;
  return { ...s, painBefore: nprs, step: shouldRest(nprs) ? 'rest' : 'play' };
}

/** 疼痛 ≥ 7 時使用者仍選擇繼續（建議休息，但不強制） */
export function continueDespitePain(s: SessionFlowState): SessionFlowState {
  if (s.step !== 'rest') return s;
  return { ...s, step: 'play', continuedDespitePain: true };
}

export function finishGame(s: SessionFlowState, result: SessionResult): SessionFlowState {
  if (s.step !== 'play') return s;
  return { ...s, result, step: 'painAfter' };
}

export function setPainAfter(s: SessionFlowState, nprs: number): SessionFlowState {
  if (s.step !== 'painAfter' || !validPain(nprs) || s.result === null || s.painBefore === null) return s;
  // 按「停止」提前結束時表現不具代表性：只套疼痛規則，不因表現升降（把表現視為剛好達標）
  const performance = s.result.stoppedEarly ? TARGET_PERFORMANCE : s.result.performance;
  const difficultyAfter = nextDifficulty(s.difficultyBefore, performance, s.painBefore, nprs, s.cap);
  return {
    ...s,
    painAfter: nprs,
    difficultyAfter,
    painIncreased: nprs - s.painBefore >= PAIN_DROP_THRESHOLD,
    step: 'done',
  };
}

/** 存檔用的摘要；流程未完成時回傳 null */
export function sessionRecord(s: SessionFlowState) {
  if (s.step !== 'done' || !s.result || s.painBefore === null || s.painAfter === null || s.difficultyAfter === null) return null;
  return {
    game: s.result.game,
    durationSec: s.result.durationSec,
    difficultyBefore: s.difficultyBefore,
    difficultyAfter: s.difficultyAfter,
    performance: s.result.performance,
    score: s.result.score,
    metrics: s.result.metrics,
    painBefore: s.painBefore,
    painAfter: s.painAfter,
    stoppedEarly: s.result.stoppedEarly,
    painIncreased: s.painIncreased,
  };
}

function validPain(v: number): boolean {
  return Number.isInteger(v) && v >= 0 && v <= 10;
}
