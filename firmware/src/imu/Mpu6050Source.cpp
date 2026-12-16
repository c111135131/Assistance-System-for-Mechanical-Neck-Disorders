#ifdef IMU_MPU6050

#include "Mpu6050Source.h"

#include <Arduino.h>
#include <MPU6050_6Axis_MotionApps20.h>
#include <Preferences.h>
#include <math.h>

#include "I2cBus.h"
#include "config.h"

namespace {

constexpr uint8_t kAddress = 0x68;  // AD0 接地（GY-521 預設）
constexpr uint8_t kDmpNativeHz = 100;  // MotionApps 2.0 的 FIFO 速率（除頻值 1）

// 校正參數：dmpInitialize() 之後陀螺儀是 ±2000 °/s（16.4 LSB/°/s），加速度計是 ±2 g（16384 LSB/g）
constexpr int kCalSamples = 200;            // 每次量 200 筆，約 0.5 秒
// 峰對峰 < 16 LSB（約 1 °/s）才算靜止。雜訊約 0.05 °/s rms，放桌上約 6 LSB；拿在手上會超過。
// 原本 80 LSB（約 5 °/s）太寬，手的慢慢晃動會被當成零點（採購前模擬：閉眼歸位誤差 6.7°）。
constexpr int32_t kGyroStillP2P = 16;
constexpr int kStillTries = 30;             // 不靜止時每 0.5 秒重試，最多約 15 秒
constexpr int32_t kAccelStillP2P = 1600;    // 約 0.1 g
constexpr float kAccelLsbPerG = 16384.0f;
constexpr const char* kPrefsNs = "mpu6050";

MPU6050 mpu(kAddress);
uint8_t fifoBuffer[64];

struct MotionStats {
  float mean[6];  // ax, ay, az, gx, gy, gz
  int32_t p2p[6];
};

void measure(MotionStats& s, int samples) {
  int64_t sum[6] = {0, 0, 0, 0, 0, 0};
  int32_t lo[6], hi[6];
  for (int a = 0; a < 6; ++a) {
    lo[a] = INT32_MAX;
    hi[a] = INT32_MIN;
  }
  for (int n = 0; n < samples; ++n) {
    int16_t v[6];
    mpu.getMotion6(&v[0], &v[1], &v[2], &v[3], &v[4], &v[5]);
    for (int a = 0; a < 6; ++a) {
      sum[a] += v[a];
      if (v[a] < lo[a]) lo[a] = v[a];
      if (v[a] > hi[a]) hi[a] = v[a];
    }
    delay(2);
  }
  for (int a = 0; a < 6; ++a) {
    s.mean[a] = static_cast<float>(sum[a]) / samples;
    s.p2p[a] = hi[a] - lo[a];
  }
}

void readGyroOffsets(int16_t o[3]) {
  o[0] = mpu.getXGyroOffset();
  o[1] = mpu.getYGyroOffset();
  o[2] = mpu.getZGyroOffset();
}

void writeGyroOffsets(const int16_t o[3]) {
  mpu.setXGyroOffset(o[0]);
  mpu.setYGyroOffset(o[1]);
  mpu.setZGyroOffset(o[2]);
}

void readAccelOffsets(int16_t o[3]) {
  o[0] = mpu.getXAccelOffset();
  o[1] = mpu.getYAccelOffset();
  o[2] = mpu.getZAccelOffset();
}

void writeAccelOffsets(const int16_t o[3]) {
  mpu.setXAccelOffset(o[0]);
  mpu.setYAccelOffset(o[1]);
  mpu.setZAccelOffset(o[2]);
}

float gyroError(const MotionStats& s) {
  return fabsf(s.mean[3]) + fabsf(s.mean[4]) + fabsf(s.mean[5]);
}

float accelError(const MotionStats& s) {
  return fabsf(s.mean[0]) + fabsf(s.mean[1]) + fabsf(s.mean[2] - kAccelLsbPerG);
}

}  // namespace

// 陀螺儀零點：等到真的靜止（放在桌上）才量。戴在頭上的建議做法是「直立放桌上開機」，
// 這樣校正時的重力方向和戴著時一樣，陀螺儀的重力敏感度（0.1 °/s/g）不會讓零點偏掉。
bool Mpu6050Source::calibrateGyro() {
  MotionStats s;
  bool still = false;
  for (int tryNo = 0; tryNo < kStillTries && !still; ++tryNo) {
    measure(s, kCalSamples);
    still = s.p2p[3] < kGyroStillP2P && s.p2p[4] < kGyroStillP2P && s.p2p[5] < kGyroStillP2P;
    if (!still && tryNo % 4 == 0) {
      Serial.printf("[MPU6050] 等待靜止才能校正零點（峰對峰 %ld/%ld/%ld LSB）：請把頭帶直立放在桌上\n",
                    static_cast<long>(s.p2p[3]), static_cast<long>(s.p2p[4]), static_cast<long>(s.p2p[5]));
    }
  }
  if (!still) {
    Serial.println("[MPU6050] 一直沒有靜止，零點沒有校正（網頁會提醒）；放在桌上後按 RESET");
    return false;
  }
  // 偏移暫存器 1 LSB = 0.5 個讀值 LSB（±2000 °/s 時），所以要減掉 2 × 平均值
  int16_t original[3], g[3];
  readGyroOffsets(original);
  for (int i = 0; i < 3; ++i) g[i] = original[i];
  const float before = gyroError(s);
  for (int iter = 0; iter < 2; ++iter) {
    for (int i = 0; i < 3; ++i) g[i] = static_cast<int16_t>(g[i] - lroundf(s.mean[3 + i] * 2.0f));
    writeGyroOffsets(g);
    delay(20);
    measure(s, kCalSamples / 2);
  }
  if (gyroError(s) >= before) {
    writeGyroOffsets(original);  // 沒有變好就還原
    Serial.println("[MPU6050] 陀螺儀校正沒有改善，已還原");
    return false;
  }
  return true;
}

// 加速度計：只有「晶片面朝上平放」時才校正（Z 軸 +1 g、X/Y 約 0），成功就存進快閃記憶體。
bool Mpu6050Source::calibrateAccelFlat() {
  MotionStats s;
  measure(s, kCalSamples / 2);
  const bool flat = fabsf(s.mean[0]) < 0.1f * kAccelLsbPerG &&
                    fabsf(s.mean[1]) < 0.1f * kAccelLsbPerG &&
                    fabsf(s.mean[2] - kAccelLsbPerG) < 0.15f * kAccelLsbPerG &&
                    s.p2p[0] < kAccelStillP2P && s.p2p[1] < kAccelStillP2P && s.p2p[2] < kAccelStillP2P;
  if (!flat) return false;
  // 偏移暫存器是 ±16 g 格式：1 LSB = 8 個讀值 LSB；bit0 保留，不能改
  int16_t aOriginal[3], a[3];
  readAccelOffsets(aOriginal);
  for (int i = 0; i < 3; ++i) a[i] = aOriginal[i];
  const float before = accelError(s);
  for (int iter = 0; iter < 2; ++iter) {
    const float target[3] = {0.0f, 0.0f, kAccelLsbPerG};
    for (int i = 0; i < 3; ++i) {
      const int16_t updated = static_cast<int16_t>(a[i] - lroundf((s.mean[i] - target[i]) / 8.0f));
      a[i] = static_cast<int16_t>((updated & ~1) | (aOriginal[i] & 1));
    }
    writeAccelOffsets(a);
    delay(20);
    measure(s, kCalSamples / 2);
  }
  if (accelError(s) >= before) {
    writeAccelOffsets(aOriginal);
    Serial.println("[MPU6050] 加速度計校正沒有改善，已還原");
    return false;
  }
  accelCalibrated_ = true;
  saveCalibration();
  return true;
}

bool Mpu6050Source::loadStoredAccel() {
  Preferences prefs;
  if (!prefs.begin(kPrefsNs, true)) return false;
  const bool ok = prefs.isKey("ax") && prefs.isKey("ay") && prefs.isKey("az");
  if (ok) {
    const int16_t a[3] = {prefs.getShort("ax"), prefs.getShort("ay"), prefs.getShort("az")};
    writeAccelOffsets(a);
  }
  prefs.end();
  return ok;
}

bool Mpu6050Source::saveCalibration() {
  // 沒校正過就存，下次開機會把出廠偏移當成「已校正」（精度 3），所以拒絕
  if (!accelCalibrated_) return false;
  int16_t a[3];
  readAccelOffsets(a);
  Preferences prefs;
  if (!prefs.begin(kPrefsNs, false)) return false;
  const bool ok = prefs.putShort("ax", a[0]) > 0 && prefs.putShort("ay", a[1]) > 0 && prefs.putShort("az", a[2]) > 0;
  prefs.end();
  return ok;
}

// 封包的「精度」：3 = 陀螺儀＋加速度計都校正（加速度計可以是之前存的）、2 = 只有陀螺儀、1 = 沒校正
// （MPU6050 沒有自己的精度估計，這只是告訴網頁開機校正做到哪一步）
bool Mpu6050Source::calibrateOffsets() {
  accuracy_ = 1;
  const bool stored = loadStoredAccel();
  accelCalibrated_ = stored;
  if (!calibrateGyro()) return false;
  if (calibrateAccelFlat()) {
    Serial.println("[MPU6050] 平放：加速度計已校正並存起來；之後請直立放在桌上開機");
    accuracy_ = 3;
  } else if (stored) {
    accuracy_ = 3;
  } else {
    Serial.println("[MPU6050] 加速度計還沒有校正：請先平放（晶片朝上）開機一次");
    accuracy_ = 2;
  }
  return true;
}

bool Mpu6050Source::begin() {
  ready_ = false;
  i2cBusBegin();
  if (!i2cProbe(kAddress)) return false;

  mpu.initialize();
  if (!mpu.testConnection()) {
    // 有些副廠晶片 WHO_AM_I 不同，還是試著繼續
    Serial.printf("[MPU6050] WHO_AM_I 不是預期值（0x%02X），繼續嘗試\n", mpu.getDeviceID() << 1);
  }
  if (mpu.dmpInitialize() != 0) return false;

  // 偏移只在第一次初始化時量（開機、放在桌上）。recover() 會在戴著的時候重跑 begin()，
  // 那時重量會把頭的轉動當成陀螺儀偏移，所以沿用第一次的結果（reset 會清掉暫存器，要重寫）。
  if (haveOffsets_) {
    writeGyroOffsets(gyroOffsets_);
    writeAccelOffsets(accelOffsets_);
    accuracy_ = savedAccuracy_;
    Serial.println("[MPU6050] 重新初始化：沿用開機時的偏移校正");
  } else if (!calibrationTried_) {
    calibrationTried_ = true;
    if (calibrateOffsets()) {
      readGyroOffsets(gyroOffsets_);
      readAccelOffsets(accelOffsets_);
      savedAccuracy_ = accuracy_;
      haveOffsets_ = true;
      Serial.printf("[MPU6050] 開機偏移校正完成（精度 %u）\n", accuracy_);
    }
  } else {
    accuracy_ = 1;  // 開機時沒校正成功；戴著時不重試
  }
  mpu.setDMPEnabled(true);
  mpu.resetFIFO();
  setRateHz(rateHz_);
  skipCount_ = 0;
  lastPollUs_ = micros();
  ready_ = true;
  return true;
}

void Mpu6050Source::setRateHz(uint8_t hz) {
  if (hz == 0) return;
  rateHz_ = hz;
  // DMP 固定 100 Hz，靠「每 N 筆送 1 筆」降頻：100 → 1、50 → 2、25 → 4
  decimation_ = hz >= kDmpNativeHz ? 1 : static_cast<uint8_t>(kDmpNativeHz / hz);
  skipCount_ = 0;
}

bool Mpu6050Source::poll(ImuSample& out) {
  if (!ready_) return false;
  const uint32_t nowUs = micros();
  if (nowUs - lastPollUs_ < IMU_POLL_INTERVAL_US) return false;
  lastPollUs_ = nowUs;

  if (!mpu.dmpGetCurrentFIFOPacket(fifoBuffer)) return false;
  if (++skipCount_ < decimation_) return false;
  skipCount_ = 0;

  Quaternion q;
  if (mpu.dmpGetQuaternion(&q, fifoBuffer) != 0) return false;
  out.w = q.w;
  out.x = q.x;
  out.y = q.y;
  out.z = q.z;
  out.accuracy = accuracy_;
  out.tMs = millis();
  return true;
}

bool Mpu6050Source::recover() {
  if (i2cProbe(kAddress)) {
    mpu.reset();  // 晶片內部重置，所有暫存器回到預設值
    delay(100);
  }
  return begin();
}

void Mpu6050Source::sleep() {
  if (ready_) mpu.setSleepEnabled(true);
}

#endif  // IMU_MPU6050
