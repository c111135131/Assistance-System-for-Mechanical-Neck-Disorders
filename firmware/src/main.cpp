// 智慧型頸部功能篩檢頭帶 —— 主程式
// 流程：讀 IMU → 有新樣本就編成 16 bytes 封包 notify（有訂閱且串流開啟時）
//       → 推進震動樣式 → 每 5 秒量電池、每 30 秒通知電量 → 處理 BLE 控制指令與序列埠指令。
#include <Arduino.h>
#include <driver/gpio.h>
#include <esp_sleep.h>
#include <math.h>

#include "ble/BleLink.h"
#include "config.h"
#include "haptics/Vibration.h"
#include "imu/ImuSource.h"
#include "power/Battery.h"
#include "proto/Packet.h"
#include "protocol.h"

namespace {

enum class PlotMode : uint8_t { kOff, kCsv, kTeleplot };

Battery battery(PIN_BATTERY_ADC);
Vibration vibration(PIN_VIBRATION);
BleLink ble;
ImuSource* imu = nullptr;

uint8_t rateHz = DEFAULT_RATE_HZ;
bool streaming = true;  // 每次新連線都重設為「開」
uint16_t seq = 0;

bool imuOk = false;
ImuSample lastSample;  // IMU 失效時，錯誤封包沿用最後一筆姿態
uint32_t lastSampleMs = 0;
uint32_t lastImuRetryMs = 0;
uint32_t lastErrorPacketMs = 0;
uint32_t lastBatteryNotifyMs = 0;

#ifdef SERIAL_PLOT
PlotMode plotMode = PlotMode::kCsv;
#else
PlotMode plotMode = PlotMode::kOff;
#endif
bool plotHeaderPending = true;
ImuSample plotRef;          // 序列埠 z 指令設定的參考姿態（台架測試用）
bool zeroPending = false;

// ---------------------------------------------------------------- 輸出

void sendPose(const ImuSample& s, bool imuError, uint32_t tMs) {
  const uint8_t flags = proto::makeFlags(s.accuracy, battery.isLow(), imuError);
  const proto::PosePacket packet = proto::makePosePacket(flags, seq, tMs, s.w, s.x, s.y, s.z);
  ++seq;  // 送不出去也照樣加 1，網頁才算得出掉包
  uint8_t bytes[proto::kPosePacketSize];
  proto::encodePose(packet, bytes);
  ble.sendPose(bytes, sizeof(bytes));
}

constexpr float kRadToDeg = 57.29577951f;

// 四元數 → yaw/pitch/roll（ZYX，度），只給人眼看；網頁端有自己的角度計算
void toEulerDeg(const ImuSample& s, float& yaw, float& pitch, float& roll) {
  const float sinp = 2.0f * (s.w * s.y - s.z * s.x);
  roll = atan2f(2.0f * (s.w * s.x + s.y * s.z), 1.0f - 2.0f * (s.x * s.x + s.y * s.y)) * kRadToDeg;
  pitch = asinf(sinp > 1.0f ? 1.0f : (sinp < -1.0f ? -1.0f : sinp)) * kRadToDeg;
  yaw = atan2f(2.0f * (s.w * s.z + s.x * s.y), 1.0f - 2.0f * (s.y * s.y + s.z * s.z)) * kRadToDeg;
}

// 參考姿態 a 到目前姿態 b 的總旋轉角（度，不分軸）：conj(a)·b 的旋轉角
float angleFromRefDeg(const ImuSample& a, const ImuSample& b) {
  const float w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  const float x = a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y;
  const float y = a.w * b.y - a.y * b.w - a.z * b.x + a.x * b.z;
  const float z = a.w * b.z - a.z * b.w - a.x * b.y + a.y * b.x;
  return 2.0f * atan2f(sqrtf(x * x + y * y + z * z), fabsf(w)) * kRadToDeg;
}

void printPlot(const ImuSample& s) {
  float yaw, pitch, roll;
  toEulerDeg(s, yaw, pitch, roll);
  const float rel = angleFromRefDeg(plotRef, s);
  if (plotMode == PlotMode::kCsv) {
    if (plotHeaderPending) {
      Serial.println("t,qw,qx,qy,qz,yaw,pitch,roll,acc,rel");
      plotHeaderPending = false;
    }
    Serial.printf("%lu,%.4f,%.4f,%.4f,%.4f,%.1f,%.1f,%.1f,%u,%.2f\n",
                  static_cast<unsigned long>(s.tMs), s.w, s.x, s.y, s.z, yaw, pitch, roll,
                  s.accuracy, rel);
  } else if (plotMode == PlotMode::kTeleplot) {
    // Teleplot 格式：>名稱:時間戳(ms):值
    const unsigned long t = s.tMs;
    Serial.printf(">qw:%lu:%.4f\n>qx:%lu:%.4f\n>qy:%lu:%.4f\n>qz:%lu:%.4f\n", t, s.w, t, s.x, t,
                  s.y, t, s.z);
    Serial.printf(">yaw:%lu:%.1f\n>pitch:%lu:%.1f\n>roll:%lu:%.1f\n>acc:%lu:%u\n>rel:%lu:%.2f\n", t,
                  yaw, t, pitch, t, roll, t, s.accuracy, t, rel);
  }
}

void printStatus() {
  Serial.printf("[狀態] %s  韌體 %s  IMU %s（%s）  %u Hz  串流 %s\n", ble.deviceName(), FW_VERSION,
                imu->name(), imuOk ? "正常" : "錯誤", rateHz, streaming ? "開" : "關");
  Serial.printf("[狀態] BLE %s，pose 訂閱 %s，drops %lu，seq %u\n",
                ble.isConnected() ? "已連線" : "廣播中", ble.isPoseSubscribed() ? "是" : "否",
                static_cast<unsigned long>(ble.drops()), seq);
  Serial.printf("[狀態] 電池 %lu mV（%u%%）%s%s\n", static_cast<unsigned long>(battery.millivolts()),
                battery.percent(), battery.isLow() ? " 低電量" : "",
                battery.isPresent() ? "" : (BATTERY_FITTED ? "（量不到電壓：分壓電阻有接嗎？）" : "（USB 供電版，不量電池）"));
}

void printHelp() {
  Serial.println("序列埠指令（輸入單一字母）：");
  Serial.println("  p  開/關 CSV 輸出（t,qw,qx,qy,qz,yaw,pitch,roll,acc,rel），可用 Serial Plotter 或存檔");
  Serial.println("  t  開/關 Teleplot 格式輸出（VS Code Teleplot 擴充功能）");
  Serial.println("  z  把目前姿態設為參考（rel 欄位 = 與參考姿態的夾角，台架測試用）");
  Serial.println("  i  顯示狀態    c  儲存校正（BNO085：動態校正；MPU6050：加速度計偏移）    v  測試震動    h  說明");
}

// ---------------------------------------------------------------- 動作

void applyRate(uint8_t hz) {
  rateHz = hz;
  imu->setRateHz(hz);
  ble.setRateHz(hz);
}

[[noreturn]] void enterDeepSleep() {
  Serial.println("[睡眠] 進入深度睡眠，按 RESET 喚醒");
  vibration.stop();
  imu->sleep();
  ble.disconnect();
  delay(200);  // 讓斷線封包送出去

  // 睡眠期間把馬達腳固定在低電位、BNO085 RST 固定在高電位，避免浮接亂動
  digitalWrite(PIN_VIBRATION, LOW);
  gpio_hold_en(static_cast<gpio_num_t>(PIN_VIBRATION));
  if (PIN_IMU_RST >= 0) {
    pinMode(PIN_IMU_RST, OUTPUT);
    digitalWrite(PIN_IMU_RST, HIGH);
    gpio_hold_en(static_cast<gpio_num_t>(PIN_IMU_RST));
  }
  gpio_deep_sleep_hold_en();

  Serial.flush();
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);  // 只有 RESET 能叫醒
  esp_deep_sleep_start();
}

[[noreturn]] void reboot() {
  Serial.println("[重開] 重新開機");
  ble.disconnect();
  delay(200);
  ESP.restart();
  for (;;) {
  }
}

void handleCommand(const ControlCommand& c) {
  if (c.len == 0) return;
  switch (c.data[0]) {
    case proto::kOpSetRate:
      if (c.len >= 2 && proto::isAllowedRate(c.data[1])) applyRate(c.data[1]);
      break;
    case proto::kOpVibrate:
      if (c.len >= 2) {
        const uint16_t ms = c.len >= 4 ? static_cast<uint16_t>(c.data[2] | (c.data[3] << 8)) : 0;
        vibration.play(c.data[1], ms);
      }
      break;
    case proto::kOpStream:
      if (c.len >= 2 && c.data[1] <= 1) streaming = c.data[1] == 1;
      break;
    case proto::kOpSaveCal:
      Serial.println(imu->saveCalibration() ? "[校正] 已儲存" : "[校正] 這個 IMU 不支援或儲存失敗");
      break;
    case proto::kOpIdentify:
      vibration.identify();
      break;
    case proto::kOpSleep:
      enterDeepSleep();
    case proto::kOpReboot:
      reboot();
    default:
      break;  // 不認得的指令忽略
  }
}

void handleSerial() {
  while (Serial.available() > 0) {
    const int ch = Serial.read();
    switch (ch) {
      case 'p':
        plotMode = plotMode == PlotMode::kCsv ? PlotMode::kOff : PlotMode::kCsv;
        plotHeaderPending = true;
        break;
      case 't':
        plotMode = plotMode == PlotMode::kTeleplot ? PlotMode::kOff : PlotMode::kTeleplot;
        break;
      case 'z':
        zeroPending = true;
        Serial.println("[參考] 下一筆姿態設為 0°");
        break;
      case 'i':
        printStatus();
        break;
      case 'c':
        Serial.println(imu->saveCalibration() ? "[校正] 已儲存" : "[校正] 這個 IMU 不支援或儲存失敗");
        break;
      case 'v':
        vibration.play(proto::kPatternDouble, 0);
        break;
      case 'h':
      case '?':
        printHelp();
        break;
      default:
        break;  // 換行等其他字元忽略
    }
  }
}

void serviceImu(uint32_t now) {
  if (imuOk) {
    ImuSample s;
    if (imu->poll(s)) {
      lastSample = s;
      lastSampleMs = now;
      if (zeroPending) {
        plotRef = s;
        zeroPending = false;
      }
      if (streaming && ble.isPoseSubscribed()) sendPose(s, false, s.tMs);
      if (plotMode != PlotMode::kOff) printPlot(s);
    } else if (now - lastSampleMs > IMU_STALL_TIMEOUT_MS) {
      Serial.println("[IMU] 超過 1 秒沒有資料，重置感測器");
      imuOk = imu->recover();
      if (imuOk) imu->setRateHz(rateHz);
      lastSampleMs = lastImuRetryMs = millis();
    }
    return;
  }

  // IMU 失效：定時重試；串流中定時送「IMU 錯誤」封包，讓網頁知道不是藍牙斷線
  if (now - lastImuRetryMs >= IMU_RETRY_INTERVAL_MS) {
    imuOk = imu->recover();
    if (imuOk) {
      imu->setRateHz(rateHz);
      Serial.println("[IMU] 重新初始化成功");
    }
    lastSampleMs = lastImuRetryMs = millis();
  }
  if (!imuOk && streaming && ble.isPoseSubscribed() &&
      now - lastErrorPacketMs >= IMU_ERROR_PACKET_INTERVAL_MS) {
    lastErrorPacketMs = now;
    ImuSample errorSample = lastSample;
    errorSample.accuracy = 0;
    sendPose(errorSample, true, now);
  }
}

}  // namespace

void setup() {
  // 最先把馬達腳拉低；從深度睡眠醒來時要先解除 hold
  gpio_hold_dis(static_cast<gpio_num_t>(PIN_VIBRATION));
  gpio_hold_dis(static_cast<gpio_num_t>(PIN_IMU_RST));
  gpio_deep_sleep_hold_dis();
  vibration.begin();

  Serial.begin(SERIAL_BAUD);
  Serial.setTxTimeoutMs(5);  // 沒開序列埠監看視窗時不要卡住

  battery.begin();

  imu = &createImuSource();
  imuOk = imu->begin();
  imu->setRateHz(rateHz);
  lastSampleMs = lastImuRetryMs = millis();

  if (!ble.begin(imu->name(), rateHz)) {
    Serial.println("[BLE] 初始化失敗");
  }
  ble.setBatteryLevel(battery.percent(), false);

  Serial.printf("\n[開機] %s  韌體 %s  IMU %s：%s\n", ble.deviceName(), FW_VERSION, imu->name(),
                imuOk ? "已偵測到" : "找不到（檢查接線，見 docs/hardware/06-troubleshooting.md）");
  printHelp();
  vibration.play(proto::kPatternShort, 0);  // 開機提示
}

void loop() {
  const uint32_t now = millis();

  if (ble.takeNewConnectionEvent()) streaming = true;

  ControlCommand cmd;
  while (ble.popCommand(cmd)) handleCommand(cmd);

  serviceImu(now);
  vibration.update(now);

  if (battery.update(now)) ble.setBatteryLevel(battery.percent(), false);
  if (now - lastBatteryNotifyMs >= BATTERY_NOTIFY_INTERVAL_MS) {
    lastBatteryNotifyMs = now;
    ble.setBatteryLevel(battery.percent(), true);
  }

  ble.service(now);
  handleSerial();

  // 讓出 CPU 1 ms：IDLE 工作才跑得到（看門狗），也省一點電
  delay(1);
}
