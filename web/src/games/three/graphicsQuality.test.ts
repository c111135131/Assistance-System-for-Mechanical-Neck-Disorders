import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ButterflyScene } from '../scenes/ButterflyScene';
import { DEFAULT_ROM_PROFILE } from '../headCursor';
import { figure8, pathPlan, type PathPoint } from '../paths';
import type { Stage3D } from './Stage3D';
import { SKINS } from '../skins';
import { GraphicsBudget } from './graphicsQuality';

describe('自動 3D 畫質', () => {
  it('手動低畫質立即生效，並在取樣重設後保持低畫質', () => {
    const budget = new GraphicsBudget('low');
    expect(budget.quality).toBe('low');
    budget.resetWindow();
    expect(budget.sample(16.7)).toBe('low');
  });

  it('持續掉幀才逐級降畫質，重設取樣視窗會保留已選畫質', () => {
    const budget = new GraphicsBudget();
    const samples = (count: number, ms: number) => {
      for (let i = 0; i < count; i++) budget.sample(ms);
    };
    samples(31, 34);
    expect(budget.quality).toBe('standard');
    budget.resetWindow();
    samples(60, 34);
    expect(budget.quality).toBe('reduced');
    samples(60, 34);
    expect(budget.quality).toBe('low');
    budget.resetWindow();
    samples(200, 16.7);
    expect(budget.quality).toBe('low');
  });

  it.each([true, false])('裝飾效果開啟=%s 時仍更新蝴蝶引導線與光球外圈', (effectsVisible) => {
    class TestScene extends ButterflyScene {
      frame(ms: number, point: PathPoint = { x: 0, y: 0 }) {
        this.cursor = { ...point, tilt: 0 };
        this.elapsedMs += ms;
        this.onFrame(ms);
      }
    }
    const stage = { camera: new THREE.PerspectiveCamera(), foreground: new THREE.Group(), effects: new THREE.Group() };
    stage.effects.visible = effectsVisible;
    const game = new TestScene({
      game: 'butterfly', difficulty: 0.3, romProfile: DEFAULT_ROM_PROFILE, durationSec: 150, source: 'mock', skin: 3,
    }, stage as Stage3D);
    game.start();
    const line = stage.foreground.getObjectByName('butterfly-course-guide') as THREE.Line;
    const ring = stage.foreground.getObjectByName('butterfly-tracking-ring') as THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    expect(ring.visible).toBe(false);
    game.frame(100);
    expect(line.visible).toBe(true);
    expect(ring.visible).toBe(true);
    const fullRing = ring.geometry.index!.count;
    const onTargetColor = ring.material.color.getHex();
    expect(ring.geometry.drawRange.count).toBe(fullRing);
    const points = line.geometry.getAttribute('position');
    expect(points.count).toBe(15);
    const before = points.getX(14);
    game.frame(150, { x: -1, y: 0 });
    expect(points.getX(14)).not.toBe(before);
    expect(ring.visible).toBe(true);
    expect(ring.geometry.drawRange.count).toBe(fullRing * 0.75);
    expect(ring.material.color.getHex()).not.toBe(onTargetColor);
    const plan = pathPlan(0.3);
    game.frame(50, figure8(plan.amplitude, 0.3 / plan.periodSec));
    expect(ring.geometry.drawRange.count).toBe(fullRing);
    expect(ring.material.color.getHex()).toBe(onTargetColor);
    game.update(0, 'signal');
    expect(ring.visible).toBe(false);
    const wingMaterials: number[] = [];
    stage.foreground.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        wingMaterials.push(object.material.color.getHex());
      }
    });
    expect(wingMaterials).toContain(SKINS.butterfly[3].color);
  });
});
