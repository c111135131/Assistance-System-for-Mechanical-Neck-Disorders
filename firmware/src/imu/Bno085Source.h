// BNO085：用 SH-2 的 Game Rotation Vector（加速度計 + 陀螺儀，不用磁力計）。
#pragma once

#ifdef IMU_BNO085

#include <Adafruit_BNO08x.h>

#include "ImuSource.h"
#include "config.h"

// 包一層，記錄「SH-2 連線是否已開啟」：Adafruit 函式庫重新 begin 前必須先 sh2_close()，
// 否則 SHTP 只有一個實例會被占住，之後永遠開不起來；但沒開過就 close 會當機。
class Bno08xDevice : public Adafruit_BNO08x {
 public:
  explicit Bno08xDevice(int8_t resetPin) : Adafruit_BNO08x(resetPin) {}
  bool sessionOpen = false;

 protected:
  bool _init(int32_t sensorId) override {
    sessionOpen = true;  // 進到這裡代表 sh2_open 會被呼叫
    return Adafruit_BNO08x::_init(sensorId);
  }
};

class Bno085Source : public ImuSource {
 public:
  bool begin() override;
  void setRateHz(uint8_t hz) override;
  bool poll(ImuSample& out) override;
  bool recover() override;
  bool saveCalibration() override;
  void sleep() override;
  const char* name() const override { return "BNO085"; }

  uint8_t address() const { return address_; }

 private:
  bool configureReports();
  void closeSession();

  Bno08xDevice bno_{static_cast<int8_t>(PIN_IMU_RST)};
  uint8_t rateHz_ = 50;
  uint8_t address_ = 0;
  bool ready_ = false;
  uint32_t lastPollUs_ = 0;
};

#endif  // IMU_BNO085
