// 縮下巴（頭部後收）指標：側拍鏡頭看耳朵相對肩膀往後移多少。
// d = s·(ear.x − shoulder.x)（耳朵在肩膀前方多遠，像素）；s = 臉朝向（鼻子在耳朵哪一側）。
// 為了讓「往鏡頭靠近／遠離」不影響結果，d 先除以臉的大小（耳–鼻距離）再比較；
// 整個人前後平移時耳朵與肩膀一起動，d 不變。
// 結果 r 以校正時的耳肩距離 L0 為單位：r = 收下巴後移量 / L0。

export interface Pt {
  x: number;
  y: number;
}

/** 一幀側拍資料（像素座標，y 向下） */
export interface ChinTuckFrame {
  t: number;
  ear: Pt;
  shoulder: Pt;
  nose: Pt;
  /** 耳、肩、鼻三點可見度的最小值（0–1） */
  visibility: number;
}

interface LandmarkedChinTuckFrame extends ChinTuckFrame {
  pointVisibility: Record<'nose' | 'ear' | 'shoulder', number>;
}

/** MediaPipe Pose 關鍵點編號 */
const LM_NOSE = 0;
const LM_LEFT_EAR = 7;
const LM_RIGHT_EAR = 8;
const LM_LEFT_SHOULDER = 11;
const LM_RIGHT_SHOULDER = 12;

interface LandmarkLike {
  x: number;
  y: number;
  visibility?: number;
}

/** 把 MediaPipe Pose 的正規化關鍵點換成像素，並挑可見度較高的那一側 */
export function frameFromLandmarks(
  lms: readonly LandmarkLike[] | null | undefined,
  width: number,
  height: number,
  t: number,
): LandmarkedChinTuckFrame | null {
  if (!lms || lms.length <= LM_RIGHT_SHOULDER) return null;
  const vis = (i: number) => lms[i].visibility ?? 1;
  const left = vis(LM_LEFT_EAR) + vis(LM_LEFT_SHOULDER);
  const right = vis(LM_RIGHT_EAR) + vis(LM_RIGHT_SHOULDER);
  const [earI, shI] = left >= right ? [LM_LEFT_EAR, LM_LEFT_SHOULDER] : [LM_RIGHT_EAR, LM_RIGHT_SHOULDER];
  // x 與 y 的正規化基準不同（寬、高），一定要先換成像素
  const px = (i: number): Pt => ({ x: lms[i].x * width, y: lms[i].y * height });
  return {
    t,
    ear: px(earI),
    shoulder: px(shI),
    nose: px(LM_NOSE),
    pointVisibility: { ear: vis(earI), shoulder: vis(shI), nose: vis(LM_NOSE) },
    visibility: Math.min(vis(earI), vis(shI), vis(LM_NOSE)),
  };
}

/** 臉朝向：鼻子在耳朵的右邊（影像座標）為 +1 */
export function anteriorSign(f: Pick<ChinTuckFrame, 'nose' | 'ear'>): 1 | -1 {
  return f.nose.x >= f.ear.x ? 1 : -1;
}

/** 耳朵在肩膀前方的水平距離（像素） */
export function forwardOffset(f: ChinTuckFrame, s: 1 | -1): number {
  return s * (f.ear.x - f.shoulder.x);
}

/** 臉的大小：耳–鼻距離（像素），收下巴時幾乎不變 */
export function faceScale(f: ChinTuckFrame): number {
  return Math.hypot(f.nose.x - f.ear.x, f.nose.y - f.ear.y);
}

export function earShoulderDistance(f: ChinTuckFrame): number {
  return Math.hypot(f.ear.x - f.shoulder.x, f.ear.y - f.shoulder.y);
}

/** 耳→鼻連線與水平的夾角（度，抬頭為正）；低頭防呆用 */
export function earNoseAngleDeg(f: ChinTuckFrame, s: 1 | -1): number {
  return (Math.atan2(-(f.nose.y - f.ear.y), s * (f.nose.x - f.ear.x)) * 180) / Math.PI;
}

export interface NeutralCalibration {
  s: 1 | -1;
  /** 正中時的 d / 臉大小 */
  dn0: number;
  /** 正中時的臉大小與耳肩距離（像素） */
  scale0: number;
  L0: number;
  pitch0: number;
}

export interface ChinTuckCalibration extends NeutralCalibration {
  /** 使用者最大收下巴的 r */
  rMax: number;
}

/** 後收量 r（以 L0 為單位，往後為正） */
export function retraction(f: ChinTuckFrame, cal: NeutralCalibration): number {
  const scale = faceScale(f);
  if (scale <= 0 || cal.L0 <= 0) return 0;
  const dn = forwardOffset(f, cal.s) / scale;
  return ((cal.dn0 - dn) * cal.scale0) / cal.L0;
}

/** 目標後收量：最大值的 60%（d = 0）到 90%（d = 1） */
export function targetRetraction(cal: ChinTuckCalibration, difficulty: number): number {
  const d = Math.max(0, Math.min(1, difficulty));
  return (0.6 + 0.3 * d) * cal.rMax;
}

export interface FrameCheckOptions {
  minVisibility: number;
  maxPitchDeg: number;
  /** 有接頭帶時用 IMU 屈曲角度判斷低頭（度） */
  imuFlexionDeg?: number | null;
}

export const DEFAULT_FRAME_CHECK: FrameCheckOptions = { minVisibility: 0.6, maxPitchDeg: 15 };

export type FrameCheck = { ok: true } | { ok: false; reason: 'visibility' | 'pitch' };

/** 看不清楚（暫停）或低頭／抬頭太多（這一幀不算） */
export function checkFrame(f: ChinTuckFrame, cal: NeutralCalibration, opts: FrameCheckOptions = DEFAULT_FRAME_CHECK): FrameCheck {
  if (f.visibility < opts.minVisibility) return { ok: false, reason: 'visibility' };
  if (typeof opts.imuFlexionDeg === 'number') {
    if (Math.abs(opts.imuFlexionDeg) > opts.maxPitchDeg) return { ok: false, reason: 'pitch' };
  } else if (Math.abs(earNoseAngleDeg(f, cal.s) - cal.pitch0) > opts.maxPitchDeg) {
    return { ok: false, reason: 'pitch' };
  }
  return { ok: true };
}

export function neutralFromFrames(frames: readonly ChinTuckFrame[]): NeutralCalibration | null {
  if (frames.length === 0) return null;
  const s = anteriorSign(frames[Math.floor(frames.length / 2)]);
  const avg = (fn: (f: ChinTuckFrame) => number) => frames.reduce((a, f) => a + fn(f), 0) / frames.length;
  const scale0 = avg(faceScale);
  const L0 = avg(earShoulderDistance);
  if (scale0 <= 0 || L0 <= 0) return null;
  return {
    s,
    dn0: avg((f) => forwardOffset(f, s) / faceScale(f)),
    scale0,
    L0,
    pitch0: avg((f) => earNoseAngleDeg(f, s)),
  };
}

export type CalibrationPhase = 'neutral' | 'tuck' | 'relax' | 'done' | 'failed';

export interface CalibratorOptions {
  neutralMs: number;
  tuckMs: number;
  relaxMs: number;
  tucks: number;
  /** 最大後收量小於這個值，視為沒有偵測到收下巴 */
  minRetraction: number;
}

export const DEFAULT_CALIBRATOR: CalibratorOptions = { neutralMs: 2000, tuckMs: 2000, relaxMs: 1500, tucks: 2, minRetraction: 0.03 };

/** 每次訓練開始的校正：正中 2 秒 → (收下巴 2 秒 → 放鬆) × 2 */
export class ChinTuckCalibrator {
  phase: CalibrationPhase = 'neutral';
  tuckIndex = 0;
  result: ChinTuckCalibration | null = null;
  private opts: CalibratorOptions;
  private phaseStart = -1;
  private neutralFrames: ChinTuckFrame[] = [];
  private neutral: NeutralCalibration | null = null;
  private tuckValues: number[] = [];
  private tuckPeaks: number[] = [];

  constructor(opts: Partial<CalibratorOptions> = {}) {
    this.opts = { ...DEFAULT_CALIBRATOR, ...opts };
  }

  /** 目前階段已過的比例 0–1 */
  progress(t: number): number {
    const dur = this.phase === 'neutral' ? this.opts.neutralMs : this.phase === 'tuck' ? this.opts.tuckMs : this.opts.relaxMs;
    return this.phaseStart < 0 ? 0 : Math.max(0, Math.min(1, (t - this.phaseStart) / dur));
  }

  push(f: ChinTuckFrame | null, minVisibility = DEFAULT_FRAME_CHECK.minVisibility): CalibrationPhase {
    if (this.phase === 'done' || this.phase === 'failed' || !f) return this.phase;
    if (f.visibility < minVisibility) {
      // 看不清楚就從這個階段重新開始
      this.phaseStart = -1;
      if (this.phase === 'neutral') this.neutralFrames = [];
      if (this.phase === 'tuck') this.tuckValues = [];
      return this.phase;
    }
    if (this.phaseStart < 0) this.phaseStart = f.t;
    const elapsed = f.t - this.phaseStart;
    switch (this.phase) {
      case 'neutral':
        this.neutralFrames.push(f);
        if (elapsed >= this.opts.neutralMs) {
          this.neutral = neutralFromFrames(this.neutralFrames);
          this.next(this.neutral ? 'tuck' : 'failed');
        }
        break;
      case 'tuck':
        this.tuckValues.push(retraction(f, this.neutral!));
        if (elapsed >= this.opts.tuckMs) {
          this.tuckPeaks.push(percentile(this.tuckValues, 0.8));
          this.tuckValues = [];
          this.tuckIndex++;
          if (this.tuckIndex >= this.opts.tucks) {
            this.next('done');
            this.finish();
          } else {
            this.next('relax');
          }
        }
        break;
      case 'relax':
        if (elapsed >= this.opts.relaxMs) this.next('tuck');
        break;
    }
    return this.phase;
  }

  private next(phase: CalibrationPhase): void {
    this.phase = phase;
    this.phaseStart = -1;
  }

  private finish(): void {
    const rMax = this.tuckPeaks.reduce((a, b) => a + b, 0) / this.tuckPeaks.length;
    if (!this.neutral || !(rMax >= this.opts.minRetraction)) {
      this.phase = 'failed';
      return;
    }
    this.result = { ...this.neutral, rMax };
  }
}

export interface HoldUpdate {
  holding: boolean;
  heldMs: number;
  started: boolean;
  broke: boolean;
  /** r / 目標 */
  ratio: number;
}

/** 維持判定（遲滯）：達目標 100% 開始計時，掉到 80% 以下才算中斷 */
export class HoldTracker {
  holding = false;
  heldMs = 0;
  private lastT: number | null = null;

  constructor(
    private enterRatio = 1,
    private exitRatio = 0.8,
  ) {}

  /** valid = false（看不清楚、低頭）時這段時間不計入，也不算中斷 */
  update(t: number, r: number, target: number, valid: boolean): HoldUpdate {
    const ratio = target > 0 ? r / target : 0;
    const dt = this.lastT === null ? 0 : Math.max(0, t - this.lastT);
    this.lastT = t;
    let started = false;
    let broke = false;
    if (!valid) return { holding: this.holding, heldMs: this.heldMs, started, broke, ratio };
    if (!this.holding) {
      if (ratio >= this.enterRatio) {
        this.holding = true;
        this.heldMs = 0;
        started = true;
      }
    } else if (ratio < this.exitRatio) {
      this.holding = false;
      this.heldMs = 0;
      broke = true;
    } else {
      this.heldMs += dt;
    }
    return { holding: this.holding, heldMs: this.heldMs, started, broke, ratio };
  }

  reset(): void {
    this.holding = false;
    this.heldMs = 0;
    this.lastT = null;
  }
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
}
