import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROGRESS,
  applySession,
  currentStreak,
  dayDiff,
  evaluateBadges,
  levelFromXp,
  sessionXp,
  taipeiDate,
  updateStreak,
  xpForLevel,
} from './gamification';
import type { SessionResult } from '../games/types';

const session = (over: Partial<SessionResult> = {}): SessionResult => ({
  game: 'romCatch',
  durationSec: 180,
  performance: 0.8,
  score: 1000,
  metrics: {},
  stoppedEarly: false,
  ...over,
});

describe('XP 與等級', () => {
  it('XP = 基礎 × 表現 × (1 + 難度)', () => {
    expect(sessionXp('romCatch', 0.8, 0.5)).toBe(120);
    expect(sessionXp('chinTuck', 1, 0)).toBe(80);
    expect(sessionXp('relocation', 1.5, 2)).toBe(200);
  });

  it('等級 = floor(√(XP/50)) + 1，與 xpForLevel 互為反函數', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(49)).toBe(1);
    expect(levelFromXp(50)).toBe(2);
    expect(levelFromXp(199)).toBe(2);
    expect(levelFromXp(200)).toBe(3);
    for (let lv = 1; lv < 20; lv++) {
      expect(levelFromXp(xpForLevel(lv))).toBe(lv);
      expect(levelFromXp(xpForLevel(lv + 1) - 1)).toBe(lv);
    }
  });
});

describe('台北日期與連續天數', () => {
  it('UTC 16:00 已是台北隔天', () => {
    expect(taipeiDate(Date.UTC(2026, 9, 16, 15, 59))).toBe('2026-10-16');
    expect(taipeiDate(Date.UTC(2026, 9, 16, 16, 0))).toBe('2026-10-17');
  });

  it('跨月、跨年的天數差', () => {
    expect(dayDiff('2026-10-31', '2026-11-01')).toBe(1);
    expect(dayDiff('2026-12-31', '2027-01-01')).toBe(1);
    expect(dayDiff('2026-10-16', '2026-10-16')).toBe(0);
  });

  it('同一天不變、隔天 +1、中斷重來', () => {
    expect(updateStreak({ streak: 0, lastActiveDate: null }, '2026-10-16')).toEqual({ streak: 1, lastActiveDate: '2026-10-16' });
    expect(updateStreak({ streak: 3, lastActiveDate: '2026-10-16' }, '2026-10-16').streak).toBe(3);
    expect(updateStreak({ streak: 3, lastActiveDate: '2026-10-16' }, '2026-10-17').streak).toBe(4);
    expect(updateStreak({ streak: 3, lastActiveDate: '2026-10-16' }, '2026-10-19').streak).toBe(1);
  });

  it('台北午夜前後各練一次算連續兩天', () => {
    const night = taipeiDate(Date.UTC(2026, 9, 16, 15, 50)); // 台北 23:50
    const morning = taipeiDate(Date.UTC(2026, 9, 16, 16, 10)); // 台北隔天 00:10
    const s1 = updateStreak({ streak: 0, lastActiveDate: null }, night);
    expect(updateStreak(s1, morning).streak).toBe(2);
  });

  it('顯示用的連續天數：超過一天沒練就歸零', () => {
    expect(currentStreak({ streak: 5, lastActiveDate: '2026-10-15' }, '2026-10-16')).toBe(5);
    expect(currentStreak({ streak: 5, lastActiveDate: '2026-10-14' }, '2026-10-16')).toBe(0);
  });
});

describe('徽章與 applySession', () => {
  it('一局結束更新 XP、等級、連續天數與徽章', () => {
    const r = applySession(EMPTY_PROGRESS, session({ performance: 1 }), 0.5, Date.UTC(2026, 9, 16, 4), {
      sessionCount: 1,
      gamesPlayed: ['romCatch'],
    });
    expect(r.xpGained).toBe(150);
    expect(r.progress.level).toBe(2);
    expect(r.leveledUp).toBe(true);
    expect(r.progress.streak).toBe(1);
    expect(r.newBadges).toContain('first-session');
    expect(r.newBadges).toContain('perfect-game');
  });

  it('已有的徽章不重複給', () => {
    const progress = { ...EMPTY_PROGRESS, badges: ['first-session'] };
    expect(evaluateBadges({ progress, sessionCount: 2 })).not.toContain('first-session');
  });

  it('提前停止的局不給完美徽章；JPE、ROM 徽章看數值', () => {
    expect(evaluateBadges({ progress: EMPTY_PROGRESS, session: session({ performance: 1, stoppedEarly: true }) })).not.toContain(
      'perfect-game',
    );
    const b = evaluateBadges({ progress: EMPTY_PROGRESS, latestJpeMeanError: 2.5, romGainDeg: 12 });
    expect(b).toEqual(expect.arrayContaining(['sharp-sense', 'rom-plus-10']));
  });
});
