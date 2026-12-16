// AI 復健教練的型別。LLM 只透過 LlmClient 介面使用，測試時可以換成假的。
import type { Repo } from '../data/repo';
import type {
  GameId,
  LatestScreeningSummary,
  PlanRecommendation,
  ScreeningRecord,
  SessionRecord,
} from '../data/types';

/** 給 LLM 的工具參數（簡化版 JSON Schema） */
export interface ToolParam {
  type: 'string' | 'integer';
  description: string;
  enum?: string[];
}

export interface ToolSpec {
  name: string;
  description: string;
  params?: Record<string, ToolParam>;
  optional?: string[];
}

export interface LlmCall {
  name: string;
  args: Record<string, unknown>;
}

export interface LlmTurn {
  /** 沒有工具呼叫時的最終文字 */
  text: string | null;
  calls: LlmCall[];
}

export interface LlmChat {
  send(message: string | { name: string; response: object }[]): Promise<LlmTurn>;
}

export interface LlmClient {
  readonly model: string;
  startChat(opts: { system: string; tools: ToolSpec[] }): LlmChat;
}

/** 推薦下一次訓練時，規則引擎拿到的資料 */
export interface PlannerContext {
  /** 新到舊 */
  sessions: SessionRecord[];
  screening: ScreeningRecord | null;
  latestScreening: LatestScreeningSummary | null;
  difficulty: Record<GameId, number> | null;
}

/** 由訓練模組注入的難度規則；AI 只能從它的輸出中轉述，不能自己訂數值 */
export type Planner = (ctx: PlannerContext) => PlanRecommendation;

export interface HeadbandCue {
  /** 下次訓練要用的遊戲，頭帶據此準備震動提示 */
  game: GameId;
  vibration: boolean;
}

export interface CoachDeps {
  repo: Pick<Repo, 'listSessions' | 'getLatestScreening' | 'getProfile' | 'listCoachNotes' | 'addCoachNote'>;
  uid: string;
  /** null → 不呼叫 LLM，產生離線摘要（伺服器沒有金鑰、使用者關閉 AI） */
  llm: LlmClient | null;
  planner?: Planner;
  /** 頭帶有連線時設定震動提示；回傳是否成功 */
  setHeadbandCue?: (cue: HeadbandCue) => Promise<boolean>;
  question?: string;
  now?: Date;
  /** 預設 true：把結果寫成 coachNote */
  save?: boolean;
}

export type CoachLabelKey = 'ai' | 'offline' | 'system' | 'safety';

export interface CoachResult {
  label: string;
  labelKey: CoachLabelKey;
  summary: string;
  recommendation: PlanRecommendation | null;
  rulesApplied: string[];
  usedLlm: boolean;
  model: string | null;
  /** 所有工具輸出（去識別化），摘要中的數字都必須出自這裡 */
  toolOutputs: Record<string, unknown>;
  noteId: string | null;
  /** LLM 失敗或被護欄擋下的原因 */
  error: string | null;
}
