// 測試用的模擬頭部：以固定頻率移動到目標角度，加上雜訊，並模擬歸零與訊號中斷。
// 只給單元測試使用，不會被網頁載入。
import type { HeadAngles } from '../../core/pose/types';

export interface Angles {
  rotation: number;
  flexion: number;
  lateral: number;
}

const ZERO: Angles = { rotation: 0, flexion: 0, lateral: 0 };

export class HeadSim {
  t = 0;
  truth: Angles = { ...ZERO };
  private offset: Angles = { ...ZERO };
  private hist: { t: number; a: Angles }[] = [];
  private seed: number;
  /** 在這個時間之前不送出樣本（模擬斷訊） */
  dropUntil = -1;

  constructor(
    public dtMs = 20,
    public noiseDeg = 0.08,
    seed = 12345,
  ) {
    this.seed = seed;
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed / 2147483647 - 0.5) * 2;
  }

  /** 每個軸以 rateDps 往目標移動一步；回傳（相對於歸零點的）樣本，斷訊時回傳 null */
  step(target: Partial<Angles>, rateDps = 40): HeadAngles | null {
    this.t += this.dtMs;
    const maxStep = (rateDps * this.dtMs) / 1000;
    for (const k of ['rotation', 'flexion', 'lateral'] as const) {
      const goal = target[k] ?? 0;
      const d = goal - this.truth[k];
      this.truth[k] += Math.abs(d) <= maxStep ? d : Math.sign(d) * maxStep;
    }
    const noisy: Angles = {
      rotation: this.truth.rotation + this.noiseDeg * this.rnd(),
      flexion: this.truth.flexion + this.noiseDeg * this.rnd(),
      lateral: this.truth.lateral + this.noiseDeg * this.rnd(),
    };
    this.hist.push({ t: this.t, a: noisy });
    while (this.hist.length > 2 && this.hist[0].t < this.t - 500) this.hist.shift();
    if (this.t < this.dropUntil) return null;
    return {
      t: this.t,
      rotation: noisy.rotation - this.offset.rotation,
      flexion: noisy.flexion - this.offset.flexion,
      lateral: noisy.lateral - this.offset.lateral,
      speed: this.speed(noisy),
      quality: 1,
    };
  }

  /** 歸零：之後的樣本以目前姿勢為 0 */
  tare(): void {
    this.offset = { ...this.truth };
  }

  /** 與 PoseProcessor 相同：與約 100 ms 前那一筆比較 */
  private speed(now: Angles): number {
    for (let i = this.hist.length - 2; i >= 0; i--) {
      const h = this.hist[i];
      if (this.t - h.t >= 100) {
        const d = Math.hypot(now.rotation - h.a.rotation, now.flexion - h.a.flexion, now.lateral - h.a.lateral);
        return d / ((this.t - h.t) / 1000);
      }
    }
    return 0;
  }
}
