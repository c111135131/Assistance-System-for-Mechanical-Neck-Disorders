// 採購前模擬要跑哪些情境、掃描哪些參數。數字的出處與意義見 docs/hardware/00-design-budget.md。
import { IDEAL, MPU6050_NOMINAL, type SimConfig } from './runBudget';
import { MPU6050_SPEC, type ImuSpec } from './sensorModel';

/** 建議做法：加速度計平放校正一次存起來，之後每次直立放桌上開機（只校正陀螺儀） */
export const MPU6050_RECOMMENDED: SimConfig = {
  ...MPU6050_NOMINAL,
  label: 'MPU6050 建議做法',
  boot: 'stored',
};

export const MAIN_CONFIGS: { config: SimConfig; note: string }[] = [
  { config: IDEAL, note: '沒有感測誤差、不滑動、不掉包：檢查模擬本身，誤差應接近 0' },
  { config: { ...MPU6050_NOMINAL, label: 'MPU6050 目前韌體（平放開機）' }, note: '規格書範圍＋保守假設；開機時平放桌上' },
  { config: MPU6050_RECOMMENDED, note: '同上，但加速度計平放校正一次存起來、之後直立開機（韌體已照這個做法修改）' },
];

const ONLY_NOISE: ImuSpec = {
  ...MPU6050_SPEC,
  gyroScaleTol: 0,
  gyroCrossTol: 0,
  gyroGSensDpsPerG: 0,
  accelOffsetTolG: [0, 0, 0],
  accelScaleTol: 0,
  accelCrossTol: 0,
};

/** 誤差從哪裡來：從理想感測器開始，每次只加一種誤差 */
export const ATTRIBUTION: SimConfig[] = [
  { ...IDEAL, label: '無（理想感測器）' },
  { ...IDEAL, label: '只有雜訊', spec: ONLY_NOISE },
  { ...IDEAL, label: '陀螺儀刻度誤差 ±3%', spec: { ...ONLY_NOISE, gyroScaleTol: MPU6050_SPEC.gyroScaleTol } },
  { ...IDEAL, label: '陀螺儀重力敏感度（平放開機）', spec: { ...ONLY_NOISE, gyroGSensDpsPerG: MPU6050_SPEC.gyroGSensDpsPerG } },
  { ...IDEAL, label: '陀螺儀重力敏感度（直立開機）', spec: { ...ONLY_NOISE, gyroGSensDpsPerG: MPU6050_SPEC.gyroGSensDpsPerG }, boot: 'upright' },
  {
    ...IDEAL,
    label: '加速度計零點與刻度（平放校正）',
    spec: { ...ONLY_NOISE, accelOffsetTolG: MPU6050_SPEC.accelOffsetTolG, accelScaleTol: MPU6050_SPEC.accelScaleTol, accelCrossTol: MPU6050_SPEC.accelCrossTol },
  },
  { ...IDEAL, label: '校正後零點變化 ±0.05 °/s', spec: ONLY_NOISE, driftDps: 0.05 },
  { ...IDEAL, label: '頭帶滑動 0.5°', slipSdDeg: 0.5 },
  { ...IDEAL, label: '低頭不純 ±5°（裝戴校正）', nodOffAxisDeg: 5 },
  { ...IDEAL, label: '掉包 0.5%', lossPct: 0.5 },
];

export interface SweepDef {
  key: keyof SimConfig;
  title: string;
  unit: string;
  values: (number | string)[];
  labels?: Record<string, string>;
  /** 掃描的意義與要決定的事 */
  note: string;
  /** 數值越大越糟（用來找「仍合格的上限」）；類別參數為 false */
  monotonic: boolean;
}

export const SWEEP_BASE = MPU6050_RECOMMENDED;

export const SWEEPS: SweepDef[] = [
  {
    key: 'boot',
    title: '開機時頭帶放哪裡',
    unit: '',
    values: ['flat', 'upright', 'stored', 'handheld'],
    labels: { flat: '平放（目前韌體）', upright: '直立（目前韌體）', stored: '存好的加速度計＋直立', handheld: '拿在手上' },
    note: '韌體在開機時校正零點；決定使用說明怎麼寫、韌體要不要改',
    monotonic: false,
  },
  {
    key: 'driftDps',
    title: '校正後的零點變化（每軸）',
    unit: '°/s',
    values: [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3],
    note: '溫度變化等造成；規格書沒有給，到貨後用裝置頁的「靜置飄移測試」量（°/s × 60 = °/分）；驗收取 0.1 °/s（6 °/分）留餘裕',
    monotonic: true,
  },
  {
    key: 'gyroScale',
    title: '陀螺儀刻度誤差（每軸固定）',
    unit: '%',
    values: [0, 0.01, 0.02, 0.03, 0.04],
    note: '規格書 ±3%；到貨後用裝置頁的「旋轉刻度檢查」量，超過就套用修正係數',
    monotonic: true,
  },
  {
    key: 'slipSdDeg',
    title: '頭帶滑動（每次動作的標準差）',
    unit: '°',
    values: [0, 0.5, 1, 1.5, 2, 3],
    note: '文獻沒有數字；決定頭帶要多緊、線怎麼固定',
    monotonic: true,
  },
  {
    key: 'nodOffAxisDeg',
    title: '裝戴校正時低頭不夠「純」',
    unit: '°',
    values: [0, 5, 10, 15],
    note: '低頭時同時帶到的轉頭、歪頭；決定校正時的口令要多仔細',
    monotonic: true,
  },
  {
    key: 'lossPct',
    title: '藍牙掉包率',
    unit: '%',
    values: [0, 1, 2, 5, 10],
    note: '到貨後在裝置頁直接看掉包率',
    monotonic: true,
  },
  {
    key: 'outputHz',
    title: '傳送頻率',
    unit: 'Hz',
    values: [25, 50, 100],
    note: '韌體預設 50 Hz',
    monotonic: false,
  },
  {
    key: 'fusionTauS',
    title: '傾斜修正時間常數（代替 DMP）',
    unit: 's',
    values: [0.25, 0.5, 1, 2, 5],
    note: 'DMP 的演算法沒有公開；看結果對它敏不敏感',
    monotonic: false,
  },
  {
    key: 'connIntervalMs',
    title: '藍牙連線間隔',
    unit: 'ms',
    values: [15, 30, 50],
    note: '由電腦決定，Windows 常見 15–30 ms',
    monotonic: false,
  },
];

export function applySweep(base: SimConfig, sweep: SweepDef, value: number | string): SimConfig {
  return { ...base, [sweep.key]: value, label: `${sweep.title} = ${formatValue(sweep, value)}` } as SimConfig;
}

export function formatValue(sweep: SweepDef, value: number | string): string {
  if (typeof value === 'string') return sweep.labels?.[value] ?? value;
  if (sweep.unit === '%' && sweep.key === 'gyroScale') return `${(value * 100).toFixed(0)}%`;
  return `${value}${sweep.unit === '°' || sweep.unit === '%' ? '' : ' '}${sweep.unit}`;
}
