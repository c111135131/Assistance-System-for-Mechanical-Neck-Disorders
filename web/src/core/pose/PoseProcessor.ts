// 把姿態來源的原始樣本變成頭部角度：半球修正 → 剔除跳點 → 時間對齊 → 裝戴校正 → 歸零 → 臨床角度。
// 不碰瀏覽器 API，方便單元測試。
import { DEG, IDENTITY, alignHemisphere, angleBetween, average, mul, type Quat } from '../math/quat';
import { angularSpeedDeg, clinicalAngles, tare, type TimedQuat } from '../math/headAngles';
import type { HeadAngles, PoseSample } from './types';

const BUFFER_MS = 10_000;
const CLOCK_WINDOW_MS = 2_000;
const SPEED_WINDOW_MS = 100;
/** 頭部轉動不可能超過這個速度；超過且跳動 > 10° 視為雜訊 */
const GLITCH_SPEED = 1500;
const GLITCH_MIN_DEG = 10;
const MAX_CONSECUTIVE_REJECTS = 5;

class Ring<T extends { t: number }> {
  items: T[] = [];
  push(v: T): void {
    this.items.push(v);
    const cutoff = v.t - BUFFER_MS;
    if (this.items.length > 64 && this.items[0].t < cutoff) {
      let i = 0;
      while (i < this.items.length && this.items[i].t < cutoff) i++;
      this.items = this.items.slice(i);
    }
  }
  since(ms: number): T[] {
    if (this.items.length === 0) return [];
    const from = this.items[this.items.length - 1].t - ms;
    let i = this.items.length - 1;
    while (i > 0 && this.items[i - 1].t >= from) i--;
    return this.items.slice(i);
  }
  last(): T | undefined {
    return this.items[this.items.length - 1];
  }
  clear(): void {
    this.items = [];
  }
}

export class PoseProcessor {
  /** 感測器 → 頭部（只有 needsMount 時使用） */
  mount: Quat = IDENTITY;
  /** 歸零時的頭部姿態 q_WH0 */
  neutral: Quat = IDENTITY;
  /** 旋轉角的修正係數：MPU6050 的陀螺儀刻度誤差可達 ±3%，到貨時量一次（裝置頁「旋轉刻度檢查」） */
  rotationScale = 1;
  rejected = 0;

  private raw = new Ring<TimedQuat>();
  private head = new Ring<TimedQuat>();
  private angles = new Ring<HeadAngles>();
  private clock: { tl: number; off: number }[] = [];
  private prevQ: Quat | null = null;
  private prevT = 0;
  private consecutiveRejects = 0;
  private lastClockT = -Infinity;

  constructor(public needsMount: boolean) {}

  reset(): void {
    this.raw.clear();
    this.head.clear();
    this.angles.clear();
    this.clock = [];
    this.prevQ = null;
    this.consecutiveRejects = 0;
    this.rejected = 0;
    this.lastClockT = -Infinity;
  }

  /** 處理一筆樣本；被當成跳點剔除時回傳 null */
  push(s: PoseSample): HeadAngles | null {
    const t = this.alignClock(s);
    let q = this.prevQ ? alignHemisphere(s.q, this.prevQ) : s.q;
    if (this.prevQ) {
      const jumpDeg = angleBetween(this.prevQ, q) * DEG;
      const dt = Math.max((t - this.prevT) / 1000, 1e-3);
      if (jumpDeg > GLITCH_MIN_DEG && jumpDeg / dt > GLITCH_SPEED && this.consecutiveRejects < MAX_CONSECUTIVE_REJECTS) {
        this.consecutiveRejects++;
        this.rejected++;
        return null;
      }
    }
    this.consecutiveRejects = 0;
    this.prevQ = q;
    this.prevT = t;

    this.raw.push({ t, q });
    const qWH = this.needsMount ? mul(q, this.mount) : q;
    this.head.push({ t, q: qWH });

    const a = clinicalAngles(tare(this.neutral, qWH));
    a.rotation *= this.rotationScale;
    const out: HeadAngles = { t, ...a, speed: this.speedAt(t, qWH), quality: s.quality };
    this.angles.push(out);
    return out;
  }

  /** 以最近 windowMs 的平均姿態當作新的正中 */
  tareNow(windowMs = 300): boolean {
    const win = this.head.since(windowMs);
    if (win.length === 0) return false;
    this.neutral = average(win.map((w) => w.q));
    return true;
  }

  setMount(qSH: Quat): void {
    this.mount = qSH;
    // 裝戴改變後，頭部緩衝區與正中都要重算
    this.head.clear();
    this.neutral = IDENTITY;
  }

  /** 原始感測器姿態（校正用） */
  rawSince(ms: number): TimedQuat[] {
    return this.raw.since(ms);
  }

  headSince(ms: number): TimedQuat[] {
    return this.head.since(ms);
  }

  anglesSince(ms: number): HeadAngles[] {
    return this.angles.since(ms);
  }

  latest(): HeadAngles | undefined {
    return this.angles.last();
  }

  /** 本機時間 = 裝置時間 + offset；offset 取最近 2 秒 (到達 − 裝置) 的最小值，避開 BLE 成批送達的延遲 */
  private alignClock(s: PoseSample): number {
    const off = s.tLocal - s.tDevice;
    this.clock.push({ tl: s.tLocal, off });
    while (this.clock.length > 1 && this.clock[0].tl < s.tLocal - CLOCK_WINDOW_MS) this.clock.shift();
    let min = Infinity;
    for (const c of this.clock) min = Math.min(min, c.off);
    // offset 變小時不讓時間倒退
    this.lastClockT = Math.max(this.lastClockT, s.tDevice + min);
    return this.lastClockT;
  }

  private speedAt(t: number, q: Quat): number {
    const items = this.head.items;
    // 找 ~100 ms 前的那一筆
    for (let i = items.length - 2; i >= 0; i--) {
      if (t - items[i].t >= SPEED_WINDOW_MS) return angularSpeedDeg(items[i], { t, q });
    }
    if (items.length >= 2) return angularSpeedDeg(items[0], { t, q });
    return 0;
  }
}
