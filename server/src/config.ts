// 伺服器設定：從環境變數（或 server/.env）讀取。
import path from 'node:path';

const serverRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(serverRoot, '..');

export interface Config {
  port: number;
  /** 預設只接受本機連線 */
  host: string;
  dbPath: string;
  /** 建置好的網頁（web/dist）；不存在時只提供 API */
  webDist: string;
  geminiApiKey: string;
  geminiModel: string;
  aiRateLimitPerMin: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '127.0.0.1',
    dbPath: env.DB_PATH ?? path.join(serverRoot, 'data', 'neckrehab.db'),
    webDist: env.WEB_DIST ?? path.join(repoRoot, 'web', 'dist'),
    geminiApiKey: env.GEMINI_API_KEY ?? '',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    aiRateLimitPerMin: Number(env.AI_RATE_LIMIT_PER_MIN ?? 20),
  };
}
