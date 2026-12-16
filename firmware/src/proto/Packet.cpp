#include "Packet.h"

#include <math.h>

namespace proto {

namespace {

void putU16(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v & 0xFF);
  p[1] = static_cast<uint8_t>(v >> 8);
}

void putU32(uint8_t* p, uint32_t v) {
  p[0] = static_cast<uint8_t>(v & 0xFF);
  p[1] = static_cast<uint8_t>((v >> 8) & 0xFF);
  p[2] = static_cast<uint8_t>((v >> 16) & 0xFF);
  p[3] = static_cast<uint8_t>(v >> 24);
}

uint16_t getU16(const uint8_t* p) {
  return static_cast<uint16_t>(p[0] | (static_cast<uint16_t>(p[1]) << 8));
}

uint32_t getU32(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
}

// i16 以二補數存放
void putI16(uint8_t* p, int16_t v) { putU16(p, static_cast<uint16_t>(v)); }
int16_t getI16(const uint8_t* p) { return static_cast<int16_t>(getU16(p)); }

}  // namespace

int16_t floatToQ14(float value) {
  if (isnan(value)) return 0;
  // roundf 本身就是「0.5 遠離 0」；不要用 floor(x + 0.5)，邊界值會進位錯
  const float scaled = roundf(value * kQ14Scale);
  if (scaled >= 32767.0f) return 32767;
  if (scaled <= -32768.0f) return -32768;
  return static_cast<int16_t>(scaled);
}

float q14ToFloat(int16_t value) { return static_cast<float>(value) / kQ14Scale; }

uint8_t makeFlags(uint8_t accuracy, bool lowBattery, bool imuError) {
  uint8_t flags = static_cast<uint8_t>(accuracy & kFlagAccuracyMask);
  if (lowBattery) flags |= kFlagLowBattery;
  if (imuError) flags |= kFlagImuError;
  return flags;
}

PosePacket makePosePacket(uint8_t flags, uint16_t seq, uint32_t tMs, float w, float x, float y,
                          float z) {
  PosePacket p;
  p.version = kProtocolVersion;
  p.flags = flags;
  p.seq = seq;
  p.tMs = tMs;
  p.qw = floatToQ14(w);
  p.qx = floatToQ14(x);
  p.qy = floatToQ14(y);
  p.qz = floatToQ14(z);
  return p;
}

void encodePose(const PosePacket& packet, uint8_t* out) {
  out[kOffsetVersion] = packet.version;
  out[kOffsetFlags] = packet.flags;
  putU16(out + kOffsetSeq, packet.seq);
  putU32(out + kOffsetTimeMs, packet.tMs);
  putI16(out + kOffsetQw, packet.qw);
  putI16(out + kOffsetQx, packet.qx);
  putI16(out + kOffsetQy, packet.qy);
  putI16(out + kOffsetQz, packet.qz);
}

bool decodePose(const uint8_t* data, size_t length, PosePacket& out) {
  if (data == nullptr || length != kPosePacketSize) return false;
  if (data[kOffsetVersion] != kProtocolVersion) return false;
  out.version = data[kOffsetVersion];
  out.flags = data[kOffsetFlags];
  out.seq = getU16(data + kOffsetSeq);
  out.tMs = getU32(data + kOffsetTimeMs);
  out.qw = getI16(data + kOffsetQw);
  out.qx = getI16(data + kOffsetQx);
  out.qy = getI16(data + kOffsetQy);
  out.qz = getI16(data + kOffsetQz);
  return true;
}

}  // namespace proto
