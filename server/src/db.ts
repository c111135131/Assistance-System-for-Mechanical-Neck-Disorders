// SQLite 資料庫（Node 內建 node:sqlite，不需要另外安裝資料庫）。
// 每張表都有幾個可查詢的欄位，完整紀錄以 JSON 存在 data 欄位，結構與網頁 web/src/data/types.ts 相同。
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** 依序執行的資料表遷移；只能往後加，不能改已發布的內容 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id           TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    profile      TEXT NOT NULL            -- UserProfile（JSON）
  );

  CREATE TABLE screenings (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,           -- UTC ISO 字串
    kind         TEXT NOT NULL,           -- full | postureOnly
    source       TEXT NOT NULL,           -- ble | camera | mock | replay
    algo_version TEXT NOT NULL,
    data         TEXT NOT NULL            -- ScreeningRecord（JSON）
  );
  CREATE INDEX screenings_by_user ON screenings(user_id, created_at DESC);

  CREATE TABLE sessions (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    game         TEXT NOT NULL,
    source       TEXT NOT NULL,
    performance  REAL NOT NULL,           -- 0–1
    pain_before  INTEGER NOT NULL,        -- 0–10
    pain_after   INTEGER NOT NULL,
    data         TEXT NOT NULL            -- SessionRecord（JSON）
  );
  CREATE INDEX sessions_by_user ON sessions(user_id, created_at DESC);

  CREATE TABLE devices (
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id           TEXT NOT NULL,
    data         TEXT NOT NULL,           -- DeviceRecord（JSON）
    PRIMARY KEY (user_id, id)
  );

  CREATE TABLE coach_notes (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    data         TEXT NOT NULL            -- CoachNote（JSON）
  );
  CREATE INDEX coach_notes_by_user ON coach_notes(user_id, created_at DESC);
  `,
];

export type Db = DatabaseSync;

export function openDb(file: string): Db {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
  let version = row ? Number(row.value) : 0;
  while (version < MIGRATIONS.length) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
        String(version + 1),
      );
    });
    version++;
  }
}

/** 包成交易：任何一步失敗就全部還原 */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
