// HTTP API（Express）。開發階段只在本機使用，沒有登入：使用者在網頁上選擇「目前的使用者」。
// 伺服器預設只綁定 127.0.0.1，其他電腦連不進來。
import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Config } from './config.ts';
import { openDb } from './db.ts';
import { HttpError, RateLimiter, generate } from './gemini.ts';
import { createStore } from './store.ts';
import {
  checkCoachNote,
  checkNewProfile,
  checkProfilePatch,
  checkScreening,
  checkSession,
  checkSessionUpdate,
  isObject,
} from './validate.ts';

export function createApp(config: Config, deps: { fetchImpl?: typeof fetch } = {}) {
  const db = openDb(config.dbPath);
  const store = createStore(db);
  const limiter = new RateLimiter(config.aiRateLimitPerMin);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  const api = express.Router();

  const bad = (msg: string) => new HttpError(400, msg);
  const limitOf = (req: Request) => Math.min(Math.max(Number(req.query.limit ?? 30) || 30, 1), 200);
  /** 路徑上的使用者必須存在 */
  const user = (req: Request): string => {
    const uid = String(req.params.uid);
    if (!store.userExists(uid)) throw new HttpError(404, '找不到這位使用者');
    return uid;
  };

  api.get('/health', (_req, res) => {
    res.json({ ok: true, db: 'sqlite', ai: { enabled: !!config.geminiApiKey, model: config.geminiApiKey ? config.geminiModel : null } });
  });

  // ---- 使用者 ----
  api.get('/users', (_req, res) => {
    res.json(store.listUsers());
  });
  api.post('/users', (req, res) => {
    const err = checkNewProfile(req.body?.profile);
    if (err) throw bad(err);
    res.status(201).json(store.createUser(req.body.profile));
  });
  api.get('/users/:uid', (req, res) => {
    res.json(store.getProfile(user(req)));
  });
  api.patch('/users/:uid', (req, res) => {
    const uid = user(req);
    const err = checkProfilePatch(req.body);
    if (err) throw bad(err);
    if (req.body.skins) {
      const days = store.trainingDays(uid);
      if (Object.entries(req.body.skins).some(([game, tier]) => Number(tier) > (days[game] ?? 0))) {
        throw bad('尚未解鎖這款遊戲造型');
      }
    }
    store.updateProfile(uid, req.body);
    res.json(store.getProfile(uid));
  });
  api.delete('/users/:uid', (req, res) => {
    store.deleteUser(user(req));
    res.status(204).end();
  });

  // ---- 篩檢 ----
  api.post('/users/:uid/screenings', (req, res) => {
    const uid = user(req);
    const err = checkScreening(req.body?.screening);
    if (err) throw bad(err);
    const latest = isObject(req.body.latestScreening) ? req.body.latestScreening : null;
    res.status(201).json({ id: store.addScreening(uid, req.body.screening, latest) });
  });
  api.get('/users/:uid/screenings', (req, res) => {
    res.json(store.listScreenings(user(req), limitOf(req)));
  });
  api.get('/users/:uid/screenings/latest', (req, res) => {
    res.json(store.getLatestScreening(user(req)));
  });
  api.delete('/users/:uid/screenings/:id', (req, res) => {
    if (!store.deleteScreening(user(req), String(req.params.id))) throw new HttpError(404, '找不到這筆篩檢');
    res.status(204).end();
  });

  // ---- 訓練 ----
  api.post('/users/:uid/sessions', (req, res) => {
    const uid = user(req);
    const err = checkSession(req.body?.session) ?? checkSessionUpdate(req.body?.update);
    if (err) throw bad(err);
    res.status(201).json(store.addSession(uid, req.body.session, req.body.update));
  });
  api.get('/users/:uid/training-days', (req, res) => {
    res.json(store.trainingDays(user(req)));
  });
  api.get('/users/:uid/sessions', (req, res) => {
    res.json(store.listSessions(user(req), limitOf(req)));
  });
  api.delete('/users/:uid/sessions/:id', (req, res) => {
    if (!store.deleteSession(user(req), String(req.params.id))) throw new HttpError(404, '找不到這筆訓練');
    res.status(204).end();
  });

  // ---- 頭帶 ----
  api.put('/users/:uid/devices/:id', (req, res) => {
    const uid = user(req);
    if (!isObject(req.body)) throw bad('頭帶資料必須是物件');
    store.saveDevice(uid, { ...req.body, id: String(req.params.id) });
    res.status(204).end();
  });
  api.get('/users/:uid/devices/:id', (req, res) => {
    res.json(store.getDevice(user(req), String(req.params.id)));
  });

  // ---- AI 教練 ----
  api.post('/users/:uid/coach-notes', (req, res) => {
    const uid = user(req);
    const err = checkCoachNote(req.body);
    if (err) throw bad(err);
    res.status(201).json({ id: store.addCoachNote(uid, req.body) });
  });
  api.get('/users/:uid/coach-notes', (req, res) => {
    res.json(store.listCoachNotes(user(req), limitOf(req)));
  });
  api.post('/ai/generate', async (req, res) => {
    if (!limiter.take()) throw new HttpError(429, 'AI 教練呼叫太頻繁，請一分鐘後再試');
    const out = await generate(req.body ?? {}, { apiKey: config.geminiApiKey, model: config.geminiModel, fetchImpl: deps.fetchImpl });
    res.json(out);
  });

  api.use((_req, _res, next) => next(new HttpError(404, '沒有這個 API')));
  app.use('/api', api);

  // 建置好的網頁（npm run build 之後）；SPA 路由一律回 index.html
  if (existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist, { index: false, maxAge: '1y', immutable: true }));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.webDist, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : (err as { status?: number })?.status === 400 ? 400 : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  });

  return { app, db, store };
}
