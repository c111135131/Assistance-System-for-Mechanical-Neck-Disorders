// 本機設定（每台裝置各自記住）。雲端的個人設定由資料層負責。
import { create } from 'zustand';
import { DEFAULT_CLINICAL_CONFIG } from '../screening/normative';

export interface LocalSettings {
  cameraDeviceId: string | null;
  /** 側拍用的第二個鏡頭；沒有就用同一個 */
  sideCameraDeviceId: string | null;
  voice: boolean;
  speaker: string;
  rate: number;
  volume: number;
  readQuestions: boolean;
  actions: boolean;
  countdown: boolean;
  completion: boolean;
  sound: boolean;
  music: boolean;
  musicVolume: number;
  /** 大字模式 */
  largeText: boolean;
  theme: 'auto' | 'dark' | 'light';
  reduce: boolean;
  aiCoach: boolean;
  cvaCutoffDeg: number;
  jpeCutoffDeg: number;
  /** 頭帶旋轉刻度修正：量到的旋轉角乘上這個數（到貨時用「旋轉刻度檢查」量） */
  headbandRotationScale: number;
  /** 到貨驗收的靜置飄移測試結果（°/分）；null = 還沒做 */
  headbandDriftDpm: number | null;
  /** 靜置飄移測試通過：MPU6050 頭帶的閉眼歸位才判定燈號 */
  headbandVerified: boolean;
}

const KEY = 'neckrehab.settings';

const DEFAULTS: LocalSettings = {
  cameraDeviceId: null,
  sideCameraDeviceId: null,
  voice: true, speaker: "", rate: .9, volume: 85, readQuestions: true, actions:true, countdown:true, completion:true,
  sound: true,
  music: true,
  musicVolume: 100,
  largeText: false,
  theme: 'auto',
  reduce: false,
  aiCoach: true,
  cvaCutoffDeg: DEFAULT_CLINICAL_CONFIG.cvaCutoffDeg,
  jpeCutoffDeg: DEFAULT_CLINICAL_CONFIG.jpeCutoffDeg,
  headbandRotationScale: 1,
  headbandDriftDpm: null,
  headbandVerified: false,
};

function load(): LocalSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

interface SettingsStore extends LocalSettings {
  set(patch: Partial<LocalSettings>): void;
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  set(patch) {
    set(patch);
    const { set: _omit, ...rest } = { ...get(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch {
      // 存不了就只在這次有效
    }
  },
}));
