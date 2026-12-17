// 啟動本機伺服器：npm start（在 server/）。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const { app, db } = createApp(config);

const server = app.listen(config.port, config.host, () => {
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  console.log(`頸動復健本機伺服器：${url}`);
  console.log(`資料庫：${config.dbPath}`);
  console.log(`AI 教練：${config.geminiApiKey ? `Gemini（${config.geminiModel}）` : '未設定金鑰，使用離線摘要'}`);
  if (!existsSync(path.join(config.webDist, 'index.html'))) {
    console.log('還沒有建置網頁：開發時請另外執行 web 的 npm run dev（會把 /api 轉到這裡）');
  }
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
