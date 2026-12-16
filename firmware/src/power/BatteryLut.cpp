#include "BatteryLut.h"

namespace power {

namespace {

struct LutPoint {
  uint16_t mv;
  uint8_t percent;
};

// 由高到低排列；常見的單顆 LiPo 輕負載放電曲線（各家數值略有差異，僅供估計）
constexpr LutPoint kLipoTable[] = {
    {4200, 100}, {4150, 95}, {4110, 90}, {4080, 85}, {4020, 80}, {3980, 75}, {3950, 70},
    {3910, 65},  {3870, 60}, {3850, 55}, {3840, 50}, {3820, 45}, {3800, 40}, {3790, 35},
    {3770, 30},  {3750, 25}, {3730, 20}, {3710, 15}, {3690, 10}, {3610, 5},  {3300, 0},
};
constexpr int kLipoTableSize = sizeof(kLipoTable) / sizeof(kLipoTable[0]);

}  // namespace

uint8_t lipoPercentFromMv(uint32_t mv) {
  if (mv >= kLipoTable[0].mv) return kLipoTable[0].percent;
  if (mv <= kLipoTable[kLipoTableSize - 1].mv) return kLipoTable[kLipoTableSize - 1].percent;
  for (int i = 1; i < kLipoTableSize; ++i) {
    const LutPoint& hi = kLipoTable[i - 1];
    const LutPoint& lo = kLipoTable[i];
    if (mv >= lo.mv) {
      // 線性內插，四捨五入到整數百分比
      const uint32_t span = hi.mv - lo.mv;
      const uint32_t pctSpan = hi.percent - lo.percent;
      const uint32_t num = (mv - lo.mv) * pctSpan;
      return static_cast<uint8_t>(lo.percent + (num + span / 2) / span);
    }
  }
  return 0;  // 不會走到這裡
}

float Ema::update(float sample) {
  if (!hasValue_) {
    value_ = sample;
    hasValue_ = true;
  } else {
    value_ += alpha_ * (sample - value_);
  }
  return value_;
}

bool LowBatteryLatch::update(uint8_t percent) {
  if (isLow_) {
    if (percent >= clear_) isLow_ = false;
  } else {
    if (percent <= low_) isLow_ = true;
  }
  return isLow_;
}

}  // namespace power
