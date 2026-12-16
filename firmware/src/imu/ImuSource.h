// IMU 共同介面：BNO085 與 MPU6050 各自實作。
#pragma once

#include <stdint.h>

struct ImuSample {
  float w = 1.0f;  // 四元數，Hamilton 慣例，感測器座標 → 世界座標（z 朝上）
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  uint8_t accuracy = 0;  // 0–3
  uint32_t tMs = 0;      // 取得樣本時的 millis()
};

class ImuSource {
 public:
  virtual ~ImuSource() = default;

  // 初始化感測器；失敗回傳 false（主迴圈會定時重試）。
  virtual bool begin() = 0;

  // 設定輸出頻率（25 / 50 / 100 Hz）。
  virtual void setRateHz(uint8_t hz) = 0;

  // 非阻塞：有新樣本時填入 out 並回傳 true。
  virtual bool poll(ImuSample& out) = 0;

  // 串流卡住時呼叫：硬體重置後重新初始化。
  virtual bool recover() = 0;

  // 要求感測器儲存校正資料；不支援就回傳 false。
  virtual bool saveCalibration() = 0;

  // 進入深度睡眠前讓感測器省電。
  virtual void sleep() = 0;

  // 顯示在 Info JSON 的名稱，例如 "BNO085"。
  virtual const char* name() const = 0;
};

// 依編譯旗標（IMU_BNO085 / IMU_MPU6050）建立對應的實作。
ImuSource& createImuSource();
