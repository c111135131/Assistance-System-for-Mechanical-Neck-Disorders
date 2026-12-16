// 測試用的 Repo 替身：資料存在 Storage（瀏覽器 localStorage 或記憶體），行為與本機伺服器相同。
// 正式使用時網頁走 ApiRepo → 本機伺服器（SQLite）。
import { DEFAULT_LIST_LIMIT, mergeLatestScreening, type Repo } from './repo';
import {
  defaultProfile,
  type CoachNote,
  type CurrentUser,
  type DeviceRecord,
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
import { taipeiDate } from '../training/gamification';

export const LOCAL_USER: CurrentUser = { uid: 'local-user', displayName: '本機使用者' };

const PREFIX = 'neckrehab.v1';
/** 本機只保留最近這麼多筆，避免 localStorage 超過 5 MB */
const MAX_ITEMS = 500;

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface LocalData {
  profile: UserProfile | null;
  screenings: ScreeningRecord[];
  sessions: SessionRecord[];
  devices: DeviceRecord[];
  coachNotes: CoachNote[];
}

const EMPTY: LocalData = { profile: null, screenings: [], sessions: [], devices: [], coachNotes: [] };

export class LocalRepo implements Repo {
  private storage: KV;

  constructor(storage: KV = globalThis.localStorage) {
    this.storage = storage;
  }

  private userIds(): string[] {
    try {
      return JSON.parse(this.storage.getItem(`${PREFIX}.users`) ?? '[]') as string[];
    } catch {
      return [];
    }
  }

  private setUserIds(ids: string[]): void {
    this.storage.setItem(`${PREFIX}.users`, JSON.stringify(ids));
  }

  async listUsers(): Promise<UserSummary[]> {
    return this.userIds()
      .map((id) => ({ id, p: this.load(id).profile }))
      .filter((x): x is { id: string; p: UserProfile } => x.p !== null)
      .map(({ id, p }) => ({ id, displayName: p.displayName, createdAt: p.createdAt }));
  }

  async createUser(displayName: string): Promise<{ uid: string; profile: UserProfile }> {
    const uid = newId();
    const profile = await this.ensureProfile({ uid, displayName });
    return { uid, profile };
  }

  async deleteUser(uid: string): Promise<void> {
    this.storage.removeItem(this.key(uid));
    this.setUserIds(this.userIds().filter((id) => id !== uid));
  }

  private key(uid: string): string {
    return `${PREFIX}.${uid}`;
  }

  private load(uid: string): LocalData {
    try {
      const raw = this.storage.getItem(this.key(uid));
      if (!raw) return structuredClone(EMPTY);
      return { ...structuredClone(EMPTY), ...(JSON.parse(raw) as Partial<LocalData>) };
    } catch {
      return structuredClone(EMPTY);
    }
  }

  private save(uid: string, data: LocalData): void {
    try {
      this.storage.setItem(this.key(uid), JSON.stringify(data));
    } catch (e) {
      throw new Error(`本機儲存空間已滿或無法寫入：${(e as Error).message}`);
    }
  }

  private update(uid: string, fn: (d: LocalData) => void): void {
    const d = this.load(uid);
    fn(d);
    this.save(uid, d);
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    return this.load(uid).profile;
  }

  /** 測試方便用：沒有資料時建立預設資料 */
  async ensureProfile(user: CurrentUser): Promise<UserProfile> {
    const d = this.load(user.uid);
    if (d.profile) return d.profile;
    d.profile = defaultProfile(user);
    this.save(user.uid, d);
    if (!this.userIds().includes(user.uid)) this.setUserIds([...this.userIds(), user.uid]);
    return d.profile;
  }

  async updateProfile(uid: string, patch: ProfilePatch): Promise<void> {
    this.update(uid, (d) => {
      const base = d.profile ?? defaultProfile(LOCAL_USER);
      const { settings, difficulty, skins, ...rest } = patch;
      d.profile = { ...base, ...rest, settings: { ...base.settings, ...settings }, difficulty: { ...base.difficulty, ...difficulty },
        ...(skins && { skins: { ...base.skins, ...skins } }) };
    });
  }

  async addScreening(uid: string, rec: NewScreening): Promise<string> {
    const id = newId();
    this.update(uid, (d) => {
      const full: ScreeningRecord = { ...rec, id };
      d.screenings = [full, ...d.screenings].slice(0, MAX_ITEMS);
      const base = d.profile ?? defaultProfile(LOCAL_USER);
      d.profile = { ...base, latestScreening: mergeLatestScreening(base.latestScreening, full) };
    });
    return id;
  }

  async listScreenings(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<ScreeningRecord[]> {
    return sortDesc(this.load(uid).screenings).slice(0, limit);
  }

  async getLatestScreening(uid: string): Promise<ScreeningRecord | null> {
    return sortDesc(this.load(uid).screenings)[0] ?? null;
  }

  async deleteScreening(uid: string, id: string): Promise<void> {
    this.update(uid, (d) => {
      d.screenings = d.screenings.filter((s) => s.id !== id);
    });
  }

  async addSession(uid: string, rec: NewSession, update: SessionUserUpdate): Promise<SavedSession> {
    const id = newId();
    let daysBefore = 0;
    let daysAfter = 0;
    this.update(uid, (d) => {
      daysBefore = countTrainingDays(d.sessions)[rec.game] ?? 0;
      d.sessions = [{ ...rec, id }, ...d.sessions].slice(0, MAX_ITEMS);
      daysAfter = countTrainingDays(d.sessions)[rec.game] ?? 0;
      const base = d.profile ?? defaultProfile(LOCAL_USER);
      d.profile = { ...base, progress: update.progress, difficulty: { ...base.difficulty, ...update.difficulty } };
    });
    return { id, daysBefore, daysAfter };
  }

  async trainingDays(uid: string): Promise<TrainingDays> {
    return countTrainingDays(this.load(uid).sessions);
  }

  async listSessions(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<SessionRecord[]> {
    return sortDesc(this.load(uid).sessions).slice(0, limit);
  }

  async deleteSession(uid: string, id: string): Promise<void> {
    this.update(uid, (d) => {
      d.sessions = d.sessions.filter((s) => s.id !== id);
    });
  }

  async saveDevice(uid: string, device: DeviceRecord): Promise<void> {
    this.update(uid, (d) => {
      d.devices = [device, ...d.devices.filter((x) => x.id !== device.id)];
    });
  }

  async getDevice(uid: string, deviceId: string): Promise<DeviceRecord | null> {
    return this.load(uid).devices.find((x) => x.id === deviceId) ?? null;
  }


  async addCoachNote(uid: string, note: NewCoachNote): Promise<string> {
    const id = newId();
    this.update(uid, (d) => {
      d.coachNotes = [{ ...note, id }, ...d.coachNotes].slice(0, MAX_ITEMS);
    });
    return id;
  }

  async listCoachNotes(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<CoachNote[]> {
    return sortDesc(this.load(uid).coachNotes).slice(0, limit);
  }

}

function sortDesc<T extends { createdAt: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

function countTrainingDays(sessions: readonly SessionRecord[]): TrainingDays {
  const days = new Map<SessionRecord['game'], Set<string>>();
  for (const session of sessions) {
    if (session.stoppedEarly !== false || session.durationSec <= 0) continue;
    let dates = days.get(session.game);
    if (!dates) days.set(session.game, (dates = new Set()));
    dates.add(taipeiDate(new Date(session.createdAt)));
  }
  return Object.fromEntries([...days].map(([game, dates]) => [game, dates.size]));
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
