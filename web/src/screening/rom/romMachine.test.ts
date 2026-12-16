import { describe, expect, it } from 'vitest';
import { HeadSim, type Angles } from '../testing/headSim';
import type { Effect } from '../effects';
import type { RomDirection } from '../normative';
import { RomTest, gapFraction, primaryAngle, type RomConfig, type RomView } from './romMachine';
import { scoreRom } from './romScoring';

/** 方向 → 真實頭部角度 */
function toAngles(dir: RomDirection, deg: number, extra: Partial<Angles> = {}): Partial<Angles> {
  const base: Partial<Angles> = (() => {
    switch (dir) {
      case 'flexion':
        return { flexion: deg };
      case 'extension':
        return { flexion: -deg };
      case 'lateralLeft':
        return { lateral: -deg };
      case 'lateralRight':
        return { lateral: deg };
      case 'rotationLeft':
        return { rotation: deg };
      case 'rotationRight':
        return { rotation: -deg };
    }
  })();
  return { ...base, ...extra };
}

interface TrialPlan {
  target?: number;
  rate?: number;
  extra?: Partial<Angles>;
  returnTo?: number;
  /** 動作中斷訊（ms） */
  gapMs?: number;
  /** 完全不動 */
  noMove?: boolean;
}

/** 模擬使用者：依測驗目前的階段決定頭往哪裡動 */
function run(
  test: RomTest,
  plan: (trialIndex: number, view: RomView) => TrialPlan = () => ({}),
  maxMs = 600_000,
  sim = new HeadSim(),
) {
  const effects: Effect[] = [];
  let gapArmed = -1;
  while (sim.t < maxMs) {
    const v = test.view;
    if (v.phase === 'done' || v.phase === 'stopped') break;
    if (v.phase === 'instruct') {
      effects.push(...test.handle({ type: 'START' }));
      continue;
    }
    const dir = v.direction!;
    const p = plan(v.trials.length, v);
    let target: Partial<Angles> = {};
    let rate = 40;
    if (v.phase === 'moving' && !p.noMove) {
      target = toAngles(dir, p.target ?? 45, p.extra);
      rate = p.rate ?? 40;
      if (p.gapMs && gapArmed !== v.trials.length && Math.abs(primaryAngle(dir, sim.truth)) > 20) {
        gapArmed = v.trials.length;
        sim.dropUntil = sim.t + p.gapMs;
      }
    } else if (v.phase === 'return') {
      target = toAngles(dir, p.returnTo ?? 0);
    }
    const a = sim.step(target, rate);
    if (!a) continue;
    const fx = test.handle({ type: 'sample', a });
    for (const e of fx) if (e.type === 'tare') sim.tare();
    effects.push(...fx);
  }
  return { effects, view: test.view, sim };
}

const one = (dir: RomDirection, cfg: Partial<RomConfig> = {}) => new RomTest({ directions: [dir], ...cfg });

describe('ROM 測驗流程', () => {
  it('正常流程：練習 1 次＋正式 3 次，峰值在 ±0.5° 內', () => {
    const { effects, view } = run(one('flexion'), () => ({ target: 48 }));
    expect(view.phase).toBe('done');
    expect(view.trials).toHaveLength(4);
    expect(view.trials[0].practice).toBe(true);
    for (const t of view.trials) {
      expect(t.valid).toBe(true);
      expect(Math.abs(t.value - 48)).toBeLessThanOrEqual(0.5);
    }
    expect(effects.filter((e) => e.type === 'tare')).toHaveLength(4);
    expect(effects.filter((e) => e.type === 'vibrate')).toHaveLength(4);
    expect(effects.at(-2)).toEqual({ type: 'beep', kind: 'done' });
    expect(view.progress).toBe(1);
  });

  it('第一次倒數嗶 3 聲，之後每次倒數較短', () => {
    const test = one('rotationLeft');
    const sim = new HeadSim();
    const ticksBeforeGo: number[] = [];
    let ticks = 0;
    while (test.view.phase !== 'done' && sim.t < 200_000) {
      if (test.view.phase === 'instruct') {
        test.handle({ type: 'START' });
        continue;
      }
      const a = sim.step(test.view.phase === 'moving' ? toAngles('rotationLeft', 70) : {});
      if (!a) continue;
      for (const e of test.handle({ type: 'sample', a })) {
        if (e.type === 'tare') sim.tare();
        if (e.type === 'beep' && e.kind === 'tick') ticks++;
        if (e.type === 'beep' && e.kind === 'go') {
          ticksBeforeGo.push(ticks);
          ticks = 0;
        }
      }
    }
    expect(ticksBeforeGo).toEqual([3, 2, 2, 2]);
  });

  it('六個方向都跑完，計分得到常模百分比', () => {
    const targets: Record<RomDirection, number> = {
      flexion: 50,
      extension: 54,
      lateralLeft: 40,
      lateralRight: 30,
      rotationLeft: 72,
      rotationRight: 70,
    };
    const { view } = run(new RomTest(), (_i, v) => ({ target: targets[v.direction!] }));
    expect(view.phase).toBe('done');
    const r = scoreRom(view.trials, view.skipped);
    expect(r.directions.flexion.mean).toBeCloseTo(50, 0);
    expect(r.directions.flexion.pctNorm).toBeCloseTo(100, -1);
    expect(r.directions.extension.pctNorm).toBeCloseTo(90, -1);
    expect(r.asymmetry.lateral?.flagged).toBe(true); // 40 vs 30 → 25%、10°
    expect(r.asymmetry.rotation?.flagged).toBe(false);
  });

  it('慢慢移動（8°/s）不會在途中被當成停住', () => {
    const { view } = run(one('flexion'), () => ({ target: 45, rate: 8 }));
    for (const t of view.trials) expect(Math.abs(t.value - 45)).toBeLessThanOrEqual(0.5);
  });

  it('偏離平面：低頭時同時轉頭 20° → offPlane 並自動重做', () => {
    const { view, effects } = run(one('flexion'), (i) => (i === 1 ? { target: 45, extra: { rotation: 20 } } : { target: 45 }));
    expect(view.trials[1].flags).toContain('offPlane');
    expect(view.trials[1].valid).toBe(false);
    expect(view.trials.filter((t) => !t.practice && t.valid)).toHaveLength(3);
    expect(effects.some((e) => e.type === 'speak' && e.text.includes('重做'))).toBe(true);
  });

  it('側彎時同側旋轉不算偏離平面', () => {
    const { view } = run(one('lateralRight'), () => ({ target: 40, extra: { rotation: 18 } }));
    expect(view.trials.every((t) => !t.flags.includes('offPlane'))).toBe(true);
  });

  it('動作太快（400°/s）→ tooFast', () => {
    const { view } = run(one('rotationRight'), (i) => (i === 1 ? { target: 70, rate: 400 } : { target: 70 }));
    expect(view.trials[1].flags).toContain('tooFast');
  });

  it('沒有回到正中（停在 8°）→ noReturn', () => {
    const { view } = run(one('extension'), (i) => (i === 1 ? { target: 55, returnTo: 8 } : { target: 55 }));
    expect(view.trials[1].flags).toContain('noReturn');
  });

  it('回正中逾時 → noReturn', () => {
    const { view } = run(one('extension'), (i) => (i === 1 ? { target: 55, returnTo: 30 } : { target: 55 }));
    expect(view.trials[1].flags).toContain('noReturn');
  });

  it('數值遠超過常模（屈曲 80°）→ implausible', () => {
    const { view } = run(one('flexion'), (i) => (i === 1 ? { target: 80 } : { target: 45 }));
    expect(view.trials[1].flags).toContain('implausible');
  });

  it('動作中斷訊 700 ms → dataGap', () => {
    const { view } = run(one('flexion'), (i) => (i === 1 ? { target: 45, gapMs: 700 } : { target: 45 }));
    expect(view.trials[1].flags).toContain('dataGap');
  });

  it('無效次數用完：練習＋2 次重做＋3 次正式都記錄，方向仍會結束', () => {
    const { view } = run(one('flexion'), () => ({ target: 45, extra: { lateral: 25 } }));
    expect(view.phase).toBe('done');
    expect(view.trials).toHaveLength(6);
    expect(view.trials.filter((t) => !t.practice && t.valid)).toHaveLength(0);
  });

  it('完全不動：提示 2 次後略過該方向', () => {
    const { view, effects } = run(one('rotationLeft'), () => ({ noMove: true }));
    expect(view.phase).toBe('done');
    expect(view.skipped).toEqual(['rotationLeft']);
    expect(view.trials).toHaveLength(0);
    expect(effects.filter((e) => e.type === 'speak' && e.text.startsWith('請')).length).toBeGreaterThanOrEqual(2);
  });

  it('鏡頭回報軀幹代償 → trunk', () => {
    const test = one('rotationLeft');
    const sim = new HeadSim();
    let reported = false;
    while (test.view.phase !== 'done' && sim.t < 200_000) {
      const v = test.view;
      if (v.phase === 'instruct') {
        test.handle({ type: 'START' });
        continue;
      }
      if (v.phase === 'moving' && v.trials.length === 1 && !reported && sim.truth.rotation > 30) {
        test.reportTrunkCompensation();
        reported = true;
      }
      const a = sim.step(v.phase === 'moving' ? toAngles('rotationLeft', 70) : {});
      if (!a) continue;
      for (const e of test.handle({ type: 'sample', a })) if (e.type === 'tare') sim.tare();
    }
    expect(test.view.trials[1].flags).toEqual(['trunk']);
  });

  it('STOP 後不再處理任何輸入', () => {
    const test = one('flexion');
    test.handle({ type: 'START' });
    test.handle({ type: 'STOP' });
    expect(test.view.phase).toBe('stopped');
    expect(test.handle({ type: 'START' })).toEqual([]);
  });

  it('SKIP 跳到下一個方向；REDO 清掉本方向紀錄', () => {
    const test = new RomTest({ directions: ['flexion', 'extension'] });
    test.handle({ type: 'START' });
    test.handle({ type: 'SKIP' });
    expect(test.view.direction).toBe('extension');
    expect(test.view.skipped).toEqual(['flexion']);
    test.handle({ type: 'START' });
    test.handle({ type: 'REDO' });
    expect(test.view.phase).toBe('neutral');
  });

  it('gapFraction 只計算超過中位數 3 倍的間隔', () => {
    const regular = Array.from({ length: 50 }, (_, i) => i * 20);
    expect(gapFraction(regular)).toBe(0);
    const withGap = [...regular.slice(0, 25), ...regular.slice(25).map((t) => t + 500)];
    expect(gapFraction(withGap)).toBeGreaterThan(0.3);
  });
});
