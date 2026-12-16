// 側拍姿勢偵測（MediaPipe Pose Landmarker）：給 CVA 量測與縮下巴遊戲用。
import type { NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import { Emitter } from '../../core/pose/types';
import { camera, onVideoFrame } from './camera';
import { MonotonicClock, getPoseLandmarker } from './mediapipe';

/** MediaPipe Pose 的關鍵點編號 */
export const LM = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
} as const;

export interface PostureFrame {
  t: number;
  width: number;
  height: number;
  landmarks: NormalizedLandmark[] | null;
}

export class PostureCamera {
  private frames = new Emitter<PostureFrame>();
  private stopLoop: (() => void) | null = null;
  private acquired = false;
  private clock = new MonotonicClock();
  latestFrame: PostureFrame | null = null;
  video: HTMLVideoElement | null = null;

  constructor(private deviceId?: string | null) {}

  async start(signal?: AbortSignal): Promise<HTMLVideoElement> {
    if (this.video && this.stopLoop) return this.video;
    try {
      signal?.throwIfAborted();
      const video = await camera.acquire(this.deviceId ?? null);
      if (signal?.aborted) {
        camera.release(this.deviceId ?? null);
        signal.throwIfAborted();
      }
      this.acquired = true;
      const landmarker = await getPoseLandmarker().catch((error) => {
        throw new Error('姿勢辨識模型載入失敗，請確認網路連線後重試', { cause: error });
      });
      signal?.throwIfAborted();
      this.video = video;
      this.stopLoop = onVideoFrame(video, () => this.process(landmarker, video));
      return video;
    } catch (e) {
      if (this.acquired) camera.release(this.deviceId ?? null);
      this.acquired = false;
      throw e;
    }
  }

  stop(): void {
    this.stopLoop?.();
    this.stopLoop = null;
    if (this.acquired) camera.release(this.deviceId ?? null);
    this.acquired = false;
    this.video = null;
    this.latestFrame = null;
  }

  onFrame(cb: (f: PostureFrame) => void): () => void {
    return this.frames.on(cb);
  }

  private process(landmarker: PoseLandmarker, video: HTMLVideoElement): void {
    if (video.readyState < 2) return;
    const t = this.clock.now();
    const result = landmarker.detectForVideo(video, t);
    const frame: PostureFrame = {
      t: performance.now(),
      width: video.videoWidth,
      height: video.videoHeight,
      landmarks: result.landmarks?.[0] ?? null,
    };
    this.latestFrame = frame;
    this.frames.emit(frame);
  }
}
