#ifdef IMU_BNO085

#include "Bno085Source.h"

#include <Arduino.h>
#include <Wire.h>
#include <string.h>

#include "I2cBus.h"

namespace {
// Adafruit 4754 預設 0x4A；有些 GY-BNO08x 副廠板是 0x4B
constexpr uint8_t kAddresses[] = {0x4A, 0x4B};
}  // namespace

void Bno085Source::closeSession() {
  if (bno_.sessionOpen) {
    sh2_close();
    bno_.sessionOpen = false;
  }
}

bool Bno085Source::configureReports() {
  // 開啟加速度計、陀螺儀、磁力計的動態校正（Game Rotation Vector 實際上只用到前兩者）
  sh2_setCalConfig(SH2_CAL_ACCEL | SH2_CAL_GYRO | SH2_CAL_MAG);
  return bno_.enableReport(SH2_GAME_ROTATION_VECTOR, 1000000UL / rateHz_);
}

bool Bno085Source::begin() {
  ready_ = false;
  address_ = 0;
  closeSession();
  i2cBusBegin();
  if (PIN_IMU_INT >= 0) pinMode(PIN_IMU_INT, INPUT_PULLUP);

  // 先硬體重置：BNO085 若卡在傳輸中途、把 SDA 拉住，重置後才會放開匯流排
  if (PIN_IMU_RST >= 0) {
    pinMode(PIN_IMU_RST, OUTPUT);
    digitalWrite(PIN_IMU_RST, LOW);
    delay(10);
    digitalWrite(PIN_IMU_RST, HIGH);
    delay(200);
  }

  for (uint8_t addr : kAddresses) {
    if (!i2cProbe(addr)) continue;
    if (bno_.begin_I2C(addr, &Wire)) {
      address_ = addr;
      break;
    }
    closeSession();
  }
  if (address_ == 0) return false;

  if (!configureReports()) {
    closeSession();
    address_ = 0;
    return false;
  }
  bno_.wasReset();  // 清掉開機時那一次重置通知，免得第一次 poll 又重設一次
  ready_ = true;
  lastPollUs_ = micros();
  return true;
}

void Bno085Source::setRateHz(uint8_t hz) {
  if (hz == 0) return;
  rateHz_ = hz;
  if (ready_) bno_.enableReport(SH2_GAME_ROTATION_VECTOR, 1000000UL / rateHz_);
}

bool Bno085Source::poll(ImuSample& out) {
  if (!ready_) return false;
  const uint32_t nowUs = micros();
  // INT 是低電位有效；沒接 INT 時腳位被上拉成高電位，就只靠定時輪詢
  const bool dataReady = PIN_IMU_INT >= 0 && digitalRead(PIN_IMU_INT) == LOW;
  if (!dataReady && nowUs - lastPollUs_ < IMU_POLL_INTERVAL_US) return false;
  lastPollUs_ = nowUs;

  sh2_SensorValue_t value;
  memset(&value, 0, sizeof(value));
  const bool got = bno_.getSensorEvent(&value);

  if (bno_.wasReset()) {
    // 感測器自己重置了（電源抖動等），報表設定會消失，要重新開啟
    configureReports();
    return false;
  }
  if (!got || value.sensorId != SH2_GAME_ROTATION_VECTOR) return false;

  // SH-2 順序是 i, j, k, real → 協定要 w, x, y, z
  out.w = value.un.gameRotationVector.real;
  out.x = value.un.gameRotationVector.i;
  out.y = value.un.gameRotationVector.j;
  out.z = value.un.gameRotationVector.k;
  out.accuracy = value.status & 0x03;
  out.tMs = millis();
  return true;
}

bool Bno085Source::recover() { return begin(); }

bool Bno085Source::saveCalibration() {
  if (!ready_) return false;
  return sh2_saveDcdNow() == SH2_OK;
}

void Bno085Source::sleep() {
  if (ready_) sh2_devSleep();
}

#endif  // IMU_BNO085
