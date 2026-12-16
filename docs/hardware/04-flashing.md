# 04 燒錄韌體（Windows + VS Code + PlatformIO）

> **只支援這個方式。** 不要用 Arduino IDE 開這個專案：函式庫版本、腳位、編譯選項都寫在 `firmware/platformio.ini` 與 `firmware/include/config.h`，Arduino IDE 讀不到，編出來的東西不一樣。
>
> **不要在 WSL 裡燒錄。** WSL 預設看不到 USB 裝置（要另外裝 usbipd-win 才行），也沒有藍牙。請直接在 Windows 上操作。

## 一、安裝（只要做一次）

1. 安裝 [Visual Studio Code](https://code.visualstudio.com/)。
2. 開啟 VS Code → 左側「擴充功能」（四個方塊的圖示）→ 搜尋 **PlatformIO IDE** → 安裝。
   - 它會自己下載 PlatformIO Core（需要幾分鐘），右下角會顯示進度；裝好後會要求重新啟動 VS Code。
   - 左側會多一個「螞蟻頭」圖示，那就是 PlatformIO。
3. （選配）安裝 VS Code 擴充功能 **Teleplot**，之後可以畫即時曲線（見 [05](05-calibration-and-bench-test.md)）。

## 二、開啟韌體專案

1. VS Code →「檔案」→「開啟資料夾」→ 選 repo 裡的 **`firmware`** 資料夾（裡面要看得到 `platformio.ini`）。
   - **要開 `firmware`，不是 repo 最外層**，否則 PlatformIO 找不到專案。
2. 第一次開啟時 PlatformIO 會下載 ESP32 工具鏈與函式庫（幾百 MB），**可能要 10–20 分鐘**，請保持網路連線、耐心等右下角的進度跑完。
3. 選擇要編譯的版本（env）：
   - 畫面最下方的藍色狀態列有一個 `env:...` 的按鈕，點它，選：
     - **`env:xiao_mpu6050`**：MPU6050（GY-521），**預設就是這個**，也是目前採購的感測器。
     - `env:xiao_bno085`：BNO085，**不建議**（和 ESP32-C3 走 I2C 有已知問題，見 [01](01-bom.md) 第六節）。
     - `env:native`：只在電腦上跑單元測試，**不能燒錄**。
   - 或在左側 PlatformIO 面板 → PROJECT TASKS → 展開 `xiao_mpu6050` → General，裡面有 Build、Upload、Monitor。

> 路徑有中文（例如 `智連網專題`）在繁體中文版 Windows 上通常沒問題。如果編譯出現亂碼路徑或「找不到檔案」，見 [06 除錯](06-troubleshooting.md) 的「中文路徑」一節。

## 三、編譯、燒錄、看序列埠

| 動作 | 狀態列按鈕 | 等同指令（PlatformIO 終端機） |
|---|---|---|
| 編譯 | ✓（勾勾） | `pio run -e xiao_mpu6050` |
| 燒錄 | →（右箭頭） | `pio run -e xiao_mpu6050 -t upload` |
| 序列埠監看 | 插頭圖示 | `pio device monitor` |

步驟：
1. 先按 **✓ 編譯**，最後要看到綠色 `SUCCESS`，以及 RAM / Flash 使用量。
2. 用 **能傳資料的 USB-C 線** 把 XIAO 接到電腦。**插上就會開機，開機的頭幾秒韌體會做 MPU6050 的校正**：插線前先把板子放在桌上——**第一次平放（晶片朝上）**，之後**直立**（和戴在後腦同方向），插好後約 3–5 秒內不要碰（[05](05-calibration-and-bench-test.md) 的 (b)）。沒放穩的話韌體會等它靜止，最多約 15 秒，這段時間藍牙還不會出現。
   - 很多 USB-C 線（尤其是隨行動電源附的）**只能充電不能傳資料**，這是燒錄失敗最常見的原因。換一條接手機能看到檔案的線。
   - XIAO ESP32-C3 用晶片內建的 USB，**不需要另外裝驅動程式**（Windows 10/11）。插上後在「裝置管理員 → 連接埠 (COM 和 LPT)」會出現「USB 序列裝置 (COMx)」。
3. 按 **→ 燒錄**。看到 `Hard resetting via RTS pin...` 和 `SUCCESS` 就完成了。
4. 按 **插頭圖示** 開序列埠監看（速率 115200，已設定在 `platformio.ini`）。
   - 開機訊息在監看視窗打開前就印完了：按一下 XIAO 上的 **RESET 鍵（R）** 就會重新印出（按完手立刻離開，讓板子靜止做校正）：
     ```
     [MPU6050] 開機偏移校正完成（精度 3）
     [開機] NeckBand-1A2B  韌體 0.1.0  IMU MPU6050：已偵測到
     序列埠指令（輸入單一字母）：
       p  開/關 CSV 輸出 ...
     ```
     第一次平放開機時，前面還會多一行 `[MPU6050] 平放：加速度計已校正並存起來；之後請直立放在桌上開機`。拿在手上開機會看到 `[MPU6050] 等待靜止才能校正零點…`，放到桌上就會繼續。
   - `NeckBand-1A2B` 的後四碼每片板子不同，**記下來**，之後在網頁選裝置時用得到。多條頭帶時貼在盒子上。
   - 在監看視窗輸入 `i` 顯示狀態、`h` 顯示說明（PlatformIO 的監看視窗按下按鍵就會送出）。
   - 一次只能有一個程式打開 COM 埠：燒錄前、或要用 Teleplot / Arduino Serial Plotter 之前，**先關掉監看視窗**（在監看終端機按 `Ctrl+C`）。

## 四、燒錄失敗：BOOT 鍵手動進入燒錄模式

如果出現 `Failed to connect to ESP32-C3`、`No serial data received`、找不到 COM 埠等錯誤：

1. 先換一條 USB-C 線、換一個 USB 孔（不要接 USB Hub）再試。
2. 還是不行就**手動進入燒錄模式**：
   1. 拔掉 USB。
   2. **按住 BOOT 鍵（B）不放**。
   3. 插上 USB。
   4. 放開 BOOT 鍵。（此時板子在燒錄模式，COM 埠編號可能改變。）
   5. 按 → 燒錄。
   6. 燒完後**按一下 RESET 鍵（R）**，新程式才會開始執行。
3. 頭帶收到 SLEEP（深度睡眠）指令之後，USB 也會消失：按 RESET 叫醒再燒。
4. 電腦接了好幾個 COM 裝置、選錯埠：可以暫時在 `platformio.ini` 的 env 裡加一行 `upload_port = COM5`（換成你的埠號；**不要 commit**）。

> 電路接錯（例如把東西接到 D8、D9 這種 strapping 腳）也會造成時好時壞的燒錄失敗。先把 IMU 等外部電路拔掉，只留 XIAO 試試看。

## 五、確認燒錄成功

- [ ] 序列埠看到 `[開機] NeckBand-XXXX ... IMU MPU6050：已偵測到`
- [ ] 輸入 `i`，看到 `BLE 廣播中`；電池那一行顯示 `（USB 供電版，不量電池）`（開發版正常）
- [ ] （加了震動馬達之後）開機時馬達短震一下
- [ ] 手機裝 **nRF Connect**（Android / iOS 都有），掃描看得到 `NeckBand-XXXX`
- [ ] 用 Chrome / Edge 開網頁，「裝置」頁能連上並看到即時角度

## 六、（選配）電腦上的單元測試

`pio test -e native` 會在電腦上測試封包編碼與電池查表，不需要硬體。Windows 需要另外安裝 gcc（例如 MSYS2 的 mingw-w64）並加入 PATH；沒有裝也完全不影響燒錄。
這些測試用的黃金資料來自 `shared/golden-packets.json`，改了那個檔之後要執行 `python firmware/tools/gen_golden.py` 重新產生 `firmware/test/test_packet/golden.h`。

上一步：[03 組裝](03-assembly.md)　下一步：[05 校正與台架測試](05-calibration-and-bench-test.md)
