// C7 自動估計：MediaPipe 沒有第七頸椎，從肩膀關鍵點往後、往上推一段距離當起點，再讓使用者拖曳微調。
// C7 ≈ 肩膀 + L·(−s·kx, −ky)，L = 耳–肩像素距離，s = 臉朝向（+1 朝右）。
import type { Facing, Pt } from './cvaGeometry';

export interface C7Offsets {
  /** 往後（遠離臉）的比例 */
  kx: number;
  /** 往上的比例 */
  ky: number;
}

/**
 * ⚠ 預設值只是起點，尚未擬合。請用組員在 C7 貼貼紙的側拍照片（約 20 張）以 fitC7Offsets 擬合，
 * 再更新這組數字；使用者每次手動微調 C7 也會累積成擬合資料。
 */
export const DEFAULT_C7_OFFSETS: C7Offsets = { kx: 0.35, ky: 0.2 };

export function estimateC7(ear: Pt, shoulder: Pt, s: Facing, k: C7Offsets = DEFAULT_C7_OFFSETS): Pt {
  const L = Math.hypot(ear.x - shoulder.x, ear.y - shoulder.y);
  return { x: shoulder.x - s * k.kx * L, y: shoulder.y - k.ky * L };
}

export interface C7Sample {
  ear: Pt;
  shoulder: Pt;
  /** 手動標定（或貼紙）的 C7 位置 */
  c7: Pt;
  s: Facing;
}

/** 最小平方法擬合常數模型 = 各樣本正規化位移的平均；樣本不足 3 筆時回傳 null */
export function fitC7Offsets(samples: readonly C7Sample[]): C7Offsets | null {
  const usable = samples.filter((p) => Math.hypot(p.ear.x - p.shoulder.x, p.ear.y - p.shoulder.y) > 1);
  if (usable.length < 3) return null;
  let kx = 0;
  let ky = 0;
  for (const p of usable) {
    const L = Math.hypot(p.ear.x - p.shoulder.x, p.ear.y - p.shoulder.y);
    kx += (-p.s * (p.c7.x - p.shoulder.x)) / L;
    ky += -(p.c7.y - p.shoulder.y) / L;
  }
  return { kx: kx / usable.length, ky: ky / usable.length };
}
