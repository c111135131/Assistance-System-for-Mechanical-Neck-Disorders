export type GraphicsQuality = 'standard' | 'reduced' | 'low';
export type GraphicsMode = 'auto' | 'low';

/** Samples the browser clock, independently of the chosen render-rate limit. */
export class GraphicsBudget {
  quality: GraphicsQuality;
  private elapsed = 0;
  private frames = 0;
  private slowWindows = 0;

  constructor(mode: GraphicsMode = 'auto') {
    this.quality = mode === 'low' ? 'low' : 'standard';
  }

  sample(ms: number): GraphicsQuality {
    if (this.quality === 'low' || ms <= 0) return this.quality;
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 1000) return this.quality;
    const fps = this.frames * 1000 / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    this.slowWindows = fps < 48 ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2) {
      if (this.quality === 'standard') this.quality = 'reduced';
      else if (this.quality === 'reduced') this.quality = 'low';
      this.slowWindows = 0;
    }
    return this.quality;
  }

  resetWindow(): void {
    this.elapsed = this.frames = this.slowWindows = 0;
  }
}
