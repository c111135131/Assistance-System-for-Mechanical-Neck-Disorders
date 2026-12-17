/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // 專案放在 /mnt/d（WSL 的 9P 掛載），原生檔案監看收不到變更，改用輪詢
    watch: { usePolling: true, interval: 300 },
    // 資料庫在本機伺服器（server/，預設 port 3001）
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
  build: {
    // Three.js、Recharts、MediaPipe 都只在用到的頁面動態載入
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
