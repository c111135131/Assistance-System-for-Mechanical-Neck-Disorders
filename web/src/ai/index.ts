// AI 教練入口。畫面這樣用：
//   const llm = aiEnabledInSettings ? createCoachLlm() : null;
//   const result = await runCoach({ repo: getRepo(), uid, llm, planner, setHeadbandCue });
import { getAppState } from '../data';
import { createServerLlm } from './serverLlm';
import type { LlmClient } from './types';

/** 本機伺服器有設定 Gemini 金鑰時才建立連線；沒有就回傳 null（改用離線摘要） */
export function createCoachLlm(): LlmClient | null {
  const { ai } = getAppState();
  return ai.enabled && ai.model ? createServerLlm(ai.model) : null;
}

export { runCoach, SYSTEM_INSTRUCTION } from './agent';
export { defaultPlanner, analyzeTrend, levelOf } from './tools';
export { numbersAreGrounded, findUngroundedNumbers } from './guardrails';
export type * from './types';
