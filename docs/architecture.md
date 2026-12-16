# 系統架構

```
[IMU 頭帶] XIAO ESP32-C3 + MPU6050（DMP 四元數；BNO085 版保留但不建議，見 docs/hardware/00-design-budget.md）
   │ BLE notify：16 bytes／筆，預設 50 Hz（docs/ble-protocol.md）
   ▼
[網頁 App]（Chrome，http://localhost）
   ├ HeadPoseSource：BLE 頭帶 / 鏡頭（MediaPipe Face Landmarker）/ 模擬 / 虛擬頭帶（MPU6050 誤差模型）/ 重播（只用於測試）
   ├ PoseHub + PoseProcessor：裝戴校正、歸零、臨床角度、10 秒緩衝（docs/angle-math.md）
   ├ 篩檢流程（ROM、JPE 是純 reducer）＋ CVA 工具（MediaPipe Pose Landmarker）→ 報告
   ├ 遊戲（Phaser 3）→ 訓練紀錄 → 難度規則
   ├ AI 教練（規則挑下一次訓練；LLM 只負責白話說明）
   └ 進度圖表
   │ HTTP（REST，同一台電腦）：只送每次的摘要
   ▼
[本機伺服器] Node.js + Express（server/）
   ├ SQLite 資料庫檔案（Node 內建 node:sqlite）
   ├ 提供建置好的網頁（web/dist）
   └ Gemini 代理：金鑰只在伺服器 ──HTTPS──► Google Gemini API（選用）
```

## 程式目錄

| 路徑 | 內容 |
|---|---|
| `firmware/` | 頭帶韌體（PlatformIO）、封包單元測試、`tools/ble_sniff.py` |
| `shared/golden-packets.json` | BLE 封包黃金測試資料，韌體與網頁共用 |
| `server/src/` | `db.ts`（資料表與遷移）、`store.ts`（存取）、`validate.ts`（寫入檢查）、`app.ts`（API）、`gemini.ts`（AI 代理） |
| `web/src/core/` | 四元數、角度、濾波、PoseHub |
| `web/src/devices/` | 各種姿態來源（ble、camera、mock、virtual、replay）、錄製、到貨驗收判定 |
| `web/src/sim/` | 採購前模擬：虛擬受試者、虛擬 MPU6050、藍牙連線模型，驅動真正的量測程式（`npm run sim:budget`） |
| `web/src/screening/` | 紅旗、NDI、ROM、JPE、CVA、報告 |
| `web/src/training/` | 難度規則、經驗值、連續天數、每日任務、訓練流程、下次訓練建議 |
| `web/src/games/` | Phaser 遊戲與頭部游標 |
| `web/src/data/` | 資料存取（`apiRepo.ts` 呼叫本機伺服器）、CSV 匯出 |
| `web/src/ai/` | AI 教練（工具、規則、數字查核、伺服器代理用戶端） |
| `web/src/ui/` | 頁面與元件 |
| `docs/` | 硬體製作指南、BLE 協定、角度計算、臨床流程 |

## 為什麼這樣分工

- **即時計算在瀏覽器（Edge）**：遊戲每一幀都要最新角度；影像不離開使用者的電腦。
- **資料在本機伺服器（SQLite）**：不需要雲端帳號與費用；資料是一個檔案，好備份、好檢查；寫入前由伺服器檢查欄位，紀錄與使用者的進度在同一個交易寫入。
- **只存摘要**：原始 50 Hz 資料不進資料庫，需要時在裝置頁錄成本機 JSON 檔。
- **AI 金鑰放伺服器**：網頁拿不到金鑰；伺服器限制每分鐘呼叫次數；送出的只有去識別化的統計數字。
- **BLE 而不是 Wi-Fi／MQTT**：頭帶就在電腦旁邊，BLE 延遲低、比 Wi-Fi 省電、穿戴時不用設定 Wi-Fi、不必另外架 MQTT broker；Web Bluetooth 讓網頁直接連頭帶（http://localhost 屬於安全來源，藍牙與鏡頭都能用）。MQTT 留給「頭帶不經電腦直接上傳」的未來功能。
- **開發階段沒有登入與治療師後台**：伺服器預設只綁定 127.0.0.1，其他電腦連不進來；使用者在網頁上選擇自己。之後若要給治療師用，再加登入、權限與後台。
