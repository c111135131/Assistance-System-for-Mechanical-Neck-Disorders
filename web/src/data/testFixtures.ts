// 單元測試共用的範例資料（只給測試用）。
import type { NewScreening, NewSession } from './types';

export const sampleSession = (over: Partial<NewSession> = {}): NewSession => ({
  schemaVersion: 1,
  algoVersion: '0.1.0',
  source: 'ble',
  imu: 'BNO085',
  mount: 'calibrated',
  createdAt: '2026-10-16T12:00:00.000Z',
  game: 'romCatch',
  durationSec: 180,
  difficultyBefore: 0.4,
  difficultyAfter: 0.45,
  performance: 0.82,
  score: 1240,
  xp: 96,
  painBefore: 3,
  painAfter: 3,
  stoppedEarly: false,
  metrics: { hits: 41, targets: 50 },
  ...over,
});

export const sampleScreening = (over: Partial<NewScreening> = {}): NewScreening => ({
  schemaVersion: 1,
  algoVersion: '0.1.0',
  source: 'ble',
  imu: 'BNO085',
  mount: 'calibrated',
  createdAt: '2026-10-15T12:00:00.000Z',
  kind: 'full',
  redFlags: { answers: { trauma: false }, positive: false },
  nprs: 3,
  ndi: { answers: [1, 1, 1, 1, 1, 1, 1, null, 1, 1], valid: true, raw: 9, pct: 20, band: 'mild' },
  rom: {
    flexion: { values: [46, 48, 47], mean: 47, max: 48, pctNorm: 94, inconsistent: false, skipped: false, trials: [] },
    rotationLeft: { values: [62, 64, 63], mean: 63, max: 64, pctNorm: 78.8, inconsistent: false, skipped: false, trials: [] },
  },
  romAsymmetry: null,
  jpe: { left: { meanAE: 3.2, ce: 1.1, ve: 1.5, flagged: false, trials: [] } },
  cva: { earShoulderDeg: 51.2, adjustedDeg: 48.6, captures: 3, side: 'left' },
  summary: { levels: { ndi: 'green', rom: 'yellow', jpe: 'yellow', cva: 'yellow' }, emphasis: { romCatch: 0.3 }, notes: [] },
  ...over,
});
