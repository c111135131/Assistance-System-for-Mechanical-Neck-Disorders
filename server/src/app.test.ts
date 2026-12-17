// 伺服器 API 測試：node --test（在 server/ 執行 npm test）。每個測試用暫存資料夾裡的新資料庫。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';

const dirs: string[] = [];

async function start(overrides: Partial<Config> = {}, fetchImpl?: typeof fetch) {
  const dir = mkdtempSync(path.join(tmpdir(), 'neckrehab-'));
  dirs.push(dir);
  const config = { ...loadConfig({}), dbPath: path.join(dir, 'test.db'), webDist: path.join(dir, 'no-web'), ...overrides };
  const { app, db } = createApp(config, { fetchImpl });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const stop = () =>
    new Promise<void>((r) =>
      server.close(() => {
        db.close();
        r();
      }),
    );
  return { call, stop, config };
}

const profile = (name = '小明') => ({
  displayName: name,
  createdAt: '2026-10-17T01:00:00.000Z',
  consentAt: null,
  birthYear: null,
  sex: null,
  settings: { aiCoachEnabled: true, voice: true },
  progress: { xp: 0, level: 1, streak: 0, lastActiveDate: null, badges: [] },
  difficulty: { romCatch: 0.3, relocation: 0.3, butterfly: 0.3, chinTuck: 0.3 },
  latestScreening: null,
});

const provenance = { schemaVersion: 1, algoVersion: '1.0.0', source: 'mock', imu: 'none', mount: 'not-needed' };

const session = (over: Record<string, unknown> = {}) => ({
  ...provenance,
  createdAt: '2026-10-17T02:00:00.000Z',
  game: 'romCatch',
  durationSec: 120,
  difficultyBefore: 0.3,
  difficultyAfter: 0.35,
  performance: 0.8,
  score: 500,
  xp: 40,
  painBefore: 2,
  painAfter: 2,
  stoppedEarly: false,
  metrics: { hits: 8 },
  ...over,
});

const screening = (createdAt: string) => ({
  ...provenance,
  createdAt,
  kind: 'full',
  redFlags: { answers: {}, positive: false },
  nprs: 2,
  ndi: null,
  rom: null,
  romAsymmetry: null,
  jpe: null,
  cva: null,
  summary: { levels: { ndi: 'na', rom: 'na', jpe: 'na', cva: 'na' }, emphasis: {}, notes: [] },
});

after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('本機伺服器 API', () => {
  let s: Awaited<ReturnType<typeof start>>;
  before(async () => {
    s = await start();
  });
  after(async () => {
    await s.stop();
  });

  it('health：資料庫與 AI 狀態', async () => {
    const r = await s.call('GET', '/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, db: 'sqlite', ai: { enabled: false, model: null } });
  });

  it('建立、列出、修改使用者；不能改不允許的欄位', async () => {
    const created = await s.call('POST', '/users', { profile: profile('小明') });
    assert.equal(created.status, 201);
    const uid = created.body.id;
    const list = await s.call('GET', '/users');
    assert.ok(list.body.some((u: { id: string; displayName: string }) => u.id === uid && u.displayName === '小明'));

    const patched = await s.call('PATCH', `/users/${uid}`, { settings: { voice: false }, displayName: '小明明' });
    assert.equal(patched.body.settings.voice, false);
    assert.equal(patched.body.settings.aiCoachEnabled, true, 'settings 只合併、不覆蓋');
    assert.equal(patched.body.displayName, '小明明');
    assert.equal((await s.call('PATCH', `/users/${uid}`, { latestScreening: {} })).status, 400);
    assert.equal((await s.call('GET', '/users/no-such-user')).status, 404);
  });

  it('篩檢：新增時同一個交易更新 latestScreening，列表新到舊', async () => {
    const uid = (await s.call('POST', '/users', { profile: profile('阿華') })).body.id;
    const a = await s.call('POST', `/users/${uid}/screenings`, { screening: screening('2026-10-16T01:00:00.000Z') });
    const b = await s.call('POST', `/users/${uid}/screenings`, {
      screening: screening('2026-10-17T01:00:00.000Z'),
      latestScreening: { createdAt: '2026-10-17T01:00:00.000Z', source: 'mock', redFlagPositive: false, romProfile: {}, levels: {}, emphasis: {} },
    });
    assert.equal(a.status, 201);
    const list = await s.call('GET', `/users/${uid}/screenings`);
    assert.deepEqual(
      list.body.map((x: { id: string }) => x.id),
      [b.body.id, a.body.id],
    );
    assert.equal((await s.call('GET', `/users/${uid}/screenings/latest`)).body.id, b.body.id);
    assert.equal((await s.call('GET', `/users/${uid}`)).body.latestScreening.id, b.body.id);
    assert.equal((await s.call('POST', `/users/${uid}/screenings`, { screening: { ...screening('x'), createdAt: 'not-a-date' } })).status, 400);
    assert.equal((await s.call('DELETE', `/users/${uid}/screenings/${a.body.id}`)).status, 204);
    assert.equal((await s.call('GET', `/users/${uid}/screenings`)).body.length, 1);
  });

  it('訓練：檢查欄位；紀錄與進度、難度一起寫入，其他遊戲的難度保留', async () => {
    const uid = (await s.call('POST', '/users', { profile: profile('小美') })).body.id;
    const update = { progress: { xp: 40, level: 1, streak: 1, lastActiveDate: '2026-10-17', badges: ['first-session'] }, difficulty: { romCatch: 0.35 } };
    assert.equal((await s.call('POST', `/users/${uid}/sessions`, { session: session({ painAfter: 11 }), update })).status, 400);
    assert.equal((await s.call('POST', `/users/${uid}/sessions`, { session: session({ game: 'tetris' }), update })).status, 400);
    assert.equal((await s.call('POST', `/users/${uid}/sessions`, { session: session(), update: { ...update, difficulty: { romCatch: 2 } } })).status, 400);
    const ok = await s.call('POST', `/users/${uid}/sessions`, { session: session(), update });
    assert.equal(ok.status, 201);
    const p = (await s.call('GET', `/users/${uid}`)).body;
    assert.equal(p.progress.xp, 40);
    assert.equal(p.difficulty.romCatch, 0.35);
    assert.equal(p.difficulty.relocation, 0.3);
    const list = (await s.call('GET', `/users/${uid}/sessions?limit=5`)).body;
    assert.equal(list.length, 1);
    assert.equal(list[0].id, ok.body.id);
  });

  it('造型進度按遊戲及台北日期計數，儲存時回傳跨日變化', async () => {
    const uid = (await s.call('POST', '/users', { profile: profile('星空圖鑑') })).body.id;
    const update = { progress: profile().progress, difficulty: {} };
    const save = async (createdAt: string, game = 'butterfly', stoppedEarly = false) =>
      (await s.call('POST', `/users/${uid}/sessions`, { session: session({ createdAt, game, stoppedEarly }), update })).body;
    const consecutive = [
      await save('2026-10-16T15:59:00.000Z'),
      await save('2026-10-16T16:00:00.000Z'),
      await save('2026-10-17T08:00:00.000Z'),
      await save('2026-10-18T08:00:00.000Z', 'butterfly', true),
      await save('2026-10-18T08:00:00.000Z'),
      await save('2026-10-18T08:00:00.000Z', 'chinTuck'),
    ];
    assert.deepEqual(consecutive.map(({ daysBefore, daysAfter }) => [daysBefore, daysAfter]), [
      [0, 1], [1, 2], [2, 2], [2, 2], [2, 3], [0, 1],
    ]);
    assert.deepEqual((await s.call('GET', `/users/${uid}/training-days`)).body, { butterfly: 3, chinTuck: 1 });
    assert.equal((await s.call('PATCH', `/users/${uid}`, { skins: { butterfly: 2 } })).status, 400);
    assert.equal((await s.call('PATCH', `/users/${uid}`, { skins: { butterfly: 7 } })).status, 400);
    assert.equal((await s.call('PATCH', `/users/${uid}`, { skins: { butterfly: 3 } })).status, 200);
    assert.equal((await s.call('PATCH', `/users/${uid}`, { skins: { chinTuck: 1 } })).status, 200);
    assert.deepEqual((await s.call('GET', `/users/${uid}`)).body.skins, { butterfly: 3, chinTuck: 1 });
    for (const day of [19, 20, 21, 22]) await save(`2026-10-${day}T08:00:00.000Z`);
    assert.equal((await s.call('PATCH', `/users/${uid}`, { skins: { butterfly: 7 } })).status, 200);
  });

  it('刪除使用者會一起刪掉他的紀錄', async () => {
    const uid = (await s.call('POST', '/users', { profile: profile('暫時') })).body.id;
    const update = { progress: profile().progress, difficulty: {} };
    await s.call('POST', `/users/${uid}/sessions`, { session: session(), update });
    await s.call('POST', `/users/${uid}/coach-notes`, { createdAt: '2026-10-17T03:00:00.000Z', summary: '練得不錯', label: '離線摘要' });
    assert.equal((await s.call('DELETE', `/users/${uid}`)).status, 204);
    assert.equal((await s.call('GET', `/users/${uid}/sessions`)).status, 404);
    assert.ok(!(await s.call('GET', '/users')).body.some((u: { id: string }) => u.id === uid));
  });

  it('頭帶與 AI 教練紀錄', async () => {
    const uid = (await s.call('POST', '/users', { profile: profile('頭帶') })).body.id;
    assert.equal((await s.call('PUT', `/users/${uid}/devices/NeckBand-1A2B`, { name: 'NeckBand-1A2B', mount: [1, 0, 0, 0] })).status, 204);
    assert.deepEqual((await s.call('GET', `/users/${uid}/devices/NeckBand-1A2B`)).body.mount, [1, 0, 0, 0]);
    await s.call('POST', `/users/${uid}/coach-notes`, { createdAt: '2026-10-17T03:00:00.000Z', summary: 'A' });
    await s.call('POST', `/users/${uid}/coach-notes`, { createdAt: '2026-10-17T04:00:00.000Z', summary: 'B' });
    assert.deepEqual(
      (await s.call('GET', `/users/${uid}/coach-notes?limit=1`)).body.map((n: { summary: string }) => n.summary),
      ['B'],
    );
  });

  it('沒有設定金鑰時 AI 代理回 503；未知 API 回 404', async () => {
    assert.equal((await s.call('POST', '/ai/generate', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] })).status, 503);
    assert.equal((await s.call('GET', '/nope')).status, 404);
  });
});

describe('Gemini 代理', () => {
  it('帶金鑰轉送、原樣回傳模型內容（含 thoughtSignature），並限制每分鐘次數', async () => {
    const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'getRecentSessions', args: { n: 7 } }, thoughtSignature: 'sig-1' }] }, finishReason: 'STOP' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
    const s = await start({ geminiApiKey: 'test-key', geminiModel: 'gemini-3.5-flash-lite', aiRateLimitPerMin: 2 }, fakeFetch);
    try {
      const health = await s.call('GET', '/health');
      assert.deepEqual(health.body.ai, { enabled: true, model: 'gemini-3.5-flash-lite' });
      const req = { systemInstruction: '只用工具的數字', contents: [{ role: 'user', parts: [{ text: '今天練得怎麼樣？' }] }], tools: [{ functionDeclarations: [] }] };
      const r = await s.call('POST', '/ai/generate', req);
      assert.equal(r.status, 200);
      assert.equal(r.body.content.parts[0].thoughtSignature, 'sig-1');
      assert.match(seen[0].url, /models\/gemini-3\.5-flash-lite:generateContent$/);
      assert.equal(seen[0].headers.get('x-goog-api-key'), 'test-key');
      assert.deepEqual(seen[0].body.systemInstruction, { parts: [{ text: '只用工具的數字' }] });
      assert.equal((await s.call('POST', '/ai/generate', req)).status, 200);
      assert.equal((await s.call('POST', '/ai/generate', req)).status, 429);
    } finally {
      await s.stop();
    }
  });
});

describe('資料庫檔案', () => {
  it('關掉再開，資料還在', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neckrehab-'));
    dirs.push(dir);
    const dbPath = path.join(dir, 'persist.db');
    const s1 = await start({ dbPath });
    const uid = (await s1.call('POST', '/users', { profile: profile('持久') })).body.id;
    await s1.stop();
    const s2 = await start({ dbPath });
    assert.equal((await s2.call('GET', `/users/${uid}`)).body.displayName, '持久');
    await s2.stop();
  });
});
