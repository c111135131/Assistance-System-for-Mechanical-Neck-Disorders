import { describe, expect, it } from 'vitest';
import { dailyMissions, missionProgress } from './missions';
import { hashString, seededRandom, shuffle, weightedPick } from './random';
import type { SessionResult } from '../games/types';

describe('可重現亂數', () => {
  it('同一個種子產生同一串數字，不同種子不同', () => {
    const a = seededRandom('abc');
    const b = seededRandom('abc');
    const c = seededRandom('abd');
    const sa = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(sa);
    expect([c(), c(), c()]).not.toEqual(sa);
    for (const v of sa) expect(v).toBeGreaterThanOrEqual(0);
    for (const v of sa) expect(v).toBeLessThan(1);
    expect(hashString('x')).toBe(hashString('x'));
  });

  it('權重抽樣大致符合比例', () => {
    const rnd = seededRandom(42);
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 4000; i++) counts[weightedPick(['a', 'b'] as const, [3, 1], rnd)]++;
    expect(counts.a / 4000).toBeGreaterThan(0.7);
    expect(counts.a / 4000).toBeLessThan(0.8);
  });

  it('洗牌不改原陣列且元素相同', () => {
    const src = [1, 2, 3, 4, 5];
    const out = shuffle(src, seededRandom('s'));
    expect(src).toEqual([1, 2, 3, 4, 5]);
    expect([...out].sort()).toEqual(src);
  });
});

describe('每日任務', () => {
  const w = { rom: 1, relocation: 0.2, butterfly: 0.2, chinTuck: 0.2 };

  it('同一人同一天在任何裝置都一樣', () => {
    expect(dailyMissions('u1', '2026-10-16', w)).toEqual(dailyMissions('u1', '2026-10-16', w));
  });

  it('三個任務：兩個不同遊戲加一個時間任務', () => {
    const m = dailyMissions('u1', '2026-10-16', w);
    expect(m).toHaveLength(3);
    expect(m[0].game).not.toBe(m[1].game);
    expect(m[2].kind).toBe('minutes');
  });

  it('弱項權重高的遊戲較常被選為第一個任務', () => {
    let rom = 0;
    for (let d = 1; d <= 200; d++) if (dailyMissions('u1', `day-${d}`, w)[0].game === 'romCatch') rom++;
    expect(rom / 200).toBeGreaterThan(0.45);
  });

  it('可排除無法玩的遊戲', () => {
    for (let d = 1; d <= 30; d++) {
      const m = dailyMissions('u2', `day-${d}`, w, ['romCatch', 'relocation', 'butterfly']);
      expect(m.some((x) => x.game === 'chinTuck')).toBe(false);
    }
  });

  it('任務進度', () => {
    const s = (game: SessionResult['game'], performance: number, durationSec: number, stoppedEarly = false): SessionResult => ({
      game,
      performance,
      durationSec,
      score: 0,
      metrics: {},
      stoppedEarly,
    });
    const today = [s('romCatch', 0.6, 180), s('butterfly', 0.75, 150), s('romCatch', 0.9, 60, true)];
    expect(missionProgress({ id: 'a', kind: 'play', game: 'romCatch', title: '', target: 1 }, today)).toMatchObject({ done: true, current: 1 });
    expect(missionProgress({ id: 'b', kind: 'performance', game: 'butterfly', title: '', target: 0.7 }, today).done).toBe(true);
    expect(missionProgress({ id: 'c', kind: 'minutes', title: '', target: 10 }, today)).toMatchObject({ done: false, current: 6.5 });
  });
});
