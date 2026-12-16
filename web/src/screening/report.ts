// 篩檢報告：把各項結果整理成紅黃綠燈、白話說明、下一步建議與訓練重點權重。
// 任何一項都可以缺（例如「快速姿勢檢查」只有 CVA；NPRS = 0 時可略過 NDI）。
import type { SourceKind } from '../core/pose/types';
import type { MountState } from '../core/pose/PoseHub';
import { DEFAULT_CLINICAL_CONFIG, ROM_DIRECTIONS, type ClinicalConfig } from './normative';
import { NDI_BAND_LABEL, type NdiResult } from './ndi';
import type { RedFlagResult } from './redFlags';
import type { RomResult } from './rom/romScoring';
import type { JpeResult } from './jpe/jpeScoring';
import type { CvaResult } from './cva/cvaGeometry';
import { ROM_LABEL } from '../i18n/zh-TW';

/** 演算法版本：角度定義、流程判定或切點邏輯改變時要升版，舊紀錄才不會被混在一起比較 */
export const ALGO_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;

export type Level = 'green' | 'yellow' | 'red' | 'na';
export type Domain = 'ndi' | 'rom' | 'jpe' | 'cva';

export interface DomainSummary {
  level: Level;
  /** 一句話結論 */
  headline: string;
  /** 白話說明 */
  explanation: string;
  /** 現在該做什麼 */
  nextStep: string;
  notes: string[];
}

export interface Emphasis {
  rom: number;
  relocation: number;
  butterfly: number;
  chinTuck: number;
}

export interface ScreeningInput {
  source: SourceKind;
  /** 'BNO085' | 'MPU6050' | null（鏡頭、模擬） */
  imu: string | null;
  /** 這個頭帶已通過到貨驗收的靜置飄移測試（裝置頁）；MPU6050 版要通過才判定閉眼歸位燈號 */
  headbandVerified?: boolean;
  mount: MountState;
  redFlags?: RedFlagResult | null;
  nprs?: number | null;
  ndi?: NdiResult | null;
  /** NPRS = 0 時使用者選擇略過 NDI */
  ndiSkipped?: boolean;
  rom?: RomResult | null;
  jpe?: JpeResult | null;
  cva?: CvaResult | null;
}

export interface ScreeningSummary {
  schemaVersion: number;
  algoVersion: string;
  source: SourceKind;
  imu: string | null;
  mount: MountState;
  redFlagPositive: boolean;
  levels: Record<Domain, Level>;
  domains: Record<Domain, DomainSummary>;
  emphasis: Emphasis;
  /** 整體建議（紅旗陽性時為就醫建議） */
  overall: string;
}

const NA = (headline: string, note?: string): DomainSummary => ({
  level: 'na',
  headline,
  explanation: '這次沒有量這一項。',
  nextStep: '下次篩檢時可以補做。',
  notes: note ? [note] : [],
});

export function summarizeNdi(ndi: NdiResult | null | undefined, skipped = false): DomainSummary {
  if (skipped) return NA('沒有疼痛，略過失能問卷', '疼痛 0 分時可略過 NDI。');
  if (!ndi) return NA('未填寫失能問卷');
  if (!ndi.valid || ndi.raw === null || !ndi.band) {
    return { ...NA('問卷不完整'), explanation: '有 2 題以上沒有作答，無法計分。', nextStep: '請重新填寫，每題都選一個最接近的答案。' };
  }
  const tag = `NDI ${ndi.raw}/50（${NDI_BAND_LABEL[ndi.band]}）`;
  switch (ndi.band) {
    case 'none':
    case 'mild':
      return {
        level: 'green',
        headline: tag,
        explanation: '頸部問題對日常生活的影響很小。',
        nextStep: '維持規律活動與良好姿勢，照每日任務練習即可。',
        notes: [],
      };
    case 'moderate':
      return {
        level: 'yellow',
        headline: tag,
        explanation: '頸部問題已經影響部分日常活動。',
        nextStep: '建議持續訓練；兩週後若沒有改善，請找物理治療師評估。',
        notes: [],
      };
    default:
      return {
        level: 'red',
        headline: tag,
        explanation: '頸部問題明顯影響日常生活。',
        nextStep: '建議先請醫師或物理治療師評估，再依指示訓練；訓練難度會自動調低。',
        notes: [],
      };
  }
}

export function summarizeRom(rom: RomResult | null | undefined, source: SourceKind, cfg: ClinicalConfig): DomainSummary {
  if (!rom) return NA('未量活動度');
  const measured = ROM_DIRECTIONS.map((d) => rom.directions[d]).filter((d) => d.pctNorm !== null);
  if (measured.length === 0) return NA('活動度沒有有效數值', '各方向都被略過或無效。');
  const low = measured.filter((d) => d.pctNorm! < cfg.romYellowPct);
  const mid = measured.filter((d) => d.pctNorm! >= cfg.romYellowPct && d.pctNorm! < cfg.romGreenPct);
  const asym = [rom.asymmetry.lateral?.flagged ? '側彎' : null, rom.asymmetry.rotation?.flagged ? '旋轉' : null].filter(
    (x): x is string => x !== null,
  );
  const notes = ['數值是頭部相對於正中的角度，不等於臨床 CROM 量角器的讀數。'];
  if (source === 'camera') notes.push('鏡頭估計：轉頭超過約 60° 時可能偏小。');
  const inconsistent = measured.filter((d) => d.inconsistent).map((d) => ROM_LABEL[d.direction]);
  if (inconsistent.length) notes.push(`${inconsistent.join('、')} 三次數值差距超過 10°，結果僅供參考。`);
  if (low.length || asym.length) {
    const parts = [
      low.length ? `${low.map((d) => ROM_LABEL[d.direction]).join('、')}未達一般人的 ${cfg.romYellowPct}%` : '',
      asym.length ? `${asym.join('、')}左右差距較大` : '',
    ].filter(Boolean);
    return {
      level: 'red',
      headline: '活動度需要加強',
      explanation: `${parts.join('；')}。`,
      nextStep: '多練「接星星」，目標會放在你目前能做到的範圍內，慢慢擴大。',
      notes,
    };
  }
  if (mid.length) {
    return {
      level: 'yellow',
      headline: '活動度略低',
      explanation: `${mid.map((d) => ROM_LABEL[d.direction]).join('、')}略低於一般人。`,
      nextStep: '每天練一局「接星星」，一週後再量一次。',
      notes,
    };
  }
  return {
    level: 'green',
    headline: '活動度良好',
    explanation: '各方向都在一般人的範圍內。',
    nextStep: '維持每天活動，不需要特別加強。',
    notes,
  };
}

export function summarizeJpe(
  jpe: JpeResult | null | undefined,
  imu: string | null,
  cfg: ClinicalConfig,
  headbandVerified = false,
): DomainSummary {
  if (!jpe) return NA('未做閉眼歸位');
  if (imu === 'MPU6050' && !headbandVerified) {
    return NA(
      '閉眼歸位只顯示數值',
      'MPU6050 頭帶還沒通過到貨驗收的靜置飄移測試（裝置頁），水平飄移沒有確認，誤差可能和判定切點同一個量級，所以先不判定燈號。',
    );
  }
  if (jpe.meanAE === null) return NA('閉眼歸位沒有有效數值', '所有嘗試都無效。');
  const tag = `平均誤差 ${jpe.meanAE.toFixed(1)}°`;
  const notes = [`切點 ${cfg.jpeCutoffDeg}° 是文獻常用的工作切點（Revel 1991），不是單一驗證標準。`];
  if (imu === 'MPU6050') {
    notes.push('MPU6050 頭帶已通過靜置飄移測試；採購前模擬中，單次歸位的量測誤差 95% 在 1.5° 以內。');
  }
  const worst = Math.max(jpe.left.meanAE ?? 0, jpe.right.meanAE ?? 0);
  if (worst > cfg.jpeCutoffDeg) {
    return {
      level: 'red',
      headline: tag,
      explanation: '閉上眼睛時，頭回到正中的位置偏差較大，代表頸部的位置感覺可能變差。',
      nextStep: '多練「暗中尋寶」，訓練頸部位置感。',
      notes,
    };
  }
  if (worst >= cfg.jpeGreenDeg) {
    return {
      level: 'yellow',
      headline: tag,
      explanation: '頭回到正中的位置略有偏差，還在可接受範圍。',
      nextStep: '每週練幾次「暗中尋寶」。',
      notes,
    };
  }
  return { level: 'green', headline: tag, explanation: '閉眼時能準確回到正中。', nextStep: '維持即可。', notes };
}

export function summarizeCva(cva: CvaResult | null | undefined, cfg: ClinicalConfig): DomainSummary {
  if (!cva) return NA('未量頭部前傾角');
  const tag = `CVA ${cva.meanDeg.toFixed(1)}°（${cva.n} 次平均）`;
  const notes = [`切點 ${cfg.cvaCutoffDeg}°；文獻的前傾切點從 44° 到 54° 都有，看自己的變化趨勢比單次數值重要。`];
  if (cva.n < 3) notes.push('建議拍 3 次取平均。');
  if (cva.meanDeg >= cfg.cvaCutoffDeg) {
    return { level: 'green', headline: tag, explanation: '頭部位置大致在肩膀上方，沒有明顯前傾。', nextStep: '維持良好姿勢。', notes };
  }
  if (cva.meanDeg >= cfg.cvaCutoffDeg - cfg.cvaYellowBandDeg) {
    return {
      level: 'yellow',
      headline: tag,
      explanation: '頭部有些往前伸。',
      nextStep: '每天練「縮下巴」，並注意滑手機、看螢幕時的姿勢。',
      notes,
    };
  }
  return {
    level: 'red',
    headline: tag,
    explanation: '頭部明顯往前伸（頭部前傾），頸部後側負擔較大。',
    nextStep: '每天練「縮下巴」，並把螢幕調到眼睛高度。',
    notes,
  };
}

const LEVEL_WEIGHT: Record<Level, number> = { red: 1, yellow: 0.5, green: 0.2, na: 0.3 };

export function computeEmphasis(rom: RomResult | null | undefined, levels: Record<Domain, Level>): Emphasis {
  let romW = LEVEL_WEIGHT.na;
  if (rom) {
    const deficits = ROM_DIRECTIONS.map((d) => rom.directions[d].pctNorm)
      .filter((p): p is number => p !== null)
      .map((p) => Math.max(0, 1 - p / 100));
    if (deficits.length) romW = Math.min(1, deficits.reduce((a, b) => a + b, 0));
    if (rom.asymmetry.lateral?.flagged || rom.asymmetry.rotation?.flagged) romW = Math.min(1, romW + 0.2);
  }
  const jpeFlag = levels.jpe === 'red' ? 1 : levels.jpe === 'yellow' ? 0.5 : 0;
  return {
    rom: round2(romW),
    relocation: LEVEL_WEIGHT[levels.jpe],
    butterfly: round2(0.3 + 0.3 * jpeFlag),
    chinTuck: LEVEL_WEIGHT[levels.cva],
  };
}

export function buildSummary(input: ScreeningInput, cfg: ClinicalConfig = DEFAULT_CLINICAL_CONFIG): ScreeningSummary {
  const domains: Record<Domain, DomainSummary> = {
    ndi: summarizeNdi(input.ndi, input.ndiSkipped),
    rom: summarizeRom(input.rom, input.source, cfg),
    jpe: summarizeJpe(input.jpe, input.imu, cfg, input.headbandVerified),
    cva: summarizeCva(input.cva, cfg),
  };
  const levels = {
    ndi: domains.ndi.level,
    rom: domains.rom.level,
    jpe: domains.jpe.level,
    cva: domains.cva.level,
  };
  const redFlagPositive = input.redFlags?.positive ?? false;
  let overall: string;
  if (redFlagPositive) {
    overall = '你有需要先給醫師評估的症狀，請先就醫；系統會暫停所有訓練，醫師確認可以運動後，重新篩檢（安全問卷都回答「否」）才會重新開放。';
  } else if (input.nprs != null && input.nprs >= 7) {
    overall = '目前疼痛很明顯（7 分以上），今天先休息；若持續疼痛請就醫。';
  } else if (Object.values(levels).includes('red')) {
    overall = '有需要加強的項目，系統已依結果安排每日任務；這是篩檢輔助，不是診斷。';
  } else {
    overall = '整體狀況不錯，照每日任務維持練習即可；這是篩檢輔助，不是診斷。';
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    algoVersion: ALGO_VERSION,
    source: input.source,
    imu: input.imu,
    mount: input.mount,
    redFlagPositive,
    levels,
    domains,
    emphasis: computeEmphasis(input.rom, levels),
    overall,
  };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
