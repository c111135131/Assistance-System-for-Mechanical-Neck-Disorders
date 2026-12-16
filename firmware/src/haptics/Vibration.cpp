#include "Vibration.h"

#include <Arduino.h>

#include "protocol.h"

namespace {
constexpr uint16_t kShortMs = 150;
constexpr uint16_t kDoubleMs = 120;
constexpr uint16_t kDoubleGapMs = 120;
constexpr uint16_t kLongMs = 600;
constexpr uint16_t kIdentifyMs = 200;
constexpr uint16_t kIdentifyGapMs = 200;
constexpr uint16_t kMaxMs = 3000;  // 單次最長，避免馬達一直轉
}  // namespace

void Vibration::begin() {
  pinMode(pin_, OUTPUT);
  setMotor(false);
}

void Vibration::setMotor(bool on) { digitalWrite(pin_, on ? HIGH : LOW); }

void Vibration::start(const Step* steps, int count) {
  if (count > kMaxSteps) count = kMaxSteps;
  for (int i = 0; i < count; ++i) steps_[i] = steps[i];
  stepCount_ = count;
  stepIndex_ = 0;
  pendingStart_ = true;  // 下一次 update() 才開始計時
}

void Vibration::play(uint8_t pattern, uint16_t durationMs) {
  if (durationMs > kMaxMs) durationMs = kMaxMs;
  switch (pattern) {
    case proto::kPatternShort: {
      const Step s[] = {{true, durationMs ? durationMs : kShortMs}};
      start(s, 1);
      break;
    }
    case proto::kPatternDouble: {
      const uint16_t on = durationMs ? durationMs : kDoubleMs;
      const Step s[] = {{true, on}, {false, kDoubleGapMs}, {true, on}};
      start(s, 3);
      break;
    }
    case proto::kPatternLong: {
      const Step s[] = {{true, durationMs ? durationMs : kLongMs}};
      start(s, 1);
      break;
    }
    default:
      break;  // 不認得的樣式忽略
  }
}

void Vibration::identify() {
  const Step s[] = {{true, kIdentifyMs}, {false, kIdentifyGapMs}, {true, kIdentifyMs},
                    {false, kIdentifyGapMs}, {true, kIdentifyMs}};
  start(s, 5);
}

void Vibration::stop() {
  stepCount_ = 0;
  stepIndex_ = 0;
  pendingStart_ = false;
  setMotor(false);
}

void Vibration::update(uint32_t nowMs) {
  if (stepCount_ == 0) return;
  if (pendingStart_) {
    pendingStart_ = false;
    stepStartMs_ = nowMs;
    setMotor(steps_[0].on);
    return;
  }
  if (nowMs - stepStartMs_ < steps_[stepIndex_].ms) return;
  ++stepIndex_;
  if (stepIndex_ >= stepCount_) {
    stop();
    return;
  }
  stepStartMs_ = nowMs;
  setMotor(steps_[stepIndex_].on);
}
