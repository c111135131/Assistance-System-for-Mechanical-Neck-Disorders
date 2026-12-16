// 姿態軌跡格式：錄製（Recorder）與重播（ReplaySource）共用。只存在本機或測試資料夾，不上傳雲端。
import type { Quat } from '../../core/math/quat';
import type { PoseSample, SourceKind } from '../../core/pose/types';

export interface PoseTrace {
  format: 'neckrehab-trace';
  version: 1;
  source: SourceKind;
  needsMount: boolean;
  recordedAt: string;
  /** [tDevice(ms), w, x, y, z, quality] */
  samples: [number, number, number, number, number, number][];
}

export function traceFromSamples(samples: readonly PoseSample[], source: SourceKind, needsMount: boolean): PoseTrace {
  return {
    format: 'neckrehab-trace',
    version: 1,
    source,
    needsMount,
    recordedAt: new Date().toISOString(),
    samples: samples.map((s) => [Math.round(s.tDevice * 10) / 10, ...round(s.q), Math.round(s.quality * 100) / 100]),
  };
}

export function parseTrace(json: unknown): PoseTrace {
  const t = json as PoseTrace;
  if (t?.format !== 'neckrehab-trace' || t.version !== 1 || !Array.isArray(t.samples)) {
    throw new Error('不是有效的姿態軌跡檔');
  }
  return t;
}

export function sampleAt(row: PoseTrace['samples'][number]): { tDevice: number; q: Quat; quality: number } {
  return { tDevice: row[0], q: [row[1], row[2], row[3], row[4]], quality: row[5] };
}

function round(q: Quat): [number, number, number, number] {
  return [q[0], q[1], q[2], q[3]].map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number, number];
}
