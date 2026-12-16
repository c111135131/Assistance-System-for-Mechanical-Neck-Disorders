// 端對端測試：啟動本機伺服器（暫存的 SQLite 資料庫＋建置好的網頁），用「模擬」來源與鍵盤實際操作完整篩檢與一局遊戲。
// 先 `npm run build`，再 `npm run test:e2e`。
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const dbPath = path.join(tmpdir(), `neckrehab-e2e-${Date.now()}.db`);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 15 * 60 * 1000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  webServer: {
    command: 'node ../server/src/index.ts',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: dbPath, WEB_DIST: path.resolve('dist'), GEMINI_API_KEY: '' },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 860 },
    locale: 'zh-TW',
    screenshot: 'only-on-failure',
    launchOptions: {
      // 假的攝影機（沒有人臉，所以 CVA 步驟會略過）
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
        // 讓沒有 GPU 的測試環境也能啟動 WebGL 2。
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
    permissions: ['camera'],
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } }],
});
