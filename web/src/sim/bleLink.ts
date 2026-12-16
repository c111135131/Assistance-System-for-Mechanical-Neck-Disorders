// 虛擬藍牙連線：韌體把姿態編成 16-byte 封包（與真的頭帶相同的格式與 Q14 量化），
// 封包等到下一個「連線事件」才成批送達瀏覽器，並可能掉包。網頁端用真正的 parsePosePacket 解碼。
import { normalize, type Quat } from '../core/math/quat';
import type { PoseSample } from '../core/pose/types';
import { encodePosePacket, parsePosePacket } from '../devices/ble/protocol';
import type { Rng } from './rng';

export interface BleOptions {
  /** 連線間隔（ms）。Web Bluetooth 在 Windows 上常見 15–30 ms */
  connIntervalMs: number;
  /** 應用層掉包率（%） */
  lossPct: number;
  /** 每個連線事件最多送幾個封包 */
  maxPerEvent: number;
  /** 裝置時鐘與瀏覽器時鐘差多少（ms）；即時使用時設 0 */
  clockOffsetMs?: number;
  /** 第一個連線事件的大約時間（ms，裝置時間）；即時使用時設為現在 */
  startMs?: number;
}

export interface Delivered {
  sample: PoseSample;
  /** 這個封包對應的真實頭部姿態（只給模擬比對用） */
  truth: Quat;
}

interface Queued {
  bytes: Uint8Array;
  tDev: number;
  truth: Quat;
}

/** 預設的時鐘差：任意值，PoseProcessor 會自己對齊 */
const CLOCK_OFFSET_MS = 123_456;

export class BleLink {
  private seq = 0;
  private queue: Queued[] = [];
  private nextEvent: number;
  sent = 0;
  dropped = 0;

  constructor(
    private rng: Rng,
    private opts: BleOptions,
  ) {
    this.nextEvent = (opts.startMs ?? 0) + rng.uniform(0, opts.connIntervalMs);
  }

  /** 頭帶送出一筆。tDev：裝置時間（ms）；韌體的 millis() 是整數 */
  send(tDev: number, q: Quat, accuracy: number, truth: Quat): void {
    const seq = this.seq++ & 0xffff;
    this.sent++;
    if (this.rng.chance(this.opts.lossPct / 100)) {
      this.dropped++;
      return;
    }
    const bytes = encodePosePacket({ flags: accuracy & 0x03, seq, tMs: Math.floor(tDev), q });
    this.queue.push({ bytes, tDev, truth });
  }

  /** 取出在 tNow（裝置時間）之前的連線事件送達的封包 */
  deliver(tNow: number): Delivered[] {
    const out: Delivered[] = [];
    while (this.nextEvent <= tNow) {
      const ev = this.nextEvent;
      let n = 0;
      while (this.queue.length && this.queue[0].tDev <= ev && n < this.opts.maxPerEvent) {
        const item = this.queue.shift()!;
        const p = parsePosePacket(new DataView(item.bytes.buffer));
        out.push({
          sample: {
            tDevice: p.tMs,
            tLocal: ev + (this.opts.clockOffsetMs ?? CLOCK_OFFSET_MS) + this.rng.uniform(0, 2),
            // 與 BleHeadbandSource 相同：Q14 解碼後先正規化
            q: normalize(p.q),
            quality: p.accuracy / 3,
            seq: p.seq,
          },
          truth: item.truth,
        });
        n++;
      }
      this.nextEvent += this.opts.connIntervalMs;
    }
    return out;
  }
}
