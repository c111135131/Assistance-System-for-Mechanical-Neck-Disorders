// 重播錄好的姿態軌跡，只用於自動化測試與除錯，不拿來當展示畫面。
import { Emitter, type HeadPoseSource, type PoseSample, type SourceStatus } from '../../core/pose/types';
import { parseTrace, sampleAt, type PoseTrace } from './trace';

export class ReplaySource implements HeadPoseSource {
  readonly kind = 'replay' as const;
  readonly label = '重播（測試用）';
  readonly caps: HeadPoseSource['caps'];

  private samples = new Emitter<PoseSample>();
  private status = new Emitter<SourceStatus>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private trace: PoseTrace,
    private loop = false,
  ) {
    this.caps = { gravityReferenced: true, needsMountCalibration: trace.needsMount, vibration: false, nominalHz: 50 };
  }

  static async fromUrl(url: string, loop = false): Promise<ReplaySource> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`讀取軌跡失敗：${res.status}`);
    return new ReplaySource(parseTrace(await res.json()), loop);
  }

  async connect(): Promise<void> {
    if (this.timer || this.trace.samples.length === 0) return;
    this.status.emit({ state: 'streaming', hz: 50 });
    const start = performance.now();
    const t0 = this.trace.samples[0][0];
    let i = 0;
    let offset = 0;
    const step = () => {
      const now = performance.now();
      while (i < this.trace.samples.length && this.trace.samples[i][0] - t0 + offset <= now - start) {
        const s = sampleAt(this.trace.samples[i]);
        this.samples.emit({ tDevice: s.tDevice + offset, tLocal: performance.now(), q: s.q, quality: s.quality });
        i++;
      }
      if (i >= this.trace.samples.length) {
        if (!this.loop) {
          this.timer = null;
          return;
        }
        offset += this.trace.samples[this.trace.samples.length - 1][0] - t0 + 20;
        i = 0;
      }
      this.timer = setTimeout(step, 10);
    };
    step();
  }

  async disconnect(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.status.emit({ state: 'idle' });
  }

  onSample(cb: (s: PoseSample) => void): () => void {
    return this.samples.on(cb);
  }

  onStatus(cb: (s: SourceStatus) => void): () => void {
    return this.status.on(cb);
  }
}
