// 接星星（活動度訓練）：星星出現在自身 ROM 的 70%（d = 0）到 100%（d = 1）處，
// 游標停留 0.3 + 0.7d 秒算接到；每 5 顆有一個「光環門」練側彎。每顆之間回到中央。
import * as THREE from 'three';
import { shuffle } from '../../training/random';
import { cursorDistance } from '../headCursor';
import { chargeRing, glowBall, place, setCharge, SparkBurst } from '../three/Stage3D';
import { RehabScene } from './RehabScene';
import type { SessionResult } from '../types';

type Dir = 'left' | 'right' | 'up' | 'down';
type Target =
  | { kind: 'star'; dir: Dir; pos: { x: number; y: number } }
  | { kind: 'gate'; side: 'left' | 'right' }
  | { kind: 'center' };

const CAPTURE_RADIUS = 0.14;
const CENTER_RADIUS = 0.18;
const CENTER_HOLD_MS = 400;
const TARGET_TIMEOUT_MS = 8000;

export class RomCatchScene extends RehabScene {
  protected readonly needsPose = true;
  private readonly head = glowBall(0x87e5ff, 0.21);
  private readonly star = new THREE.Group();
  private readonly gate = new THREE.Group();
  private readonly charge = chargeRing(0.74);
  private readonly burst = new SparkBurst(0xffda85);
  private target: Target = { kind: 'center' };
  private queue: Dir[] = [];
  private count = 0;
  private dwellMs = 0;
  private ageMs = 0;
  private hits = 0;
  private attempts = 0;
  private tiltHits = 0;
  private tiltAttempts = 0;
  private max = { rotationLeft: 0, rotationRight: 0, flexion: 0, extension: 0, lateralLeft: 0, lateralRight: 0 };

  private get radius(): number {
    return 0.7 + 0.3 * this.d;
  }

  private get dwellNeeded(): number {
    return (0.3 + 0.7 * this.d) * 1000;
  }

  protected onCreate(): void {
    const outline = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const angle = Math.PI / 2 + i * Math.PI / 5;
      const radius = i % 2 === 0 ? 0.55 : 0.26;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) outline.moveTo(x, y);
      else outline.lineTo(x, y);
    }
    outline.closePath();
    this.star.add(new THREE.Mesh(new THREE.ExtrudeGeometry(outline, {
      depth: 0.16, bevelSize: 0.055, bevelThickness: 0.045, bevelSegments: 1,
    }), new THREE.MeshStandardMaterial({
      color: this.skin.color, emissive: this.skin.accent, emissiveIntensity: 0.65, roughness: 0.4,
    })));
    const gateRim = new THREE.Mesh(new THREE.TorusGeometry(0.91, 0.075, 7, 36),
      new THREE.MeshStandardMaterial({ color: 0x71edc4, emissive: 0x39dcba, emissiveIntensity: 0.6 }));
    this.gate.add(gateRim);
    const tickMaterial = new THREE.MeshBasicMaterial({ color: 0xd7fbeb });
    const tickGeometry = new THREE.BoxGeometry(0.24, 0.10, 0.12);
    for (let i = 0; i < 3; i++) {
      const angle = i * Math.PI * 2 / 3;
      const tick = new THREE.Mesh(tickGeometry, tickMaterial);
      tick.position.set(Math.cos(angle) * 0.91, Math.sin(angle) * 0.91, 0);
      tick.rotation.z = angle;
      this.gate.add(tick);
    }
    this.stage.foreground.add(this.head, this.star, this.gate, this.charge);
    this.stage.effects.add(this.burst.points);
    this.gate.visible = false;
    place(this.head, { x: 0, y: 0 });
    place(this.star, { x: 0, y: 0 });
    setCharge(this.charge, 0);
    this.target = { kind: 'center' };
    this.queue = [];
    this.count = 0;
    this.hits = this.attempts = this.tiltHits = this.tiltAttempts = 0;
    this.max = { rotationLeft: 0, rotationRight: 0, flexion: 0, extension: 0, lateralLeft: 0, lateralRight: 0 };
  }

  protected onPlayStart(): void {
    this.toCenter();
  }

  protected onFrame(delta: number): void {
    this.trackMax();
    this.ageMs += delta;
    const t = this.target;
    let progress = 0;
    if (t.kind === 'center') {
      this.dwellMs = cursorDistance(this.cursor, { x: 0, y: 0 }) < CENTER_RADIUS ? this.dwellMs + delta : 0;
      progress = this.dwellMs / CENTER_HOLD_MS;
      if (this.dwellMs >= CENTER_HOLD_MS) this.nextTarget();
    } else if (t.kind === 'star') {
      this.dwellMs = cursorDistance(this.cursor, t.pos) < CAPTURE_RADIUS ? this.dwellMs + delta : 0;
      progress = this.dwellMs / this.dwellNeeded;
      if (this.dwellMs >= this.dwellNeeded) this.resolve(true);
      else if (this.ageMs >= TARGET_TIMEOUT_MS) this.resolve(false);
    } else {
      const tilt = t.side === 'right' ? this.cursor.tilt : -this.cursor.tilt;
      this.dwellMs = tilt >= this.radius ? this.dwellMs + delta : 0;
      progress = this.dwellMs / this.dwellNeeded;
      if (this.dwellMs >= this.dwellNeeded) this.resolve(true);
      else if (this.ageMs >= TARGET_TIMEOUT_MS) this.resolve(false);
    }
    this.draw(t === this.target ? progress : 0);
    this.burst.update(delta);
  }

  private toCenter(): void {
    this.target = { kind: 'center' };
    this.dwellMs = 0;
    this.ageMs = 0;
    this.setMessage('回到中央');
  }

  private nextTarget(): void {
    this.count++;
    this.dwellMs = 0;
    this.ageMs = 0;
    if (this.count % 5 === 0) {
      const side = this.count % 10 === 0 ? 'left' : 'right';
      this.target = { kind: 'gate', side };
      this.setMessage(side === 'right' ? '耳朵往右肩靠，讓光球穿過右側光環並停住' : '耳朵往左肩靠，讓光球穿過左側光環並停住');
      return;
    }
    if (this.queue.length === 0) this.queue = shuffle<Dir>(['left', 'right', 'up', 'down'], this.rnd);
    const dir = this.queue.shift()!;
    const r = this.radius;
    const pos = { left: { x: -r, y: 0 }, right: { x: r, y: 0 }, up: { x: 0, y: -r }, down: { x: 0, y: r } }[dir];
    this.target = { kind: 'star', dir, pos };
    this.setMessage('');
  }

  private resolve(hit: boolean): void {
    if (this.target.kind === 'gate') {
      this.tiltAttempts++;
      if (hit) this.tiltHits++;
    }
    this.attempts++;
    if (hit) {
      this.hits++;
      this.burst.trigger(this.target.kind === 'gate' ? this.gate.position : this.star.position);
      this.addScore(100 * (1 + this.d));
    }
    this.toCenter();
    if (!hit) this.setMessage('回到中央，再準備下一個目標');
  }

  private trackMax(): void {
    const a = this.angles;
    if (!a) return;
    const m = this.max;
    m.rotationLeft = Math.max(m.rotationLeft, a.rotation);
    m.rotationRight = Math.max(m.rotationRight, -a.rotation);
    m.flexion = Math.max(m.flexion, a.flexion);
    m.extension = Math.max(m.extension, -a.flexion);
    m.lateralRight = Math.max(m.lateralRight, a.lateral);
    m.lateralLeft = Math.max(m.lateralLeft, -a.lateral);
  }

  private draw(progress: number): void {
    const t = this.target;
    const isGate = t.kind === 'gate';
    this.gate.visible = isGate;
    this.star.visible = !isGate;
    if (t.kind === 'gate') {
      const sign = t.side === 'right' ? 1 : -1;
      const x = sign * this.radius * 0.78;
      place(this.gate, { x, y: 0.18 }, 17);
      this.gate.rotation.set(0.38 * sign, -0.22 * sign, this.elapsedMs / 1300);
      const tilt = Math.max(-this.radius, Math.min(this.radius, this.cursor.tilt));
      place(this.head, { x: tilt * 0.78, y: 0.18 }, 18.9 - 2.4 * Math.min(1, Math.abs(tilt) / this.radius));
      this.charge.position.copy(this.gate.position).multiplyScalar(0.98);
    } else {
      const position = t.kind === 'star' ? t.pos : { x: 0, y: 0 };
      place(this.star, position);
      this.star.scale.setScalar(t.kind === 'center' ? 0.53 : 1 + 0.07 * Math.sin(this.ageMs / 170));
      this.star.rotation.set(0.32, this.elapsedMs / 650, this.elapsedMs / 1900);
      place(this.head, this.cursor, 16.25);
      place(this.charge, position, 16.8);
    }
    this.charge.lookAt(this.stage.camera.position);
    setCharge(this.charge, progress);
  }
  protected buildResult(): Pick<SessionResult, 'performance' | 'metrics'> {
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      performance: this.attempts ? this.hits / this.attempts : 0,
      metrics: {
        hits: this.hits,
        targets: this.attempts,
        lanternHits: this.tiltHits,
        lanterns: this.tiltAttempts,
        targetPctOfRom: Math.round(this.radius * 100),
        maxRotationLeftDeg: r1(this.max.rotationLeft),
        maxRotationRightDeg: r1(this.max.rotationRight),
        maxFlexionDeg: r1(this.max.flexion),
        maxExtensionDeg: r1(this.max.extension),
        maxLateralLeftDeg: r1(this.max.lateralLeft),
        maxLateralRightDeg: r1(this.max.lateralRight),
      },
    };
  }

  protected introHint(): string {
    return '請坐好、看向畫面中央\n用頭部移動光點去碰星星';
  }
}


