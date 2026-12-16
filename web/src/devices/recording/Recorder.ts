// 錄下目前來源的原始樣本，下載成 JSON（用於回歸測試與除錯；不上傳雲端）。
import type { HeadPoseSource, PoseSample } from '../../core/pose/types';
import { traceFromSamples } from '../replay/trace';

const MAX_SAMPLES = 100 * 60 * 5; // 100 Hz 錄 5 分鐘

export class Recorder {
  private buf: PoseSample[] = [];
  private unsub: (() => void) | null = null;
  private src: HeadPoseSource | null = null;

  get recording(): boolean {
    return this.unsub !== null;
  }

  get count(): number {
    return this.buf.length;
  }

  start(src: HeadPoseSource): void {
    this.stop();
    this.buf = [];
    this.src = src;
    this.unsub = src.onSample((s) => {
      if (this.buf.length < MAX_SAMPLES) this.buf.push(s);
    });
  }

  stop(): void {
    this.unsub?.();
    this.unsub = null;
  }

  download(): void {
    if (!this.src || this.buf.length === 0) return;
    const trace = traceFromSamples(this.buf, this.src.kind, this.src.caps.needsMountCalibration);
    const blob = new Blob([JSON.stringify(trace)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `trace-${this.src.kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
