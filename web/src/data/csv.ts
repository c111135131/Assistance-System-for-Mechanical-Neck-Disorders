// 匯出 CSV（UTF-8 BOM，Excel 直接開也看得到中文）。日期以台北時間顯示。
import type { ScreeningRecord, SessionRecord } from './types';

const BOM = '﻿';

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // 含逗號、雙引號、換行就要包雙引號；以 = + - @ 開頭的字串加 ' 避免 Excel 當成公式
  const safe = typeof v === 'string' && /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','));
  return BOM + lines.join('\r\n') + '\r\n';
}

/** ISO 時間 → 台北時間 YYYY-MM-DD HH:mm */
export function taipeiDateTime(iso: string): string {
  const d = new Date(Date.parse(iso) + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

export function sessionsToCsv(sessions: readonly SessionRecord[]): string {
  const header = [
    '日期時間（台北）',
    '遊戲',
    '量測來源',
    '感測器',
    '時長（秒）',
    '訓練前難度',
    '訓練後難度',
    '表現',
    '分數',
    '經驗值',
    '訓練前疼痛',
    '訓練後疼痛',
    '提前停止',
    '演算法版本',
    '其他指標',
  ];
  const rows = sessions.map((s) => [
    taipeiDateTime(s.createdAt),
    s.game,
    s.source,
    s.imu,
    s.durationSec,
    s.difficultyBefore,
    s.difficultyAfter,
    s.performance,
    s.score,
    s.xp,
    s.painBefore,
    s.painAfter,
    s.stoppedEarly ? '是' : '否',
    s.algoVersion,
    s.metrics,
  ]);
  return toCsv(header, rows);
}

export function screeningsToCsv(screenings: readonly ScreeningRecord[]): string {
  const dirs = ['flexion', 'extension', 'lateralLeft', 'lateralRight', 'rotationLeft', 'rotationRight'] as const;
  const header = [
    '日期時間（台北）',
    '類型',
    '量測來源',
    '感測器',
    '紅旗',
    'NPRS',
    'NDI（%）',
    ...dirs.map((d) => `ROM ${d}（度）`),
    'JPE 左（度）',
    'JPE 右（度）',
    'CVA（度）',
    '演算法版本',
  ];
  const rows = screenings.map((r) => [
    taipeiDateTime(r.createdAt),
    r.kind === 'full' ? '完整篩檢' : '快速姿勢檢查',
    r.source,
    r.imu,
    r.redFlags ? (r.redFlags.positive ? '陽性' : '陰性') : '',
    r.nprs,
    r.ndi?.pct === null || r.ndi?.pct === undefined ? '' : Math.round(r.ndi.pct * 10) / 10,
    ...dirs.map((d) => r.rom?.[d]?.mean ?? ''),
    r.jpe?.left?.meanAE ?? '',
    r.jpe?.right?.meanAE ?? '',
    r.cva?.adjustedDeg ?? r.cva?.earShoulderDeg ?? '',
    r.algoVersion,
  ]);
  return toCsv(header, rows);
}

/** 在瀏覽器下載 CSV */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
