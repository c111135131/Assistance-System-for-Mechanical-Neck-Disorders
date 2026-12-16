// 硬體腳位與韌體參數。接線圖見 docs/hardware/02-wiring.md。
#pragma once

#include <stdint.h>

// ---- 韌體資訊 ----
#define FW_VERSION "0.1.0"
#define DEVICE_NAME_PREFIX "NeckBand-"

// ---- 腳位（Seeed XIAO ESP32-C3）----
// 刻意避開 strapping 腳 GPIO2/8/9 與 UART0 TX（GPIO21，開機時會輸出開機訊息）。
constexpr int PIN_I2C_SDA = 6;      // D4
constexpr int PIN_I2C_SCL = 7;      // D5
constexpr int PIN_IMU_RST = 5;      // D3，BNO085 RST（低電位重置）
constexpr int PIN_IMU_INT = 10;     // D10，BNO085 INT（選配；沒接也能動，只是改成定時輪詢）
constexpr int PIN_VIBRATION = 4;    // D2，經 1 kΩ 接 NPN 基極
constexpr int PIN_BATTERY_ADC = 3;  // D1，ADC1_CH3，電池分壓中點（2 × 220 kΩ）

// ---- I2C ----
// BNO085 會做 clock stretching；遇到偵測不到或常常卡住，可改成 100000 試試（見 06-troubleshooting）。
constexpr uint32_t I2C_CLOCK_HZ = 400000;
// I2C 傳輸逾時（毫秒），給 clock stretching 足夠時間
constexpr uint16_t I2C_TIMEOUT_MS = 50;

// ---- IMU ----
constexpr uint8_t DEFAULT_RATE_HZ = 50;
// INT 沒有拉低時，最多每隔多久還是去讀一次（微秒）
constexpr uint32_t IMU_POLL_INTERVAL_US = 2000;
// 串流中超過這麼久沒有新資料，就判定 IMU 卡住並重置
constexpr uint32_t IMU_STALL_TIMEOUT_MS = 1000;
// IMU 失效時，每隔多久嘗試重新初始化
constexpr uint32_t IMU_RETRY_INTERVAL_MS = 3000;
// IMU 失效時，串流中每隔多久送一筆帶「IMU 錯誤」旗標的封包，讓網頁知道是感測器的問題而不是藍牙斷線
constexpr uint32_t IMU_ERROR_PACKET_INTERVAL_MS = 200;

// ---- 電池 ----
constexpr uint32_t BATTERY_SAMPLE_INTERVAL_MS = 5000;
constexpr uint32_t BATTERY_NOTIFY_INTERVAL_MS = 30000;
constexpr float BATTERY_DIVIDER_RATIO = 2.0f;  // 220k / (220k + 220k) 的倒數
constexpr float BATTERY_EMA_ALPHA = 0.3f;
constexpr uint8_t BATTERY_LOW_PERCENT = 15;    // ≤ 15 % 設低電量旗標
constexpr uint8_t BATTERY_CLEAR_PERCENT = 20;  // ≥ 20 % 才解除
// 量到的電池電壓低於這個值，視為「沒有接分壓電阻」，不設低電量旗標
constexpr uint32_t BATTERY_PRESENT_MIN_MV = 2500;

// 有沒有接電池與 D1 的分壓電阻。開發階段用 USB 供電、沒接分壓，D1 是空接腳，讀值是亂的：
// 設 0 就不量電池（電量回報 0、不設低電量旗標）。改無線、焊好分壓電阻後改成 1，
// 或在 platformio.ini 的 build_flags 加 -DBATTERY_FITTED=1。
#ifndef BATTERY_FITTED
#define BATTERY_FITTED 0
#endif

// ---- BLE ----
constexpr int8_t BLE_TX_POWER_DBM = 9;  // 戴在後腦勺，頭部會吸收訊號，所以開大一點
// 連線後請求的連線間隔（單位 1.25 ms）：12 = 15 ms、24 = 30 ms
constexpr uint16_t BLE_CONN_INTERVAL_MIN = 12;
constexpr uint16_t BLE_CONN_INTERVAL_MAX = 24;
constexpr uint16_t BLE_CONN_LATENCY = 0;
constexpr uint16_t BLE_SUPERVISION_TIMEOUT = 400;  // 單位 10 ms，= 4 秒

// ---- 序列埠 ----
constexpr uint32_t SERIAL_BAUD = 115200;
