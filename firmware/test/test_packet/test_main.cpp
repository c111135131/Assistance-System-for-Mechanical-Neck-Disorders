// Pose 封包編碼／解碼測試：黃金測試資料來自 shared/golden-packets.json（經 gen_golden.py 轉成 golden.h）。
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unity.h>

#include <cmath>
#include <limits>

#include "golden.h"
#include "proto/Packet.h"

using namespace proto;

void setUp() {}
void tearDown() {}

static void hexToBytes(const char* hex, uint8_t* out, size_t n) {
  for (size_t i = 0; i < n; ++i) {
    char byteStr[3] = {hex[2 * i], hex[2 * i + 1], 0};
    out[i] = static_cast<uint8_t>(strtoul(byteStr, nullptr, 16));
  }
}

static void test_golden_count() { TEST_ASSERT_TRUE(kGoldenPacketCount >= 4); }

// 浮點四元數 → Q14 → 16 bytes，要和黃金 hex 完全相同
static void test_golden_encode() {
  for (int i = 0; i < kGoldenPacketCount; ++i) {
    const GoldenPacket& g = kGoldenPackets[i];
    // 韌體從 IMU 拿到的是 float，所以這裡也用 float 走一次
    PosePacket p = makePosePacket(g.flags, g.seq, g.tMs, static_cast<float>(g.q[0]),
                                  static_cast<float>(g.q[1]), static_cast<float>(g.q[2]),
                                  static_cast<float>(g.q[3]));
    TEST_ASSERT_EQUAL_UINT8_MESSAGE(g.version, p.version, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[0], p.qw, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[1], p.qx, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[2], p.qy, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[3], p.qz, g.name);

    uint8_t actual[kPosePacketSize];
    uint8_t expected[kPosePacketSize];
    encodePose(p, actual);
    hexToBytes(g.hex, expected, kPosePacketSize);
    TEST_ASSERT_EQUAL_HEX8_ARRAY_MESSAGE(expected, actual, kPosePacketSize, g.name);
  }
}

static void test_golden_decode() {
  for (int i = 0; i < kGoldenPacketCount; ++i) {
    const GoldenPacket& g = kGoldenPackets[i];
    uint8_t bytes[kPosePacketSize];
    hexToBytes(g.hex, bytes, kPosePacketSize);
    PosePacket p;
    TEST_ASSERT_TRUE_MESSAGE(decodePose(bytes, sizeof(bytes), p), g.name);
    TEST_ASSERT_EQUAL_UINT8_MESSAGE(g.version, p.version, g.name);
    TEST_ASSERT_EQUAL_UINT8_MESSAGE(g.flags, p.flags, g.name);
    TEST_ASSERT_EQUAL_UINT16_MESSAGE(g.seq, p.seq, g.name);
    TEST_ASSERT_EQUAL_UINT32_MESSAGE(g.tMs, p.tMs, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[0], p.qw, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[1], p.qx, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[2], p.qy, g.name);
    TEST_ASSERT_EQUAL_INT16_MESSAGE(g.qInt[3], p.qz, g.name);
    // 解回的浮點值和原始值相差不超過半個 Q14 單位
    TEST_ASSERT_FLOAT_WITHIN_MESSAGE(0.5f / 16384.0f, static_cast<float>(g.q[0]),
                                     q14ToFloat(p.qw), g.name);
    TEST_ASSERT_FLOAT_WITHIN_MESSAGE(0.5f / 16384.0f, static_cast<float>(g.q[3]),
                                     q14ToFloat(p.qz), g.name);
  }
}

// 四捨五入：0.5 遠離 0（不是銀行家捨入）
static void test_rounding_half_away_from_zero() {
  const float unit = 1.0f / 16384.0f;  // 2 的次方，乘回去是精確的
  TEST_ASSERT_EQUAL_INT16(1, floatToQ14(0.5f * unit));
  TEST_ASSERT_EQUAL_INT16(-1, floatToQ14(-0.5f * unit));
  TEST_ASSERT_EQUAL_INT16(2, floatToQ14(1.5f * unit));
  TEST_ASSERT_EQUAL_INT16(3, floatToQ14(2.5f * unit));
  TEST_ASSERT_EQUAL_INT16(-3, floatToQ14(-2.5f * unit));
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(0.49f * unit));
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(-0.49f * unit));
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(0.0f));
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(-0.0f));
  // floor(x + 0.5) 在這個值會錯進位成 1；roundf 要給 0
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(0.49999997f * unit));
}

// 超出範圍要截斷，不能溢位
static void test_clamp() {
  TEST_ASSERT_EQUAL_INT16(32767, floatToQ14(2.0f));
  TEST_ASSERT_EQUAL_INT16(32767, floatToQ14(1.99998f));  // 32767.67 → 32768 → 截到 32767
  TEST_ASSERT_EQUAL_INT16(-32768, floatToQ14(-2.0f));
  TEST_ASSERT_EQUAL_INT16(-32768, floatToQ14(-5.0f));
  TEST_ASSERT_EQUAL_INT16(32767, floatToQ14(std::numeric_limits<float>::infinity()));
  TEST_ASSERT_EQUAL_INT16(-32768, floatToQ14(-std::numeric_limits<float>::infinity()));
  TEST_ASSERT_EQUAL_INT16(0, floatToQ14(std::numeric_limits<float>::quiet_NaN()));
  TEST_ASSERT_EQUAL_INT16(16384, floatToQ14(1.0f));
  TEST_ASSERT_EQUAL_INT16(-16384, floatToQ14(-1.0f));
}

static void test_flags() {
  TEST_ASSERT_EQUAL_HEX8(0x03, makeFlags(3, false, false));
  TEST_ASSERT_EQUAL_HEX8(0x01, makeFlags(5, false, false));  // 只取 bit0–1
  TEST_ASSERT_EQUAL_HEX8(0x04, makeFlags(0, true, false));
  TEST_ASSERT_EQUAL_HEX8(0x08, makeFlags(0, false, true));
  TEST_ASSERT_EQUAL_HEX8(0x0E, makeFlags(2, true, true));
  TEST_ASSERT_EQUAL_HEX8(0x00, makeFlags(0xFC, false, false) & kFlagReservedMask);
}

static void test_decode_rejects_bad_input() {
  uint8_t bytes[kPosePacketSize] = {0};
  PosePacket p;
  bytes[0] = 0x01;
  TEST_ASSERT_TRUE(decodePose(bytes, kPosePacketSize, p));
  TEST_ASSERT_FALSE(decodePose(bytes, kPosePacketSize - 1, p));  // 長度不對
  TEST_ASSERT_FALSE(decodePose(bytes, kPosePacketSize + 1, p));
  TEST_ASSERT_FALSE(decodePose(nullptr, kPosePacketSize, p));
  bytes[0] = 0x02;  // 版本不對
  TEST_ASSERT_FALSE(decodePose(bytes, kPosePacketSize, p));
}

// 隨機四元數來回編解碼，誤差不超過半個 Q14 單位
static void test_roundtrip() {
  srand(12345);
  for (int i = 0; i < 2000; ++i) {
    float v[4];
    for (float& c : v) c = (static_cast<float>(rand()) / RAND_MAX) * 2.0f - 1.0f;
    PosePacket p = makePosePacket(0, static_cast<uint16_t>(i), static_cast<uint32_t>(i * 20), v[0],
                                  v[1], v[2], v[3]);
    uint8_t bytes[kPosePacketSize];
    encodePose(p, bytes);
    PosePacket d;
    TEST_ASSERT_TRUE(decodePose(bytes, sizeof(bytes), d));
    TEST_ASSERT_FLOAT_WITHIN(0.5f / 16384.0f + 1e-7f, v[0], q14ToFloat(d.qw));
    TEST_ASSERT_FLOAT_WITHIN(0.5f / 16384.0f + 1e-7f, v[1], q14ToFloat(d.qx));
    TEST_ASSERT_FLOAT_WITHIN(0.5f / 16384.0f + 1e-7f, v[2], q14ToFloat(d.qy));
    TEST_ASSERT_FLOAT_WITHIN(0.5f / 16384.0f + 1e-7f, v[3], q14ToFloat(d.qz));
    TEST_ASSERT_EQUAL_UINT16(static_cast<uint16_t>(i), d.seq);
  }
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_golden_count);
  RUN_TEST(test_golden_encode);
  RUN_TEST(test_golden_decode);
  RUN_TEST(test_rounding_half_away_from_zero);
  RUN_TEST(test_clamp);
  RUN_TEST(test_flags);
  RUN_TEST(test_decode_rejects_bad_input);
  RUN_TEST(test_roundtrip);
  return UNITY_END();
}
