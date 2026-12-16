// 呼叫本機伺服器（server/，SQLite）的 Repo。網頁與 API 同一個來源（開發時 Vite 會把 /api 轉給伺服器）。
import { DEFAULT_LIST_LIMIT, mergeLatestScreening, type Repo } from './repo';
import {
  defaultProfile,
  type CoachNote,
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

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, '連不到本機伺服器：請確認 server 資料夾已執行 npm start');
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, j?.error ?? `伺服器錯誤 ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const u = (uid: string) => `/users/${encodeURIComponent(uid)}`;

export class ApiRepo implements Repo {
  listUsers(): Promise<UserSummary[]> {
    return api('GET', '/users');
  }

  async createUser(displayName: string): Promise<{ uid: string; profile: UserProfile }> {
    const profile = defaultProfile({ displayName: displayName.trim() });
    const r = await api<{ id: string; profile: UserProfile }>('POST', '/users', { profile });
    return { uid: r.id, profile: r.profile };
  }

  deleteUser(uid: string): Promise<void> {
    return api('DELETE', u(uid));
  }

  async getProfile(uid: string): Promise<UserProfile | null> {
    try {
      return await api<UserProfile>('GET', u(uid));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }

  async updateProfile(uid: string, patch: ProfilePatch): Promise<void> {
    await api('PATCH', u(uid), patch);
  }

  async addScreening(uid: string, rec: NewScreening): Promise<string> {
    // latestScreening 在這裡算（快速姿勢檢查要保留上次的 ROM），伺服器在同一個交易寫入並填上 id
    const prev = (await this.getProfile(uid))?.latestScreening ?? null;
    const { id: _pending, ...latestScreening } = mergeLatestScreening(prev, { ...rec, id: 'pending' });
    const r = await api<{ id: string }>('POST', `${u(uid)}/screenings`, { screening: rec, latestScreening });
    return r.id;
  }

  listScreenings(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<ScreeningRecord[]> {
    return api('GET', `${u(uid)}/screenings?limit=${limit}`);
  }

  getLatestScreening(uid: string): Promise<ScreeningRecord | null> {
    return api('GET', `${u(uid)}/screenings/latest`);
  }

  deleteScreening(uid: string, id: string): Promise<void> {
    return api('DELETE', `${u(uid)}/screenings/${encodeURIComponent(id)}`);
  }

  addSession(uid: string, rec: NewSession, update: SessionUserUpdate): Promise<SavedSession> {
    return api('POST', `${u(uid)}/sessions`, { session: rec, update });
  }

  trainingDays(uid: string): Promise<TrainingDays> {
    return api('GET', `${u(uid)}/training-days`);
  }

  listSessions(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<SessionRecord[]> {
    return api('GET', `${u(uid)}/sessions?limit=${limit}`);
  }

  deleteSession(uid: string, id: string): Promise<void> {
    return api('DELETE', `${u(uid)}/sessions/${encodeURIComponent(id)}`);
  }

  saveDevice(uid: string, device: DeviceRecord): Promise<void> {
    return api('PUT', `${u(uid)}/devices/${encodeURIComponent(device.id)}`, device);
  }

  getDevice(uid: string, deviceId: string): Promise<DeviceRecord | null> {
    return api('GET', `${u(uid)}/devices/${encodeURIComponent(deviceId)}`);
  }

  async addCoachNote(uid: string, note: NewCoachNote): Promise<string> {
    const r = await api<{ id: string }>('POST', `${u(uid)}/coach-notes`, note);
    return r.id;
  }

  listCoachNotes(uid: string, limit = DEFAULT_LIST_LIMIT): Promise<CoachNote[]> {
    return api('GET', `${u(uid)}/coach-notes?limit=${limit}`);
  }
}
