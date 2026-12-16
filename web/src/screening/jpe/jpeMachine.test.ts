import { describe, expect, it } from 'vitest';
import { HeadSim, type Angles } from '../testing/headSim';
import type { Effect } from '../effects';
import { JpeTest, pointingErrorDeg, type JpeConfig, type JpeSide, type JpeView } from './jpeMachine';
import { scoreJpe } from './jpeScoring';

interface TrialPlan {
  excursion?: number;
  /** 回來停住的位置：往測驗那一側為正（正 = 沒轉回來） */
  stopAt?: number;
  stopFlexion?: number;
  /** 回正中時一直晃，停不下來 */
  wobble?: boolean;
  extra?: Partial<Angles>;
}

const sideSign = (s: JpeSide) => (s === 'left' ? 1 : -1);

function run(
  test: JpeTest,
  plan: (i: number, v: JpeView) => TrialPlan = () => ({}),
  hook: (v: JpeView, sim: HeadSim) => void = () => {},
  maxMs = 900_000,
) {
  const sim = new HeadSim();
  const effects: Effect[] = [];
  const eyesClosedLog: { phase: string; eyesClosed: boolean }[] = [];
  while (sim.t < maxMs) {
    const v = test.view;
    eyesClosedLog.push({ phase: v.phase, eyesClosed: v.eyesClosed });
    if (v.phase === 'done' || v.phase === 'stopped') break;
    if (v.phase === 'instruct') {
      effects.push(...test.handle({ type: 'START' }));
      continue;
    }
    hook(v, sim);
    const p = plan(v.trials.length, v);
    const sg = sideSign(v.side!);
    let target: Partial<Angles> = {};
    if (v.phase === 'excursion' || v.phase === 'cue_turn') {
      target = { rotation: sg * (p.excursion ?? 50), ...p.extra };
    } else if (v.phase === 'cue_return') {
      target = { rotation: sg * (p.excursion ?? 50) };
    } else if (v.phase === 'relocate') {
      const wob = p.wobble ? 6 * Math.sin(sim.t / 150) : 0;
      target = { rotation: sg * (p.stopAt ?? 0) + wob, flexion: p.stopFlexion ?? 0 };
    } else if (v.phase === 'open_eyes') {
      target = { rotation: sg * (p.stopAt ?? 0), flexion: p.stopFlexion ?? 0 };
    }
    const a = sim.step(target, p.wobble && v.phase === 'relocate' ? 80 : 60);
    if (!a) continue;
    const fx = test.handle({ type: 'sample', a });
    for (const e of fx) if (e.type === 'tare') sim.tare();
    effects.push(...fx);
  }
  return { effects, view: test.view, eyesClosedLog };
}

const small = (cfg: Partial<JpeConfig> = {}) => new JpeTest({ trialsPerSide: 2, ...cfg });

describe('JPE 閉眼歸位流程', () => {
  it('正常流程：左右交替各 6 次，誤差與停住位置一致', () => {
    const { view, effects } = run(new JpeTest(), () => ({ stopAt: 3 }));
    expect(view.phase).toBe('done');
    expect(view.trials).toHaveLength(12);
    expect(view.trials.map((t) => t.side).slice(0, 4)).toEqual(['left', 'right', 'left', 'right']);
    for (const t of view.trials) {
      expect(t.valid).toBe(true);
      expect(t.h).toBeCloseTo(3, 0);
      expect(t.ae).toBeCloseTo(3, 0);
      expect(t.excursion).toBeGreaterThan(45);
    }
    expect(effects.filter((e) => e.type === 'tare')).toHaveLength(12);
    const r = scoreJpe(view.trials);
    expect(r.left.ce).toBeCloseTo(3, 0);
    expect(r.right.ce).toBeCloseTo(3, 0);
    expect(r.flagged).toBe(false);
    expect(view.progress).toBe(1);
  });

  it('轉過頭時水平誤差為負；誤差 6° 時標示', () => {
    const { view } = run(small(), () => ({ stopAt: -6 }));
    expect(view.trials.every((t) => t.h < -5)).toBe(true);
    const r = scoreJpe(view.trials);
    expect(r.flagged).toBe(true);
    expect(r.meanAE).toBeGreaterThan(5);
  });

  it('垂直誤差也算進絕對誤差', () => {
    const { view } = run(small(), () => ({ stopAt: 3, stopFlexion: -4 }));
    for (const t of view.trials) {
      expect(t.v).toBeCloseTo(4, 0);
      expect(t.ae).toBeCloseTo(pointingErrorDeg(3, -4), 0);
    }
  });

  it('閉眼期間 eyesClosed 為真，看中心與睜眼時為假', () => {
    const { eyesClosedLog } = run(small());
    for (const e of eyesClosedLog) {
      if (['close_eyes', 'cue_turn', 'excursion', 'cue_return', 'relocate'].includes(e.phase)) expect(e.eyesClosed).toBe(true);
      if (['look_target', 'open_eyes', 'instruct'].includes(e.phase)) expect(e.eyesClosed).toBe(false);
    }
    const phases = new Set(eyesClosedLog.map((e) => e.phase));
    for (const p of ['look_target', 'close_eyes', 'cue_turn', 'excursion', 'cue_return', 'relocate', 'open_eyes']) expect(phases.has(p)).toBe(true);
  });

  it('轉頭不到 30° → smallExcursion，並多做一次', () => {
    const { view, effects } = run(small(), (i) => (i === 0 ? { excursion: 20 } : { stopAt: 2 }));
    expect(view.trials[0].flags).toEqual(['smallExcursion']);
    expect(view.trials[0].side).toBe('left');
    expect(view.trials[1].side).toBe('left');
    expect(view.trials.filter((t) => t.valid)).toHaveLength(4);
    expect(effects.some((e) => e.type === 'speak' && e.text.includes('幅度'))).toBe(true);
  });

  it('回正中停不下來 → unstable', () => {
    const { view } = run(small(), (i) => (i === 1 ? { wobble: true } : { stopAt: 2 }));
    expect(view.trials[1].flags).toContain('unstable');
  });

  it('轉頭時低頭超過 20° → offPlane', () => {
    const { view } = run(small(), (i) => (i === 0 ? { extra: { flexion: 25 } } : { stopAt: 2 }));
    expect(view.trials[0].flags).toContain('offPlane');
  });

  it('回正中時斷訊 1.5 秒 → dataGap', () => {
    let dropped = false;
    const { view } = run(small(), () => ({ stopAt: 2 }), (v, sim) => {
      if (!dropped && v.phase === 'relocate' && v.trials.length === 0) {
        dropped = true;
        sim.dropUntil = sim.t + 1500;
      }
    });
    expect(view.trials[0].flags).toContain('dataGap');
  });

  it('無效重做用完後仍會結束', () => {
    const { view } = run(small(), () => ({ excursion: 15 }));
    expect(view.phase).toBe('done');
    expect(view.trials).toHaveLength(8); // 每側 2 次 + 2 次重做
    expect(scoreJpe(view.trials).meanAE).toBeNull();
  });

  it('STOP 停止；SKIP 直接結束', () => {
    const a = small();
    a.handle({ type: 'START' });
    a.handle({ type: 'STOP' });
    expect(a.view.phase).toBe('stopped');
    const b = small();
    b.handle({ type: 'START' });
    b.handle({ type: 'SKIP' });
    expect(b.view.phase).toBe('done');
  });

  it('pointingErrorDeg', () => {
    expect(pointingErrorDeg(0, 0)).toBe(0);
    expect(pointingErrorDeg(5, 0)).toBeCloseTo(5, 9);
    expect(pointingErrorDeg(0, -4)).toBeCloseTo(4, 9);
  });
});
