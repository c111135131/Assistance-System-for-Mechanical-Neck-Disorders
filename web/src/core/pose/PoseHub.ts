// 目前使用中的姿態來源 + PoseProcessor。全站只有一個（poseHub）。
// 遊戲在每一幀用 latest() 拉資料；篩檢流程用 onAngles() 逐筆處理。
import { PRESET_BACK_OF_HEAD, solveMounting, stillAverage, type MountResult } from '../math/headAngles';
import type { Quat } from '../math/quat';
import { PoseProcessor } from './PoseProcessor';
import { Emitter, type HeadAngles, type HeadPoseSource, type SourceStatus } from './types';

const STALE_MS = 500;
export type MountState = 'not-needed' | 'calibrated' | 'stored' | 'preset';

export class PoseHub {
  source: HeadPoseSource | null = null;
  status: SourceStatus = { state: 'idle' };
  processor = new PoseProcessor(false);
  mountState: MountState = 'not-needed';
  /** 真的頭帶的旋轉刻度修正（由設定頁的值帶進來） */
  rotationScale = 1;

  private angles = new Emitter<HeadAngles>();
  private statusEmitter = new Emitter<SourceStatus>();
  private sourceEmitter = new Emitter<HeadPoseSource | null>();
  private unsubs: (() => void)[] = [];
  private lastSampleLocal = 0;
  private staleTimer: ReturnType<typeof setInterval> | null = null;

  async setSource(src: HeadPoseSource | null): Promise<void> {
    if (this.source === src) return;
    await this.detach();
    this.source = src;
    this.processor = new PoseProcessor(src?.caps.needsMountCalibration ?? false);
    if (src?.kind === 'ble') this.processor.rotationScale = this.rotationScale;
    if (src?.caps.needsMountCalibration) {
      // 等選定使用者和實體裝置後，再還原該組合的校正。
      this.processor.mount = PRESET_BACK_OF_HEAD;
      this.mountState = 'preset';
    } else {
      this.mountState = 'not-needed';
    }
    if (src) {
      this.unsubs.push(
        src.onSample((s) => {
          this.lastSampleLocal = s.tLocal;
          const a = this.processor.push(s);
          if (a) this.angles.emit(a);
        }),
        src.onStatus((st) => this.setStatus(st)),
      );
      this.staleTimer = setInterval(() => this.checkStale(), 100);
    }
    this.status = { state: "idle" };
    this.setStatus(this.status);
    this.sourceEmitter.emit(src);
  }

  restoreMount(mount: Quat): void {
    if (this.source?.kind !== 'ble' || this.mountState !== 'preset') return;
    this.processor.setMount(mount);
    this.mountState = 'stored';
  }

  async connect(): Promise<void> {
    if (!this.source) throw new Error('尚未選擇姿態來源');
    this.lastSampleLocal = performance.now();
    await this.source.connect();
  }

  async disconnect(): Promise<void> {
    await this.source?.disconnect();
  }

  latest(): HeadAngles | undefined {
    return this.processor.latest();
  }

  isLive(): boolean {
    return this.status.state === 'streaming';
  }

  setRotationScale(k: number): void {
    this.rotationScale = k;
    if (this.source?.kind === 'ble') this.processor.rotationScale = k;
  }

  /** 以最近 300 ms 的平均姿態當正中 */
  tare(): boolean {
    return this.processor.tareNow(300);
  }

  /** 兩步校正第一步：回傳正中靜止時的感測器姿態，還不夠穩定時回傳 null */
  captureStillRaw(durationMs = 1500, maxSpreadDeg = 2): Quat | null {
    return stillAverage(this.processor.rawSince(durationMs + 100), durationMs, maxSpreadDeg);
  }

  /** 兩步校正第二步：成功時套用並記住裝戴方向 */
  finishMount(qNeutralWS: Quat, qNodWS: Quat): MountResult {
    const r = solveMounting(qNeutralWS, qNodWS);
    if (r.ok) {
      this.processor.setMount(r.qSH);
      this.mountState = 'calibrated';

    }
    return r;
  }

  onAngles(cb: (a: HeadAngles) => void): () => void {
    return this.angles.on(cb);
  }

  onStatus(cb: (s: SourceStatus) => void): () => void {
    return this.statusEmitter.on(cb);
  }

  onSourceChange(cb: (s: HeadPoseSource | null) => void): () => void {
    return this.sourceEmitter.on(cb);
  }

  async vibrate(pattern: 1 | 2 | 3, ms?: number): Promise<void> {
    try {
      await this.source?.vibrate?.(pattern, ms);
    } catch {
      // 震動只是輔助提示，失敗不影響流程
    }
  }

  private setStatus(st: SourceStatus): void {
    this.status = { ...this.status, ...st };
    if (st.state !== 'error') delete this.status.detail;
    if (st.detail) this.status.detail = st.detail;
    this.statusEmitter.emit(this.status);
  }

  private checkStale(): void {
    const now = performance.now();
    const stale = now - this.lastSampleLocal > STALE_MS;
    if (this.status.state === 'streaming' && stale) this.setStatus({ state: 'stale' });
    else if (this.status.state === 'stale' && !stale) this.setStatus({ state: 'streaming' });
  }

  private async detach(): Promise<void> {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    if (this.staleTimer) clearInterval(this.staleTimer);
    this.staleTimer = null;
    if (this.source) {
      try {
        await this.source.disconnect();
      } catch {
        // 已經斷線
      }
    }
  }
}

export const poseHub = new PoseHub();
