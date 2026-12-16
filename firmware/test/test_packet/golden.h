// 自動產生，請勿手改。來源：shared/golden-packets.json
// 重新產生：python firmware/tools/gen_golden.py（檢查：加 --check）
// 每筆一行；q、qInt、hex 與 JSON 原文逐字相同，網頁端測試可以拿來比對。
#pragma once

#include <stdint.h>

struct GoldenPacket {
  const char* name;
  uint8_t version;
  uint8_t flags;
  uint16_t seq;
  uint32_t tMs;
  double q[4];      // w, x, y, z（浮點輸入）
  int16_t qInt[4];  // Q14 編碼結果
  const char* hex;  // 16 bytes 封包
};

static const GoldenPacket kGoldenPackets[] = {
    {"identity", 1, 3, 4660, 74565, {1, 0, 0, 0}, {16384, 0, 0, 0}, "01033412452301000040000000000000"},
    {"yaw90", 1, 2, 1, 1000, {0.7071067811865476, 0, 0, 0.7071067811865476}, {11585, 0, 0, 11585}, "01020100e8030000412d00000000412d"},
    {"negatives_and_wrap", 1, 12, 65535, 4294967295, {0.5, -0.5, 0.5, -0.5}, {8192, -8192, 8192, -8192}, "010cffffffffffff002000e0002000e0"},
    {"minus_one_w", 1, 1, 0, 0, {-1, 0, 0, 0}, {-16384, 0, 0, 0}, "010100000000000000c0000000000000"},
};

static const int kGoldenPacketCount = sizeof(kGoldenPackets) / sizeof(kGoldenPackets[0]);
