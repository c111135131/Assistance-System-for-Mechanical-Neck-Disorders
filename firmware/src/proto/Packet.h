// Pose 封包的編碼與解碼（純函式，不依賴 Arduino，可在 env native 測試）。
#pragma once

#include <stddef.h>
#include <stdint.h>

#include "protocol.h"

namespace proto {

struct PosePacket {
  uint8_t version = kProtocolVersion;
  uint8_t flags = 0;
  uint16_t seq = 0;
  uint32_t tMs = 0;
  int16_t qw = 0;  // Q14
  int16_t qx = 0;
  int16_t qy = 0;
  int16_t qz = 0;
};

// 浮點數轉 Q14：round(value × 16384)，0.5 遠離 0，再截到 [−32768, 32767]；NaN 視為 0。
int16_t floatToQ14(float value);

// Q14 轉回浮點數。
float q14ToFloat(int16_t value);

// 組出 flags：精度只取 0–3，保留位元清為 0。
uint8_t makeFlags(uint8_t accuracy, bool lowBattery, bool imuError);

// 用浮點四元數（w, x, y, z 順序）填好一個封包。
PosePacket makePosePacket(uint8_t flags, uint16_t seq, uint32_t tMs, float w, float x, float y,
                          float z);

// 寫出 16 bytes（little-endian）。out 至少要有 kPosePacketSize bytes。
void encodePose(const PosePacket& packet, uint8_t* out);

// 解析 16 bytes；長度不對或版本不是 1 時回傳 false。
bool decodePose(const uint8_t* data, size_t length, PosePacket& out);

}  // namespace proto
