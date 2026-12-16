// 頭部角度 → 遊戲游標。增益用使用者自己量到的活動度：畫面邊緣 = 該方向 100% 的自身 ROM，
// 所以「目標放在半徑 0.7–1.0」就是「自身 ROM 的 70–100%」，也不會超過量到的範圍。
// 姿態映射與畫面渲染分開。
import { OneEuroFilter } from '../core/math/filters';
import { DEFAULT_ROM_NORMS } from '../screening/normative';
import type { RomProfile } from './types';

/** 正規化游標：x 右為正、y 下為正（低頭往下），範圍 −1–1；tilt 右側彎為正 */
export interface Cursor {
  x: number;
  y: number;
  tilt: number;
}

type Angles = { rotation: number; flexion: number; lateral: number };

/** 增益下限：ROM 太小（或量錯）時避免游標過度敏感 */
const MIN_ROM = 10;
const MAX_ROM = 120;

export const DEFAULT_ROM_PROFILE: RomProfile = {
  flexion: DEFAULT_ROM_NORMS.flexion,
  extension: DEFAULT_ROM_NORMS.extension,
  lateralLeft: DEFAULT_ROM_NORMS.lateral,
  lateralRight: DEFAULT_ROM_NORMS.lateral,
  rotationLeft: DEFAULT_ROM_NORMS.rotation,
  rotationRight: DEFAULT_ROM_NORMS.rotation,
};

/** 缺值或不合理的方向用常模補上，並限制在 10–120° */
export function sanitizeRom(rom?: Partial<RomProfile> | null): RomProfile {
  const out = { ...DEFAULT_ROM_PROFILE };
  for (const k of Object.keys(out) as (keyof RomProfile)[]) {
    const v = rom?.[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.min(MAX_ROM, Math.max(MIN_ROM, v));
  }
  return out;
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export function headCursor(a: Angles, rom: RomProfile): Cursor {
  // 旋轉左轉為正；向右轉 → 游標往右
  const x = a.rotation >= 0 ? -a.rotation / rom.rotationLeft : -a.rotation / rom.rotationRight;
  const y = a.flexion >= 0 ? a.flexion / rom.flexion : a.flexion / rom.extension;
  const tilt = a.lateral >= 0 ? a.lateral / rom.lateralRight : a.lateral / rom.lateralLeft;
  return { x: clamp1(x), y: clamp1(y), tilt: clamp1(tilt) };
}

/** 正規化位置 → 角度（目標位置換成度數，用來算誤差） */
export function cursorToAngles(c: Pick<Cursor, 'x' | 'y'>, rom: RomProfile): { rotation: number; flexion: number } {
  const rotation = c.x <= 0 ? -c.x * rom.rotationLeft : -c.x * rom.rotationRight;
  const flexion = c.y >= 0 ? c.y * rom.flexion : c.y * rom.extension;
  return { rotation, flexion };
}

/** 兩個正規化位置之間的角度差（度，旋轉與屈伸平面的合成） */
export function angularErrorDeg(a: Pick<Cursor, 'x' | 'y'>, b: Pick<Cursor, 'x' | 'y'>, rom: RomProfile): number {
  const pa = cursorToAngles(a, rom);
  const pb = cursorToAngles(b, rom);
  return Math.hypot(pa.rotation - pb.rotation, pa.flexion - pb.flexion);
}

/** 正規化距離 */
export function cursorDistance(a: Pick<Cursor, 'x' | 'y'>, b: Pick<Cursor, 'x' | 'y'>): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 遊戲用的平滑：One Euro 濾波，慢動作穩、快動作跟得上 */
export class CursorSmoother {
  private fx = new OneEuroFilter(1.0, 0.02);
  private fy = new OneEuroFilter(1.0, 0.02);
  private ft = new OneEuroFilter(1.0, 0.02);

  filter(c: Cursor, tMs: number): Cursor {
    // 濾波器以度為單位調參；正規化值先放大 100 倍再縮回
    return {
      x: this.fx.filter(c.x * 100, tMs) / 100,
      y: this.fy.filter(c.y * 100, tMs) / 100,
      tilt: this.ft.filter(c.tilt * 100, tMs) / 100,
    };
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.ft.reset();
  }
}
