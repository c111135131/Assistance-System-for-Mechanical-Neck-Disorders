import * as THREE from 'three';
import { angularErrorDeg } from '../headCursor';
import { makeSpline, pathPlan, plannedPathPoint, type PathKind, type PathPlan, type PathPoint } from '../paths';
import { glowBall, place } from '../three/Stage3D';
import type { PauseReason, SessionResult } from '../types';
import { RehabScene } from './RehabScene';

const KIND_LABEL: Record<PathKind, string> = { figure8: '8 字形', zigzag: '鋸齒', spline: '隨機曲線' };
const RADIAL_TOL = 0.08;
const TAIL_LENGTH = 22;
const TAIL_INTERVAL_MS = 45;
const GUIDE_POINTS = 15;
const GUIDE_INTERVAL_MS = 90;
const TRACKING_RING_SEGMENTS = 32;
const TRACKING_RING_ON_TARGET = 0x7ef4ba;
const TRACKING_RING_OFF_TARGET = 0xffbb76;

function makeTrail(color: number): THREE.Line {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TAIL_LENGTH * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const colors = new Float32Array(TAIL_LENGTH * 3);
  const tint = new THREE.Color(color);
  for (let i = 0; i < TAIL_LENGTH; i++) tint.clone().multiplyScalar((1 - i / TAIL_LENGTH) ** 1.6).toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setDrawRange(0, 0);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  line.frustumCulled = false;
  return line;
}

function addTrailPoint(trail: THREE.Line, point: THREE.Vector3): void {
  const geometry = trail.geometry;
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  (positions.array as Float32Array).copyWithin(3, 0, (TAIL_LENGTH - 1) * 3);
  positions.setXYZ(0, point.x, point.y, point.z);
  positions.needsUpdate = true;
  geometry.setDrawRange(0, Math.min(TAIL_LENGTH, geometry.drawRange.count + 1));
}

export class ButterflyScene extends RehabScene {
  protected readonly needsPose = true;
  private plan!: PathPlan;
  private spline!: (u: number) => PathPoint;
  private segment = -1;
  private activeMs = 0;
  private onTargetMs = 0;
  private errSum = 0;
  private underMs = 0;
  private overMs = 0;
  private tailAge = 0;
  private guideAge = GUIDE_INTERVAL_MS;
  private readonly guidePoint = new THREE.Object3D();
  private readonly guide = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xffdca2, transparent: true, opacity: 0.86, fog: false,
  }));
  private readonly butterfly = new THREE.Group();
  private readonly leftWing = new THREE.Group();
  private readonly rightWing = new THREE.Group();
  private readonly head = glowBall(0x87e5ff, 0.19);
  private readonly trackingRing = new THREE.Mesh(
    new THREE.RingGeometry(0.31, 0.40, TRACKING_RING_SEGMENTS, 1, 3 * Math.PI / 4),
    new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, fog: false, toneMapped: false }),
  );
  private readonly butterflyTrail = makeTrail(0xff8fce);
  private readonly headTrail = makeTrail(0x68d9ff);
  private readonly wingMaterial = new THREE.MeshStandardMaterial({
    color: this.skin.color, emissive: this.skin.accent, emissiveIntensity: 0.72, side: THREE.DoubleSide, roughness: 0.36,
  });

  private get onTargetDeg(): number {
    return 5 - 2 * this.d;
  }

  protected onCreate(): void {
    this.plan = pathPlan(this.d);
    this.spline = makeSpline(`${this.cfg.seed ?? 'path'}|${this.d}`, this.plan.amplitude);
    const wing = new THREE.Shape();
    wing.moveTo(0.02, 0.02);
    wing.bezierCurveTo(0.18, 0.42, 0.86, 0.68, 0.83, 0.25);
    wing.bezierCurveTo(0.82, 0.00, 0.55, -0.07, 0.36, -0.10);
    wing.bezierCurveTo(0.78, -0.38, 0.44, -0.60, 0.17, -0.38);
    wing.quadraticCurveTo(0.02, -0.26, 0.02, 0.02);
    const geometry = new THREE.ExtrudeGeometry(wing, { depth: 0.04, bevelEnabled: false, curveSegments: 8 });
    const left = new THREE.Mesh(geometry, this.wingMaterial);
    left.scale.x = -1;
    this.leftWing.add(left);
    this.rightWing.add(new THREE.Mesh(geometry, this.wingMaterial));
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({
      color: 0xbc7cd1, emissive: 0x713f96, emissiveIntensity: 0.7,
    }));
    body.scale.set(0.62, 3.1, 0.82);
    this.butterfly.add(body, this.leftWing, this.rightWing);
    this.guide.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GUIDE_POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.guide.name = 'butterfly-course-guide';
    this.guide.frustumCulled = false;
    this.guide.visible = false;
    this.trackingRing.name = 'butterfly-tracking-ring';
    this.trackingRing.renderOrder = 10;
    this.trackingRing.visible = false;
    this.head.add(this.trackingRing);
    this.stage.foreground.add(this.butterfly, this.head, this.guide);
    this.stage.effects.add(this.butterflyTrail, this.headTrail);
    place(this.butterfly, { x: 0, y: 0 });
    place(this.head, { x: 0, y: 0.15 }, 15.75);
  }

  protected onPlayStart(): void {}

  protected onInterrupted(_reason: PauseReason): void {
    this.trackingRing.visible = false;
  }

  protected onFrame(delta: number): void {
    const sec = this.elapsedMs / 1000;
    const segmentSec = this.cfg.durationSec / this.plan.kinds.length;
    const i = Math.min(this.plan.kinds.length - 1, Math.floor(sec / segmentSec));
    if (i !== this.segment) {
      this.segment = i;
      this.setMessage(`路徑：${KIND_LABEL[this.plan.kinds[i]]}`);
    }
    if (sec - i * segmentSec > 1.8) this.setMessage('');
    const target = plannedPathPoint(this.plan, sec, segmentSec, this.spline);
    const err = angularErrorDeg(this.cursor, target, this.rom);
    this.activeMs += delta;
    this.errSum += err * delta;
    const hit = err <= this.onTargetDeg;
    if (hit) {
      this.onTargetMs += delta;
      const score = Math.floor(this.onTargetMs / 1000 * 10 * (1 + this.d));
      if (score > this.score) this.addScore(score - this.score);
    }
    const rt = Math.hypot(target.x, target.y);
    if (rt > 0.1) {
      const rc = (this.cursor.x * target.x + this.cursor.y * target.y) / rt;
      if (rc < rt - RADIAL_TOL) this.underMs += delta;
      else if (rc > rt + RADIAL_TOL) this.overMs += delta;
    }

    this.placeAlongPath(this.butterfly, target, sec);
    this.butterfly.lookAt(this.stage.camera.position);
    this.butterfly.rotateZ(Math.sin(sec * 0.9) * 0.26);
    const flap = 0.63 + Math.sin(sec * 12) * 0.58;
    this.leftWing.rotation.y = flap;
    this.rightWing.rotation.y = -flap;
    this.wingMaterial.emissiveIntensity = hit ? 1.1 : 0.65;
    place(this.head, this.cursor, 15.75);
    this.trackingRing.visible = true;
    this.trackingRing.lookAt(this.stage.camera.position);
    this.trackingRing.material.color.setHex(hit ? TRACKING_RING_ON_TARGET : TRACKING_RING_OFF_TARGET);
    this.trackingRing.geometry.setDrawRange(0, (hit ? TRACKING_RING_SEGMENTS : TRACKING_RING_SEGMENTS * 0.75) * 6);
    this.guideAge += delta;
    const positions = this.guide.geometry.getAttribute('position');
    positions.setXYZ(0, this.butterfly.position.x, this.butterfly.position.y, this.butterfly.position.z);
    if (this.guideAge >= GUIDE_INTERVAL_MS) {
      this.guideAge %= GUIDE_INTERVAL_MS;
      for (let i = 1; i < GUIDE_POINTS; i++) {
        const ahead = sec + i / (GUIDE_POINTS - 1);
        this.placeAlongPath(this.guidePoint, plannedPathPoint(this.plan, ahead, segmentSec, this.spline), ahead);
        positions.setXYZ(i, this.guidePoint.position.x, this.guidePoint.position.y, this.guidePoint.position.z);
      }
      this.guide.visible = true;
    }
    positions.needsUpdate = true;

    if (!this.stage.effects.visible) return;
    this.tailAge += delta;
    if (this.tailAge >= TAIL_INTERVAL_MS) {
      this.tailAge %= TAIL_INTERVAL_MS;
      addTrailPoint(this.butterflyTrail, this.butterfly.position);
      addTrailPoint(this.headTrail, this.head.position);
    }
  }

  private placeAlongPath(object: THREE.Object3D, point: PathPoint, sec: number): void {
    place(object, point, 17 + Math.sin(sec * 0.85) * 1.25);
  }

  protected buildResult(): Pick<SessionResult, 'performance' | 'metrics'> {
    const a = this.activeMs || 1;
    const pct = (v: number) => Math.round((v / a) * 1000) / 10;
    return {
      performance: this.activeMs ? this.onTargetMs / this.activeMs : 0,
      metrics: {
        timeOnTargetPct: pct(this.onTargetMs),
        meanErrorDeg: Math.round(this.errSum / a * 10) / 10,
        undershootPct: pct(this.underMs),
        overshootPct: pct(this.overMs),
        onTargetToleranceDeg: Math.round(this.onTargetDeg * 10) / 10,
        amplitudePctOfRom: Math.round(this.plan.amplitude * 100),
      },
    };
  }

  protected introHint(): string {
    return '看向正前方，用光球慢慢跟著蝴蝶';
  }
}
