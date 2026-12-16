// AI 復健教練：LLM 負責理解與生成，Agent 負責流程與工具呼叫；數字與難度只來自工具與規則。
// 流程：讀資料快照 → 安全短路 → 規則推薦 → 設定頭帶提示 → LLM 函式呼叫迴圈 → 數字與內容護欄 → 寫回 coachNote。
import { ALGO_VERSION, SCHEMA_VERSION, type NewCoachNote, type PlanRecommendation } from '../data/types';
import { COACH_LABEL, COACH_TEXT } from '../i18n/zh-TW';
import { checkShortCircuit, findUngroundedNumbers, violatesContentPolicy } from './guardrails';
import { buildTemplateSummary } from './template';
import {
  TOOL_SPECS,
  analyzeTrend,
  defaultPlanner,
  executeTool,
  getLatestScreening,
  getRecentSessions,
  planOutput,
  type Snapshot,
} from './tools';
import type { CoachDeps, CoachLabelKey, CoachResult, LlmClient } from './types';

const MAX_TOOL_ROUNDS = 6;
const RECENT_N = 7;

export const SYSTEM_INSTRUCTION = [
  '你是頸部復健 App 裡的「AI 復健教練」，對象是在家做頸部復健練習的一般民眾。',
  '規則：',
  '一、先呼叫工具取得資料，只根據工具回傳的資料回答；回覆中的每個數字都必須原樣出自工具結果，不可以自己估算、換算或編造。',
  '二、不做診斷，不提供用藥、治療或手術建議；如果資料顯示疼痛加劇，或使用者提到手麻、頭暈，請建議休息並就醫或詢問治療師。',
  '三、下一次的訓練建議只能使用 recommendNextPlan 工具的結果，不可以自己更改遊戲或等級。',
  '四、只比較同一種量測來源的數據；工具已經處理好，不要自己混合比較。',
  '五、用台灣慣用的繁體中文、白話、鼓勵的語氣，寫三到五句，不要條列、不要標題。',
  '六、不要提到使用者的姓名、帳號或任何個人資料。',
].join('\n');

export async function runCoach(deps: CoachDeps): Promise<CoachResult> {
  const now = deps.now ?? new Date();
  const [sessions, screening, profile, notes] = await Promise.all([
    deps.repo.listSessions(deps.uid, RECENT_N),
    deps.repo.getLatestScreening(deps.uid),
    deps.repo.getProfile(deps.uid),
    deps.repo.listCoachNotes(deps.uid, 1),
  ]);
  const snap: Snapshot = {
    sessions,
    screening,
    lastNote: notes[0] ?? null,
    now,
    ctx: {
      sessions,
      screening,
      latestScreening: profile?.latestScreening ?? null,
      difficulty: profile?.difficulty ?? null,
    },
  };

  // 基本工具結果先算好：LLM 呼叫同名工具時回傳同一份，離線摘要也用它
  const recommendation: PlanRecommendation = (deps.planner ?? defaultPlanner)(snap.ctx);
  const base = {
    getRecentSessions: getRecentSessions(snap, RECENT_N),
    getLatestScreening: getLatestScreening(snap),
    'analyzeTrend:performance': analyzeTrend(sessions, 'performance'),
    'analyzeTrend:painChange': analyzeTrend(sessions, 'painChange'),
    recommendNextPlan: planOutput(recommendation),
  };
  const toolOutputs: Record<string, unknown> = { ...base };

  const finish = async (
    labelKey: CoachLabelKey,
    summary: string,
    rec: PlanRecommendation | null,
    rules: string[],
    usedLlm: boolean,
    model: string | null,
    error: string | null,
  ): Promise<CoachResult> => {
    let noteId: string | null = null;
    if (deps.save !== false) {
      const note: NewCoachNote = {
        createdAt: now.toISOString(),
        schemaVersion: SCHEMA_VERSION,
        algoVersion: ALGO_VERSION,
        label: COACH_LABEL[labelKey],
        summary,
        usedLlm,
        model,
        rulesApplied: rules,
        recommendation: rec,
      };
      try {
        noteId = await deps.repo.addCoachNote(deps.uid, note);
      } catch (e) {
        error = error ?? `儲存教練紀錄失敗：${(e as Error).message}`;
      }
    }
    return {
      label: COACH_LABEL[labelKey],
      labelKey,
      summary,
      recommendation: rec,
      rulesApplied: rules,
      usedLlm,
      model,
      toolOutputs,
      noteId,
      error,
    };
  };

  // 安全短路：不呼叫 LLM、不推薦訓練
  const sc = checkShortCircuit(sessions, screening);
  if (sc?.kind === 'red-flag') return finish('safety', COACH_TEXT.redFlag, null, ['red-flag'], false, null, null);
  if (sc?.kind === 'pain-up-2') {
    return finish('safety', COACH_TEXT.painUp(sc.painIncrease), null, ['pain-up-2'], false, null, null);
  }

  // 頭帶有連線時，為下一次訓練設定震動提示（Agent 執行，不交給 LLM）
  if (deps.setHeadbandCue) {
    try {
      const ok = await deps.setHeadbandCue({ game: recommendation.game, vibration: true });
      toolOutputs.setHeadbandCue = { ok };
    } catch {
      toolOutputs.setHeadbandCue = { ok: false };
    }
  }

  const template = () =>
    buildTemplateSummary({
      recent: base.getRecentSessions,
      screening: base.getLatestScreening,
      performance: base['analyzeTrend:performance'],
      pain: base['analyzeTrend:painChange'],
      plan: base.recommendNextPlan,
    });

  if (!deps.llm) {
    return finish('offline', template(), recommendation, recommendation.ruleIds, false, null, null);
  }

  try {
    const text = await converse(deps.llm, deps.question ?? COACH_TEXT.defaultQuestion, snap, recommendation, toolOutputs);
    const bad = text ? findUngroundedNumbers(text, toolOutputs) : [];
    if (text && bad.length === 0 && !violatesContentPolicy(text)) {
      return finish('ai', text.trim(), recommendation, recommendation.ruleIds, true, deps.llm.model, null);
    }
    const reason = !text
      ? 'AI 沒有產生文字'
      : bad.length
        ? `AI 摘要含有工具結果以外的數字（${bad.join('、')}），改用系統摘要`
        : 'AI 摘要出現診斷或用藥字眼，改用系統摘要';
    return finish('system', template(), recommendation, recommendation.ruleIds, true, deps.llm.model, reason);
  } catch (e) {
    // 網路、配額、App Check 失敗時退回離線摘要
    return finish(
      'offline',
      template(),
      recommendation,
      recommendation.ruleIds,
      false,
      null,
      `AI 服務暫時無法使用：${(e as Error).message}`,
    );
  }
}

/** 函式呼叫迴圈；數字不合格時要求重寫一次 */
async function converse(
  llm: LlmClient,
  question: string,
  snap: Snapshot,
  recommendation: PlanRecommendation,
  toolOutputs: Record<string, unknown>,
): Promise<string | null> {
  const chat = llm.startChat({ system: SYSTEM_INSTRUCTION, tools: TOOL_SPECS });
  let turn = await chat.send(question);
  let retried = false;
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (turn.calls.length > 0) {
      const responses = turn.calls.map((c) => {
        const response = executeTool(c.name, c.args, snap, recommendation);
        toolOutputs[`${c.name}#${round}:${JSON.stringify(c.args)}`] = response;
        return { name: c.name, response };
      });
      turn = await chat.send(responses);
      continue;
    }
    const text = turn.text;
    if (!text) return null;
    const bad = findUngroundedNumbers(text, toolOutputs);
    if (bad.length === 0 || retried) return text;
    retried = true;
    turn = await chat.send(
      `你的回覆中有工具結果裡沒有的數字：${bad.join('、')}。請只使用工具結果中的數字，重寫三到五句。`,
    );
  }
  return turn.calls.length === 0 ? turn.text : null;
}
