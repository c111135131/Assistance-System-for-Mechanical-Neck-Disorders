# 頭帶韌體（XIAO ESP32-C3 + MPU6050；BNO085 版保留但不建議）

完整的零件、接線、組裝、燒錄、校正與除錯說明在 [`docs/hardware/`](../docs/hardware/README.md)。
BLE 協定規格在 [`docs/ble-protocol.md`](../docs/ble-protocol.md)，韌體端的對應定義在 `include/protocol.h`。

## 快速指令（在 `firmware/` 資料夾）

| 做什麼 | 指令 |
|---|---|
| 編譯 MPU6050 版（預設） | `pio run -e xiao_mpu6050` |
| 編譯 BNO085 版（不建議，見下方） | `pio run -e xiao_bno085` |
| 燒錄 + 開序列埠 | `pio run -e xiao_mpu6050 -t upload -t monitor` |
| 電腦上跑單元測試 | `pio test -e native`（需要 gcc） |
| 黃金測試資料改了之後 | `python tools/gen_golden.py`（`--check` 只檢查） |
| BLE 頻率／掉包測試（Windows） | 在 repo 根目錄：`uv run firmware/tools/ble_sniff.py --rate 50 --seconds 600` |

只支援 PlatformIO（VS Code 擴充功能）；Arduino IDE 不是支援的方式，函式庫版本與腳位設定都在 `platformio.ini` 和 `include/config.h`。

## 兩種 IMU

| env | 感測器 | 狀態 |
|---|---|---|
| `xiao_mpu6050` | MPU6050（GY-521，I2C 0x68），用 electroniccats/MPU6050 1.4.5 的 MotionApps 2.0 DMP 四元數 | **預設**，目前採購的就是這個 |
| `xiao_bno085` | BNO085（I2C 0x4A／0x4B），Game Rotation Vector | 保留但不建議：BNO085 的 I2C 需要 clock stretching，和 ESP32-C3 搭配有失敗案例；要用請改走 SPI（需另外接線與改韌體，目前沒有實作），也超出目前預算。理由與來源見 [`docs/hardware/01-bom.md`](../docs/hardware/01-bom.md) 第六節 |

### MPU6050 版的行為（`src/imu/Mpu6050Source.cpp`）

- **DMP 輸出頻率 100 Hz**（由程式碼推算，待實機確認）：`dmpInitialize()` 設定 `setRate(4)`、DLPF 42 Hz → 取樣率 1 kHz ÷ (1 + 4) = 200 Hz；DMP 記憶體裡的 FIFO 除頻值 `MPU6050_DMP_FIFO_RATE_DIVISOR` = 1 → 200 ÷ (1 + 1) = 100 Hz。韌體用「每 N 筆送 1 筆」降頻：100 Hz → 每筆、50 Hz → 每 2 筆、25 Hz → 每 4 筆。
- **開機校正**（建議做法：第一次平放開機一次，之後每次直立放桌上開機；步驟見 [`docs/hardware/05-calibration-and-bench-test.md`](../docs/hardware/05-calibration-and-bench-test.md) 的 (b)）：
  1. 先從快閃記憶體（Preferences 命名空間 `mpu6050`，鍵 `ax`／`ay`／`az`）讀回存過的加速度計偏移。
  2. 陀螺儀零點：用 `getMotion6()` 讀 200 筆（約 0.5 秒），三軸峰對峰都小於 **16 LSB**（±2000 °/s 量程下約 1 °/s；拿在手上不會過）才算靜止。不靜止就重試，最多 30 次（約 15 秒），每 4 次在序列埠提示一次；一直不靜止就不校正（精度 1），提示放桌上後按 RESET。靜止時把平均值寫進陀螺儀偏移暫存器，再各量 100 筆修正 2 輪，沒有變好就還原。
  3. 加速度計：只有元件面朝上平放（X、Y < 0.1 g）時才校正，成功就**自動存進快閃記憶體**。
  4. 精度：3 = 陀螺儀＋加速度計（剛校正或之前存的）、2 = 只有陀螺儀（還沒存過加速度計）、1 = 沒校正。
  - 為什麼平常直立開機：陀螺儀零點隨重力方向變化（規格書 0.1 °/s 每 g），在戴著的方向量零點比較準（採購前模擬，見 `docs/hardware/00-design-budget.md` 第 4 節）。
  - 等靜止時藍牙還沒開始廣播（`setup()` 先初始化 IMU 再初始化 BLE），所以開機沒放穩時，藍牙最多晚約 15 秒才出現。
- **重新初始化不重新校正**：串流卡住時主迴圈會呼叫 `recover()`（晶片 reset ＋ 重新 `begin()`）。這時頭帶多半戴在頭上，所以會改寫回開機時的偏移值；開機時沒校正成功的話維持精度 1，直到在桌上重新開機。（開機時根本沒偵測到感測器的話，第一次偵測到時才校正。）
- **SAVE_CAL**（序列埠 `c`／網頁「儲存感測器校正」）：把**目前的**加速度計偏移存進快閃記憶體。精度 2（還沒校正過加速度計）時存進去的是未校正的值，之後開機會顯示精度 3，所以那時不要按。

### 電池量測開關 `BATTERY_FITTED`

`include/config.h` 的 `BATTERY_FITTED` 預設是 0：開發版用 USB 供電、D1 沒接分壓電阻（空接，讀值是亂的），所以不量電池——電量回報 0%、不設低電量旗標，序列埠 `i` 顯示「USB 供電版，不量電池」。改無線、焊好電池分壓電阻後改成 1（或在 `platformio.ini` 的 `build_flags` 加 `-DBATTERY_FITTED=1`），重新燒錄。

## 程式結構

```
include/config.h        腳位、預設 50 Hz、名稱前綴、韌體版本
include/protocol.h      UUID、封包格式、指令碼（與 docs/ble-protocol.md 一致）
src/main.cpp            主迴圈
src/imu/                IMU 介面與 MPU6050 / BNO085 實作
src/ble/BleLink.*       NimBLE 周邊、電池服務、指令佇列
src/haptics/Vibration.* 非阻塞震動樣式（震動馬達晚點再裝；沒接也不影響）
src/power/              電池分壓量測、電壓→百分比查表（BATTERY_FITTED = 1 時才量）
src/proto/Packet.*      16 bytes 封包編解碼（純函式，native 測試）
test/                   Unity 單元測試
tools/                  gen_golden.py、ble_sniff.py
```
