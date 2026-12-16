// 經驗值、等級、連續天數、徽章。全部在前端計算（免費方案沒有後端）。
import type { GameId, SessionResult } from '../games/types';

export const XP_BASE: Record<GameId, number> = {
  romCatch: 100,
  relocation: 100,
  butterfly: 100,
  chinTuck: 80,
};

export interface ProgressState {
  xp: number;
  level: number;
  streak: number;
  /** 最後練習日（台北時間 YYYY-MM-DD） */
  lastActiveDate: string | null;
  badges: string[];
}

export const EMPTY_PROGRESS: ProgressState = { xp: 0, level: 1, streak: 0, lastActiveDate: null, badges: [] };

/** XP = round(基礎分 × 表現 × (1 + 難度)) */
export function sessionXp(game: GameId, performance: number, difficulty: number): number {
  const p = Math.max(0, Math.min(1, performance));
  const d = Math.max(0, Math.min(1, difficulty));
  return Math.round(XP_BASE[game] * p * (1 + d));
}

/** 等級 = floor(√(XP / 50)) + 1 */
export function levelFromXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
}

/** 升到某等級所需的總 XP */
export function xpForLevel(level: number): number {
  return 50 * Math.max(0, level - 1) ** 2;
}

const taipeiFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 台北時間的日期字串 YYYY-MM-DD */
export function taipeiDate(at: Date | number): string {
  return taipeiFormatter.format(typeof at === 'number' ? new Date(at) : at);
}

/** b − a 的天數（兩者都是 YYYY-MM-DD） */
export function dayDiff(a: string, b: string): number {
  const toUtc = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** 今天第一次練習時更新連續天數：同一天不變、昨天有練 +1、中斷則重新從 1 開始 */
export function updateStreak(p: Pick<ProgressState, 'streak' | 'lastActiveDate'>, today: string): Pick<ProgressState, 'streak' | 'lastActiveDate'> {
  if (!p.lastActiveDate) return { streak: 1, lastActiveDate: today };
  const diff = dayDiff(p.lastActiveDate, today);
  if (diff <= 0) return { streak: Math.max(1, p.streak), lastActiveDate: p.lastActiveDate };
  if (diff === 1) return { streak: p.streak + 1, lastActiveDate: today };
  return { streak: 1, lastActiveDate: today };
}

/** 顯示用：今天之前若已中斷，連續天數歸零 */
export function currentStreak(p: Pick<ProgressState, 'streak' | 'lastActiveDate'>, today: string): number {
  if (!p.lastActiveDate) return 0;
  return dayDiff(p.lastActiveDate, today) <= 1 ? p.streak : 0;
}

/** 判斷徽章需要的額外資訊（可省略，缺的徽章就不判斷） */
export interface BadgeContext {
  progress: ProgressState;
  session?: SessionResult;
  /** 包含這一次在內的訓練總次數 */
  sessionCount?: number;
  /** 玩過的遊戲種類 */
  gamesPlayed?: GameId[];
  screeningCount?: number;
  /** 最近一次 JPE 平均誤差（度） */
  latestJpeMeanError?: number | null;
  /** 任一方向 ROM 比第一次篩檢增加的最大度數（同一量測來源） */
  romGainDeg?: number | null;
}

export interface Badge {
  id: string;
  name: string;
  description: string;
  check: (c: BadgeContext) => boolean;
}

export const BADGES: Badge[] = [
  { id: 'first-screening', name: '第一次篩檢', description: '完成第一次頸部篩檢', check: (c) => (c.screeningCount ?? 0) >= 1 },
  { id: 'first-session', name: '開始練習', description: '完成第一次訓練', check: (c) => (c.sessionCount ?? 0) >= 1 },
  { id: 'streak-3', name: '連續 3 天', description: '連續 3 天都有練習', check: (c) => c.progress.streak >= 3 },
  { id: 'streak-7', name: '連續 7 天', description: '連續 7 天都有練習', check: (c) => c.progress.streak >= 7 },
  { id: 'sessions-20', name: '20 次訓練', description: '累積完成 20 次訓練', check: (c) => (c.sessionCount ?? 0) >= 20 },
  {
    id: 'all-games',
    name: '全能挑戰者',
    description: '四種遊戲都玩過',
    check: (c) => new Set(c.gamesPlayed ?? []).size >= 4,
  },
  {
    id: 'sharp-sense',
    name: '精準歸位',
    description: '閉眼歸位平均誤差小於 3°',
    check: (c) => typeof c.latestJpeMeanError === 'number' && c.latestJpeMeanError < 3,
  },
  {
    id: 'rom-plus-10',
    name: '活動度 +10°',
    description: '任一方向活動度比第一次篩檢多 10° 以上',
    check: (c) => typeof c.romGainDeg === 'number' && c.romGainDeg >= 10,
  },
  {
    id: 'perfect-game',
    name: '完美一局',
    description: '一局表現達 95% 以上',
    check: (c) => !!c.session && !c.session.stoppedEarly && c.session.performance >= 0.95,
  },
  { id: 'level-5', name: '等級 5', description: '經驗值達到等級 5', check: (c) => c.progress.level >= 5 },
];

/** 新獲得的徽章 id（已有的不重複） */
export function evaluateBadges(c: BadgeContext): string[] {
  const owned = new Set(c.progress.badges);
  return BADGES.filter((b) => !owned.has(b.id) && b.check(c)).map((b) => b.id);
}

export function badgeById(id: string): Badge | undefined {
  return BADGES.find((b) => b.id === id);
}

export interface ApplySessionResult {
  progress: ProgressState;
  xpGained: number;
  newBadges: string[];
  leveledUp: boolean;
}

/** 一局結束後更新進度（XP、等級、連續天數、徽章） */
export function applySession(
  prev: ProgressState,
  session: SessionResult,
  difficulty: number,
  now: Date | number,
  extra: Omit<BadgeContext, 'progress' | 'session'> = {},
): ApplySessionResult {
  const xpGained = sessionXp(session.game, session.performance, difficulty);
  const xp = prev.xp + xpGained;
  const level = levelFromXp(xp);
  const streak = updateStreak(prev, taipeiDate(now));
  const progress: ProgressState = { ...prev, ...streak, xp, level };
  const newBadges = evaluateBadges({ ...extra, progress, session });
  return {
    progress: { ...progress, badges: [...prev.badges, ...newBadges] },
    xpGained,
    newBadges,
    leveledUp: level > prev.level,
  };
}
