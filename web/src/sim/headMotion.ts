// 虛擬受試者：頭部動作（最小加加速度曲線）、坐姿晃動、頭帶滑動，以及感測器位置的線加速度。
// 數值與出處見 docs/hardware/00-design-budget.md；文獻沒有的數字都標成「假設」並在掃描裡改變。
import { quatFromAngles } from '../core/math/headAngles';
import { RAD, IDENTITY, fromAxisAngle, rotateVec, type Quat, type Vec3 } from '../core/math/quat';
import { DEFAULT_ROM_NORMS, type RomDirection } from '../screening/normative';
import type { Rng } from './rng';

export interface Angles {
  rotation: number;
  flexion: number;
  lateral: number;
}

export const NEUTRAL: Angles = { rotation: 0, flexion: 0, lateral: 0 };

/** 最小加加速度曲線（Flash & Hogan 1985）：u 從 0 到 1，位置從 0 到 1 */
export function minJerk(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u * u * u * (10 + u * (-15 + 6 * u));
}

/** 峰值速度 = 1.875 × 幅度 ÷ 時間；峰值加速度 = 5.774 × 幅度 ÷ 時間² */
export const MIN_JERK_PEAK_VEL = 1.875;
export const MIN_JERK_PEAK_ACC = 5.7735;

/**
 * 感測器相對於頭部轉動中心的位置（公尺，臨床座標：x 向前、y 向左、z 向上）。
 * 假設：盒子在枕骨隆突，約在轉動中心後方 9 cm、上方 10 cm（文獻未查到這個距離）。
 */
export const SENSOR_LEVER_M: Vec3 = [-0.09, 0, 0.1];

/** 頭帶滑動：感測器相對頭骨的小角度轉動（度，臨床座標的 x/y/z 分量） */
export type Slip = Vec3;

interface Segment {
  t0: number;
  t1: number;
  from: Angles;
  to: Angles;
  slipFrom: Slip;
  slipTo: Slip;
}

interface SwayTerm {
  amp: number;
  w: number;
  ph: number;
}

const lerp = (a: number, b: number, s: number) => a + (b - a) * s;

function lerpAngles(a: Angles, b: Angles, s: number): Angles {
  return {
    rotation: lerp(a.rotation, b.rotation, s),
    flexion: lerp(a.flexion, b.flexion, s),
    lateral: lerp(a.lateral, b.lateral, s),
  };
}

function distance(a: Angles, b: Angles): number {
  return Math.hypot(a.rotation - b.rotation, a.flexion - b.flexion, a.lateral - b.lateral);
}

/** 頭部的真實軌跡：一段段最小加加速度的動作，加上坐姿的緩慢晃動 */
export class HeadTrajectory {
  private segs: Segment[] = [];
  private sway: SwayTerm[][];

  constructor(rng: Rng, swayDeg: number) {
    // 每個軸兩個 0.1–0.5 Hz 的正弦波；最大角速度約 π × swayDeg °/s
    this.sway = [0, 1, 2].map(() =>
      [0, 1].map(() => ({
        amp: swayDeg / 2,
        w: 2 * Math.PI * rng.uniform(0.1, 0.5),
        ph: rng.uniform(0, 2 * Math.PI),
      })),
    );
  }

  get busyUntil(): number {
    return this.segs.length ? this.segs[this.segs.length - 1].t1 : 0;
  }

  /** 從 tStartMs（或上一個動作結束時）開始，以峰值速度 peakDps 動到 target；回傳結束時間 */
  moveTo(target: Angles, tStartMs: number, peakDps: number, slipTo?: Slip): number {
    const t0 = Math.max(tStartMs, this.busyUntil);
    const from = this.planned(t0);
    const slipFrom = this.slipAt(t0);
    const amp = distance(from, target);
    const dur = amp < 1e-9 ? 0 : ((MIN_JERK_PEAK_VEL * amp) / peakDps) * 1000;
    this.segs.push({ t0, t1: t0 + dur, from, to: target, slipFrom, slipTo: slipTo ?? slipFrom });
    if (this.segs.length > 64) this.segs = this.segs.slice(-32);
    return t0 + dur;
  }

  private segmentAt(t: number): { seg: Segment; s: number } | null {
    for (let i = this.segs.length - 1; i >= 0; i--) {
      const seg = this.segs[i];
      if (t >= seg.t0) {
        const s = seg.t1 > seg.t0 ? minJerk((t - seg.t0) / (seg.t1 - seg.t0)) : 1;
        return { seg, s };
      }
    }
    return null;
  }

  /** 不含晃動的計畫位置 */
  planned(t: number): Angles {
    const hit = this.segmentAt(t);
    return hit ? lerpAngles(hit.seg.from, hit.seg.to, hit.s) : { ...NEUTRAL };
  }

  slipAt(t: number): Slip {
    const hit = this.segmentAt(t);
    if (!hit) return [0, 0, 0];
    const { seg, s } = hit;
    return [lerp(seg.slipFrom[0], seg.slipTo[0], s), lerp(seg.slipFrom[1], seg.slipTo[1], s), lerp(seg.slipFrom[2], seg.slipTo[2], s)];
  }

  angles(t: number): Angles {
    const p = this.planned(t);
    const ts = t / 1000;
    const sw = this.sway.map((terms) => terms.reduce((acc, k) => acc + k.amp * Math.sin(k.w * ts + k.ph), 0));
    return { rotation: p.rotation + sw[0], flexion: p.flexion + sw[1], lateral: p.lateral + sw[2] };
  }
}

/** 頭部（臨床座標）在世界中的姿態 */
export function headQuat(a: Angles): Quat {
  return quatFromAngles(a.rotation, a.flexion, a.lateral);
}

export function slipQuat(s: Slip): Quat {
  const n = Math.hypot(s[0], s[1], s[2]);
  return n < 1e-9 ? IDENTITY : fromAxisAngle([s[0] / n, s[1] / n, s[2] / n], n * RAD);
}

/** 感測器在世界中的位置（公尺），用來算線加速度 */
export function sensorPosition(qWC: Quat): Vec3 {
  return rotateVec(qWC, SENSOR_LEVER_M);
}

// ---------- 受試者 ----------

export type Group = 'healthy' | 'neckPain';

export interface Subject {
  group: Group;
  /** 真實的活動度（度） */
  rom: Record<RomDirection, number>;
  /** 自然速度下的峰值角速度（°/s） */
  peak: { rotation: number; flexion: number; lateral: number };
  /** 閉眼歸位的真實誤差：恆定誤差（正 = 沒轉回來）、變異、垂直方向標準差（度） */
  jpe: { ce: number; ve: number; vSd: number };
  /** 每次回正中的位置變異（度）；睜眼看畫面中心，假設 0.8° */
  neutralSd: number;
  swayDeg: number;
}

/**
 * 峰值速度：自然速度下健康者旋轉 155–159°/s、屈伸 112–116°/s，頸痛者旋轉 109–114°/s、屈伸 71–75°/s
 * （PMC4377005，91 位健康者／75 位頸痛者）。標準差文獻未提供，假設 20°/s；側彎沒有資料，假設為屈伸的 0.8 倍。
 * 上限 185°/s，讓「照規定做」的受試者不會真的超過 200°/s 的「太快」門檻。
 * 閉眼歸位：健康者平均絕對誤差約 2–2.5°、頸痛者約 3–5°（AlDahas 2023、Zhang 2023），下面的參數讓模擬族群落在這個範圍。
 */
export function drawSubject(rng: Rng, group: Group): Subject {
  const n = DEFAULT_ROM_NORMS;
  const k = () => (group === 'healthy' ? rng.uniform(0.85, 1.1) : rng.uniform(0.6, 0.95));
  const rotPeak = rng.normalClamped(group === 'healthy' ? 157 : 111, 20, 60, 185);
  const flexPeak = rng.normalClamped(group === 'healthy' ? 114 : 73, 20, 45, 185);
  const rotation = n.rotation * k();
  const lateral = n.lateral * k();
  return {
    group,
    rom: {
      flexion: n.flexion * k(),
      extension: n.extension * k(),
      lateralLeft: lateral * rng.uniform(0.95, 1.05),
      lateralRight: lateral * rng.uniform(0.95, 1.05),
      rotationLeft: rotation * rng.uniform(0.95, 1.05),
      rotationRight: rotation * rng.uniform(0.95, 1.05),
    },
    peak: { rotation: rotPeak, flexion: flexPeak, lateral: flexPeak * 0.8 },
    jpe:
      group === 'healthy'
        ? { ce: rng.normal(0.8, 0.6), ve: rng.uniform(1.2, 2.2), vSd: rng.uniform(0.8, 1.5) }
        : { ce: rng.normal(2.2, 1.0), ve: rng.uniform(2.2, 3.6), vSd: rng.uniform(1.2, 2.5) },
    neutralSd: 0.8,
    swayDeg: 0.3,
  };
}

/**
 * 往某個方向動到底時的目標角度。旋轉與屈伸會帶一點其他方向（≤ 6°，在 15° 的「偏離平面」門檻內）；
 * 側彎會帶同側旋轉（正常的耦合，量測不檢查）。
 */
export function romTarget(rng: Rng, dir: RomDirection, amp: number, from: Angles): Angles {
  const c = () => rng.uniform(-6, 6);
  const t = { ...from };
  switch (dir) {
    case 'flexion':
    case 'extension':
      t.flexion += dir === 'flexion' ? amp : -amp;
      t.rotation += c() * 0.7;
      t.lateral += c() * 0.7;
      break;
    case 'lateralLeft':
    case 'lateralRight': {
      const s = dir === 'lateralRight' ? 1 : -1;
      t.lateral += s * amp;
      t.rotation += -s * amp * rng.uniform(0.1, 0.3);
      t.flexion += c() * 0.8;
      break;
    }
    case 'rotationLeft':
    case 'rotationRight':
      t.rotation += dir === 'rotationLeft' ? amp : -amp;
      t.flexion += c();
      t.lateral += c();
      break;
  }
  return t;
}

export function peakFor(subject: Subject, dir: RomDirection): number {
  if (dir === 'rotationLeft' || dir === 'rotationRight') return subject.peak.rotation;
  if (dir === 'flexion' || dir === 'extension') return subject.peak.flexion;
  return subject.peak.lateral;
}

/** 這個方向的動作主要繞哪一軸（臨床座標），頭帶滑動主要沿這一軸 */
export function motionAxis(dir: RomDirection | 'rotation'): Vec3 {
  if (dir === 'flexion' || dir === 'extension') return [0, 1, 0];
  if (dir === 'lateralLeft' || dir === 'lateralRight') return [1, 0, 0];
  return [0, 0, 1];
}
