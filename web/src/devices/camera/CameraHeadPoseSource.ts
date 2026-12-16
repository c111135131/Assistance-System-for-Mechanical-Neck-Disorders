// 鏡頭頭部姿態：MediaPipe Face Landmarker 的臉部轉換矩陣 → 頭部 q_WH。
// 轉頭超過約 ±60° 時追蹤會變差、角度偏小，所以報告會標示「鏡頭估計」。
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { cameraMatrixToHeadQuat } from '../../core/math/headAngles';
import { Emitter, type HeadPoseSource, type PoseSample, type SourceStatus } from '../../core/pose/types';
import { camera, onVideoFrame } from './camera';
import { MonotonicClock, getFaceLandmarker } from './mediapipe';

export class CameraHeadPoseSource implements HeadPoseSource {
  readonly kind = 'camera' as const;
  readonly label = '鏡頭（臉部追蹤）';
  readonly caps = { gravityReferenced: false, needsMountCalibration: false, vibration: false, nominalHz: 30 };

  private samples = new Emitter<PoseSample>();
  private status = new Emitter<SourceStatus>();
  private stopLoop: (() => void) | null = null;
  private acquired = false;
  private clock = new MonotonicClock();
  private frames: number[] = [];
  private faceLost = false;

  constructor(private deviceId?: string | null) {}

  async connect(): Promise<void> {
    if (this.stopLoop) return;
    this.status.emit({ state: 'connecting', detail: '正在開啟攝影機與載入臉部模型…' });
    let landmarker: FaceLandmarker;
    try {
      const video = await camera.acquire(this.deviceId ?? null);
      this.acquired = true;
      landmarker = await getFaceLandmarker();
      this.stopLoop = onVideoFrame(video, () => this.process(landmarker, video));
      this.status.emit({ state: 'streaming' });
    } catch (e) {
      if (this.acquired) camera.release(this.deviceId ?? null);
      this.acquired = false;
      this.status.emit({ state: 'error', detail: (e as Error).message });
      throw e;
    }
  }

  async disconnect(): Promise<void> {
    this.stopLoop?.();
    this.stopLoop = null;
    if (this.acquired) camera.release(this.deviceId ?? null);
    this.acquired = false;
    this.status.emit({ state: 'idle' });
  }

  onSample(cb: (s: PoseSample) => void): () => void {
    return this.samples.on(cb);
  }

  onStatus(cb: (s: SourceStatus) => void): () => void {
    return this.status.on(cb);
  }

  private process(landmarker: FaceLandmarker, video: HTMLVideoElement): void {
    if (video.readyState < 2) return;
    const t = this.clock.now();
    const result = landmarker.detectForVideo(video, t);
    const m = result.facialTransformationMatrixes?.[0];
    if (!m) {
      if (!this.faceLost) {
        this.faceLost = true;
        this.status.emit({ state: 'stale', detail: '偵測不到臉，請面向鏡頭並保持光線充足' });
      }
      return;
    }
    if (this.faceLost) {
      this.faceLost = false;
      this.status.emit({ state: 'streaming' });
    }
    this.frames.push(t);
    while (this.frames.length && this.frames[0] < t - 1000) this.frames.shift();
    const now = performance.now();
    this.samples.emit({ tDevice: now, tLocal: now, q: cameraMatrixToHeadQuat(m.data), quality: 1 });
    if (this.frames.length % 30 === 0) this.status.emit({ state: 'streaming', hz: this.frames.length });
  }
}
