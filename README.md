# 智慧型機械性頸部功能障礙篩檢與遊戲化復健輔助系統

智連網專題。用 **IMU 頭帶 + 網頁鏡頭** 量測頸部功能，再用 **頭部操控的復健遊戲** 幫使用者練習，紀錄存在 **本機伺服器的 SQLite 資料庫**，並有 **AI 復健教練**。

> 篩檢與復健輔助工具，不是醫療器材，不能取代醫師或物理治療師的診斷。見 [`docs/clinical/disclaimer.md`](docs/clinical/disclaimer.md)。
> 目前是開發階段：沒有治療師後台、沒有登入（選擇使用者即可），伺服器只接受本機連線。

## 功能

| 類別 | 內容 |
|---|---|
| 篩檢（測量） | 紅旗安全問卷、疼痛 NPRS、NDI 問卷、頸椎活動度六方向、閉眼歸位誤差（JPE）、頭部前傾角（CVA，側拍＋手動微調）、紅黃綠燈報告（可列印 PDF）、只量姿勢的快速檢查 |
| 復健（改善） | 接星星（活動度）、暗中尋寶（本體感覺）、追蝴蝶（動作控制）、縮下巴（深層頸屈肌）；難度依自己的活動度與疼痛自動調整；經驗值、等級、連續天數、徽章、每日任務 |
| 進度與 AI | 趨勢圖（只比較同一量測來源）、CSV 匯出、AI 復健教練（Gemini，金鑰放在本機伺服器；沒設定時用離線摘要） |
| 頭部角度來源 | IMU 頭帶（藍牙）、鏡頭臉部追蹤、鍵盤／滑鼠模擬、虛擬頭帶（MPU6050 誤差模型；沒有硬體也能用） |
| 資料 | 本機伺服器（Node.js + Express）＋ SQLite 檔案，多位使用者（每位組員一個）；可刪除自己的所有資料 |

## 目錄

| 路徑 | 內容 |
|---|---|
| [`server/`](server/) | 本機伺服器：SQLite 資料庫、REST API、提供網頁、AI 教練的 Gemini 代理 |
| [`web/`](web/) | 網頁 App（React + TypeScript + Vite、Three.js、Recharts、MediaPipe）。3D 遊戲需要支援 WebGL 2 的瀏覽器。 |
| [`firmware/`](firmware/) | 頭帶韌體（PlatformIO，XIAO ESP32-C3 + MPU6050；BNO085 版保留但不建議） |
| [`docs/hardware/`](docs/hardware/README.md) | **硬體製作指南**：量測原理、零件、接線、組裝、燒錄、校正、除錯、鋰電池安全 |
| [`docs/`](docs/) | [架構](docs/architecture.md)、[BLE 協定](docs/ble-protocol.md)、[角度計算](docs/angle-math.md)、[資料模型](docs/data-model.md)、[測試](docs/testing.md)、[展示腳本](docs/demo-script.md)、[臨床流程與切點](docs/clinical/protocols.md) |
| `shared/golden-packets.json` | 韌體與網頁共用的 BLE 封包測試資料 |

## 快速開始

請安裝 **Node.js 24**，使用電腦版 Chrome 或 Edge。下載並解壓整個儲存庫，或執行以下指令。

```bash
git clone https://github.com/c111135131/Assistance-System-for-Mechanical-Neck-Disorders.git
cd Assistance-System-for-Mechanical-Neck-Disorders
```

### Windows 一鍵啟動

雙擊 [web/Start-Motion.cmd](web/Start-Motion.cmd)。首次執行需要網路安裝套件，之後會建置前端並啟動本機伺服器。看到啟動訊息後開啟 <http://127.0.0.1:3001/>。使用期間請保留終端機，結束時按 Ctrl+C。

每台電腦會自行建立空白 SQLite 資料庫，GitHub 不含任何使用者紀錄。無需安裝其他資料庫軟體或設定 API 金鑰。若要備份，先關閉伺服器再複製 server/data。不要將資料庫或 .env 加入版本控制。

### 手動啟動與開發

從專案根目錄執行下列指令。首次請在 server 資料夾建立 .env，填入下方兩行。若已有 .env，只需確認這兩個值，保留其他設定。後端未指定埠時預設使用 3000，整合版與 Vite 代理使用 3001。

```dotenv
HOST=127.0.0.1
PORT=3001
```

```bash
cd web
npm install
npm run build -- --emptyOutDir=false
cd ../server
npm install
npm start
```

日常啟動只需在 server 執行 npm start。開發前端時保持後端運作，另開終端機在 web 執行 npm run dev，開啟 <http://localhost:5173/>。只想試用展示資料，可改在 web 執行 npm run dev -- --mode demo --host 127.0.0.1 --port 5183，重新整理即重設。詳見 [前端操作手冊](web/README.md) 和 [語音設定](web/VOICE.md)。

第一次使用：在「你是誰？」頁新增自己的名字（不需要密碼）→ 閱讀並同意 → 到「裝置」頁選一種頭部角度來源：

- **模擬**：鍵盤 ← → 旋轉、↑ ↓ 抬頭低頭、Q / E 側彎。
- **虛擬頭帶**：同樣用鍵盤控制，但資料經過 MPU6050 的誤差模型與藍牙封包，要做裝戴校正；還沒買硬體時可以先體驗真的頭帶的流程與誤差。
- **鏡頭**：用筆電鏡頭追蹤臉部（第一次會下載約 20 MB 的模型）。
- **IMU 頭帶**：做好頭帶後，按「搜尋並連線頭帶」。

資料庫檔案在 `server/data/neckrehab.db`（不進版本控制）；要備份就複製這個檔案（先關掉伺服器）。

## AI 復健教練（選用）

1. 到 [Google AI Studio](https://aistudio.google.com/) 申請免費的 Gemini API 金鑰。
2. 在 `server/.env` 保留 PORT=3001，依照 `server/.env.example` 填入 `GEMINI_API_KEY`（模型預設 `gemini-3.5-flash-lite`）。
3. 重新啟動伺服器，啟動訊息會顯示「AI 教練：Gemini（…）」。

金鑰只放在伺服器，網頁拿不到。系統只把去識別化的統計數字送給 Gemini；免費層送出的內容可能被 Google 用來改善產品。沒有設定金鑰、額度用完或連不上時，AI 教練自動改用「離線摘要」。

## 頭帶

先讀 [`docs/hardware/README.md`](docs/hardware/README.md) 開頭的「頭帶怎麼量測」與 [採購前設計預算](docs/hardware/00-design-budget.md)（為什麼買 MPU6050、模擬算出量得多準），再依序做：買零件 → 接線 → 燒錄（Windows 的 VS Code + PlatformIO）→ 組裝 → 校正與到貨驗收。

## 測試

| 指令 | 內容 | 需要 |
|---|---|---|
| `npm test`（`web/`） | 網頁單元測試（角度數學、篩檢流程、計分、難度、遊戲路徑、資料層、AI 護欄與伺服器代理、BLE 封包） | — |
| `npm run build`（`web/`） | 型別檢查與正式建置 | — |
| `npm test`（`server/`） | 伺服器 API 測試（使用者、篩檢、訓練、欄位檢查、交易、刪除、Gemini 代理、資料庫持久化） | — |
| `node scripts/band-api.mjs`（`web/`） | 模擬藍牙封包，連接 Express 及記憶體 SQLite 驗證儲存、校正與帳號隔離 | 先建置前端、安裝後端依賴與 Chrome |
| `npm run test:e2e`（`web/`） | 端對端：啟動本機伺服器（暫存資料庫）、用模擬來源走完篩檢與一局遊戲、確認資料寫進 SQLite | 先 `npm run build`、`npx playwright install chromium` |
| `npm run sim:budget`（`web/`） | 採購前模擬：虛擬頭帶跑真正的量測程式，結果寫到 `docs/hardware/sim/`（約 15–25 分鐘） | — |
| `pio test -e native`（`firmware/`） | 韌體封包與電量換算 | PlatformIO |

細節見 [`docs/testing.md`](docs/testing.md)。

## 已知限制

- Web Bluetooth 只支援電腦版 Chrome／Edge 與 Android Chrome；iPhone、Safari、Firefox 請改用鏡頭模式。
- 單顆 IMU 量的是「頭在空間中的角度」，抓不到同平面的軀幹代償；量測時要背靠椅背，鏡頭開著時可另外檢查肩膀。
- 鏡頭模式轉頭超過約 ±60° 會低估，報告會標示「鏡頭估計」，趨勢只比同一來源。
- 開發階段沒有登入：同一台電腦的人都看得到所有使用者的資料；伺服器預設只接受本機連線。
- NDI 有版權，目前題目是工作翻譯，正式使用前要取得授權並改用驗證過的繁中版（[說明](docs/clinical/ndi-license-note.md)）。
- 尚未經臨床驗證；硬體零件尚未購買，韌體只在編譯與單元測試層級驗證過。準確度目前是採購前模擬的預測，到貨後要用裝置頁的到貨驗收確認。