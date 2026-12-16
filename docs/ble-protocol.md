# 頭帶 BLE 協定（版本 1）

韌體 `firmware/include/protocol.h` 與網頁 `web/src/devices/ble/protocol.ts` 都以這份文件為準；改任何一邊都要同步改另一邊和這份文件。
封包的黃金測試資料在 `shared/golden-packets.json`，韌體與網頁的單元測試都用它。

## 廣播

| 項目 | 值 |
|---|---|
| 裝置名稱 | `NeckBand-XXXX`（XXXX = 藍牙 MAC 最後 2 bytes，大寫十六進位） |
| 廣播內容 | 128-bit 服務 UUID 放在廣播封包，名稱放在 scan response |
| 配對 | 不配對、不加密（避免 Windows 跳出配對視窗） |

## GATT

UUID 一律小寫（Web Bluetooth 要求）。

| 項目 | UUID | 屬性 |
|---|---|---|
| 頭帶服務 | `3480a55b-0001-4073-b4b4-4cfdc7e48fa0` | — |
| Pose（姿態） | `3480a55b-0002-4073-b4b4-4cfdc7e48fa0` | NOTIFY |
| Control（控制） | `3480a55b-0003-4073-b4b4-4cfdc7e48fa0` | WRITE（有回應） |
| Info（資訊） | `3480a55b-0004-4073-b4b4-4cfdc7e48fa0` | READ |
| 電池服務 | `0x180F` / 電量特徵 `0x2A19` | READ + NOTIFY（每 30 秒），uint8 百分比；USB 供電版（`BATTERY_FITTED` = 0）固定為 0 |

## Pose 封包（16 bytes，little-endian）

一次 notify 一筆。16 bytes 小於預設 ATT 可用的 20 bytes，所以不必協商 MTU。

| 位移 | 型別 | 欄位 | 說明 |
|---|---|---|---|
| 0 | u8 | `version` | 固定 `0x01` |
| 1 | u8 | `flags` | bit0–1：感測器精度 0–3（BNO085：晶片自己的精度估計；MPU6050：開機校正做到哪一步，3 = 陀螺儀＋加速度計、2 = 只有陀螺儀、1 = 沒校正）；bit2：低電量；bit3：IMU 錯誤；bit4–7：保留為 0 |
| 2 | u16 | `seq` | 每筆加 1，溢位回到 0；用來算掉包 |
| 4 | u32 | `tMs` | 裝置開機後的毫秒數（`millis()`），速度一律用它計算 |
| 8 | i16 | `qw` | 四元數 w，Q14 格式（實際值 = 整數 / 16384） |
| 10 | i16 | `qx` | 四元數 x |
| 12 | i16 | `qy` | 四元數 y |
| 14 | i16 | `qz` | 四元數 z |

- 四元數是 Hamilton 慣例，`q` 把感測器座標的向量轉到世界座標：`v_world = q · v_sensor · q*`。世界座標的 z 軸朝上（與重力相反）。
- BNO085 的 SH-2 輸出順序是 i, j, k, real，韌體要重排成 w, x, y, z。
- 編碼：`round(value × 16384)`，四捨五入時 0.5 遠離 0，再截到 [−32768, 32767]。

## Control 指令

第 0 個 byte 是指令碼，後面是參數（little-endian）。

| 指令碼 | 名稱 | 參數 | 動作 |
|---|---|---|---|
| `0x01` | SET_RATE | u8 Hz（25、50、100） | 設定 IMU 回報與 notify 頻率；其他值忽略 |
| `0x02` | VIBRATE | u8 樣式（1 短、2 兩短、3 長）、u16 毫秒 | 震動提示；毫秒為 0 時用樣式預設長度 |
| `0x03` | STREAM | u8（0 停、1 開） | 開關姿態串流 |
| `0x04` | SAVE_CAL | — | BNO085：儲存動態校正（DCD）；MPU6050：把目前的加速度計偏移存進快閃記憶體（平放校正成功時也會自動存；加速度計還沒校正過時拒絕） |
| `0x05` | IDENTIFY | — | 震動 3 次，用來確認連到哪一條頭帶 |
| `0x06` | SLEEP | — | 進入深度睡眠（按 RESET 喚醒） |
| `0x7F` | REBOOT | — | 重新開機 |

韌體在寫入回呼裡只把指令放進佇列，主迴圈再處理；不在 BLE 回呼裡做耗時動作。

## Info 內容

UTF-8 JSON 字串，例如：

```json
{"proto":1,"fw":"0.1.0","imu":"MPU6050","hz":50,"drops":0}
```

`drops` 是 notify 失敗的累計次數。

## 時間與連線

- 網頁收到資料時立刻解析 `DataView`（瀏覽器可能重用緩衝區）。
- 裝置時間對應到本機時間：`offset = 最近 2 秒內 (到達時間 − tMs) 的最小值`。
- 500 ms 沒收到資料就標示「訊號中斷」，遊戲暫停。
- 斷線後用同一個 `BluetoothDevice` 物件以指數退避自動重連，不需要再跳出選擇視窗。
- 預設 50 Hz；裝置頁顯示實測頻率與掉包率，掉包 < 1% 才建議切到 100 Hz。
