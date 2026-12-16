// 頭部前傾角（CVA）幾何。CVA = 通過 C7 的水平線，與 C7 → 耳屏連線的夾角；角度越小越前傾。
// 先把正規化座標換成像素再算角度：MediaPipe 的 x、y 分別除以寬與高，直接用會算錯。

export interface Pt {
  x: number;
  y: number;
}

export interface Landmark {
  x: number;
  y: number;
  visibility?: number;
}

/** MediaPipe Pose 關鍵點編號（與 devices/camera/posture.ts 的 LM 相同） */
const NOSE = 0;
const LEFT_EAR = 7;
const RIGHT_EAR = 8;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

export type BodySide = 'left' | 'right';
/** +1：臉朝影像右邊；−1：臉朝影像左邊 */
export type Facing = 1 | -1;

const DEG = 180 / Math.PI;

export function toPixels(lm: Landmark, width: number, height: number): Pt {
  return { x: lm.x * width, y: lm.y * height };
}

/** 選耳朵與肩膀可見度較高的那一側 */
export function pickSide(landmarks: readonly Landmark[]): BodySide {
  const vis = (i: number) => landmarks[i]?.visibility ?? 0;
  return vis(LEFT_EAR) + vis(LEFT_SHOULDER) >= vis(RIGHT_EAR) + vis(RIGHT_SHOULDER) ? 'left' : 'right';
}

/** 臉的前方：鼻子在耳朵的哪一邊 */
export function anteriorSign(nose: Pt, ear: Pt): Facing {
  return nose.x >= ear.x ? 1 : -1;
}

/** v = 耳屏 − C7，CVA = atan2(−v.y, s·v.x)（影像 y 軸向下）。面向左右都適用。 */
export function cvaDeg(tragus: Pt, c7: Pt, s: Facing): number {
  const vx = tragus.x - c7.x;
  const vy = tragus.y - c7.y;
  return Math.atan2(-vy, s * vx) * DEG;
}

/** 全自動的耳–肩角（肩膀關鍵點代替 C7），用在連續監測與縮下巴；篩檢以手動微調後的 CVA 為準 */
export function earShoulderAngleDeg(ear: Pt, shoulder: Pt, s: Facing): number {
  return cvaDeg(ear, shoulder, s);
}

/** 參考垂直線（使用者點門框兩點）相對影像垂直方向的傾斜角（弧度，順時針為正） */
export function verticalTilt(a: Pt, b: Pt): number {
  const [top, bottom] = a.y <= b.y ? [a, b] : [b, a];
  return Math.atan2(top.x - bottom.x, bottom.y - top.y);
}

export function rotateAbout(p: Pt, center: Pt, rad: number): Pt {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * c - dy * s, y: center.y + dx * s + dy * c };
}

/** 把點轉回「鏡頭沒有歪」的座標：讓參考線變成垂直 */
export function correctTilt(points: readonly Pt[], verticalRef: readonly [Pt, Pt]): Pt[] {
  const tilt = verticalTilt(verticalRef[0], verticalRef[1]);
  const center = verticalRef[0];
  return points.map((p) => rotateAbout(p, center, -tilt));
}

export interface SideLandmarks {
  side: BodySide;
  s: Facing;
  ear: Pt;
  shoulder: Pt;
  nose: Pt;
  /** 耳朵與肩膀可見度的較小值 */
  visibility: number;
}

/** 從 Pose 結果取出側拍用的點（像素座標）；關鍵點不足時回傳 null */
export function extractSide(landmarks: readonly Landmark[] | null, width: number, height: number): SideLandmarks | null {
  if (!landmarks || landmarks.length <= RIGHT_SHOULDER) return null;
  const side = pickSide(landmarks);
  const earLm = landmarks[side === 'left' ? LEFT_EAR : RIGHT_EAR];
  const shLm = landmarks[side === 'left' ? LEFT_SHOULDER : RIGHT_SHOULDER];
  const ear = toPixels(earLm, width, height);
  const nose = toPixels(landmarks[NOSE], width, height);
  return {
    side,
    s: anteriorSign(nose, ear),
    ear,
    shoulder: toPixels(shLm, width, height),
    nose,
    visibility: Math.min(earLm.visibility ?? 0, shLm.visibility ?? 0),
  };
}

export interface CvaMeasurement {
  /** 手動微調後的 CVA（篩檢用） */
  cvaDeg: number;
  /** 全自動耳–肩角 */
  earShoulderDeg: number | null;
  s: Facing;
  /** 正規化座標（0–1），方便換解析度重算；不存影像 */
  tragus: Pt;
  c7: Pt;
  width: number;
  height: number;
  verticalRef?: [Pt, Pt];
}

/** 由正規化座標的點算出一次量測 */
export function measureCva(input: {
  tragus: Pt;
  c7: Pt;
  s: Facing;
  width: number;
  height: number;
  ear?: Pt;
  shoulder?: Pt;
  verticalRef?: [Pt, Pt];
}): CvaMeasurement {
  const px = (p: Pt) => toPixels(p, input.width, input.height);
  let pts = [px(input.tragus), px(input.c7)];
  let auto: Pt[] | null = input.ear && input.shoulder ? [px(input.ear), px(input.shoulder)] : null;
  if (input.verticalRef) {
    const ref: [Pt, Pt] = [px(input.verticalRef[0]), px(input.verticalRef[1])];
    pts = correctTilt(pts, ref);
    if (auto) auto = correctTilt(auto, ref);
  }
  return {
    cvaDeg: round1(cvaDeg(pts[0], pts[1], input.s)),
    earShoulderDeg: auto ? round1(earShoulderAngleDeg(auto[0], auto[1], input.s)) : null,
    s: input.s,
    tragus: input.tragus,
    c7: input.c7,
    width: input.width,
    height: input.height,
    verticalRef: input.verticalRef,
  };
}

export interface CvaResult {
  /** 多次拍攝的平均（臨床拍照量角法建議 3 次） */
  meanDeg: number;
  sdDeg: number;
  n: number;
  meanEarShoulderDeg: number | null;
  measurements: CvaMeasurement[];
}

export function summarizeCva(ms: readonly CvaMeasurement[]): CvaResult | null {
  if (ms.length === 0) return null;
  const vals = ms.map((m) => m.cvaDeg);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = vals.length > 1 ? Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1)) : 0;
  const es = ms.map((m) => m.earShoulderDeg).filter((v): v is number => v !== null);
  return {
    meanDeg: round1(mean),
    sdDeg: round1(sd),
    n: ms.length,
    meanEarShoulderDeg: es.length ? round1(es.reduce((a, b) => a + b, 0) / es.length) : null,
    measurements: [...ms],
  };
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
