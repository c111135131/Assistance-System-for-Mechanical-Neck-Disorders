import { describe, expect, it } from 'vitest';
import { csvCell, screeningsToCsv, sessionsToCsv, taipeiDateTime, toCsv } from './csv';
import { LOCAL_USER, LocalRepo } from './localRepo';
import { sampleScreening, sampleSession } from './testFixtures';

/** 記憶體版 localStorage */
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    size: () => m.size,
  };
}

describe('LocalRepo（測試用替身，行為同本機伺服器）', () => {
  it('建立預設資料、更新設定', async () => {
    const repo = new LocalRepo(memoryStorage());
    const p = await repo.ensureProfile(LOCAL_USER);
    expect(p.settings.aiCoachEnabled).toBe(true);
    await repo.updateProfile(LOCAL_USER.uid, { settings: { voice: false }, consentAt: '2026-10-16T00:00:00.000Z' });
    const q = await repo.getProfile(LOCAL_USER.uid);
    expect(q?.settings).toMatchObject({ voice: false, aiCoachEnabled: true });
    expect(q?.consentAt).toBe('2026-10-16T00:00:00.000Z');
  });

  it('訓練紀錄與進度、難度一起寫入，列出時新到舊', async () => {
    const storage = memoryStorage();
    const repo = new LocalRepo(storage);
    await repo.ensureProfile(LOCAL_USER);
    const progress = { xp: 96, level: 2, streak: 1, lastActiveDate: '2026-10-16', badges: ['first'] };
    await repo.addSession(LOCAL_USER.uid, sampleSession({ createdAt: '2026-10-14T00:00:00.000Z' }), {
      progress,
      difficulty: { romCatch: 0.45 },
    });
    await repo.addSession(LOCAL_USER.uid, sampleSession({ createdAt: '2026-10-16T00:00:00.000Z', game: 'chinTuck' }), {
      progress,
      difficulty: { chinTuck: 0.5 },
    });
    // 換一個 LocalRepo 實例讀同一份儲存，確認真的有存下來
    const again = new LocalRepo(storage);
    const list = await again.listSessions(LOCAL_USER.uid);
    expect(list.map((s) => s.game)).toEqual(['chinTuck', 'romCatch']);
    expect(list[0].id).toBeTruthy();
    const p = await again.getProfile(LOCAL_USER.uid);
    expect(p?.difficulty).toMatchObject({ romCatch: 0.45, chinTuck: 0.5, relocation: 0.3 });
    expect(p?.progress.badges).toEqual(['first']);
    expect(await again.listSessions(LOCAL_USER.uid, 1)).toHaveLength(1);
    await again.deleteSession(LOCAL_USER.uid, list[0].id);
    expect(await again.listSessions(LOCAL_USER.uid)).toHaveLength(1);
  });

  it('篩檢會更新 latestScreening；快速姿勢檢查保留上次的 ROM', async () => {
    const repo = new LocalRepo(memoryStorage());
    await repo.ensureProfile(LOCAL_USER);
    const id = await repo.addScreening(LOCAL_USER.uid, sampleScreening());
    let p = await repo.getProfile(LOCAL_USER.uid);
    expect(p?.latestScreening).toMatchObject({ id, romProfile: { flexion: 47, rotationLeft: 63 } });
    await repo.addScreening(
      LOCAL_USER.uid,
      sampleScreening({ createdAt: '2026-10-16T12:00:00.000Z', kind: 'postureOnly', rom: null, source: 'camera' }),
    );
    p = await repo.getProfile(LOCAL_USER.uid);
    expect(p?.latestScreening?.source).toBe('camera');
    expect(p?.latestScreening?.romProfile).toEqual({ flexion: 47, rotationLeft: 63 });
    expect((await repo.getLatestScreening(LOCAL_USER.uid))?.kind).toBe('postureOnly');
  });


  it('壞掉的儲存內容不會讓 App 掛掉', async () => {
    const storage = memoryStorage();
    storage.setItem(`neckrehab.v1.${LOCAL_USER.uid}`, '{not json');
    const repo = new LocalRepo(storage);
    expect(await repo.getProfile(LOCAL_USER.uid)).toBeNull();
    expect(await repo.listSessions(LOCAL_USER.uid)).toEqual([]);
  });
});

describe('使用者', () => {
  it('建立、列出、刪除使用者；資料彼此分開', async () => {
    const repo = new LocalRepo(memoryStorage());
    const a = await repo.createUser('小明');
    const b = await repo.createUser('小華');
    expect((await repo.listUsers()).map((u) => u.displayName)).toEqual(['小明', '小華']);
    await repo.addSession(a.uid, sampleSession(), { progress: a.profile.progress, difficulty: {} });
    expect(await repo.listSessions(b.uid)).toEqual([]);
    await repo.deleteUser(a.uid);
    expect((await repo.listUsers()).map((u) => u.displayName)).toEqual(['小華']);
    expect(await repo.getProfile(a.uid)).toBeNull();
  });
});

describe('CSV 匯出', () => {
  it('逗號、雙引號、換行要包起來，公式字元要跳脫', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(-3)).toBe('-3');
    expect(csvCell(null)).toBe('');
    expect(csvCell({ hits: 1 })).toBe('"{""hits"":1}"');
  });

  it('有 BOM 與 CRLF，中文欄名', () => {
    const csv = toCsv(['名稱'], [['頸部']]);
    expect(csv.startsWith('﻿名稱\r\n頸部')).toBe(true);
  });

  it('時間換成台北時間', () => {
    expect(taipeiDateTime('2026-10-16T16:30:00.000Z')).toBe('2026-10-17 00:30');
  });

  it('訓練與篩檢可以匯出', () => {
    const s = sessionsToCsv([{ ...sampleSession(), id: 'x' }]);
    expect(s.split('\r\n')[1]).toContain('romCatch');
    const c = screeningsToCsv([{ ...sampleScreening(), id: 'y' }]);
    expect(c.split('\r\n')[1]).toContain('48.6');
  });
});
