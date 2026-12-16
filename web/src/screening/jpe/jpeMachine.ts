// 閉眼歸位（JPE，頭部重新定位）測驗流程：左右交替，各 6 次。
// 每次：睜眼看中心（歸零）→ 閉眼 → 提示轉頭 → 轉到底 → 提示回正中 → 停住記錄 → 睜眼。
// 閉眼期間畫面不顯示任何角度（view.eyesClosed），全部做完才給結果，避免學習效應。
import type { HeadAngles } from '../../core/pose/types';
import { isStill, mean, type TimedValue } from '../../core/math/filters';
import { JPE_FLAG_LABEL, JPE_SPEECH, SPEECH } from '../../i18n/zh-TW';
import type { Effect, TestInput } from '../effects';
import { gapFraction } from '../rom/romMachine';

export type JpeSide = 'left' | 'right';
export type JpeFlag = keyof typeof JPE_FLAG_LABEL;

export type JpePhase =
  | 'instruct'
  | 'look_target'
  | 'close_eyes'
  | 'cue_turn'
  | 'excursion'
  | 'cue_return'
  | 'relocate'
  | 'open_eyes'
  | 'done'
  | 'stopped';

export interface JpeTrial {
  side: JpeSide;
  /** 絕對誤差：鼻尖方向與正中的夾角（度） */
  ae: number;
  /** 水平誤差，正值 = 沒轉回來（不足）、負值 = 轉過頭 */
  h: number;
  /** 垂直誤差，正值 = 偏上 */
  v: number;
  /** 轉頭最大幅度（度） */
  excursion: number;
  flags: JpeFlag[];
  valid: boolean;
}

export interface JpeConfig {
  trialsPerSide: number;
  maxExtraPerSide: number;
  lookSpeed: number;
  lookHoldMs: number;
  closeEyesMs: number;
  cueMs: number;
  minExcursionDeg: number;
  excursionSpeed: number;
  excursionHoldMs: number;
  excursionTimeoutMs: number;
  relocateSpeed: number;
  relocateHoldMs: number;
  relocateTimeoutMs: number;
  offPlaneDeg: number;
  openEyesMs: number;
  maxGapFraction: number;
}

export const DEFAULT_JPE_CONFIG: JpeConfig = {
  trialsPerSide: 6,
  maxExtraPerSide: 2,
  lookSpeed: 3,
  lookHoldMs: 1000,
  closeEyesMs: 2000,
  cueMs: 500,
  minExcursionDeg: 30,
  excursionSpeed: 10,
  excursionHoldMs: 300,
  excursionTimeoutMs: 6000,
  relocateSpeed: 3,
  relocateHoldMs: 1000,
  relocateTimeoutMs: 10000,
  offPlaneDeg: 20,
  openEyesMs: 1500,
  maxGapFraction: 0.1,
};

const EYES_CLOSED: ReadonlySet<JpePhase> = new Set(['close_eyes', 'cue_turn', 'excursion', 'cue_return', 'relocate']);

export interface JpeView {
  phase: JpePhase;
  /** 閉眼期間：畫面不要顯示角度或游標 */
  eyesClosed: boolean;
  side: JpeSide | null;
  done: Record<JpeSide, number>;
  extraUsed: Record<JpeSide, number>;
  phaseStart: number;
  lastT: number;
  /** 0–1 */
  progress: number;
  trials: JpeTrial[];
}

interface Sample {
  t: number;
  rotation: number;
  flexion: number;
  lateral: number;
  speed: number;
}

/** 由頭部角度算鼻尖方向與正中的夾角：acos(cos(屈曲)·cos(旋轉)) */
export function pointingErrorDeg(rotationDeg: number, flexionDeg: number): number {
  const r = (rotationDeg * Math.PI) / 180;
  const f = (flexionDeg * Math.PI) / 180;
  return (Math.acos(Math.max(-1, Math.min(1, Math.cos(f) * Math.cos(r)))) * 180) / Math.PI;
}

/** 往測驗那一側為正的旋轉角（左轉為正） */
function sideRotation(side: JpeSide, rotation: number): number {
  return side === 'left' ? rotation : -rotation;
}

export class JpeTest {
  private cfg: JpeConfig;
  private phase: JpePhase = 'instruct';
  private side: JpeSide = 'left';
  private done: Record<JpeSide, number> = { left: 0, right: 0 };
  private extraUsed: Record<JpeSide, number> = { left: 0, right: 0 };
  private phaseStart = -1;
  private lastT = 0;
  private recent: Sample[] = [];
  private trialSamples: Sample[] = [];
  private maxExc = 0;
  private maxOff = 0;
  private reachedExcursion = false;
  private trials: JpeTrial[] = [];

  constructor(cfg: Partial<JpeConfig> = {}) {
    this.cfg = { ...DEFAULT_JPE_CONFIG, ...cfg };
  }

  get view(): JpeView {
    const total = this.cfg.trialsPerSide * 2;
    return {
      phase: this.phase,
      eyesClosed: EYES_CLOSED.has(this.phase),
      side: this.phase === 'done' || this.phase === 'stopped' ? null : this.side,
      done: { ...this.done },
      extraUsed: { ...this.extraUsed },
      phaseStart: this.phaseStart,
      lastT: this.lastT,
      progress: Math.min(1, (this.done.left + this.done.right) / total),
      trials: this.trials,
    };
  }

  get config(): JpeConfig {
    return this.cfg;
  }

  handle(input: TestInput): Effect[] {
    if (this.phase === 'done' || this.phase === 'stopped') return [];
    switch (input.type) {
      case 'STOP':
        this.phase = 'stopped';
        return [];
      case 'START':
        if (this.phase !== 'instruct') return [];
        this.enter('look_target');
        return [{ type: 'speak', text: SPEECH.lookCenter }];
      case 'SKIP':
        return this.finish();
      case 'REDO':
        this.trials = [];
        this.done = { left: 0, right: 0 };
        this.extraUsed = { left: 0, right: 0 };
        this.side = 'left';
        this.enter('look_target');
        return [{ type: 'speak', text: SPEECH.openEyes }, { type: 'speak', text: SPEECH.lookCenter }];
      case 'sample':
        return this.onSample(input.a);
    }
  }

  private enter(phase: JpePhase): void {
    this.phase = phase;
    this.phaseStart = -1;
  }

  private speeds(): TimedValue[] {
    return this.recent.map((r) => ({ t: r.t, v: r.speed }));
  }

  private onSample(a: HeadAngles): Effect[] {
    this.lastT = a.t;
    if (this.phaseStart < 0) this.phaseStart = a.t;
    const s: Sample = { t: a.t, rotation: a.rotation, flexion: a.flexion, lateral: a.lateral, speed: a.speed };
    this.recent.push(s);
    while (this.recent.length > 2 && this.recent[0].t < a.t - 2000) this.recent.shift();
    const elapsed = a.t - this.phaseStart;
    if (EYES_CLOSED.has(this.phase) && this.phase !== 'close_eyes') this.trialSamples.push(s);

    switch (this.phase) {
      case 'instruct':
        return [];
      case 'look_target': {
        if (elapsed < this.cfg.lookHoldMs * 0.9) return [];
        if (!isStill(this.speeds(), this.cfg.lookSpeed, this.cfg.lookHoldMs)) return [];
        this.recent = [];
        this.enter('close_eyes');
        return [{ type: 'tare' }, { type: 'speak', text: SPEECH.closeEyes }];
      }
      case 'close_eyes': {
        if (elapsed < this.cfg.closeEyesMs) return [];
        this.trialSamples = [];
        this.maxExc = 0;
        this.maxOff = 0;
        this.reachedExcursion = false;
        this.enter('cue_turn');
        return [{ type: 'speak', text: SPEECH.turnTo(this.side === 'left' ? '左' : '右') }, { type: 'vibrate', pattern: 1 }];
      }
      case 'cue_turn':
      case 'excursion': {
        const rot = sideRotation(this.side, s.rotation);
        this.maxExc = Math.max(this.maxExc, rot);
        this.maxOff = Math.max(this.maxOff, Math.abs(s.flexion), Math.abs(s.lateral));
        if (this.phase === 'cue_turn') {
          if (elapsed >= this.cfg.cueMs) {
            const start = this.phaseStart;
            this.enter('excursion');
            this.phaseStart = start; // 逾時從提示開始算
          }
          return [];
        }
        if (rot >= this.cfg.minExcursionDeg && isStill(this.speeds(), this.cfg.excursionSpeed, this.cfg.excursionHoldMs)) {
          this.reachedExcursion = true;
          return this.cueReturn();
        }
        if (elapsed >= this.cfg.excursionTimeoutMs) {
          if (this.maxExc >= this.cfg.minExcursionDeg) {
            this.reachedExcursion = true;
            return this.cueReturn();
          }
          return this.finishTrial(null);
        }
        return [];
      }
      case 'cue_return': {
        if (elapsed >= this.cfg.cueMs) {
          const start = this.phaseStart;
          this.enter('relocate');
          this.phaseStart = start;
        }
        return [];
      }
      case 'relocate': {
        if (elapsed >= this.cfg.relocateTimeoutMs) return this.finishTrial(null);
        if (sideRotation(this.side, s.rotation) >= this.cfg.minExcursionDeg) return [];
        if (!isStill(this.speeds(), this.cfg.relocateSpeed, this.cfg.relocateHoldMs)) return [];
        const win = this.recent.filter((r) => r.t >= a.t - this.cfg.relocateHoldMs);
        return this.finishTrial({ rotation: mean(win.map((r) => r.rotation)), flexion: mean(win.map((r) => r.flexion)) });
      }
      case 'open_eyes': {
        if (elapsed < this.cfg.openEyesMs) return [];
        this.recent = [];
        this.enter('look_target');
        return [{ type: 'speak', text: SPEECH.lookCenter }];
      }
      default:
        return [];
    }
  }

  private cueReturn(): Effect[] {
    this.enter('cue_return');
    this.phaseStart = this.lastT;
    return [{ type: 'beep', kind: 'go' }, { type: 'speak', text: SPEECH.returnCenter }];
  }

  /** captured 為 null 代表沒有完成（轉頭不足或沒有停穩） */
  private finishTrial(captured: { rotation: number; flexion: number } | null): Effect[] {
    const side = this.side;
    const flags: JpeFlag[] = [];
    if (!this.reachedExcursion || this.maxExc < this.cfg.minExcursionDeg) flags.push('smallExcursion');
    else if (!captured) flags.push('unstable');
    if (this.maxOff > this.cfg.offPlaneDeg) flags.push('offPlane');
    if (gapFraction(this.trialSamples.map((x) => x.t)) > this.cfg.maxGapFraction) flags.push('dataGap');
    const rot = captured?.rotation ?? NaN;
    const flex = captured?.flexion ?? NaN;
    const trial: JpeTrial = {
      side,
      ae: captured ? round2(pointingErrorDeg(rot, flex)) : NaN,
      h: captured ? round2(sideRotation(side, rot)) : NaN,
      v: captured ? round2(-flex) : NaN,
      excursion: round2(this.maxExc),
      flags,
      valid: flags.length === 0,
    };
    this.trials.push(trial);

    const fx: Effect[] = [];
    if (!trial.valid && this.extraUsed[side] < this.cfg.maxExtraPerSide) {
      this.extraUsed[side]++;
      const msg = flags.includes('smallExcursion')
        ? JPE_SPEECH.smallExcursion
        : flags.includes('unstable')
          ? JPE_SPEECH.relocateUnstable
          : SPEECH.repeatTrial(JPE_FLAG_LABEL[flags[0]]);
      fx.push({ type: 'beep', kind: 'warn' }, { type: 'speak', text: msg });
    } else {
      this.done[side]++;
      this.side = this.nextSide(side);
    }
    if (captured) fx.push({ type: 'vibrate', pattern: 2 });
    if (this.done.left >= this.cfg.trialsPerSide && this.done.right >= this.cfg.trialsPerSide) {
      return [...fx, ...this.finish()];
    }
    this.enter('open_eyes');
    this.phaseStart = this.lastT;
    return [...fx, { type: 'speak', text: SPEECH.openEyes }];
  }

  /** 左右交替；某一側已做滿就只做另一側 */
  private nextSide(prev: JpeSide): JpeSide {
    const other: JpeSide = prev === 'left' ? 'right' : 'left';
    if (this.done[other] < this.cfg.trialsPerSide) return other;
    return prev;
  }

  private finish(): Effect[] {
    this.phase = 'done';
    return [
      { type: 'speak', text: SPEECH.openEyes },
      { type: 'beep', kind: 'done' },
      { type: 'speak', text: SPEECH.jpeDone },
    ];
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
