// 遊戲與 React 之間交換的資料型別。
import type { SourceKind } from '../core/pose/types';
import type { ChinTuckFrame } from '../screening/cva/chinTuckMetric';
import type { GraphicsMode } from './three/graphicsQuality';
import type { SkinTier } from '../data/types';

export type GameId = 'romCatch' | 'relocation' | 'butterfly' | 'chinTuck';

export const GAME_IDS: GameId[] = ['romCatch', 'relocation', 'butterfly', 'chinTuck'];

/** 使用者自己量到的活動度（度，皆為正值）。畫面邊緣 = 該方向 100% */
export interface RomProfile {
  flexion: number;
  extension: number;
  lateralLeft: number;
  lateralRight: number;
  rotationLeft: number;
  rotationRight: number;
}

/** 縮下巴遊戲取得側拍資料的方式；看不到人時回傳 null */
export type ChinTuckProvider = () => ChinTuckFrame | null;

export interface GameStartConfig {
  game: GameId;
  graphicsMode?: GraphicsMode;
  skin?: SkinTier;
  /** 0–1 */
  difficulty: number;
  romProfile: RomProfile;
  durationSec: number;
  source: SourceKind | 'camera-posture';
  /** 路徑與目標順序的亂數種子；不給時用日期 */
  seed?: string;
  /** 縮下巴遊戲必填 */
  chinTuckProvider?: ChinTuckProvider;
  /** 頭帶接著時，用 IMU 的屈曲角度當低頭防呆 */
  useImuPitchGuard?: boolean;
}

export interface SessionResult {
  game: GameId;
  durationSec: number;
  /** 0–1 */
  performance: number;
  score: number;
  metrics: Record<string, number>;
  stoppedEarly: boolean;
}

export interface GameProgress {
  score: number;
  elapsedSec: number;
}

export type PauseReason = 'signal' | 'hidden' | 'camera' | 'graphics';
