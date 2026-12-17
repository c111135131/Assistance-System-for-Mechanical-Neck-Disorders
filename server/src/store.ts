// 資料存取：每個函式對應網頁 Repo 介面的一個方法。
import { randomUUID } from 'node:crypto';
import { transaction, type Db } from './db.ts';

type Json = Record<string, unknown>;

export interface UserSummary {
  id: string;
  displayName: string;
  createdAt: string;
}

const parse = (s: string): Json => JSON.parse(s) as Json;

export function createStore(db: Db) {
  const userExists = (uid: string) => !!db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid);
  const trainingDays = (uid: string): Record<string, number> => {
    const rows = db.prepare(`
      SELECT game, COUNT(DISTINCT date(created_at, '+8 hours')) AS days
      FROM sessions
      WHERE user_id = ? AND json_extract(data, '$.stoppedEarly') = 0 AND json_extract(data, '$.durationSec') > 0
      GROUP BY game
    `).all(uid) as { game: string; days: number }[];
    return Object.fromEntries(rows.map(({ game, days }) => [game, days]));
  };

  const getProfile = (uid: string): Json | null => {
    const row = db.prepare('SELECT profile FROM users WHERE id = ?').get(uid) as { profile: string } | undefined;
    return row ? parse(row.profile) : null;
  };

  const writeProfile = (uid: string, profile: Json) => {
    db.prepare('UPDATE users SET profile = ?, display_name = ? WHERE id = ?').run(
      JSON.stringify(profile),
      String(profile.displayName ?? ''),
      uid,
    );
  };

  /** 淺層合併；settings 再往下合併一層 */
  const mergeProfile = (prev: Json, patch: Json): Json => {
    const next: Json = { ...prev, ...patch };
    if (patch.settings && typeof patch.settings === 'object') {
      next.settings = { ...((prev.settings as Json) ?? {}), ...(patch.settings as Json) };
    }
    if (patch.difficulty && typeof patch.difficulty === 'object') {
      next.difficulty = { ...((prev.difficulty as Json) ?? {}), ...(patch.difficulty as Json) };
    }
    if (patch.skins && typeof patch.skins === 'object') {
      next.skins = { ...((prev.skins as Json) ?? {}), ...(patch.skins as Json) };
    }
    return next;
  };

  return {
    userExists,
    trainingDays,

    listUsers(): UserSummary[] {
      return (db.prepare('SELECT id, display_name, created_at FROM users ORDER BY created_at').all() as {
        id: string;
        display_name: string;
        created_at: string;
      }[]).map((r) => ({ id: r.id, displayName: r.display_name, createdAt: r.created_at }));
    },

    createUser(profile: Json): { id: string; profile: Json } {
      const id = randomUUID();
      db.prepare('INSERT INTO users (id, display_name, created_at, profile) VALUES (?, ?, ?, ?)').run(
        id,
        String(profile.displayName),
        String(profile.createdAt ?? new Date().toISOString()),
        JSON.stringify(profile),
      );
      return { id, profile };
    },

    getProfile,

    updateProfile(uid: string, patch: Json): boolean {
      const prev = getProfile(uid);
      if (!prev) return false;
      writeProfile(uid, mergeProfile(prev, patch));
      return true;
    },

    /** 刪除使用者與他的所有紀錄（外鍵 ON DELETE CASCADE） */
    deleteUser(uid: string): boolean {
      return db.prepare('DELETE FROM users WHERE id = ?').run(uid).changes > 0;
    },

    /** 新增篩檢；latestScreening 由網頁算好（和 Firestore 版相同邏輯），同一個交易寫回使用者資料 */
    addScreening(uid: string, rec: Json, latest: Json | null): string {
      const id = randomUUID();
      transaction(db, () => {
        db.prepare(
          'INSERT INTO screenings (id, user_id, created_at, kind, source, algo_version, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(id, uid, String(rec.createdAt), String(rec.kind), String(rec.source), String(rec.algoVersion), JSON.stringify({ ...rec, id }));
        if (latest) {
          const prev = getProfile(uid) ?? {};
          writeProfile(uid, { ...prev, latestScreening: { ...latest, id } });
        }
      });
      return id;
    },

    listScreenings(uid: string, limit: number): Json[] {
      return (db.prepare('SELECT data FROM screenings WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(uid, limit) as { data: string }[]).map((r) =>
        parse(r.data),
      );
    },

    getLatestScreening(uid: string): Json | null {
      const row = db.prepare('SELECT data FROM screenings WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(uid) as { data: string } | undefined;
      return row ? parse(row.data) : null;
    },

    deleteScreening(uid: string, id: string): boolean {
      return db.prepare('DELETE FROM screenings WHERE user_id = ? AND id = ?').run(uid, id).changes > 0;
    },

    /** 新增訓練：訓練紀錄＋使用者的進度與難度在同一個交易 */
    addSession(uid: string, rec: Json, update: { progress: Json; difficulty: Json }) {
      const id = randomUUID();
      let daysBefore = 0;
      let daysAfter = 0;
      const game = String(rec.game);
      transaction(db, () => {
        daysBefore = trainingDays(uid)[game] ?? 0;
        db.prepare(
          'INSERT INTO sessions (id, user_id, created_at, game, source, performance, pain_before, pain_after, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          id,
          uid,
          String(rec.createdAt),
          String(rec.game),
          String(rec.source),
          Number(rec.performance),
          Number(rec.painBefore),
          Number(rec.painAfter),
          JSON.stringify({ ...rec, id }),
        );
        const prev = getProfile(uid) ?? {};
        writeProfile(uid, mergeProfile(prev, { progress: update.progress, difficulty: update.difficulty }));
        daysAfter = trainingDays(uid)[game] ?? 0;
      });
      return { id, daysBefore, daysAfter };
    },

    listSessions(uid: string, limit: number): Json[] {
      return (db.prepare('SELECT data FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(uid, limit) as { data: string }[]).map((r) =>
        parse(r.data),
      );
    },

    deleteSession(uid: string, id: string): boolean {
      return db.prepare('DELETE FROM sessions WHERE user_id = ? AND id = ?').run(uid, id).changes > 0;
    },

    saveDevice(uid: string, device: Json): void {
      db.prepare('INSERT INTO devices (user_id, id, data) VALUES (?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data').run(
        uid,
        String(device.id),
        JSON.stringify(device),
      );
    },

    getDevice(uid: string, id: string): Json | null {
      const row = db.prepare('SELECT data FROM devices WHERE user_id = ? AND id = ?').get(uid, id) as { data: string } | undefined;
      return row ? parse(row.data) : null;
    },

    addCoachNote(uid: string, note: Json): string {
      const id = randomUUID();
      db.prepare('INSERT INTO coach_notes (id, user_id, created_at, data) VALUES (?, ?, ?, ?)').run(
        id,
        uid,
        String(note.createdAt),
        JSON.stringify({ ...note, id }),
      );
      return id;
    },

    listCoachNotes(uid: string, limit: number): Json[] {
      return (db.prepare('SELECT data FROM coach_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT ?').all(uid, limit) as { data: string }[]).map((r) =>
        parse(r.data),
      );
    },
  };
}

export type Store = ReturnType<typeof createStore>;
