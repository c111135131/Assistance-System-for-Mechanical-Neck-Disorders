// 鋰聚合物電池（單顆 3.7 V）電壓 → 電量百分比，以及指數移動平均（EMA）。
// 純函式，不依賴 Arduino，可在 env native 測試。
#pragma once

#include <stdint.h>

namespace power {

// 電壓（mV）→ 0–100 %。查表後線性內插；超過上限回 100，低於下限回 0。
// 表格是輕負載下的「大約」放電曲線，只拿來顯示，不是精密電量計。
uint8_t lipoPercentFromMv(uint32_t mv);

// 簡單的 EMA：第一筆直接採用，之後 value = value + alpha × (sample − value)。
class Ema {
 public:
  explicit Ema(float alpha) : alpha_(alpha) {}
  float update(float sample);
  float value() const { return value_; }
  bool hasValue() const { return hasValue_; }
  void reset() { hasValue_ = false; }

 private:
  float alpha_;
  float value_ = 0.0f;
  bool hasValue_ = false;
};

// 低電量判斷，帶遲滯：≤ lowPercent 進入低電量，≥ clearPercent 才解除，避免在門檻附近閃爍。
class LowBatteryLatch {
 public:
  LowBatteryLatch(uint8_t lowPercent, uint8_t clearPercent)
      : low_(lowPercent), clear_(clearPercent) {}
  bool update(uint8_t percent);
  bool isLow() const { return isLow_; }

 private:
  uint8_t low_;
  uint8_t clear_;
  bool isLow_ = false;
};

}  // namespace power
