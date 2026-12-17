// 暗中尋寶：看到寶藏、回中央、閉眼找回位置、揭曉誤差。
import * as THREE from 'three';
import { clamp } from '../../core/math/filters';
import { beep, speak } from '../../ui/feedback';
import { EventBus } from '../EventBus';
import { cursorDistance, headCursor } from '../headCursor';
import { chargeRing, glowBall, place, setCharge } from '../three/Stage3D';
import type { SessionResult } from '../types';
import { RehabScene } from './RehabScene';

type Phase = 'show' | 'return' | 'dark' | 'reveal';
const CENTER = { x: 0, y: 0 };
const SHOW_HOLD_MS = 1000;
const RETURN_HOLD_MS = 600;
const STILL_MS = 1000;
const DARK_TIMEOUT_MS = 10_000;
const REVEAL_MS = 2500;

export class RelocationScene extends RehabScene {
  protected readonly needsPose = true;
  private readonly chest = new THREE.Group();
  private readonly compass = new THREE.Group();
  private readonly marker = chargeRing(0.72, 0xffdb85);
  private readonly head = glowBall(0x82dcff, 0.20);
  private readonly beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1, 8),
    new THREE.MeshBasicMaterial({ color: 0x9ee9ff, transparent: true, opacity: 0.82 }));
  private readonly beamAxis = new THREE.Vector3(0, 1, 0);
  private readonly beamOffset = new THREE.Vector3();
  private step: Phase = 'show';
  private stepMs = 0;
  private holdMs = 0;
  private stillSince: number | null = null;
  private lastSample = -Infinity;
  private leftCenter = false;
  private targetDeg = { rotation: 0, flexion: 0 };
  private targetPos = CENTER;
  private answerPos: typeof CENTER | null = null;
  private readonly errors: number[] = [];

  protected onCreate(): void {
    const gold = new THREE.MeshStandardMaterial({ color: this.skin.accent, roughness: 0.45, metalness: 0.42, emissive: this.cfg.skin ? this.skin.accent : 0x613209, emissiveIntensity: this.cfg.skin ? 0.25 : 0.6 });
    const wood = new THREE.MeshStandardMaterial({ color: this.skin.color, roughness: 0.78 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.6), wood);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.17, 0.65), gold);
    lid.position.y = 0.30;
    this.chest.add(base, lid);
    for (const x of [-0.32, 0.32]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.57, 0.62), gold);
      band.position.x = x;
      this.chest.add(band);
    }
    const seal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), new THREE.MeshBasicMaterial({ color: 0xffe4a3 }));
    seal.position.set(0, 0.09, 0.34);
    this.chest.add(seal);
    const ticks: THREE.Vector3[] = [];
    for (let i = 0; i < 32; i++) {
      const angle = i * Math.PI / 16;
      const inner = i % 4 === 0 ? 0.61 : 0.71;
      ticks.push(new THREE.Vector3(Math.cos(angle) * inner, Math.sin(angle) * inner, 0),
        new THREE.Vector3(Math.cos(angle) * 0.80, Math.sin(angle) * 0.80, 0));
    }
    this.compass.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks),
      new THREE.LineBasicMaterial({ color: 0x607485, transparent: true, opacity: 0.35 })));
    this.stage.foreground.add(this.chest, this.marker, this.head, this.compass, this.beam);
    place(this.compass, CENTER);
    this.chest.visible = this.marker.visible = this.head.visible = this.compass.visible = this.beam.visible = false;
  }

  protected onPlayStart(): void {
    this.newTrial();
  }

  protected onFrame(delta: number): void {
    this.stepMs += delta;
    switch (this.step) {
      case 'show':
        this.holdMs = cursorDistance(this.cursor, this.targetPos) <= 0.12 ? this.holdMs + delta : 0;
        if (this.holdMs >= SHOW_HOLD_MS) this.go('return', '記住寶藏位置，慢慢回到正中');
        break;
      case 'return':
        this.holdMs = cursorDistance(this.cursor, CENTER) <= 0.14 ? this.holdMs + delta : 0;
        if (this.holdMs >= RETURN_HOLD_MS) {
          this.leftCenter = false;
          this.go('dark', '請閉眼，憑感覺慢慢轉回寶藏位置並停住');
          beep('go');
          speak('請閉眼，憑感覺慢慢轉回寶藏位置並停住', { useDefaultVoice: true });
        }
        break;
      case 'dark':
        if (this.stepMs >= DARK_TIMEOUT_MS) {
          this.go('reveal', '可以張開眼睛。這一輪尚未停穩');
          beep('warn');
          speak('可以張開眼睛，這一輪尚未停穩', { useDefaultVoice: true });
        } else {
          this.detectAnswer();
        }
        break;
      case 'reveal':
        if (this.stepMs >= REVEAL_MS) this.newTrial();
        break;
    }
    this.draw();
  }

  private newTrial(): void {
    this.answerPos = null;
    const sign = this.rnd() < 0.5 ? -1 : 1;
    const angle = 15 + this.rnd() * 25;
    if (this.rnd() < 0.67) {
      const max = 0.8 * (sign > 0 ? this.rom.rotationLeft : this.rom.rotationRight);
      this.targetDeg = { rotation: sign * Math.min(angle, max), flexion: 0 };
    } else {
      const max = 0.8 * (sign > 0 ? this.rom.flexion : this.rom.extension);
      this.targetDeg = { rotation: 0, flexion: sign * Math.min(angle, max) };
    }
    this.targetPos = headCursor({ ...this.targetDeg, lateral: 0 }, this.rom);
    this.go('show', '把光球移到寶藏上，停一下');
  }

  private detectAnswer(): void {
    const a = this.angles;
    if (!a || a.t <= this.lastSample) return;
    if (a.t - this.lastSample > 200) this.stillSince = null;
    this.lastSample = a.t;
    this.leftCenter ||= cursorDistance(this.cursor, CENTER) > 0.08;
    if (!this.leftCenter || a.speed >= 3) {
      this.stillSince = null;
      return;
    }
    this.stillSince ??= a.t;
    if (a.t - this.stillSince < STILL_MS) return;

    // 原版以水平與垂直的角度差計分，沿用既有訓練紀錄尺度。
    const error = Math.hypot(a.rotation - this.targetDeg.rotation, a.flexion - this.targetDeg.flexion);
    const points = Math.max(0, 100 - 15 * error);
    this.errors.push(error);
    this.answerPos = headCursor(a, this.rom);
    this.addScore(points);
    this.go('reveal', `可以張開眼睛\n誤差 ${error.toFixed(1)}°　＋${Math.round(points)} 分`);
    beep('done');
    speak('可以張開眼睛', { useDefaultVoice: true });
  }

  private go(step: Phase, message: string): void {
    const wasDark = this.step === 'dark';
    this.step = step;
    this.stepMs = 0;
    this.holdMs = 0;
    this.stillSince = null;
    this.lastSample = -Infinity;
    this.stage.setDark(step === 'dark');
    if (wasDark !== (step === 'dark')) EventBus.emit('game:music-silence', step === 'dark');
    this.setMessage(message);
    this.draw();
  }

  private draw(): void {
    const show = this.step === 'show';
    const dark = this.step === 'dark';
    const reveal = this.step === 'reveal';
    this.chest.visible = show || reveal;
    this.compass.visible = dark;
    this.head.visible = !dark && (!reveal || this.answerPos !== null);
    this.marker.visible = show || this.step === 'return';
    this.beam.visible = reveal && this.answerPos !== null;
    if (dark) return;

    place(this.chest, this.targetPos);
    this.chest.rotation.set(0.17, 0.28 + Math.sin(this.elapsedMs / 850) * 0.24, 0);
    place(this.head, reveal && this.answerPos ? this.answerPos : this.cursor, 16.8);
    place(this.marker, show ? this.targetPos : CENTER, 16.9);
    this.marker.lookAt(this.stage.camera.position);
    setCharge(this.marker, show ? this.holdMs / SHOW_HOLD_MS : this.holdMs / RETURN_HOLD_MS);
    if (this.beam.visible) {
      this.beamOffset.subVectors(this.chest.position, this.head.position);
      const length = this.beamOffset.length();
      this.beam.position.copy(this.head.position).lerp(this.chest.position, 0.5);
      this.beam.scale.y = length;
      if (length > 0) this.beam.quaternion.setFromUnitVectors(this.beamAxis, this.beamOffset.normalize());
    }
  }

  protected onInterrupted(): void {
    if (this.step !== 'dark') return;
    beep('warn');
    speak('訓練暫停，可以張開眼睛', { useDefaultVoice: true });
    this.newTrial();
  }

  onSpace(): void {
    if (this.step !== 'dark') super.onSpace();
  }

  protected buildResult(): Pick<SessionResult, 'performance' | 'metrics'> {
    const n = this.errors.length;
    const mean = n ? this.errors.reduce((total, error) => total + error, 0) / n : 0;
    return {
      performance: n ? clamp(1 - mean / 10, 0, 1) : 0,
      metrics: {
        trials: n,
        meanErrorDeg: Math.round(mean * 10) / 10,
        bestErrorDeg: n ? Math.round(Math.min(...this.errors) * 10) / 10 : 0,
      },
    };
  }

  protected introHint(): string {
    return '請看正前方。先記住寶藏的位置，再憑感覺找回去';
  }
}
