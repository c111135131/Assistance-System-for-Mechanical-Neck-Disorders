// 頭帶 BLE 協定（版本 1）—— 韌體端唯一的定義來源。
// 規格以 docs/ble-protocol.md 為準；改這裡要同步改那份文件與 web/src/devices/ble/protocol.ts。
// 這個檔案不能引用 Arduino，原生單元測試（env native）也會用到。
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace proto {

constexpr uint8_t kProtocolVersion = 1;

// ---- GATT UUID（一律小寫，Web Bluetooth 要求）----
constexpr const char* kServiceUuid = "3480a55b-0001-4073-b4b4-4cfdc7e48fa0";
constexpr const char* kPoseCharUuid = "3480a55b-0002-4073-b4b4-4cfdc7e48fa0";     // NOTIFY
constexpr const char* kControlCharUuid = "3480a55b-0003-4073-b4b4-4cfdc7e48fa0";  // WRITE（有回應）
constexpr const char* kInfoCharUuid = "3480a55b-0004-4073-b4b4-4cfdc7e48fa0";     // READ，JSON
constexpr uint16_t kBatteryServiceUuid16 = 0x180F;
constexpr uint16_t kBatteryLevelCharUuid16 = 0x2A19;  // READ + NOTIFY，uint8 百分比

// ---- Pose 封包：16 bytes，little-endian ----
constexpr size_t kPosePacketSize = 16;
constexpr size_t kOffsetVersion = 0;  // u8，固定 0x01
constexpr size_t kOffsetFlags = 1;    // u8
constexpr size_t kOffsetSeq = 2;      // u16
constexpr size_t kOffsetTimeMs = 4;   // u32，millis()
constexpr size_t kOffsetQw = 8;       // i16 Q14
constexpr size_t kOffsetQx = 10;      // i16 Q14
constexpr size_t kOffsetQy = 12;      // i16 Q14
constexpr size_t kOffsetQz = 14;      // i16 Q14

// flags 位元
constexpr uint8_t kFlagAccuracyMask = 0x03;  // bit0–1：感測器精度 0–3
constexpr uint8_t kFlagLowBattery = 0x04;    // bit2
constexpr uint8_t kFlagImuError = 0x08;      // bit3
// bit4–7 保留，一律為 0
constexpr uint8_t kFlagReservedMask = 0xF0;

// Q14：實際值 = 整數 / 16384
constexpr float kQ14Scale = 16384.0f;

// ---- Control 指令碼（第 0 個 byte）----
enum Opcode : uint8_t {
  kOpSetRate = 0x01,   // u8 Hz：25、50、100，其他值忽略
  kOpVibrate = 0x02,   // u8 樣式、u16 毫秒（0 = 樣式預設長度）
  kOpStream = 0x03,    // u8：0 停、1 開
  kOpSaveCal = 0x04,   // 無參數；BNO085 儲存動態校正，MPU6050 忽略
  kOpIdentify = 0x05,  // 無參數；震動 3 次
  kOpSleep = 0x06,     // 無參數；深度睡眠，按 RESET 喚醒
  kOpReboot = 0x7F,    // 無參數；重新開機
};

// VIBRATE 樣式
enum VibratePattern : uint8_t {
  kPatternShort = 1,
  kPatternDouble = 2,
  kPatternLong = 3,
};

// SET_RATE 只接受這三個值
constexpr uint8_t kRateHz25 = 25;
constexpr uint8_t kRateHz50 = 50;
constexpr uint8_t kRateHz100 = 100;

constexpr bool isAllowedRate(uint32_t hz) {
  return hz == kRateHz25 || hz == kRateHz50 || hz == kRateHz100;
}

}  // namespace proto
