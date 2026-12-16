// 網頁與本機伺服器（SQLite）共用的資料結構。schemaVersion 1。
// 時間一律存 UTC ISO 字串（toISOString()），字串排序就是時間排序；畫面顯示時再轉台北時間。
import type { SourceKind } from '../core/pose/types';
import type { NdiBand } from '../screening/ndi';
import type { RomDirection } from '../screening/normative';

export const SCHEMA_VERSION = 1 as const;
/** 角度計算、流程判定、計分規則的版本；只在 screening/report.ts 定義一次，這裡轉出 */
export { ALGO_VERSION } from '../screening/report';

export type GameId = 'romCatch' | 'relocation' | 'butterfly' | 'chinTuck';
export const GAME_IDS: GameId[] = ['romCatch', 'relocation', 'butterfly', 'chinTuck'];
export type SkinTier = 0 | 1 | 3 | 7;
export type TrainingDays = Partial<Record<GameId, number>>;
export interface SavedSession { id: string; daysBefore: number; daysAfter: number }

export type ImuKind = 'BNO085' | 'MPU6050' | 'camera' | 'none';
/** 與 PoseHub 的 MountState 相同 */
export type MountKind = 'calibrated' | 'stored' | 'preset' | 'not-needed';

/** 每筆篩檢與訓練紀錄都帶的來源資訊，日後才能追溯數值來自哪個感測器、哪版演算法、哪種校正 */
export interface Provenance {
  schemaVersion: typeof SCHEMA_VERSION;
  algoVersion: string;
  source: SourceKind;
  imu: ImuKind;
  mount: MountKind;
}

export type Level = 'green' | 'yellow' | 'red' | 'na';

// ---------- 使用者 ----------

export interface UserSettings {
  cvaCutoffDeg?: number;
  jpeCutoffDeg?: number;
  cameraDeviceId?: string | null;
  /** 關閉後不呼叫 Gemini，只顯示離線摘要 */
  aiCoachEnabled: boolean;
  voice: boolean;
}

export interface Progress {
  xp: number;
  level: number;
  /** 連續練習天數（以台北日期計） */
  streak: number;
  /** YYYY-MM-DD（台北） */
  lastActiveDate: string | null;
  badges: string[];
}

/** 反正規化在 users/{uid}：遊戲與 AI 教練不必另外讀篩檢集合 */
export interface LatestScreeningSummary {
  id: string;
  createdAt: string;
  source: SourceKind;
  redFlagPositive: boolean;
  /** 各方向本人 ROM 平均值（度），遊戲游標增益用 */
  romProfile: Partial<Record<RomDirection, number>>;
  levels: ScreeningLevels;
  emphasis: Partial<Record<GameId, number>>;
}

export interface UserProfile {
  displayName: string;
  createdAt: string;
  consentAt: string | null;
  birthYear: number | null;
  sex: 'female' | 'male' | 'other' | null;
  settings: UserSettings;
  progress: Progress;
  /** 每個遊戲目前的難度 0–1 */
  difficulty: Record<GameId, number>;
  skins?: Partial<Record<GameId, SkinTier>>;
  latestScreening: LatestScreeningSummary | null;
}

/** 使用者可以自己改的欄位 */
export type ProfilePatch = Partial<
  Pick<UserProfile, 'displayName' | 'consentAt' | 'birthYear' | 'sex' | 'progress' | 'difficulty' | 'skins'>
> & { settings?: Partial<UserSettings> };

// ---------- 篩檢 ----------

export interface ScreeningLevels {
  ndi: Level;
  rom: Level;
  jpe: Level;
  cva: Level;
}

export interface RomTrialSummary {
  value: number;
  valid: boolean;
  flags: string[];
}

export interface RomDirectionSummary {
  /** 有效的正式量測值（度） */
  values: number[];
  mean: number | null;
  max: number | null;
  /** 相對常模百分比 */
  pctNorm: number | null;
  /** 三次差距 > 10° */
  inconsistent: boolean;
  skipped: boolean;
  trials: RomTrialSummary[];
}

export interface AsymmetrySummary {
  diffDeg: number;
  pct: number;
  flagged: boolean;
}

export interface JpeSideSummary {
  /** 平均絕對誤差（度） */
  meanAE: number | null;
  /** 恆定誤差：正值 = 沒轉回正中（不足），負值 = 超過 */
  ce: number | null;
  /** 變異誤差（標準差） */
  ve: number | null;
  flagged: boolean;
  trials: { ae: number; h: number; v: number; valid: boolean }[];
}

export interface CvaSummary {
  /** 全自動的耳–肩角（度） */
  earShoulderDeg: number | null;
  /** 手動微調後的 CVA（度），篩檢以這個為準 */
  adjustedDeg: number | null;
  captures: number;
  side: 'left' | 'right' | null;
}

export interface ScreeningRecord extends Provenance {
  id: string;
  createdAt: string;
  /** full = 完整篩檢；postureOnly = 快速姿勢檢查（只量 CVA） */
  kind: 'full' | 'postureOnly';
  redFlags: { answers: Record<string, boolean>; positive: boolean } | null;
  nprs: number | null;
  ndi: { answers: (number | null)[]; valid: boolean; raw: number | null; pct: number | null; band: NdiBand | null } | null;
  rom: Partial<Record<RomDirection, RomDirectionSummary>> | null;
  romAsymmetry: { lateral?: AsymmetrySummary; rotation?: AsymmetrySummary } | null;
  jpe: { left?: JpeSideSummary; right?: JpeSideSummary } | null;
  cva: CvaSummary | null;
  summary: { levels: ScreeningLevels; emphasis: Partial<Record<GameId, number>>; notes: string[] };
}

export type NewScreening = Omit<ScreeningRecord, 'id'>;

// ---------- 訓練 ----------

export interface SessionRecord extends Provenance {
  id: string;
  createdAt: string;
  game: GameId;
  durationSec: number;
  difficultyBefore: number;
  difficultyAfter: number;
  /** 表現 0–1 */
  performance: number;
  score: number;
  xp: number;
  painBefore: number;
  painAfter: number;
  stoppedEarly: boolean;
  metrics: Record<string, number | string | boolean>;
}

export type NewSession = Omit<SessionRecord, 'id'>;

/** 每次訓練結束時與 session 同一批寫入 users/{uid} 的更新 */
export interface SessionUserUpdate {
  progress: Progress;
  difficulty: Partial<Record<GameId, number>>;
}

// ---------- 裝置、AI 教練 ----------

export interface DeviceRecord {
  id: string;
  name: string;
  fw: string | null;
  imu: ImuKind;
  lastSeen: string;
  battery: number | null;
  /** 裝戴校正 q_SH [w,x,y,z] */
  mount: [number, number, number, number] | null;
}

export interface PlanRecommendation {
  game: GameId;
  /** 建議難度 0–1 */
  difficulty: number;
  /** 顯示用等級 Lv1–10 */
  level: number;
  /** 套用的規則代碼，例如 pain-up-2、perf-high */
  ruleIds: string[];
  reason: string;
}

export interface CoachNote {
  id: string;
  createdAt: string;
  schemaVersion: typeof SCHEMA_VERSION;
  algoVersion: string;
  /** AI 摘要／離線摘要／安全提醒 */
  label: string;
  summary: string;
  usedLlm: boolean;
  model: string | null;
  rulesApplied: string[];
  recommendation: PlanRecommendation | null;
}

export type NewCoachNote = Omit<CoachNote, 'id'>;

// ---------- 使用者 ----------

/** 目前在網頁上選擇的使用者（開發階段沒有登入，只選擇使用者） */
export interface CurrentUser {
  uid: string;
  displayName: string;
}

export interface UserSummary {
  id: string;
  displayName: string;
  createdAt: string;
}

// ---------- 預設值 ----------

export function defaultProfile(user: { displayName: string | null }, now = new Date()): UserProfile {
  return {
    displayName: user.displayName ?? '使用者',
    createdAt: now.toISOString(),
    consentAt: null,
    birthYear: null,
    sex: null,
    settings: { aiCoachEnabled: true, voice: true },
    progress: { xp: 0, level: 1, streak: 0, lastActiveDate: null, badges: [] },
    difficulty: { romCatch: 0.3, relocation: 0.3, butterfly: 0.3, chinTuck: 0.3 },
    latestScreening: null,
  };
}

export function summarizeScreening(rec: ScreeningRecord): LatestScreeningSummary {
  const romProfile: Partial<Record<RomDirection, number>> = {};
  for (const [dir, s] of Object.entries(rec.rom ?? {}) as [RomDirection, RomDirectionSummary][]) {
    if (s.mean !== null) romProfile[dir] = s.mean;
  }
  return {
    id: rec.id,
    createdAt: rec.createdAt,
    source: rec.source,
    redFlagPositive: rec.redFlags?.positive ?? false,
    romProfile,
    levels: rec.summary.levels,
    emphasis: rec.summary.emphasis,
  };
}
