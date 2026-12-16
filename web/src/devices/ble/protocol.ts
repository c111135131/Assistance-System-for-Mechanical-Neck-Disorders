// 頭帶 BLE 協定，與 firmware/include/protocol.h 及 docs/ble-protocol.md 一致。
import type { Quat } from '../../core/math/quat';

export const SERVICE_UUID = '3480a55b-0001-4073-b4b4-4cfdc7e48fa0';
export const POSE_CHAR_UUID = '3480a55b-0002-4073-b4b4-4cfdc7e48fa0';
export const CONTROL_CHAR_UUID = '3480a55b-0003-4073-b4b4-4cfdc7e48fa0';
export const INFO_CHAR_UUID = '3480a55b-0004-4073-b4b4-4cfdc7e48fa0';
export const DEVICE_NAME_PREFIX = 'NeckBand';

export const PROTOCOL_VERSION = 1;
export const PACKET_SIZE = 16;
const Q14 = 16384;

export const Opcode = {
  SET_RATE: 0x01,
  VIBRATE: 0x02,
  STREAM: 0x03,
  SAVE_CAL: 0x04,
  IDENTIFY: 0x05,
  SLEEP: 0x06,
  REBOOT: 0x7f,
} as const;

export interface PosePacket {
  version: number;
  /** 感測器精度 0–3 */
  accuracy: number;
  lowBattery: boolean;
  imuError: boolean;
  seq: number;
  tMs: number;
  q: Quat;
}

export function parsePosePacket(view: DataView): PosePacket {
  if (view.byteLength < PACKET_SIZE) throw new Error(`封包長度 ${view.byteLength}，應為 ${PACKET_SIZE}`);
  const version = view.getUint8(0);
  if (version !== PROTOCOL_VERSION) throw new Error(`不支援的協定版本 ${version}`);
  const flags = view.getUint8(1);
  return {
    version,
    accuracy: flags & 0x03,
    lowBattery: (flags & 0x04) !== 0,
    imuError: (flags & 0x08) !== 0,
    seq: view.getUint16(2, true),
    tMs: view.getUint32(4, true),
    q: [view.getInt16(8, true) / Q14, view.getInt16(10, true) / Q14, view.getInt16(12, true) / Q14, view.getInt16(14, true) / Q14],
  };
}

/** 與韌體相同的編碼（單元測試與重播工具用） */
export function encodePosePacket(p: { flags: number; seq: number; tMs: number; q: Quat }): Uint8Array {
  const buf = new Uint8Array(PACKET_SIZE);
  const v = new DataView(buf.buffer);
  v.setUint8(0, PROTOCOL_VERSION);
  v.setUint8(1, p.flags);
  v.setUint16(2, p.seq & 0xffff, true);
  v.setUint32(4, p.tMs >>> 0, true);
  p.q.forEach((c, i) => v.setInt16(8 + i * 2, toQ14(c), true));
  return buf;
}

/** 四捨五入時 0.5 遠離 0，再截到 int16 範圍 */
export function toQ14(value: number): number {
  const r = Math.sign(value) * Math.floor(Math.abs(value) * Q14 + 0.5);
  return Math.max(-32768, Math.min(32767, r));
}

export const commands = {
  setRate: (hz: 25 | 50 | 100) => Uint8Array.of(Opcode.SET_RATE, hz),
  vibrate: (pattern: 1 | 2 | 3, ms = 0) => Uint8Array.of(Opcode.VIBRATE, pattern, ms & 0xff, (ms >> 8) & 0xff),
  stream: (on: boolean) => Uint8Array.of(Opcode.STREAM, on ? 1 : 0),
  saveCalibration: () => Uint8Array.of(Opcode.SAVE_CAL),
  identify: () => Uint8Array.of(Opcode.IDENTIFY),
  sleep: () => Uint8Array.of(Opcode.SLEEP),
  reboot: () => Uint8Array.of(Opcode.REBOOT),
};

export interface DeviceInfo {
  proto: number;
  fw: string;
  imu: string;
  hz: number;
  drops: number;
}

export function parseInfo(view: DataView): DeviceInfo | null {
  try {
    const text = new TextDecoder().decode(view);
    return JSON.parse(text) as DeviceInfo;
  } catch {
    return null;
  }
}

/** 序號掉包統計：u16 溢位處理 */
export class LossCounter {
  private last: number | null = null;
  received = 0;
  expected = 0;

  push(seq: number): void {
    if (this.last !== null) {
      const gap = (seq - this.last + 0x10000) & 0xffff;
      // gap = 0 是重複封包；gap 太大視為裝置重開，不計入
      if (gap > 0 && gap < 1000) this.expected += gap;
      else if (gap >= 1000) this.expected += 1;
    } else {
      this.expected += 1;
    }
    this.received += 1;
    this.last = seq;
  }

  lossPct(): number {
    return this.expected > 0 ? Math.max(0, (1 - this.received / this.expected) * 100) : 0;
  }

  reset(): void {
    this.last = null;
    this.received = this.expected = 0;
  }
}
