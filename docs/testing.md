# 測試與驗證狀態

更新日期：2026-10-17（改為本機伺服器＋SQLite、主要感測器改為 MPU6050、加入採購前模擬之後重新驗證）。

## 已通過

| 項目 | 指令 | 結果 |
|---|---|---|
| 網頁單元測試 | `npm test`（`web/`） | 24 個檔案、218 個測試全部通過 |
| 型別檢查與正式建置 | `npm run build`（`web/`）；`npm run typecheck`（`server/`） | 通過 |
| 伺服器 API 測試 | `npm test`（`server/`） | 9 個測試通過：使用者、篩檢與訓練寫入（交易）、欄位檢查、刪除使用者連同紀錄、頭帶與 AI 紀錄、Gemini 代理（帶金鑰、原樣回傳、每分鐘上限）、資料庫關掉再開資料還在 |
| 端對端（模擬來源＋本機伺服器） | `npm run test:e2e`（`web/`） | 2 個測試通過（約 5.4 分鐘）。① 新增使用者 → 同意 → 裝置軸向檢查 → 完整篩檢（活動度 6 方向、閉眼歸位 12 次；CVA 因假鏡頭略過）→ 一局接星星 → 進度與 AI 教練離線摘要 → 用 API 確認 SQLite 裡有 1 筆篩檢、1 筆訓練、1 筆教練紀錄。② 虛擬頭帶（MPU6050 誤差模型＋藍牙封包）在瀏覽器完成兩步裝戴校正，歸零後轉 45° 量到 40–50°（這次 47°） |
| 韌體編譯 | `pio run -e xiao_mpu6050`（預設）、`pio run -e xiao_bno085` | 通過，自己的程式沒有警告；MPU6050 版 Flash 40.2%、RAM 7.4% |
| 韌體單元測試 | `pio test -e native` | 14 個測試通過（封包 8、電量 6） |
| 採購前模擬 | `npm run sim:budget`（`web/`，約 20 分鐘） | MPU6050 建議做法通過所有決策門檻；同一個種子重跑兩次，`docs/hardware/sim/results.csv` 的數字相同 |
| 封包黃金資料一致 | `python firmware/tools/gen_golden.py --check`；網頁 `protocol.test.ts` | 韌體與網頁對同一份 `shared/golden-packets.json` 編解碼一致 |

## 網頁單元測試涵蓋

| 檔案 | 測試數 | 重點 |
|---|---|---|
| `core/math/headAngles.test.ts` | 23 | 四元數運算、臨床角度正負號、水平飄移只影響旋轉、兩步裝戴校正（隨機方向還原誤差 < 1°）、鏡頭矩陣方向、夾角不受 Q14 量化影響 |
| `core/pose/PoseProcessor.test.ts` | 2 | 旋轉刻度修正、緩慢轉動時角速度不被 Q14 量化放大 |
| `screening/rom/romMachine.test.ts` | 17 | 合成軌跡：狀態轉換、峰值 ±0.5°、每種無效情況（偏離平面、太快、沒回正中、數值過大、訊號中斷、軀幹代償） |
| `screening/jpe/jpeMachine.test.ts` | 11 | 閉眼期間不給回饋、誤差計算、無效與重做 |
| `screening` 其他（報告、ROM 計分、軀幹檢查、CVA、NDI、紅旗） | 41 | 燈號切點、NDI 分級邊界與缺題、CVA 面向左右同值、肩膀代償 |
| `screening/cva/chinTuckMetric.test.ts` | 10 | 縮下巴指標、整個人前後移動不誤判、低頭防呆 |
| `training/*.test.ts` | 36 | 難度階梯與疼痛規則、提前停止不因表現降級、經驗值與連續天數（台北時間跨午夜）、每日任務 |
| `games/*.test.ts` | 11 | 頭部游標以本人活動度為增益、路徑連續且不超出範圍 |
| `data/data.test.ts` | 9 | 資料存取替身（多位使用者、交易語意）、CSV 逸出 |
| `ai/*.test.ts` | 27 | 去識別化、數字查核護欄、紅旗與疼痛短路、離線摘要、下次訓練規則（不重複調整難度、NDI 上限）、伺服器代理用戶端（thoughtSignature 原樣保留） |
| `devices/ble/protocol.test.ts` | 13 | 黃金封包、Q14 四捨五入、掉包計算、控制指令 |
| `devices/virtual/VirtualHeadbandSource.test.ts` | 2 | 虛擬頭帶約 50 Hz 送達、精度欄位與韌體一致、轉頭時姿態跟著變 |
| `devices/acceptance.test.ts` | 4 | 靜置飄移：斜率換算、6 °/分門檻、中途被碰到、時間不夠 |
| `sim/sim.test.ts` | 12 | 最小加加速度曲線、虛擬 IMU（刻度誤差、開機校正）、重跑結果相同、理想感測器誤差 ≤ 0.5°、零點變化越大誤差越大、拿在手上開機不合格、MPU6050 建議做法通過採購門檻 |

## 尚未驗證

| 項目 | 原因 | 怎麼做 |
|---|---|---|
| 實際呼叫 Gemini | 需要 Google AI Studio 金鑰；目前只用假的 Gemini 回應測過代理與用戶端 | 在 `server/.env` 填金鑰，進度頁按「今天練得怎麼樣？」，摘要標籤應為「AI 摘要」 |
| 真實鏡頭的臉部姿態正負號 | 自動測試用的是假鏡頭（沒有人臉） | 裝置頁選「鏡頭」，做軸向檢查三個動作都要打勾 |
| CVA 側拍工具、縮下巴遊戲 | 同上 | 側身入鏡、凍結畫面、拖曳兩點，量 3 次 |
| 頭帶硬體（藍牙連線、頻率、掉包、角度準確度、飄移、開機校正） | 零件尚未購買；目前只有採購前模擬的預測 | 照 `docs/hardware/05-calibration-and-bench-test.md` 的到貨驗收（網頁裝置頁有靜置飄移測試與旋轉刻度檢查） |
| 使用者體驗、Bland–Altman、再測信度 | 需要受試者 | 見第二階段報告第十節 |

## 在 WSL 執行端對端測試

WSL 預設沒有 Chromium 需要的 `libnss3`、`libnspr4`、`libasound` 與中文字型。沒有 sudo 時可以用 `apt-get download` 下載套件、`dpkg -x` 解壓到自己的資料夾，再設定：

```bash
export LD_LIBRARY_PATH=<解壓路徑>/usr/lib/x86_64-linux-gnu
export FONTCONFIG_FILE=<自訂 fonts.conf，加入中文字型資料夾>
npx playwright test
```

在 Windows 上直接執行則不需要這些步驟。
