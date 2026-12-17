# 頸動復健平台｜前端操作與維護

## 新版問卷與語音

[操作及維護手冊](VOICE.md) · [音檔清單](public/audio/zh-TW/manifest.json)

在設定的「語音與引導」選擇聲音、語速及音量。已提供本機台灣中文女聲。安全問卷需逐題確認，選取後按下一題，最後按下一步。

## 整合版日常啟動

Windows 請先安裝 Node.js 24。雙擊 web/Start-Motion.cmd，等終端機顯示啟動成功，使用 Chrome 或 Edge 開啟 http://127.0.0.1:3001/ 。視窗需保持開啟，停止用 Ctrl+C。若服務已在運作，直接開啟網址。啟動檔會建置正式版並載入 server/data/neckrehab.db。3000 是後端未設定時的預設埠，5183 是展示模式，3100 留給端對端測試。選好使用者後看頁首「本機資料庫」確認模式。

- 請下載完整儲存庫。server 與 web 同層，資料庫由各組員第一次啟動時自動建立。未設定 Gemini 時沿用離線教練。
- 一鍵啟動已設定 3001。若直接在 server 執行 npm start，請先在 server/.env 設定 HOST=127.0.0.1 及 PORT=3001。不要提交 .env、資料庫或 node_modules。
- 手動啟動已建置的版本，在 server 執行 npm.cmd start。若首次安裝，先用 npm.cmd install --ignore-scripts。正式開發可同時在 web 執行 npm.cmd run dev，5173 自動代理至 3001。建議日常固定使用同一瀏覽器及 3001 網址，避免瀏覽器裝置 ID 不同。
- 目前伺服器僅限本機，沒有帳號密碼驗證。正式 API 可透過 http://127.0.0.1:3001/api/health 檢查。

### 連接實體頭帶

開啟已安裝相容韌體的頭帶和電腦藍牙，選好使用者後到「裝置連線」，按「搜尋並連線頭帶」，在瀏覽器配對視窗選 NeckBand- 開頭的裝置。收到第一筆有效姿態才會顯示訊號。依畫面做裝戴校正、回正及歸零，確認角度會變及資料庫儲存提示。切換使用者時會中斷頭帶。換人、換裝置或重新配戴時請重新確認校正。

Web Bluetooth 直接接收 16 位元組 v1 姿態封包。state/bandSync.ts 透過既有 GET／PUT /api/users/:uid/devices/:id 讀寫頭帶資訊及裝戴校正。姿態串流不逐幀送到後端。首次整合不自動套用舊的無帳號全域校正。韌體內部的「儲存感測器校正」與網頁裝戴校正是兩件事。原始韌體未改動，僅編譯 xiao_mpu6050，未燒錄。

### 展示模式啟動

安裝 Node.js 22.12 以上的 22.x 版本後，在儲存庫根目錄開 PowerShell。首次使用或依賴異動時才需 npm install。

```powershell
cd web
npm.cmd install
npm.cmd run dev -- --mode demo --host 127.0.0.1 --port 5183
```

開啟 http://127.0.0.1:5183/ 。如果已經啟動，直接開現有網址即可。若連接埠被占用，以 Vite 顯示的網址為準。

- 展示資料由 .env.demo 的 VITE_DEMO_MODE=true、src/data/index.ts 與 src/mock 提供。請確認畫面有模擬資料標示。訓練紀錄在記憶體中，重新載入會重設。外觀偏好另存在瀏覽器。
- 可在裝置連線選鍵盤／滑鼠模擬，依畫面按鍵操作、回正和歸零，再進篩檢或訓練。此選項控制姿勢來源，與資料模式分開。請勿在正式帳號寫入展示紀錄。
- 連正式 API 時，先按 Ctrl+C 停止展示程序，確認環境沒有強制 VITE_DEMO_MODE=true，啟動配套後端，再於 web 執行下列指令。

```powershell
npm.cmd run dev
```

預設 http://localhost:5173/ 。確認 Vite 的 /api 代理可連本機 3001 埠。前端與舊伺服器的靜態首頁可能不同。攝影機及藍牙測試使用 localhost 或 HTTPS，並確認瀏覽器支援及裝置授權。

## 功能與操作

| 路徑 | 使用方式 |
|---|---|
| / | 從首頁選擇訓練或篩檢。拖曳旋轉頭頸模型、縮放、查看頭帶。 |
| /device | 選姿勢來源、看即時訊號、歸零及校正。 |
| /screening | 選快速或完整流程，通過安全檢查後依提示進行問卷與量測，查看結果。 |
| /train | 選接星星、暗中尋寶、追蝴蝶或縮下巴。遊戲內可暫停調整音樂，結束後填疼痛分數並確認儲存。 |
| /plan | 查看每週任務和提醒。提醒僅限頁面開啟期間。 |
| /progress | 依來源及日期查看紀錄、角度、疼痛、明細與匯出。 |
| /coach | 查看近期資料摘要及既有教練回覆。未設定金鑰時使用離線摘要，無自由對話服務。 |
| /awards | 查看等級、徽章及收藏。 |
| /settings | 使用者管理、同意書、畫面、聲音、攝影機、AI 與量測設定。 |
| /help | 操作說明與常見問題。 |

Menu 可選自動、深色或淺色與減少動畫。自動模式首頁深色、內頁淺色，已有手動偏好時以偏好為準。桌機支援滑鼠、鍵盤及 Esc 關閉選單。手機用底部導覽、觸控拖曳與單欄操作。系統減少動態效果也會抑制動畫。

## 修改位置

- index.html、src/routes.tsx、src/state/settings.ts、src/ui/Navigation.tsx 管理初始外觀、路由、偏好、選單與載入狀態。
- src/ui/motion.css、MotionParts.tsx 使用 CSS、Motion 與支援時的 View Transitions，處理分段進場、進度、轉場及減少動畫。維持既有 React、Three.js、Motion、Recharts、Zustand 與 MediaPipe 依賴，本輪未再加套件。
- src/ui/FlowHead.tsx、scene.ts、fibres.ts 用曲線截面生成頭頸、肩部與銀色線束，以 Three.js BufferGeometry 和著色器繪製。頭帶依照片示意，非精準工程模型。姿勢同步僅讀既有訊號。首頁無 WebGL 時改用 Canvas 2D，3D 遊戲仍需 WebGL 2。
- src/ui/pages、components、screening、train 負責各頁面。Extra.tsx 包含計畫、教練、成就、說明。src/ui/train/SilkCover.tsx、silk.ts 與 silk.css 管理四款動態線條封面。src/games/ThreeGame.tsx 支援暫停，保留計分、姿勢計算及辨識流程。

## 建置與回歸

```powershell
npm.cmd ls --depth=0
npm.cmd run typecheck
npm.cmd test
npm.cmd run build -- --emptyOutDir=false
```

建置保留舊 dist 檔，部署應以本次產物為準。沒有獨立 lint 指令。驗收項目見 ACCEPTANCE.md。

本次型別、建置及 26 個測試檔共 229 項通過。Playwright 使用 Chrome 展示環境抽測十個入口、九種視窗寬度、主題、減少動畫、選單、404、離線重試、3D 及降級。安全問卷、NDI、模擬角度與停止已操作，另走略過部分量測的報告流程。前三款遊戲驗證到提前結束與展示儲存，縮下巴驗證到攝影機拒絕與重試。未逐一覆蓋所有按鈕組合。截圖只反映画面當下的狀態。

## 整合測試與後續驗收

1. 在 web 執行 npm.cmd run build -- --emptyOutDir=false 後，執行 node scripts/band-api.mjs。以獨立 Chrome、模擬 GATT、真實 Express 和記憶體 SQLite 驗證頭帶同步、重新載入、斷訊與恢復、帳號隔離、篩檢、訓練、計畫及進度。測試不會寫入實際使用者資料庫。
2. 檢查 GET /api/users/:uid/training-days。舊版回 404 時部分訓練與計畫功能受限，正式模式不會自動換成模擬資料。檢查 POST /api/users/:uid/sessions 的 id、daysBefore、daysAfter，重新載入後比對紀錄、天數及獎勵。
3. AI 金鑰只放在伺服器。以測試帳號驗證線上回覆、離線摘要及歷史。依新版導覽及逐題問卷校對 tests/e2e 定位器後執行 npm.cmd run test:e2e。
4. 用實體頭帶驗證 BLE、校正及中途斷線。用實機鏡頭驗證 CVA、縮下巴與完整計分，並測手機觸控、低階 GPU、長時間幀率及辨識延遲。這些尚未完成實測。
