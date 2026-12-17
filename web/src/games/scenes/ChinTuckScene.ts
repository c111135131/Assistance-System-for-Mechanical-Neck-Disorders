// 縮下巴（深層頸屈肌訓練）：側拍鏡頭偵測耳朵相對肩膀往後收。
// 每次先校正（正中 → 收下巴 × 2），目標 = 最大值的 60–90%；維持 5 + 5d 秒 × 5 + 5d 次，每次之間休息 5 秒。
import * as THREE from 'three';
import { poseHub } from '../../core/pose/PoseHub';
import {
  ChinTuckCalibrator,
  HoldTracker,
  checkFrame,
  retraction,
  targetRetraction,
  type CalibrationPhase,
  type ChinTuckCalibration,
  type ChinTuckFrame,
} from '../../screening/cva/chinTuckMetric';
import { speak } from '../../ui/feedback';
import { chargeRing, glowBall, setCharge, SparkBurst } from '../three/Stage3D';
import { RehabScene } from './RehabScene';
import type { PauseReason, SessionResult } from '../types';

const REST_MS = 5000;
const FAIL_RETRY_MS = 2500;
const VOICE_CUE = { duckMusic: true };
const CALIB_TEXT = {
  neutral: '自然坐好、看前方，保持不動',
  tuck: '下巴水平往後收，保持不動',
  relax: '放鬆',
} as const;

type Step = 'calibrate' | 'failed' | 'hold' | 'rest';

export class ChinTuckScene extends RehabScene {
  protected readonly needsPose = false;
  private readonly energy = glowBall(this.skin.color, 0.61);
  private readonly ring = chargeRing(1.43);
  private readonly wave = new THREE.Mesh(new THREE.TorusGeometry(1.43, 0.035, 5, 40), new THREE.MeshBasicMaterial({
    color: this.skin.accent, transparent: true, depthWrite: false,
  }));
  private readonly burst = new SparkBurst(0x75fdd0);
  private step: Step = 'calibrate';
  private stepMs = 0;
  private calibrator = new ChinTuckCalibrator();
  private spokenCalibration: CalibrationPhase | null = null;
  private cal: ChinTuckCalibration | null = null;
  private tracker = new HoldTracker();
  private frame: ChinTuckFrame | null = null;
  private ratio = 0;
  private heldMs = 0;
  private announcedHold = false;
  private pitchWarn = false;
  private lastPitchCueMs = -Infinity;
  private repsDone = 0;
  private maxR = 0;

  private get holdTargetMs(): number {
    return (5 + 5 * this.d) * 1000;
  }

  private get repsTarget(): number {
    return Math.round(5 + 5 * this.d);
  }

  protected onCreate(): void {
    this.ring.position.set(0, 0, -15.5);
    this.ring.rotation.x = -0.70;
    this.wave.position.copy(this.ring.position);
    this.wave.rotation.copy(this.ring.rotation);
    this.wave.visible = false;
    this.energy.position.set(0, -1.65, -15.5);
    this.stage.foreground.add(this.energy, this.ring);
    this.stage.effects.add(this.wave, this.burst.points);
    this.step = 'calibrate';
    this.calibrator = new ChinTuckCalibrator();
    this.cal = null;
    this.tracker = new HoldTracker();
    this.repsDone = 0;
    this.maxR = 0;
    if (!this.cfg.chinTuckProvider) this.setMessage('需要側面鏡頭才能玩這個遊戲');
  }

  /** 側拍看不到人時暫停 */
  protected pauseReason(): PauseReason | null {
    const base = super.pauseReason();
    if (base) return base;
    this.frame = this.cfg.chinTuckProvider?.() ?? null;
    if (!this.frame || this.frame.visibility < 0.6 || performance.now() - this.frame.t > 500) return 'camera';
    this.observePose(this.frame.t);
    return null;
  }

  protected onPlayStart(): void {
    this.go('calibrate');
  }

  protected onFrame(delta: number): void {
    this.stepMs += delta;
    const f = this.frame;
    switch (this.step) {
      case 'calibrate': {
        const phase = this.calibrator.push(f);
        if (phase === 'done') {
          this.cal = this.calibrator.result;
          this.go('hold');
        } else if (phase === 'failed') {
          this.go('failed');
        } else {
          this.setMessage(`校正：${CALIB_TEXT[phase]}`);
          if (phase !== this.spokenCalibration) {
            this.spokenCalibration = phase;
            speak(CALIB_TEXT[phase], VOICE_CUE);
          }
        }
        break;
      }
      case 'failed':
        if (this.stepMs >= FAIL_RETRY_MS) {
          this.calibrator = new ChinTuckCalibrator();
          this.go('calibrate');
        }
        break;
      case 'hold': {
        if (!f || !this.cal) break;
        const r = retraction(f, this.cal);
        this.maxR = Math.max(this.maxR, r);
        const imu = this.cfg.useImuPitchGuard && poseHub.status.state === 'streaming' ? poseHub.latest()?.flexion : undefined;
        const check = checkFrame(f, this.cal, { minVisibility: 0.6, maxPitchDeg: typeof imu === 'number' ? 20 : 15, imuFlexionDeg: imu ?? null });
        const wasPitchWarning = this.pitchWarn;
        this.pitchWarn = !check.ok && check.reason === 'pitch';
        if (this.pitchWarn && !wasPitchWarning && this.stepMs - this.lastPitchCueMs >= 2500) {
          this.lastPitchCueMs = this.stepMs;
          speak('頭保持水平，下巴往後收', VOICE_CUE);
        }
        const u = this.tracker.update(f.t, r, targetRetraction(this.cal, this.d), check.ok);
        if (u.heldMs > 0 && !this.announcedHold) {
          this.announcedHold = true;
          speak('到達目標，請維持', VOICE_CUE);
        }
        this.ratio = u.ratio;
        this.heldMs = u.heldMs;
        if (u.heldMs >= this.holdTargetMs) {
          this.repsDone++;
          this.burst.trigger(this.ring.position);
          this.addScore(100 * (1 + this.d));
          if (this.repsDone >= this.repsTarget) {
            this.finish(false);
            return;
          }
          this.go('rest');
        }
        break;
      }
      case 'rest':
        if (this.stepMs >= REST_MS) this.go('hold');
        break;
    }
    this.draw(delta);
  }

  private go(step: Step): void {
    this.step = step;
    this.stepMs = 0;
    this.tracker.reset();
    this.heldMs = 0;
    this.announcedHold = false;
    this.ratio = 0;
    this.pitchWarn = false;
    this.lastPitchCueMs = -Infinity;
    if (step === 'calibrate') {
      this.spokenCalibration = null;
    } else if (step === 'failed') {
      this.setMessage('沒有偵測到收下巴動作\n請確認側面鏡頭看得到耳朵與肩膀，馬上重新校正');
      speak('未偵測到動作，請重新校正', VOICE_CUE);
    } else if (step === 'hold') {
      this.setMessage(`第 ${this.repsDone + 1} / ${this.repsTarget} 次：下巴往後收，維持到圓圈填滿`);
      speak(`第 ${this.repsDone + 1} 次，下巴水平往後收`, VOICE_CUE);
    } else if (step === 'rest') {
      this.setMessage('很好！放鬆休息 5 秒');
      speak('放鬆休息五秒', VOICE_CUE);
    }
  }

  private draw(delta: number): void {
    const holding = this.step === 'hold';
    const charge = holding ? this.heldMs / this.holdTargetMs
      : this.step === 'rest' ? 1 - this.stepMs / REST_MS
      : this.step === 'calibrate' ? this.calibrator.progress(this.frame?.t ?? 0) : 0;
    const rising = holding && !this.pitchWarn ? Math.min(1.0, Math.max(0, this.ratio)) : 0;
    const targetY = -1.65 * (1 - rising);
    this.energy.position.y += (targetY - this.energy.position.y) * (1 - Math.exp(-delta / 120));
    this.energy.rotation.y += delta / 1100;
    setCharge(this.ring, charge);

    this.wave.visible = holding && this.heldMs > 0;
    if (this.wave.visible) {
      const pulse = (this.heldMs % 850) / 850;
      this.wave.scale.setScalar(1 + pulse * 0.75);
      this.wave.material.opacity = (1 - pulse) * 0.6;
    }
    if (holding) {
      this.setMessage(this.pitchWarn ? '頭保持水平，下巴往後收'
        : `第 ${this.repsDone + 1} / ${this.repsTarget} 次，還需維持 ${Math.ceil((this.holdTargetMs - this.heldMs) / 1000)} 秒`);
    } else if (this.step === 'rest') {
      this.setMessage(`放鬆休息 ${Math.ceil((REST_MS - this.stepMs) / 1000)} 秒`);
    }
    this.burst.update(delta);
  }
  protected buildResult(): Pick<SessionResult, 'performance' | 'metrics'> {
    return {
      performance: this.repsTarget ? this.repsDone / this.repsTarget : 0,
      metrics: {
        repsCompleted: this.repsDone,
        repsTarget: this.repsTarget,
        holdSec: this.holdTargetMs / 1000,
        targetPctOfMax: Math.round((0.6 + 0.3 * this.d) * 100),
        maxRetraction: Math.round((this.cal?.rMax ?? 0) * 1000) / 1000,
        bestRetraction: Math.round(this.maxR * 1000) / 1000,
        calibrated: this.cal ? 1 : 0,
      },
    };
  }

  protected introHint(): string {
    return '請讓側面鏡頭看得到耳朵與肩膀\n先做校正，再開始練習';
  }
}

