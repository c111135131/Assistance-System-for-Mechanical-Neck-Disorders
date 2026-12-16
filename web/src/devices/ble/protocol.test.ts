import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LossCounter, commands, encodePosePacket, parsePosePacket, toQ14 } from './protocol';
import type { Quat } from '../../core/math/quat';

const root = resolve(__dirname, '../../../..');
const golden = JSON.parse(readFileSync(resolve(root, 'shared/golden-packets.json'), 'utf8')) as {
  packets: { name: string; flags: number; seq: number; tMs: number; q: number[]; qInt: number[]; hex: string }[];
};

const hexToView = (hex: string) => new DataView(Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16))).buffer);
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

describe('BLE 封包（共用黃金資料）', () => {
  for (const g of golden.packets) {
    it(`編碼 ${g.name}`, () => {
      expect(toHex(encodePosePacket({ flags: g.flags, seq: g.seq, tMs: g.tMs, q: g.q as unknown as Quat }))).toBe(g.hex);
    });
    it(`解碼 ${g.name}`, () => {
      const p = parsePosePacket(hexToView(g.hex));
      expect(p.seq).toBe(g.seq);
      expect(p.tMs).toBe(g.tMs);
      expect(p.accuracy).toBe(g.flags & 3);
      expect(p.lowBattery).toBe((g.flags & 4) !== 0);
      expect(p.imuError).toBe((g.flags & 8) !== 0);
      p.q.forEach((v, i) => expect(v).toBeCloseTo(g.qInt[i] / 16384, 9));
    });
  }

  it('韌體的 golden.h 與共用 JSON 一致', () => {
    const header = resolve(root, 'firmware/test/test_packet/golden.h');
    if (!existsSync(header)) return; // 韌體尚未產生時略過
    const text = readFileSync(header, 'utf8').toLowerCase();
    for (const g of golden.packets) expect(text).toContain(g.hex);
  });

  it('Q14 四捨五入遠離 0 並截斷', () => {
    expect(toQ14(0.5 / 16384)).toBe(1);
    expect(toQ14(-0.5 / 16384)).toBe(-1);
    expect(toQ14(3)).toBe(32767);
    expect(toQ14(-3)).toBe(-32768);
  });

  it('拒絕長度不足與版本不符', () => {
    expect(() => parsePosePacket(new DataView(new ArrayBuffer(10)))).toThrow();
    const bad = hexToView(golden.packets[0].hex);
    bad.setUint8(0, 2);
    expect(() => parsePosePacket(bad)).toThrow();
  });

  it('控制指令位元組', () => {
    expect(Array.from(commands.vibrate(2, 300))).toEqual([0x02, 2, 0x2c, 0x01]);
    expect(Array.from(commands.setRate(100))).toEqual([0x01, 100]);
  });
});

describe('掉包統計', () => {
  it('計算缺號並處理 u16 溢位', () => {
    const c = new LossCounter();
    for (const s of [65533, 65534, 65535, 1, 2]) c.push(s); // 缺 0
    expect(c.expected).toBe(6);
    expect(c.received).toBe(5);
    expect(c.lossPct()).toBeCloseTo(100 / 6, 6);
  });
});
