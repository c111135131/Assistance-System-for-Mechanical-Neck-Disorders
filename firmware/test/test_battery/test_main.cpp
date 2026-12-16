// 電池電壓 → 百分比查表、EMA、低電量遲滯的測試。
#include <unity.h>

#include "power/BatteryLut.h"

using namespace power;

void setUp() {}
void tearDown() {}

static void test_end_points() {
  TEST_ASSERT_EQUAL_UINT8(100, lipoPercentFromMv(4200));
  TEST_ASSERT_EQUAL_UINT8(100, lipoPercentFromMv(4350));  // 充電中可能略高於 4.2 V
  TEST_ASSERT_EQUAL_UINT8(100, lipoPercentFromMv(9999));
  TEST_ASSERT_EQUAL_UINT8(0, lipoPercentFromMv(3300));
  TEST_ASSERT_EQUAL_UINT8(0, lipoPercentFromMv(3000));
  TEST_ASSERT_EQUAL_UINT8(0, lipoPercentFromMv(0));
}

static void test_table_points() {
  TEST_ASSERT_EQUAL_UINT8(90, lipoPercentFromMv(4110));
  TEST_ASSERT_EQUAL_UINT8(50, lipoPercentFromMv(3840));
  TEST_ASSERT_EQUAL_UINT8(20, lipoPercentFromMv(3730));
  TEST_ASSERT_EQUAL_UINT8(5, lipoPercentFromMv(3610));
}

static void test_interpolation() {
  // 3730（20%）與 3750（25%）中間
  TEST_ASSERT_UINT8_WITHIN(1, 23, lipoPercentFromMv(3740));
  // 3300（0%）與 3610（5%）中間
  TEST_ASSERT_UINT8_WITHIN(1, 3, lipoPercentFromMv(3455));
  // 4150（95%）與 4200（100%）中間
  TEST_ASSERT_UINT8_WITHIN(1, 98, lipoPercentFromMv(4175));
}

// 電壓越高，百分比不能變少，也不能超過 100
static void test_monotonic() {
  uint8_t prev = 0;
  for (uint32_t mv = 2500; mv <= 4500; ++mv) {
    const uint8_t pct = lipoPercentFromMv(mv);
    TEST_ASSERT_TRUE(pct >= prev);
    TEST_ASSERT_TRUE(pct <= 100);
    prev = pct;
  }
}

static void test_ema() {
  Ema ema(0.5f);
  TEST_ASSERT_FALSE(ema.hasValue());
  TEST_ASSERT_EQUAL_FLOAT(4000.0f, ema.update(4000.0f));  // 第一筆直接採用
  TEST_ASSERT_EQUAL_FLOAT(3900.0f, ema.update(3800.0f));
  TEST_ASSERT_EQUAL_FLOAT(3850.0f, ema.update(3800.0f));
  ema.reset();
  TEST_ASSERT_FALSE(ema.hasValue());
  TEST_ASSERT_EQUAL_FLOAT(3700.0f, ema.update(3700.0f));
}

static void test_low_battery_hysteresis() {
  LowBatteryLatch latch(15, 20);
  TEST_ASSERT_FALSE(latch.update(50));
  TEST_ASSERT_FALSE(latch.update(16));
  TEST_ASSERT_TRUE(latch.update(15));
  TEST_ASSERT_TRUE(latch.update(18));  // 還沒到 20，不解除
  TEST_ASSERT_TRUE(latch.update(19));
  TEST_ASSERT_FALSE(latch.update(20));
  TEST_ASSERT_FALSE(latch.update(17));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_end_points);
  RUN_TEST(test_table_points);
  RUN_TEST(test_interpolation);
  RUN_TEST(test_monotonic);
  RUN_TEST(test_ema);
  RUN_TEST(test_low_battery_hysteresis);
  return UNITY_END();
}
