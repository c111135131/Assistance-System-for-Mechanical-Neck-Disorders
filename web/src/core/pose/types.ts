import type { Quat } from '../math/quat';

/** 姿態來源送出的一筆樣本 */
export interface PoseSample {
  /** 裝置時間（ms）；速度一律用它算 */
  tDevice: number;
  /** 本機收到的時間（performance.now()） */
  tLocal: number;
  /**
   * 姿態：BLE 頭帶是感測器的 q_WS（需要裝戴校正），
   * 鏡頭與模擬來源直接是頭部的 q_WH。
   */
  q: Quat;
  /** 0–1；BLE 為感測器精度 / 3，鏡頭有偵測到臉為 1 */
  quality: number;
  seq?: number;
}

export type SourceKind = 'ble' | 'camera' | 'mock' | 'replay';

export interface SourceCaps {
  /** 世界座標 z 軸是否為重力方向（IMU 是；鏡頭以鏡頭的上方近似） */
  gravityReferenced: boolean;
  /** 是否需要兩步裝戴校正（只有 IMU 頭帶需要） */
  needsMountCalibration: boolean;
  vibration: boolean;
  nominalHz: number;
}

export type SourceState = 'idle' | 'connecting' | 'streaming' | 'stale' | 'error';

export interface SourceStatus {
  state: SourceState;
  detail?: string;
  battery?: number;
  /** 掉包率 % */
  lossPct?: number;
  /** 實測頻率 */
  hz?: number;
}

export interface HeadPoseSource {
  readonly kind: SourceKind;
  readonly label: string;
  readonly caps: SourceCaps;
  /** 必須在使用者點擊後呼叫（藍牙選擇視窗、鏡頭權限） */
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onSample(cb: (s: PoseSample) => void): () => void;
  onStatus(cb: (s: SourceStatus) => void): () => void;
  vibrate?(pattern: 1 | 2 | 3, ms?: number): Promise<void>;
}

/** PoseHub 算好的頭部角度（相對於最近一次歸零） */
export interface HeadAngles {
  /** 本機時間（ms），與裝置時間對齊後的值 */
  t: number;
  rotation: number;
  flexion: number;
  lateral: number;
  /** 角速度（度/秒） */
  speed: number;
  quality: number;
}

/** 小型事件發射器，給各個來源共用 */
export class Emitter<T> {
  private listeners = new Set<(v: T) => void>();
  on(cb: (v: T) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  emit(v: T): void {
    for (const cb of this.listeners) cb(v);
  }
  get size(): number {
    return this.listeners.size;
  }
}
