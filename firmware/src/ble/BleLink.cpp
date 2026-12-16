#include "BleLink.h"

#include <Arduino.h>
#include <NimBLEDevice.h>
#include <esp_mac.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <stdio.h>
#include <string.h>

#include "config.h"
#include "protocol.h"

namespace {

constexpr uint16_t kConnNone = BLE_HS_CONN_HANDLE_NONE;
constexpr size_t kCommandQueueDepth = 8;
constexpr uint16_t kInfoMaxLen = 128;

BleLink* gLink = nullptr;
NimBLEServer* gServer = nullptr;
NimBLECharacteristic* gPoseChar = nullptr;
NimBLECharacteristic* gControlChar = nullptr;
NimBLECharacteristic* gInfoChar = nullptr;
NimBLECharacteristic* gBatteryChar = nullptr;
QueueHandle_t gCommandQueue = nullptr;

// 以下由 NimBLE 主機工作寫入、主迴圈讀取；都是 32 位元以內的對齊變數，讀寫本身不會被切開
volatile uint16_t gConnHandle = kConnNone;
volatile bool gPoseSubscribed = false;
volatile bool gNewConnection = false;

void buildInfoJson(char* buf, size_t size) {
  // 格式固定：{"proto":1,"fw":"0.1.0","imu":"BNO085","hz":50,"drops":0}
  snprintf(buf, size, "{\"proto\":%u,\"fw\":\"%s\",\"imu\":\"%s\",\"hz\":%u,\"drops\":%lu}",
           static_cast<unsigned>(proto::kProtocolVersion), FW_VERSION,
           gLink ? gLink->imuName() : "", gLink ? static_cast<unsigned>(gLink->rateHz()) : 0u,
           gLink ? static_cast<unsigned long>(gLink->drops()) : 0ul);
}

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* server, NimBLEConnInfo& info) override {
    gConnHandle = info.getConnHandle();
    gPoseSubscribed = false;
    gNewConnection = true;
    // 只是送出請求，不會等待；中央裝置（電腦/手機）可以不接受
    server->updateConnParams(info.getConnHandle(), BLE_CONN_INTERVAL_MIN, BLE_CONN_INTERVAL_MAX,
                             BLE_CONN_LATENCY, BLE_SUPERVISION_TIMEOUT);
  }

  void onDisconnect(NimBLEServer*, NimBLEConnInfo& info, int) override {
    if (gConnHandle == info.getConnHandle()) {
      gConnHandle = kConnNone;
      gPoseSubscribed = false;
    }
    // 重新廣播由 advertiseOnDisconnect(true) 處理，主迴圈另有保險
  }
};

class PoseCallbacks : public NimBLECharacteristicCallbacks {
  void onSubscribe(NimBLECharacteristic*, NimBLEConnInfo& info, uint16_t subValue) override {
    if (info.getConnHandle() == gConnHandle) {
      gPoseSubscribed = (subValue & 0x0001) != 0;  // bit0 = notify
    }
  }
};

class ControlCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* chr, NimBLEConnInfo&) override {
    const NimBLEAttValue value = chr->getValue();
    if (value.size() == 0 || gCommandQueue == nullptr) return;
    ControlCommand cmd;
    cmd.len = static_cast<uint8_t>(value.size() > ControlCommand::kMaxLen ? ControlCommand::kMaxLen
                                                                          : value.size());
    memcpy(cmd.data, value.data(), cmd.len);
    // 不等待：佇列滿了就丟掉這筆指令
    xQueueSend(gCommandQueue, &cmd, 0);
  }
};

class InfoCallbacks : public NimBLECharacteristicCallbacks {
  void onRead(NimBLECharacteristic* chr, NimBLEConnInfo&) override {
    char json[kInfoMaxLen];
    buildInfoJson(json, sizeof(json));
    chr->setValue(json);
  }
};

ServerCallbacks gServerCallbacks;
PoseCallbacks gPoseCallbacks;
ControlCallbacks gControlCallbacks;
InfoCallbacks gInfoCallbacks;

}  // namespace

bool BleLink::begin(const char* imuName, uint8_t rateHz) {
  gLink = this;
  imuName_ = imuName;
  rateHz_ = rateHz;

  gCommandQueue = xQueueCreate(kCommandQueueDepth, sizeof(ControlCommand));
  if (gCommandQueue == nullptr) return false;

  // 名稱：NeckBand- + 藍牙 MAC 最後 2 bytes（大寫十六進位）
  uint8_t mac[6] = {};
  esp_read_mac(mac, ESP_MAC_BT);
  snprintf(deviceName_, sizeof(deviceName_), "%s%02X%02X", DEVICE_NAME_PREFIX, mac[4], mac[5]);

  if (!NimBLEDevice::init(deviceName_)) return false;
  NimBLEDevice::setPower(BLE_TX_POWER_DBM);
  // 不配對、不加密，避免 Windows 跳出配對視窗
  NimBLEDevice::setSecurityAuth(false, false, false);

  gServer = NimBLEDevice::createServer();
  gServer->setCallbacks(&gServerCallbacks, false);
  gServer->advertiseOnDisconnect(true);

  NimBLEService* svc = gServer->createService(proto::kServiceUuid);
  gPoseChar = svc->createCharacteristic(proto::kPoseCharUuid, NIMBLE_PROPERTY::NOTIFY,
                                        proto::kPosePacketSize);
  gPoseChar->setCallbacks(&gPoseCallbacks);
  gControlChar = svc->createCharacteristic(proto::kControlCharUuid, NIMBLE_PROPERTY::WRITE,
                                           ControlCommand::kMaxLen);
  gControlChar->setCallbacks(&gControlCallbacks);
  gInfoChar = svc->createCharacteristic(proto::kInfoCharUuid, NIMBLE_PROPERTY::READ, kInfoMaxLen);
  gInfoChar->setCallbacks(&gInfoCallbacks);
  char json[kInfoMaxLen];
  buildInfoJson(json, sizeof(json));
  gInfoChar->setValue(json);

  NimBLEService* bas = gServer->createService(NimBLEUUID(proto::kBatteryServiceUuid16));
  gBatteryChar = bas->createCharacteristic(NimBLEUUID(proto::kBatteryLevelCharUuid16),
                                           NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY, 1);
  const uint8_t initialLevel = 0;
  gBatteryChar->setValue(&initialLevel, 1);

  // NimBLE 2.x：服務在 server 啟動（開始廣播）時自動啟動，不必各自 start()

  // 廣播封包：flags + 128-bit 服務 UUID；名稱放 scan response（放不下 31 bytes）
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  NimBLEAdvertisementData advData;
  advData.setFlags(BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP);
  advData.setCompleteServices(NimBLEUUID(proto::kServiceUuid));
  NimBLEAdvertisementData scanData;
  scanData.setName(deviceName_);
  adv->enableScanResponse(true);  // 要在 set...Data 之前呼叫（它會清掉「資料已設定」旗標）
  adv->setAdvertisementData(advData);
  adv->setScanResponseData(scanData);
  adv->setMinInterval(160);  // 100 ms（單位 0.625 ms）
  adv->setMaxInterval(240);  // 150 ms
  return adv->start();
}

bool BleLink::isConnected() const { return gConnHandle != kConnNone; }

bool BleLink::isPoseSubscribed() const { return gConnHandle != kConnNone && gPoseSubscribed; }

bool BleLink::sendPose(const uint8_t* data, size_t len) {
  const uint16_t handle = gConnHandle;
  if (handle == kConnNone || gPoseChar == nullptr) return false;
  if (gPoseChar->notify(data, len, handle)) return true;
  drops_ = drops_ + 1;
  return false;
}

void BleLink::setBatteryLevel(uint8_t percent, bool notify) {
  if (gBatteryChar == nullptr) return;
  gBatteryChar->setValue(&percent, 1);
  // 不帶連線代號的 notify() 只會送給有訂閱的連線
  if (notify && isConnected()) gBatteryChar->notify();
}

bool BleLink::popCommand(ControlCommand& out) {
  if (gCommandQueue == nullptr) return false;
  return xQueueReceive(gCommandQueue, &out, 0) == pdTRUE;
}

bool BleLink::takeNewConnectionEvent() {
  if (!gNewConnection) return false;
  gNewConnection = false;
  return true;
}

void BleLink::service(uint32_t nowMs) {
  if (nowMs - lastServiceMs_ < 1000) return;
  lastServiceMs_ = nowMs;
  if (gServer == nullptr) return;

  // Info 平常在 onRead 回呼裡即時產生；這裡每秒再同步一次，雙重保險
  if (gInfoChar != nullptr && (rateHz_ != infoRateHz_ || drops_ != infoDrops_)) {
    infoRateHz_ = rateHz_;
    infoDrops_ = drops_;
    char json[kInfoMaxLen];
    buildInfoJson(json, sizeof(json));
    gInfoChar->setValue(json);
  }

  // 連線狀態只由回呼更新（這裡改會和 onConnect 搶）；這裡只負責補開廣播
  if (gServer->getConnectedCount() == 0) {
    NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
    if (!adv->isAdvertising()) adv->start();
  }
}

void BleLink::disconnect() {
  const uint16_t handle = gConnHandle;
  if (gServer != nullptr && handle != kConnNone) gServer->disconnect(handle);
}
