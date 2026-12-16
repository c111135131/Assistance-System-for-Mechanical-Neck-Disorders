// 模擬用的可重現亂數：同一個種子永遠得到同一組結果，報告裡的數字才能重跑驗證。
import { seededRandom } from '../training/random';

export class Rng {
  private next: () => number;
  private spare: number | null = null;

  constructor(seed: string | number) {
    this.next = seededRandom(seed);
  }

  uniform(lo = 0, hi = 1): number {
    return lo + (hi - lo) * this.next();
  }

  /** 規格書寫「±limit」：在範圍內均勻抽（比常態分布保守，邊緣值出現得更多） */
  symmetric(limit: number): number {
    return this.uniform(-limit, limit);
  }

  /** 正負號隨機、大小固定（掃描「某個誤差剛好是多少」時用） */
  signed(magnitude: number): number {
    return this.next() < 0.5 ? -magnitude : magnitude;
  }

  normal(mean = 0, sd = 1): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return mean + sd * v;
    }
    let u = 0;
    while (u <= 1e-12) u = this.next();
    const r = Math.sqrt(-2 * Math.log(u));
    const th = 2 * Math.PI * this.next();
    this.spare = r * Math.sin(th);
    return mean + sd * r * Math.cos(th);
  }

  /** 常態分布再截在 [lo, hi] */
  normalClamped(mean: number, sd: number, lo: number, hi: number): number {
    return Math.max(lo, Math.min(hi, this.normal(mean, sd)));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }
}
