// React owns the HUD. The WebGL renderer and game session share one frame loop.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { EventBus } from './EventBus';
import { GAME_INFO } from './gameInfo';
import { Stage3D } from './three/Stage3D';
import { GraphicsBudget, type GraphicsQuality } from './three/graphicsQuality';
import { ButterflyScene } from './scenes/ButterflyScene';
import { ChinTuckScene } from './scenes/ChinTuckScene';
import { RelocationScene } from './scenes/RelocationScene';
import { RomCatchScene } from './scenes/RomCatchScene';
import type { GameProgress, GameStartConfig, PauseReason, SessionResult } from './types';

interface ThreeGameProps {
  held?: boolean;
  config: GameStartConfig;
  onEnd: (result: SessionResult) => void;
  onProgress: (p: GameProgress) => void;
  onPause: (reason: PauseReason) => void;
  onResume: () => void;
  onStatus: (message: string) => void;
  onUnavailable: () => void;
  onPerformance: (sample: GamePerformance) => void;
}

export interface GamePerformance { quality: GraphicsQuality; fps: number; poseHz: number }

const SCENES = { romCatch: RomCatchScene, relocation: RelocationScene, butterfly: ButterflyScene, chinTuck: ChinTuckScene };

export function stopGame(): void {
  EventBus.emit('game:stop');
}

export function ThreeGame(props: ThreeGameProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const callbacks = useRef(props);
  useLayoutEffect(() => { callbacks.current = props; });
  const { config } = props;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const budget = new GraphicsBudget(config.graphicsMode);
    let stage: Stage3D;
    try {
      stage = new Stage3D(host, GAME_INFO[config.game].backdrop, config.source === 'camera' || config.game === 'chinTuck');
    } catch {
      callbacks.current.onUnavailable();
      return;
    }
    stage.setQuality(budget.quality);
    const Game = SCENES[config.game];
    const game = new Game(config, stage);
    const unsubs = [
      EventBus.on('game:stop', () => game.finish(true)),
      EventBus.on('game:end', (result) => callbacks.current.onEnd(result)),
      EventBus.on('game:progress', (progress) => callbacks.current.onProgress(progress)),
      EventBus.on('game:pause', ({ reason }) => callbacks.current.onPause(reason)),
      EventBus.on('game:resume', () => callbacks.current.onResume()),
      EventBus.on('game:status', ({ message }) => callbacks.current.onStatus(message)),
    ];

    let contextLost = false;
    let lastFrame: number | null = null;
    let lastUpdate: number | null = null;
    let nextRender: number | null = null;
    let reportStart: number | null = null;
    let rendered = 0;
    let reportedSamples = 0;
    const canvas = stage.renderer.domElement;
    const lost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      game.update(0, 'graphics');
    };
    const resetClock = () => {
      lastFrame = null;
      lastUpdate = null;
      nextRender = null;
      reportStart = null;
      rendered = 0;
      reportedSamples = game.samples;
      budget.resetWindow();
    };
    const restored = () => {
      contextLost = false;
      resetClock();
    };
    const visibilityChanged = () => {
      if (document.hidden) game.update(0, 'hidden');
      resetClock();
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.key === 'Escape') game.finish(true);
      if (!callbacks.current.held && event.code === 'Space' && !(event.target instanceof Element && event.target.closest('button, input, select, textarea, a, [contenteditable]'))) {
        event.preventDefault();
        game.onSpace();
      }
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('keydown', keydown);
    game.start();
    stage.renderer.setAnimationLoop((time) => {
      if (contextLost || document.hidden) return;
      // 暫停僅凍結畫面與原有時鐘，不重建場景或改變遊戲規則。
      if (callbacks.current.held) {
        lastFrame = lastUpdate = reportStart = nextRender = null;
        rendered = 0;
        reportedSamples = game.samples;
        return;
      }
      const interval = lastFrame === null ? 0 : time - lastFrame;
      lastFrame = time;
      const quality = budget.sample(interval);
      if (quality !== stage.quality) {
        stage.setQuality(quality);
        nextRender = null;
      }
      if (lastUpdate === null || time - lastUpdate >= 12) {
        game.update(lastUpdate === null ? 0 : Math.min(time - lastUpdate, 100));
        lastUpdate = time;
      }
      if (nextRender === null || time >= nextRender - 0.7) {
        const period = 1000 / (quality === 'low' ? 30 : 60);
        nextRender = nextRender === null ? time + period : Math.max(time - period, nextRender) + period;
        if (stage.render()) rendered++;
      }
      reportStart ??= time;
      if (time - reportStart >= 1000) {
        const hz = 1000 / (time - reportStart);
        callbacks.current.onPerformance({ quality, fps: Math.round(rendered * hz), poseHz: Math.round((game.samples - reportedSamples) * hz) });
        reportStart = time;
        reportedSamples = game.samples;
        rendered = 0;
      }
    });

    return () => {
      window.removeEventListener('keydown', keydown);
      document.removeEventListener('visibilitychange', visibilityChanged);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      unsubs.forEach((unsubscribe) => unsubscribe());
      stage.dispose();
    };
  }, [config]);

  return <div ref={hostRef} className="game-canvas" data-renderer="three" />;
}
