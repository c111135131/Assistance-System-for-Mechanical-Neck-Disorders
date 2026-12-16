// 電池電壓量測：BAT+ → 220k → ADC → 220k → GND，ADC 腳另接 100 nF 到 GND。
#pragma once

#include <stdint.h>

#include "BatteryLut.h"

class Battery {
 public:
  explicit Battery(int adcPin);

  void begin();

  // 主迴圈呼叫；每 BATTERY_SAMPLE_INTERVAL_MS 量一次。回傳 true 表示這次有更新。
  bool update(uint32_t nowMs);

  // 立刻量一次（開機時用）。
  void sampleNow();

  uint32_t millivolts() const { return mv_; }
  uint8_t percent() const { return percent_; }
  bool isLow() const { return latch_.isLow(); }
  // 量到的電壓太低，多半是分壓電阻沒接
  bool isPresent() const { return present_; }

 private:
  uint32_t readRawMv();

  int pin_;
  power::Ema ema_;
  power::LowBatteryLatch latch_;
  uint32_t lastSampleMs_ = 0;
  uint32_t mv_ = 0;
  uint8_t percent_ = 0;
  bool present_ = false;
};
