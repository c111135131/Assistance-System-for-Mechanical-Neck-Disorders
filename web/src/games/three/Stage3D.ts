import * as THREE from 'three';
import { seededRandom } from '../../training/random';
import type { GraphicsQuality } from './graphicsQuality';

const STAR_COUNT = 200;
const BURST_COUNT = 24;
const RING_SEGMENTS = 48;
const MAX_PIXELS = 1_300_000;
const TWO_PI = Math.PI * 2;

/** Same angular mapping for a target, its cursor and the feedback beam. */
export function place(object: THREE.Object3D, point: { x: number; y: number }, depth = 17): void {
  const yaw = point.x * 0.57;
  const pitch = -point.y * 0.30;
  const xy = Math.cos(pitch) * depth;
  object.position.set(Math.sin(yaw) * xy, Math.sin(pitch) * depth, -Math.cos(yaw) * xy);
}

export function glowBall(color: number, radius: number): THREE.Group {
  const ball = new THREE.Group();
  ball.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), new THREE.MeshStandardMaterial({
    color, emissive: color, emissiveIntensity: 0.65, roughness: 0.38,
  })));
  ball.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.5, 12, 8), new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.17, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  return ball;
}

export function chargeRing(radius: number, color = 0x76f0c0): THREE.Group {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.TorusGeometry(radius, 0.027, 5, RING_SEGMENTS), new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.35,
  })));
  const arc = new THREE.Mesh(new THREE.RingGeometry(radius - 0.055, radius + 0.055, RING_SEGMENTS), new THREE.MeshBasicMaterial({
    color, side: THREE.DoubleSide,
  }));
  arc.rotation.z = Math.PI / 2;
  arc.geometry.setDrawRange(0, 0);
  group.add(arc);
  return group;
}

export function setCharge(group: THREE.Group, progress: number): void {
  const arc = group.children[1] as THREE.Mesh<THREE.RingGeometry>;
  arc.geometry.setDrawRange(0, Math.round(THREE.MathUtils.clamp(progress, 0, 1) * RING_SEGMENTS) * 6);
}

/** A fixed pool with one draw call, shared by the celebration and charging effects. */
export class SparkBurst {
  readonly points: THREE.Points;
  private origin = new THREE.Vector3();
  private age = Infinity;
  private readonly directions: THREE.Vector3[];

  constructor(color: number) {
    const rnd = seededRandom('rehab-spark-burst');
    this.directions = Array.from({ length: BURST_COUNT }, () => {
      const z = rnd() * 2 - 1;
      const theta = rnd() * TWO_PI;
      const radius = Math.sqrt(1 - z * z);
      return new THREE.Vector3(radius * Math.cos(theta), radius * Math.sin(theta), z).multiplyScalar(0.4 + rnd());
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BURST_COUNT * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      color, size: 0.14, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.points.visible = false;
    this.points.frustumCulled = false;
  }

  trigger(position: THREE.Vector3): void {
    this.origin.copy(position);
    this.age = 0;
  }

  update(deltaMs: number): void {
    this.age += deltaMs;
    this.points.visible = this.age < 650;
    if (!this.points.visible) return;
    const positions = this.points.geometry.getAttribute('position');
    const distance = 2.1 * (1 - Math.exp(-this.age / 280));
    this.directions.forEach((d, i) => positions.setXYZ(i, this.origin.x + d.x * distance, this.origin.y + d.y * distance, this.origin.z + d.z * distance));
    positions.needsUpdate = true;
    (this.points.material as THREE.PointsMaterial).opacity = 1 - this.age / 650;
  }
}

export class Stage3D {
  readonly scene = new THREE.Scene();
  readonly foreground = new THREE.Group();
  readonly effects = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 78);
  readonly renderer: THREE.WebGLRenderer;
  private readonly sky = new THREE.Group();
  private readonly reference = new THREE.Group();
  private readonly light: THREE.HemisphereLight;
  private readonly resizeObserver: ResizeObserver;
  private readonly size = new THREE.Vector2();
  private readonly maxScale: number;
  quality: GraphicsQuality = 'standard';
  private width = 0;
  private height = 0;
  private readonly backdrop: THREE.Color;
  private readonly night = new THREE.Color(0x080f20);
  private darkened = false;

  constructor(host: HTMLElement, color: number, usesCamera: boolean) {
    this.backdrop = new THREE.Color(color);
    this.renderer = new THREE.WebGLRenderer({ alpha: false, antialias: false, powerPreference: 'low-power' });
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.maxScale = usesCamera ? 1 : 1.35;
    this.scene.background = this.backdrop.clone();
    this.scene.fog = new THREE.FogExp2(color, 0.027);
    this.light = new THREE.HemisphereLight(0xc7ebff, 0x211833, 2.1);
    const key = new THREE.DirectionalLight(0xaff5ed, 1.6);
    key.position.set(-5, 8, 5);
    this.scene.add(this.light, key, this.foreground, this.effects, this.sky, this.reference);
    this.buildSky();
    this.buildReference();
    host.appendChild(this.renderer.domElement);
    this.resizeObserver = new ResizeObserver(() => this.resize(host.clientWidth, host.clientHeight));
    this.resizeObserver.observe(host);
    this.resize(host.clientWidth, host.clientHeight);
  }

  setDark(active: boolean): void {
    if (active === this.darkened) return;
    this.darkened = active;
    const color = active ? this.night : this.backdrop;
    (this.scene.background as THREE.Color).copy(color);
    (this.scene.fog as THREE.FogExp2).color.copy(color);
    this.sky.visible = !active && this.quality !== 'low';
    this.reference.visible = !active;
    this.light.intensity = active ? 0.45 : 2.1;
  }

  setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    this.sky.visible = !this.darkened && quality !== 'low';
    this.reference.children[1].visible = quality === 'standard';
    this.effects.visible = quality === 'standard';
    this.resize(this.width, this.height);
  }

  private resize(width: number, height: number): void {
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    // Keep the whole spherical play area visible, including on narrower layouts.
    this.camera.aspect = width / height;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(Math.tan(THREE.MathUtils.degToRad(26)), 0.72 / this.camera.aspect)));
    this.camera.updateProjectionMatrix();
    const scale = this.quality === 'standard' ? this.maxScale : this.quality === 'reduced' ? 0.8 : 0.6;
    const ratio = Math.min(window.devicePixelRatio || 1, scale, Math.sqrt(MAX_PIXELS / (width * height)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(this.size);
  }

  render(): boolean {
    if (!this.size.x || document.hidden) return false;
    this.renderer.render(this.scene, this.camera);
    return true;
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.scene.traverse((object) => {
      const renderable = object as THREE.Mesh;
      if (renderable.geometry) geometries.add(renderable.geometry);
      if (renderable.material) {
        for (const material of Array.isArray(renderable.material) ? renderable.material : [renderable.material]) materials.add(material);
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private buildSky(): void {
    const rnd = seededRandom('rehab-3d-stars');
    const positions = new Float32Array(STAR_COUNT * 3);
    const colors = new Float32Array(STAR_COUNT * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < STAR_COUNT; i++) {
      const yaw = (rnd() - 0.5) * 2.1;
      const pitch = (rnd() - 0.5) * 1.3;
      const depth = 42 + rnd() * 15;
      positions.set([Math.sin(yaw) * Math.cos(pitch) * depth, Math.sin(pitch) * depth, -Math.cos(yaw) * Math.cos(pitch) * depth], i * 3);
      tint.setHSL(0.52 + rnd() * 0.14, 0.46, 0.35 + rnd() * 0.3).toArray(colors, i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.sky.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 0.13, vertexColors: true, fog: false, transparent: true, opacity: 0.9,
    })));
  }

  private buildReference(): void {
    const lines: THREE.Vector3[] = [];
    for (let offset = -5; offset <= 5; offset++) {
      for (let segment = 0; segment < 24; segment++) {
        const point = (i: number, longitude: boolean) => {
          const sweep = -1.25 + i * 2.5 / 24;
          const y = longitude ? sweep * 0.38 : offset * 0.105;
          const x = longitude ? offset * 0.15 : sweep;
          return new THREE.Vector3(Math.sin(x) * Math.cos(y) * 25, Math.sin(y) * 25, -Math.cos(x) * Math.cos(y) * 25);
        };
        lines.push(point(segment, true), point(segment + 1, true), point(segment, false), point(segment + 1, false));
      }
    }
    const net = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({
      color: 0x527f98, transparent: true, opacity: 0.32,
    }));
    const floor = new THREE.GridHelper(76, 22, 0x699eae, 0x36556b);
    floor.position.set(0, -12, -30);
    floor.material.transparent = true;
    floor.material.opacity = 0.4;
    this.reference.add(net, floor);
  }
}
