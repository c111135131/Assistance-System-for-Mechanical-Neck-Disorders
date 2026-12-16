// BLE 周邊（NimBLE-Arduino 2.x）：頭帶服務 + 電池服務。規格見 docs/ble-protocol.md。
// 回呼在 NimBLE 的主機工作裡執行，只做「記錄狀態、放進佇列」這類不會阻塞的事；
// 真正的動作（改頻率、震動、睡眠…）都在主迴圈處理。整個程式只有一個 BleLink。
#pragma once

#include <stddef.h>
#include <stdint.h>

struct ControlCommand {
  static constexpr size_t kMaxLen = 8;
  uint8_t len = 0;
  uint8_t data[kMaxLen] = {};
};

class BleLink {
 public:
  // imuName 會放進 Info JSON，必須是字串常數（指標要一直有效）。
  bool begin(const char* imuName, uint8_t rateHz);

  const char* deviceName() const { return deviceName_; }

  bool isConnected() const;
  bool isPoseSubscribed() const;

  // 送出一筆 pose 給已訂閱的連線；送不出去會累加 drops。
  bool sendPose(const uint8_t* data, size_t len);

  // 更新電量；notify=true 時順便通知已訂閱的裝置。
  void setBatteryLevel(uint8_t percent, bool notify);

  // 從控制指令佇列取出一筆（主迴圈呼叫）。
  bool popCommand(ControlCommand& out);

  // 有新連線時回傳一次 true（主迴圈用來把串流重設成預設的「開」）。
  bool takeNewConnectionEvent();

  // Info JSON 用的資料。
  void setRateHz(uint8_t hz) { rateHz_ = hz; }
  uint8_t rateHz() const { return rateHz_; }
  const char* imuName() const { return imuName_; }
  uint32_t drops() const { return drops_; }

  // 主迴圈定時呼叫：保險起見，沒連線又沒在廣播時重新開始廣播。
  void service(uint32_t nowMs);

  // 主動斷線（進入睡眠前）。
  void disconnect();

 private:
  char deviceName_[24] = {};
  const char* imuName_ = "";
  volatile uint8_t rateHz_ = 50;
  volatile uint32_t drops_ = 0;
  uint32_t lastServiceMs_ = 0;
  uint8_t infoRateHz_ = 0;    // Info 特徵值目前內容對應的 hz
  uint32_t infoDrops_ = 0;    // Info 特徵值目前內容對應的 drops
};
