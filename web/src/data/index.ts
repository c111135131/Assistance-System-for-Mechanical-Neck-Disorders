// 資料層入口：App 啟動時 initData() 檢查本機伺服器，之後用 getRepo() 存取資料、useCurrentUser() 取得目前使用者。
// 開發階段沒有登入：使用者在網頁上選擇（或新增）自己，選擇記在這台電腦的瀏覽器。
import { useSyncExternalStore } from 'react';
import { ApiRepo, api } from './apiRepo';
import type { Repo } from './repo';
import type { CurrentUser } from './types';

export type ServerStatus = 'checking' | 'ready' | 'offline';

export interface AppState {
  server: ServerStatus;
  /** 伺服器有沒有設定 Gemini 金鑰 */
  ai: { enabled: boolean; model: string | null };
  user: CurrentUser | null;
  error: string;
}

export const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
const USER_KEY = demoMode ? 'neckrehab.previewUser' : 'neckrehab.currentUser';
let repo: Repo = new ApiRepo();
let state: AppState = { server: 'checking', ai: { enabled: false, model: null }, user: null, error: '' };
const listeners = new Set<() => void>();

function setState(next: Partial<AppState>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

function readStoredUser(): CurrentUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as CurrentUser) : null;
  } catch {
    return null;
  }
}

/** 檢查伺服器並恢復上次選的使用者；可重複呼叫（「重新連線」按鈕） */
export async function initData(): Promise<void> {
  setState({ server: 'checking', error: '' });
  try {
    if (demoMode) {
      const demo = await (await import('../mock/demo')).createDemo();
      repo = demo.repo;
      setState({ server: 'ready', user: demo.user });
      return;
    }
    const health = await api<{ ok: boolean; ai: { enabled: boolean; model: string | null } }>('GET', '/health');
    const stored = readStoredUser();
    const user = stored && (await repo.getProfile(stored.uid)) ? stored : null;
    if (!user) clearUser();
    setState({ server: 'ready', ai: health.ai, user });
  } catch (e) {
    setState({ server: 'offline', error: (e as Error).message });
  }
}

export function selectUser(user: CurrentUser): void {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // 只在這次有效
  }
  setState({ user });
}

export function clearUser(): void {
  try {
    localStorage.removeItem(USER_KEY);
  } catch {
    // 略過
  }
  setState({ user: null });
}

export function getRepo(): Repo {
  return repo;
}

/** 測試用：換成替身 */
export function setRepoForTesting(r: Repo): void {
  repo = r;
}

export function getAppState(): AppState {
  return state;
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 伺服器狀態與目前使用者；改變時重新繪製 */
export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getAppState, getAppState);
}

export function useCurrentUser(): CurrentUser | null {
  return useAppState().user;
}
