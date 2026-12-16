#include "Battery.h"

#include <Arduino.h>

#include "config.h"

namespace {
constexpr int kSamplesPerRead = 16;
}

Battery::Battery(int adcPin)
    : pin_(adcPin), ema_(BATTERY_EMA_ALPHA), latch_(BATTERY_LOW_PERCENT, BATTERY_CLEAR_PERCENT) {}

void Battery::begin() {
  pinMode(pin_, INPUT);
  // 11 dB 衰減：ESP32-C3 可量到約 2.5 V；滿電 4.2 V 分壓後是 2.1 V
  analogSetPinAttenuation(pin_, ADC_11db);
  sampleNow();
}

uint32_t Battery::readRawMv() {
  uint32_t sum = 0;
  for (int i = 0; i < kSamplesPerRead; ++i) {
    sum += analogReadMilliVolts(pin_);  // 已套用晶片內的 eFuse 校正
  }
  return static_cast<uint32_t>((sum / kSamplesPerRead) * BATTERY_DIVIDER_RATIO);
}

void Battery::sampleNow() {
#if !BATTERY_FITTED
  // USB 供電版：D1 沒接分壓電阻，不量
  present_ = false;
  mv_ = 0;
  percent_ = 0;
  latch_.update(100);
  return;
#endif
  const uint32_t raw = readRawMv();
  present_ = raw >= BATTERY_PRESENT_MIN_MV;
  if (!present_) {
    // 沒接分壓電阻（或電池沒電到量不到）：不平均、不設低電量
    ema_.reset();
    mv_ = raw;
    percent_ = 0;
    latch_.update(100);
    return;
  }
  mv_ = static_cast<uint32_t>(ema_.update(static_cast<float>(raw)) + 0.5f);
  percent_ = power::lipoPercentFromMv(mv_);
  latch_.update(percent_);
}

bool Battery::update(uint32_t nowMs) {
  if (nowMs - lastSampleMs_ < BATTERY_SAMPLE_INTERVAL_MS) return false;
  lastSampleMs_ = nowMs;
  sampleNow();
  return true;
}
