// 資料存取介面：正式使用時是本機伺服器（ApiRepo → SQLite），單元測試用 LocalRepo 當替身；畫面只認得 Repo。
import {
  summarizeScreening,
  type CoachNote,
  type DeviceRecord,
  type LatestScreeningSummary,
  type NewCoachNote,
  type NewScreening,
  type NewSession,
  type ProfilePatch,
  type ScreeningRecord,
  type SessionRecord,
  type SavedSession,
  type TrainingDays,
  type SessionUserUpdate,
  type UserProfile,
  type UserSummary,
} from './types';

export interface Repo {
  // 使用者（開發階段沒有登入，在網頁上選擇使用者）
  listUsers(): Promise<UserSummary[]>;
  createUser(displayName: string): Promise<{ uid: string; profile: UserProfile }>;
  /** 刪除使用者與他的所有紀錄 */
  deleteUser(uid: string): Promise<void>;
  getProfile(uid: string): Promise<UserProfile | null>;
  updateProfile(uid: string, patch: ProfilePatch): Promise<void>;

  // 篩檢（新增時同一個交易更新使用者的 latestScreening）
  addScreening(uid: string, rec: NewScreening): Promise<string>;
  /** 新到舊 */
  listScreenings(uid: string, limit?: number): Promise<ScreeningRecord[]>;
  getLatestScreening(uid: string): Promise<ScreeningRecord | null>;
  deleteScreening(uid: string, id: string): Promise<void>;

  // 訓練（紀錄與使用者的進度、難度在同一個交易寫入）
  addSession(uid: string, rec: NewSession, update: SessionUserUpdate): Promise<SavedSession>;
  trainingDays(uid: string): Promise<TrainingDays>;
  /** 新到舊 */
  listSessions(uid: string, limit?: number): Promise<SessionRecord[]>;
  deleteSession(uid: string, id: string): Promise<void>;

  // 頭帶
  saveDevice(uid: string, device: DeviceRecord): Promise<void>;
  getDevice(uid: string, deviceId: string): Promise<DeviceRecord | null>;

  // AI 教練
  addCoachNote(uid: string, note: NewCoachNote): Promise<string>;
  listCoachNotes(uid: string, limit?: number): Promise<CoachNote[]>;
}

export const DEFAULT_LIST_LIMIT = 30;

/** 快速姿勢檢查沒有量 ROM 時，保留上一次的 ROM 給遊戲用 */
export function mergeLatestScreening(
  prev: LatestScreeningSummary | null,
  rec: ScreeningRecord,
): LatestScreeningSummary {
  const next = summarizeScreening(rec);
  if (Object.keys(next.romProfile).length === 0 && prev) {
    return { ...next, romProfile: prev.romProfile };
  }
  return next;
}
