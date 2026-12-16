// Shared session clock, pose mapping and pause/stop handling for the 3D games.
import { poseHub } from '../../core/pose/PoseHub';
import type { HeadAngles } from '../../core/pose/types';
import { seededRandom } from '../../training/random';
import { taipeiDate } from '../../training/gamification';
import { EventBus } from '../EventBus';
import { CursorSmoother, headCursor, sanitizeRom, type Cursor } from '../headCursor';
import type { Stage3D } from '../three/Stage3D';
import { SKINS } from '../skins';
import type { GameStartConfig, PauseReason, RomProfile, SessionResult } from '../types';

export abstract class RehabScene {
  protected readonly rom: RomProfile;
  protected readonly d: number;
  protected readonly rnd: () => number;
  protected readonly skin: (typeof SKINS)[GameStartConfig['game']][0];
  protected score = 0;
  protected elapsedMs = 0;
  protected cursor: Cursor = { x: 0, y: 0, tilt: 0 };
  protected angles: HeadAngles | null = null;
  protected phase: 'intro' | 'play' | 'ended' = 'intro';
  protected paused: PauseReason | null = null;
  protected abstract readonly needsPose: boolean;
  private introMs = 0;
  private lastProgressSec = -1;
  private message = '';
  private readonly smoother = new CursorSmoother();
  private poseTime = -Infinity;
  samples = 0;

  constructor(protected readonly cfg: GameStartConfig, protected readonly stage: Stage3D) {
    this.skin = SKINS[cfg.game][cfg.skin ?? 0] ?? SKINS[cfg.game][0];
    this.rom = sanitizeRom(cfg.romProfile);
    this.d = Math.max(0, Math.min(1, cfg.difficulty));
    this.rnd = seededRandom(cfg.seed ?? `${taipeiDate(Date.now())}|${cfg.game}`);
  }

  start(): void {
    this.onCreate();
    this.setMessage(`${this.introHint()}\n3`);
  }

  update(delta: number, forcedPause?: PauseReason): void {
    if (this.phase === 'ended') return;
    const reason = forcedPause ?? this.pauseReason();
    if (reason !== this.paused) {
      this.paused = reason;
      if (reason) {
        this.onInterrupted(reason);
        EventBus.emit('game:pause', { reason });
      } else {
        EventBus.emit('game:resume');
      }
    }
    if (this.paused) return;

    if (this.needsPose) {
      const angles = poseHub.latest();
      if (angles && this.angles?.t !== angles.t) {
        this.angles = angles;
        this.observePose(angles.t);
        this.cursor = this.smoother.filter(headCursor(angles, this.rom), angles.t);
      }
    }

    if (this.phase === 'intro') {
      this.introMs += delta;
      const left = Math.ceil((3000 - this.introMs) / 1000);
      if (left > 0) {
        this.setMessage(`${this.introHint()}\n${left}`);
      } else {
        if (this.needsPose) this.recenter();
        this.phase = 'play';
        this.setMessage('');
        this.onPlayStart();
      }
      return;
    }

    this.elapsedMs += delta;
    this.onFrame(delta);
    if (this.phase !== 'play') return;
    const sec = Math.floor(this.elapsedMs / 1000);
    if (sec !== this.lastProgressSec) {
      this.lastProgressSec = sec;
      EventBus.emit('game:progress', { score: this.score, elapsedSec: sec });
    }
    if (this.elapsedMs >= this.cfg.durationSec * 1000) this.finish(false);
  }

  protected observePose(time: number): void {
    if (time !== this.poseTime) this.samples++;
    this.poseTime = time;
  }

  protected addScore(points: number): void {
    this.score += Math.round(points);
    EventBus.emit('game:progress', { score: this.score, elapsedSec: Math.floor(this.elapsedMs / 1000) });
  }

  protected setMessage(message: string): void {
    if (message === this.message) return;
    this.message = message;
    EventBus.emit('game:status', { message });
  }

  finish(stoppedEarly: boolean): void {
    if (this.phase === 'ended') return;
    const early = stoppedEarly || this.phase === 'intro';
    this.phase = 'ended';
    const result = this.buildResult(early);
    EventBus.emit('game:end', {
      ...result,
      game: this.cfg.game,
      durationSec: Math.min(this.cfg.durationSec, Math.round(this.elapsedMs / 1000)),
      performance: Math.max(0, Math.min(1, result.performance)),
      score: this.score,
      stoppedEarly: early,
    });
  }

  private recenter(): void {
    poseHub.tare();
    this.smoother.reset();
    this.cursor = { x: 0, y: 0, tilt: 0 };
  }

  protected pauseReason(): PauseReason | null {
    if (document.hidden) return 'hidden';
    if (this.needsPose && poseHub.status.state !== 'streaming') return 'signal';
    return null;
  }

  onSpace(): void {
    if (this.needsPose && this.phase === 'play') this.recenter();
  }

  protected introHint(): string {
    return this.needsPose ? '請坐好、看向畫面中央' : '請坐好，準備開始';
  }

  protected onInterrupted(_reason: PauseReason): void {}
  protected abstract onCreate(): void;
  protected abstract onPlayStart(): void;
  protected abstract onFrame(delta: number): void;
  protected abstract buildResult(stoppedEarly: boolean): Pick<SessionResult, 'performance' | 'metrics'>;
}
