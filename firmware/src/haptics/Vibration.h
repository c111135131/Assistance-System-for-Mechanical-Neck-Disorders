// 震動馬達：以 millis() 推進的非阻塞樣式。
#pragma once

#include <stdint.h>

class Vibration {
 public:
  explicit Vibration(int pin) : pin_(pin) {}

  void begin();

  // 樣式：1 短、2 兩短、3 長。durationMs 為 0 時用樣式預設長度；兩短時是「每一下」的長度。
  // 新的指令會直接取代正在播放的樣式。
  void play(uint8_t pattern, uint16_t durationMs);

  // IDENTIFY：震 3 下。
  void identify();

  void stop();

  // 主迴圈每次都要呼叫。
  void update(uint32_t nowMs);

  bool isActive() const { return stepCount_ > 0; }

 private:
  static constexpr int kMaxSteps = 6;
  struct Step {
    bool on;
    uint16_t ms;
  };

  void start(const Step* steps, int count);
  void setMotor(bool on);

  int pin_;
  Step steps_[kMaxSteps] = {};
  int stepCount_ = 0;
  int stepIndex_ = 0;
  uint32_t stepStartMs_ = 0;
  bool pendingStart_ = false;
};
