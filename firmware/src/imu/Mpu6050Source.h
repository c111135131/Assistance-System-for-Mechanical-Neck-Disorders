// MPU6050（GY-521，0x68）：用晶片內 DMP 算出的四元數（MotionApps 2.0，固定 100 Hz 輸出）。
// 預設 IMU。只有加速度計＋陀螺儀、沒有磁力計，偏航（yaw）會慢慢漂，每次量測前要重新歸零。
#pragma once

#ifdef IMU_MPU6050

#include "ImuSource.h"

class Mpu6050Source : public ImuSource {
 public:
  bool begin() override;
  void setRateHz(uint8_t hz) override;
  bool poll(ImuSample& out) override;
  bool recover() override;
  // 把目前的加速度計偏移存進快閃記憶體（平放校正成功時會自動存）
  bool saveCalibration() override;
  void sleep() override;
  const char* name() const override { return "MPU6050"; }

 private:
  bool calibrateOffsets();
  bool calibrateGyro();
  bool calibrateAccelFlat();
  bool loadStoredAccel();

  uint8_t rateHz_ = 50;
  uint8_t decimation_ = 2;  // DMP 100 Hz ÷ decimation = 輸出頻率
  uint8_t skipCount_ = 0;
  uint8_t accuracy_ = 1;
  // 開機時量到的偏移；recover() 重新初始化時沿用，不在戴著時重量
  bool calibrationTried_ = false;
  // 加速度計偏移是真的校正過的（這次平放校正，或之前存的），才允許 saveCalibration()
  bool accelCalibrated_ = false;
  bool haveOffsets_ = false;
  int16_t gyroOffsets_[3] = {0, 0, 0};
  int16_t accelOffsets_[3] = {0, 0, 0};
  uint8_t savedAccuracy_ = 1;
  bool ready_ = false;
  uint32_t lastPollUs_ = 0;
};

#endif  // IMU_MPU6050
