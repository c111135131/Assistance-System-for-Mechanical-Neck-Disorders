// 軀幹代償偵測（選配，需要正面鏡頭）：比較兩肩關鍵點與量測前的基準畫面。
// 單顆 IMU 只量得到頭在空間中的角度，肩膀或軀幹跟著動時數值會偏大，所以用鏡頭補看。
import type { Pt } from '../cva/cvaGeometry';

export interface ShoulderPair {
  /** 受測者左肩（MediaPipe 11，未鏡像影像中在右邊），像素座標 */
  left: Pt;
  /** 受測者右肩（MediaPipe 12），像素座標 */
  right: Pt;
}

export interface ShoulderMetrics {
  mid: Pt;
  width: number;
  /** 肩線傾斜角（度） */
  rollDeg: number;
}

export interface TrunkThresholds {
  rollDeg: number;
  widthPct: number;
  shiftRatio: number;
}

export const DEFAULT_TRUNK_THRESHOLDS: TrunkThresholds = { rollDeg: 5, widthPct: 8, shiftRatio: 0.1 };

export type TrunkReason = 'roll' | 'width' | 'shift';

export interface TrunkResult {
  compensated: boolean;
  reasons: TrunkReason[];
  rollChangeDeg: number;
  widthChangePct: number;
  /** 兩肩中點的垂直位移 ÷ 基準肩寬 */
  shiftRatio: number;
}

export function shoulderMetrics(s: ShoulderPair): ShoulderMetrics {
  const dx = s.left.x - s.right.x;
  const dy = s.left.y - s.right.y;
  return {
    mid: { x: (s.left.x + s.right.x) / 2, y: (s.left.y + s.right.y) / 2 },
    width: Math.hypot(dx, dy),
    rollDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
  };
}

/**
 * 肩線傾斜改變 → 軀幹側彎；投影肩寬改變 → 軀幹旋轉；中點上下移 → 軀幹前彎或後仰。
 */
export function checkTrunk(
  baseline: ShoulderPair,
  current: ShoulderPair,
  th: TrunkThresholds = DEFAULT_TRUNK_THRESHOLDS,
): TrunkResult {
  const b = shoulderMetrics(baseline);
  const c = shoulderMetrics(current);
  let roll = Math.abs(c.rollDeg - b.rollDeg);
  if (roll > 180) roll = 360 - roll;
  const widthChangePct = b.width > 0 ? (Math.abs(c.width - b.width) / b.width) * 100 : 0;
  const shiftRatio = b.width > 0 ? Math.abs(c.mid.y - b.mid.y) / b.width : 0;
  const reasons: TrunkReason[] = [];
  if (roll > th.rollDeg) reasons.push('roll');
  if (widthChangePct > th.widthPct) reasons.push('width');
  if (shiftRatio > th.shiftRatio) reasons.push('shift');
  return { compensated: reasons.length > 0, reasons, rollChangeDeg: roll, widthChangePct, shiftRatio };
}
