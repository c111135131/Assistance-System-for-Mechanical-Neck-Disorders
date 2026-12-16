// 模擬來源：沒有頭帶也沒有鏡頭時，用鍵盤或滑鼠控制頭部姿態。
// 鍵盤：←→ 旋轉、↑↓ 抬頭低頭、Q/E 側彎。滑鼠：游標相對畫面中心的位置對應到旋轉與屈伸。
import { quatFromAngles } from '../../core/math/headAngles';
import { Emitter, type HeadPoseSource, type PoseSample, type SourceStatus } from '../../core/pose/types';

const RATE_HZ = 60;
const DEG_PER_SEC = 60;

export type MockMode = 'keyboard' | 'mouse';

export class MockSource implements HeadPoseSource {
  readonly kind = 'mock' as const;
  readonly label: string = '模擬（鍵盤／滑鼠）';
  readonly caps = { gravityReferenced: true, needsMountCalibration: false, vibration: false, nominalHz: RATE_HZ };

  mode: MockMode = 'keyboard';
  noise = false;
  rotation = 0;
  flexion = 0;
  lateral = 0;

  protected samples = new Emitter<PoseSample>();
  protected status = new Emitter<SourceStatus>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private keys = new Set<string>();
  private lastTick = 0;
  private mouse: { x: number; y: number } | null = null;

  private onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e)) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'q', 'e', 'Q', 'E'].includes(e.key)) {
      this.keys.add(e.key.toLowerCase());
      if (e.key.startsWith('Arrow')) e.preventDefault();
    }
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private onBlur = () => this.keys.clear();
  private onMouseMove = (e: MouseEvent) => {
    this.mouse = { x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight };
  };

  async connect(): Promise<void> {
    if (this.timer) return;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    this.lastTick = performance.now();
    this.timer = setInterval(() => this.tick(), 1000 / RATE_HZ);
    this.status.emit({ state: 'streaming', hz: RATE_HZ });
  }

  async disconnect(): Promise<void> {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.status.emit({ state: 'idle' });
  }

  onSample(cb: (s: PoseSample) => void): () => void {
    return this.samples.on(cb);
  }

  onStatus(cb: (s: SourceStatus) => void): () => void {
    return this.status.on(cb);
  }

  /** 回到正中 */
  center(): void {
    this.rotation = this.flexion = this.lateral = 0;
  }

  private tick(): void {
    const now = performance.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (this.mode === 'mouse' && this.mouse) {
      // 滑鼠往右 = 向右轉（旋轉為負）；往下 = 低頭
      this.rotation = -(this.mouse.x - 0.5) * 2 * 85;
      this.flexion = (this.mouse.y - 0.5) * 2 * 65;
    } else {
      const step = DEG_PER_SEC * dt;
      const k = this.keys;
      if (k.has('arrowleft')) this.rotation += step;
      if (k.has('arrowright')) this.rotation -= step;
      if (k.has('arrowdown')) this.flexion += step;
      if (k.has('arrowup')) this.flexion -= step;
      if (k.has('e')) this.lateral += step;
      if (k.has('q')) this.lateral -= step;
    }
    this.rotation = clampDeg(this.rotation, 90);
    this.flexion = clampDeg(this.flexion, 80);
    this.lateral = clampDeg(this.lateral, 60);
    this.emitPose(now);
  }

  /** 送出目前姿態；虛擬頭帶會改寫成「經過感測器模型」 */
  protected emitPose(now: number): void {
    const j = () => (this.noise ? (Math.random() - 0.5) * 0.6 : 0);
    this.samples.emit({
      tDevice: now,
      tLocal: now,
      q: quatFromAngles(this.rotation + j(), this.flexion + j(), this.lateral + j()),
      quality: 1,
    });
  }
}

function clampDeg(v: number, lim: number): number {
  return Math.max(-lim, Math.min(lim, v));
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}
