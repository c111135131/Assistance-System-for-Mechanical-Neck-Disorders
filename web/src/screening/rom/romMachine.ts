// 頸椎活動度測驗流程。只靠樣本時間戳推進，沒有計時器，餵合成軌跡就能做確定性測試。
// 每個方向：說明 → [正中靜止 → 歸零 → 倒數 → 動到底停住 → 回正中] × (練習 1 + 正式 3)，無效的自動重做最多 2 次。
import type { HeadAngles } from '../../core/pose/types';
import { isStill, windowMean, type TimedValue } from '../../core/math/filters';
import { ROM_FLAG_LABEL, ROM_SHORT, ROM_SPEECH, ROM_TRUNK_FLAG_LABEL, SPEECH } from '../../i18n/zh-TW';
import type { Effect, TestInput } from '../effects';
import { DEFAULT_ROM_NORMS, ROM_DIRECTIONS, normFor, type RomDirection, type RomNorms } from '../normative';

export type RomFlag = keyof typeof ROM_FLAG_LABEL | 'trunk';

export const ROM_FLAG_TEXT: Record<RomFlag, string> = { ...ROM_FLAG_LABEL, trunk: ROM_TRUNK_FLAG_LABEL };

export interface RomTrial {
  direction: RomDirection;
  practice: boolean;
  /** 到底停住那段的平均角度（度） */
  value: number;
  /** 動作中的最大角度 */
  max: number;
  flags: RomFlag[];
  valid: boolean;
  /** 10 Hz 降取樣：[秒, 主要角度] */
  trace: [number, number][];
}

export type RomPhase = 'instruct' | 'neutral' | 'countdown' | 'moving' | 'return' | 'done' | 'stopped';

export interface RomConfig {
  directions: RomDirection[];
  practiceReps: number;
  measuredReps: number;
  maxExtraReps: number;
  neutralSpeed: number;
  neutralHoldMs: number;
  firstCountdownMs: number;
  repCountdownMs: number;
  moveStartDeg: number;
  promptAfterMs: number;
  maxPrompts: number;
  endSpeed: number;
  endHoldMs: number;
  /** 到底時，停住那段主要角度的變化範圍要小於這個值（避免把慢慢移動誤判成停住） */
  plateauDeg: number;
  /** 末端角度取停住那段最後這幾 ms 的平均 */
  peakWindowMs: number;
  returnZoneDeg: number;
  returnSpeed: number;
  returnHoldMs: number;
  returnTimeoutMs: number;
  noReturnDeg: number;
  offPlaneDeg: number;
  tooFastDps: number;
  implausibleMarginDeg: number;
  maxGapFraction: number;
  norms: RomNorms;
}

export const DEFAULT_ROM_CONFIG: RomConfig = {
  directions: ROM_DIRECTIONS,
  practiceReps: 1,
  measuredReps: 3,
  maxExtraReps: 2,
  neutralSpeed: 5,
  neutralHoldMs: 1000,
  firstCountdownMs: 3000,
  repCountdownMs: 1500,
  moveStartDeg: 10,
  promptAfterMs: 5000,
  maxPrompts: 2,
  endSpeed: 10,
  endHoldMs: 600,
  plateauDeg: 2,
  peakWindowMs: 200,
  returnZoneDeg: 15,
  returnSpeed: 5,
  returnHoldMs: 500,
  returnTimeoutMs: 8000,
  noReturnDeg: 5,
  offPlaneDeg: 15,
  tooFastDps: 200,
  implausibleMarginDeg: 25,
  maxGapFraction: 0.1,
  norms: DEFAULT_ROM_NORMS,
};

/** 主要角度：往測驗方向為正 */
export function primaryAngle(dir: RomDirection, a: Pick<HeadAngles, 'rotation' | 'flexion' | 'lateral'>): number {
  switch (dir) {
    case 'flexion':
      return a.flexion;
    case 'extension':
      return -a.flexion;
    case 'lateralLeft':
      return -a.lateral;
    case 'lateralRight':
      return a.lateral;
    case 'rotationLeft':
      return a.rotation;
    case 'rotationRight':
      return -a.rotation;
  }
}

/** 偏離平面要檢查的角度。側彎時同側旋轉是正常的耦合動作，只檢查屈伸。 */
export function secondaryAngles(dir: RomDirection, a: Pick<HeadAngles, 'rotation' | 'flexion' | 'lateral'>): number[] {
  if (dir === 'flexion' || dir === 'extension') return [a.rotation, a.lateral];
  if (dir === 'rotationLeft' || dir === 'rotationRight') return [a.flexion, a.lateral];
  return [a.flexion];
}

interface Sample {
  t: number;
  p: number;
  sec: number[];
  speed: number;
}

export interface RomView {
  phase: RomPhase;
  direction: RomDirection | null;
  dirIndex: number;
  /** 0 = 練習 */
  rep: number;
  measuredDone: number;
  extraUsed: number;
  /** 本階段開始的時間（樣本時間）；還沒收到樣本時為 −1 */
  phaseStart: number;
  lastT: number;
  /** 目前主要角度（UI 顯示用） */
  current: number;
  /** 整個測驗的進度 0–1 */
  progress: number;
  /** 最近一次完成的嘗試 */
  lastTrial: RomTrial | null;
  trials: RomTrial[];
  skipped: RomDirection[];
}

export class RomTest {
  private cfg: RomConfig;
  private dirIndex = 0;
  private phase: RomPhase = 'instruct';
  private rep = 0;
  private measuredDone = 0;
  private extraUsed = 0;
  private phaseStart = -1;
  private lastT = 0;
  private prompts = 0;
  private lastPromptT = 0;
  private lastTick = -1;
  private current = 0;
  private recent: Sample[] = [];
  private trial: Sample[] = [];
  private endValue = 0;
  private endT = Infinity;
  private trunkSeen = false;
  private trials: RomTrial[] = [];
  private skipped: RomDirection[] = [];
  private lastTrial: RomTrial | null = null;

  constructor(cfg: Partial<RomConfig> = {}) {
    this.cfg = { ...DEFAULT_ROM_CONFIG, ...cfg };
  }

  get view(): RomView {
    const n = this.cfg.directions.length;
    const within = this.phase === 'done' ? 0 : this.measuredDone / this.cfg.measuredReps;
    return {
      phase: this.phase,
      direction: this.direction,
      dirIndex: this.dirIndex,
      rep: this.rep,
      measuredDone: this.measuredDone,
      extraUsed: this.extraUsed,
      phaseStart: this.phaseStart,
      lastT: this.lastT,
      current: this.current,
      progress: n === 0 ? 1 : Math.min(1, (Math.min(this.dirIndex, n) + within) / n),
      lastTrial: this.lastTrial,
      trials: this.trials,
      skipped: this.skipped,
    };
  }

  get config(): RomConfig {
    return this.cfg;
  }

  private get direction(): RomDirection | null {
    return this.cfg.directions[this.dirIndex] ?? null;
  }

  handle(input: TestInput): Effect[] {
    if (this.phase === 'done' || this.phase === 'stopped') return [];
    switch (input.type) {
      case 'STOP':
        this.phase = 'stopped';
        return [];
      case 'START':
        if (this.phase !== 'instruct') return [];
        this.enter('neutral');
        return [{ type: 'speak', text: SPEECH.sitStill }];
      case 'SKIP':
        return this.skipDirection(false);
      case 'REDO':
        this.trials = this.trials.filter((t) => t.direction !== this.direction);
        this.rep = 0;
        this.measuredDone = 0;
        this.extraUsed = 0;
        this.enter('neutral');
        return [{ type: 'speak', text: SPEECH.sitStill }];
      case 'sample':
        return this.onSample(input.a);
    }
  }

  /**
   * 鏡頭看到軀幹代償（見 trunkCheck.ts）時呼叫；只在動作與回正中期間記錄，
   * 這一次嘗試會被標成無效。
   */
  reportTrunkCompensation(): void {
    if (this.phase === 'moving' || this.phase === 'return') this.trunkSeen = true;
  }

  private enter(phase: RomPhase): void {
    this.phase = phase;
    this.phaseStart = -1; // 下一筆樣本的時間當作起點
    this.lastTick = -1;
  }

  private onSample(a: HeadAngles): Effect[] {
    const dir = this.direction;
    if (!dir) return [];
    this.lastT = a.t;
    if (this.phaseStart < 0) this.phaseStart = a.t;
    const s: Sample = { t: a.t, p: primaryAngle(dir, a), sec: secondaryAngles(dir, a), speed: a.speed };
    this.current = s.p;
    this.recent.push(s);
    while (this.recent.length > 2 && this.recent[0].t < a.t - 2000) this.recent.shift();
    const elapsed = a.t - this.phaseStart;

    switch (this.phase) {
      case 'instruct':
        return [];
      case 'neutral': {
        if (elapsed < this.cfg.neutralHoldMs * 0.9) return [];
        if (!isStill(this.speeds(), this.cfg.neutralSpeed, this.cfg.neutralHoldMs)) return [];
        this.recent = [];
        this.enter('countdown');
        return [{ type: 'tare' }, { type: 'speak', text: SPEECH.ready }];
      }
      case 'countdown': {
        const total = this.isFirstOfDirection() ? this.cfg.firstCountdownMs : this.cfg.repCountdownMs;
        const sec = Math.floor(elapsed / 1000);
        const fx: Effect[] = [];
        if (sec !== this.lastTick && elapsed < total) {
          this.lastTick = sec;
          fx.push({ type: 'beep', kind: 'tick' });
        }
        if (elapsed >= total) {
          this.trial = [];
          this.prompts = 0;
          this.lastPromptT = a.t;
          this.trunkSeen = false;
          this.endT = Infinity;
          this.enter('moving');
          this.phaseStart = a.t;
          fx.push({ type: 'beep', kind: 'go' }, { type: 'speak', text: ROM_SPEECH[dir] });
        }
        return fx;
      }
      case 'moving': {
        this.trial.push(s);
        if (s.p < this.cfg.moveStartDeg) {
          if (a.t - this.lastPromptT >= this.cfg.promptAfterMs) {
            this.prompts++;
            this.lastPromptT = a.t;
            if (this.prompts > this.cfg.maxPrompts) return this.skipDirection(true);
            return [{ type: 'speak', text: SPEECH.moveToward(ROM_SHORT[dir]) }];
          }
          return [];
        }
        if (!isStill(this.speeds(), this.cfg.endSpeed, this.cfg.endHoldMs)) return [];
        const hold = this.recent.filter((r) => r.t >= a.t - this.cfg.endHoldMs);
        const ps = hold.map((r) => r.p);
        if (Math.max(...ps) - Math.min(...ps) > this.cfg.plateauDeg) return [];
        if (Math.min(...ps) < this.cfg.moveStartDeg) return [];
        this.endValue = windowMean(hold.map((r) => ({ t: r.t, v: r.p })), this.cfg.peakWindowMs) ?? s.p;
        this.endT = a.t;
        this.enter('return');
        this.phaseStart = a.t;
        return [
          { type: 'vibrate', pattern: 1 },
          { type: 'beep', kind: 'ok' },
          { type: 'speak', text: SPEECH.goodReturn },
        ];
      }
      case 'return': {
        this.trial.push(s);
        if (elapsed >= this.cfg.returnTimeoutMs) return this.finishTrial(true);
        if (Math.abs(s.p) > this.cfg.returnZoneDeg) return [];
        if (!isStill(this.speeds(), this.cfg.returnSpeed, this.cfg.returnHoldMs)) return [];
        const win = this.recent.filter((r) => r.t >= a.t - this.cfg.returnHoldMs);
        const residualP = Math.abs(win.reduce((acc, r) => acc + r.p, 0) / win.length);
        const residualSec = Math.max(...win.flatMap((r) => r.sec.map(Math.abs)));
        return this.finishTrial(residualP > this.cfg.noReturnDeg || residualSec > this.cfg.noReturnDeg);
      }
      default:
        return [];
    }
  }

  private speeds(): TimedValue[] {
    return this.recent.map((r) => ({ t: r.t, v: r.speed }));
  }

  private isFirstOfDirection(): boolean {
    return this.rep === 0 && this.extraUsed === 0;
  }

  private finishTrial(noReturn: boolean): Effect[] {
    const dir = this.direction!;
    // 只檢查「開始動到停在末端」那一段的偏離平面與速度
    const moving = this.trial.filter((s) => s.t <= this.endT);
    const flags: RomFlag[] = [];
    const maxSec = Math.max(0, ...moving.flatMap((s) => s.sec.map(Math.abs)));
    if (maxSec > this.cfg.offPlaneDeg) flags.push('offPlane');
    if (Math.max(0, ...moving.map((s) => s.speed)) > this.cfg.tooFastDps) flags.push('tooFast');
    if (noReturn) flags.push('noReturn');
    if (this.endValue > normFor(dir, this.cfg.norms) + this.cfg.implausibleMarginDeg) flags.push('implausible');
    if (gapFraction(this.trial.map((s) => s.t)) > this.cfg.maxGapFraction) flags.push('dataGap');
    if (this.trunkSeen) flags.push('trunk');

    const practice = this.rep < this.cfg.practiceReps;
    const trial: RomTrial = {
      direction: dir,
      practice,
      value: round1(this.endValue),
      max: round1(Math.max(...this.trial.map((s) => s.p))),
      flags,
      valid: flags.length === 0,
      trace: downsample(this.trial),
    };
    this.trials.push(trial);
    this.lastTrial = trial;

    const fx: Effect[] = [];
    if (practice) {
      this.rep++;
    } else if (!trial.valid && this.extraUsed < this.cfg.maxExtraReps) {
      this.extraUsed++;
      fx.push({ type: 'beep', kind: 'warn' }, { type: 'speak', text: SPEECH.repeatTrial(ROM_FLAG_TEXT[flags[0]]) });
    } else {
      this.rep++;
      this.measuredDone++;
    }
    if (this.measuredDone >= this.cfg.measuredReps) return [...fx, ...this.nextDirection()];
    this.enter('neutral');
    return fx;
  }

  private skipDirection(auto: boolean): Effect[] {
    const dir = this.direction;
    if (!dir) return [];
    this.skipped.push(dir);
    this.trials = this.trials.filter((t) => t.direction !== dir);
    const fx: Effect[] = auto ? [{ type: 'speak', text: SPEECH.skipDirection }] : [];
    return [...fx, ...this.nextDirection()];
  }

  private nextDirection(): Effect[] {
    this.dirIndex++;
    this.rep = 0;
    this.measuredDone = 0;
    this.extraUsed = 0;
    this.recent = [];
    if (this.dirIndex >= this.cfg.directions.length) {
      this.phase = 'done';
      return [{ type: 'beep', kind: 'done' }, { type: 'speak', text: SPEECH.romDone }];
    }
    this.enter('instruct');
    return [];
  }
}

/** 訊號缺口佔整段時間的比例：相鄰樣本間隔超過中位數 3 倍的部分 */
export function gapFraction(ts: number[]): number {
  if (ts.length < 3) return 0;
  const d = ts.slice(1).map((t, i) => t - ts[i]);
  const sorted = [...d].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const total = ts[ts.length - 1] - ts[0];
  if (total <= 0) return 0;
  const gaps = d.filter((x) => x > 3 * med).reduce((a, b) => a + b - med, 0);
  return gaps / total;
}

function downsample(samples: Sample[]): [number, number][] {
  if (samples.length === 0) return [];
  const t0 = samples[0].t;
  const out: [number, number][] = [];
  let next = t0;
  for (const s of samples) {
    if (s.t >= next) {
      out.push([round1((s.t - t0) / 1000), round1(s.p)]);
      next = s.t + 100;
    }
  }
  return out;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
