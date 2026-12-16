// 篩檢切點與常模。全部可調；改數值時請同步更新 docs/clinical/protocols.md 的出處說明。

export type RomDirection = 'flexion' | 'extension' | 'lateralLeft' | 'lateralRight' | 'rotationLeft' | 'rotationRight';

export const ROM_DIRECTIONS: RomDirection[] = [
  'flexion',
  'extension',
  'lateralLeft',
  'lateralRight',
  'rotationLeft',
  'rotationRight',
];

/**
 * 主動活動度常模（度）。預設值採常見教科書數值（屈 50、伸 60、側彎 45、旋轉 80）；
 * 各研究數值隨年齡與量測工具不同（例：Youdas 1992 以 CROM 量 337 人，各方向皆隨年齡下降）。
 */
export interface RomNorms {
  flexion: number;
  extension: number;
  lateral: number;
  rotation: number;
}

export const DEFAULT_ROM_NORMS: RomNorms = { flexion: 50, extension: 60, lateral: 45, rotation: 80 };

export function normFor(dir: RomDirection, norms: RomNorms = DEFAULT_ROM_NORMS): number {
  switch (dir) {
    case 'flexion':
      return norms.flexion;
    case 'extension':
      return norms.extension;
    case 'lateralLeft':
    case 'lateralRight':
      return norms.lateral;
    case 'rotationLeft':
    case 'rotationRight':
      return norms.rotation;
  }
}

export interface ClinicalConfig {
  romNorms: RomNorms;
  /** ROM 達常模的百分比：≥ green 為綠燈，≥ yellow 為黃燈，否則紅燈 */
  romGreenPct: number;
  romYellowPct: number;
  /** 左右不對稱：差距超過這個百分比或度數就標示 */
  asymmetryPct: number;
  asymmetryDeg: number;
  /** JPE 平均絕對誤差：< green 為綠燈；> cutoff 為紅燈（4.5° 是文獻常用的工作切點） */
  jpeGreenDeg: number;
  jpeCutoffDeg: number;
  /** CVA 低於切點視為頭部前傾（文獻 48–50°）；切點以下 yellowBand 度內為黃燈 */
  cvaCutoffDeg: number;
  cvaYellowBandDeg: number;
}

export const DEFAULT_CLINICAL_CONFIG: ClinicalConfig = {
  romNorms: DEFAULT_ROM_NORMS,
  romGreenPct: 90,
  romYellowPct: 70,
  asymmetryPct: 15,
  asymmetryDeg: 10,
  jpeGreenDeg: 3,
  jpeCutoffDeg: 4.5,
  cvaCutoffDeg: 50,
  cvaYellowBandDeg: 5,
};
