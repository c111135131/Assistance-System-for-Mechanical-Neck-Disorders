// 攝影機管理：同一個鏡頭只開一次，頭部姿態（Face Landmarker）與側拍姿勢（Pose Landmarker）共用；
// 正面與側拍可以是兩個不同鏡頭，同時開啟。
// 偵測一律用未鏡像的影像；畫面要鏡像時只在顯示用的 <video> 加 CSS。

type Listener = () => void;

interface Entry {
  stream: MediaStream;
  video: HTMLVideoElement;
  users: number;
}

/** null = 瀏覽器預設鏡頭 */
type DeviceKey = string | null;

const keyOf = (id: DeviceKey) => id ?? '__default__';

class CameraManager {
  private entries = new Map<string, Entry>();
  private starting = new Map<string, Promise<Entry>>();
  private listeners = new Set<Listener>();

  /** 開啟鏡頭並回傳偵測用的 <video>；每次 acquire 都要對應一次 release */
  async acquire(deviceId: DeviceKey = null): Promise<HTMLVideoElement> {
    const key = keyOf(deviceId);
    const existing = this.entries.get(key);
    if (existing) {
      existing.users++;
      return existing.video;
    }
    let p = this.starting.get(key);
    if (!p) {
      p = this.start(deviceId).finally(() => this.starting.delete(key));
      this.starting.set(key, p);
    }
    const entry = await p;
    entry.users++;
    return entry.video;
  }

  release(deviceId: DeviceKey = null): void {
    const key = keyOf(deviceId);
    const e = this.entries.get(key);
    if (!e) return;
    e.users--;
    if (e.users <= 0) {
      e.stream.getTracks().forEach((t) => t.stop());
      e.video.remove();
      this.entries.delete(key);
      this.notify();
    }
  }

  stream(deviceId: DeviceKey = null): MediaStream | null {
    return this.entries.get(keyOf(deviceId))?.stream ?? null;
  }

  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  private async start(deviceId: DeviceKey): Promise<Entry> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('這個瀏覽器不支援攝影機，或網頁不是在 https / localhost 下開啟');
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });
    } catch (e) {
      throw new Error(cameraErrorMessage(e));
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    // 放進 DOM 但不顯示，避免瀏覽器停止解碼
    Object.assign(video.style, { position: 'fixed', left: '-10px', top: '-10px', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
    video.srcObject = stream;
    document.body.appendChild(video);
    await video.play();
    if (video.readyState < 2) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true }));
    const entry: Entry = { stream, video, users: 0 };
    this.entries.set(keyOf(deviceId), entry);
    this.notify();
    return entry;
  }
}

export const camera = new CameraManager();

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput');
}

function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  switch (name) {
    case 'NotAllowedError':
      return '攝影機權限被拒絕：請在網址列左側的設定允許使用攝影機';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '找不到攝影機，請確認已接上，或到設定頁重新選擇';
    case 'NotReadableError':
      return '攝影機被其他程式佔用（例如 Teams、LINE），請先關掉再試';
    default:
      return `無法開啟攝影機：${(e as Error)?.message ?? e}`;
  }
}

/** 每一個影格呼叫一次；回傳停止函式 */
export function onVideoFrame(video: HTMLVideoElement, cb: (now: number) => void): () => void {
  let stopped = false;
  type RVFC = (cb: (now: number) => void) => number;
  const rvfc = (video as unknown as { requestVideoFrameCallback?: RVFC }).requestVideoFrameCallback?.bind(video);
  const loop = (now: number) => {
    if (stopped) return;
    cb(now);
    if (rvfc) rvfc(loop);
    else requestAnimationFrame(loop);
  };
  if (rvfc) rvfc(loop);
  else requestAnimationFrame(loop);
  return () => {
    stopped = true;
  };
}
