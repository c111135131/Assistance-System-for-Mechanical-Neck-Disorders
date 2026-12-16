// 每日任務：以「使用者 + 日期」當種子產生，同一天在任何裝置都一樣，不需要寫入資料庫。
// 依篩檢的弱項權重挑遊戲。
import { GAME_INFO, gameForEmphasis, type EmphasisKey } from '../games/gameInfo';
import type { GameId, SessionResult } from '../games/types';
import { seededRandom, weightedPick } from './random';

/** 篩檢報告給的弱項權重（鍵名與報告模組一致） */
export interface EmphasisWeights {
  rom: number;
  relocation: number;
  butterfly: number;
  chinTuck: number;
}

/** 還沒有篩檢時的預設權重 */
export const DEFAULT_EMPHASIS: EmphasisWeights = { rom: 1, relocation: 0.6, butterfly: 0.6, chinTuck: 0.6 };

export type MissionKind = 'play' | 'performance' | 'minutes';

export interface Mission {
  id: string;
  kind: MissionKind;
  /** play / performance 針對特定遊戲；minutes 不限遊戲 */
  game?: GameId;
  title: string;
  target: number;
}

const EMPHASIS_KEYS: EmphasisKey[] = ['rom', 'relocation', 'butterfly', 'chinTuck'];

/**
 * 產生當天的任務：
 * 1. 弱項加權抽一個遊戲：玩 1 局
 * 2. 再抽一個不同的遊戲：表現達 70%
 * 3. 今天總共練滿 N 分鐘
 * gamesAvailable 可排除這個使用者不能玩的遊戲（例如沒有側拍鏡頭）。
 */
export function dailyMissions(
  uid: string,
  date: string,
  weights: EmphasisWeights = DEFAULT_EMPHASIS,
  gamesAvailable?: GameId[],
): Mission[] {
  const rnd = seededRandom(`${uid}|${date}|missions`);
  const keys = EMPHASIS_KEYS.filter((k) => !gamesAvailable || gamesAvailable.includes(gameForEmphasis(k)));
  if (keys.length === 0) return [];
  const w = keys.map((k) => Math.max(0.05, weights[k] ?? 0));
  const first = weightedPick(keys, w, rnd);
  const restKeys = keys.filter((k) => k !== first);
  const second = restKeys.length ? weightedPick(restKeys, restKeys.map((k) => Math.max(0.05, weights[k] ?? 0)), rnd) : first;
  const g1 = gameForEmphasis(first);
  const g2 = gameForEmphasis(second);
  const minutes = 5 + Math.floor(rnd() * 3) * 5; // 5、10、15 分鐘
  return [
    { id: `${date}-play-${g1}`, kind: 'play', game: g1, title: `玩 1 局「${GAME_INFO[g1].name}」`, target: 1 },
    {
      id: `${date}-perf-${g2}`,
      kind: 'performance',
      game: g2,
      title: `「${GAME_INFO[g2].name}」表現達 70%`,
      target: 0.7,
    },
    { id: `${date}-minutes`, kind: 'minutes', title: `今天累積練習 ${minutes} 分鐘`, target: minutes },
  ];
}

export interface MissionProgress {
  done: boolean;
  current: number;
  target: number;
}

/** 依今天完成的訓練計算任務進度 */
export function missionProgress(m: Mission, sessionsToday: readonly SessionResult[]): MissionProgress {
  switch (m.kind) {
    case 'play': {
      const n = sessionsToday.filter((s) => s.game === m.game && !s.stoppedEarly).length;
      return { done: n >= m.target, current: n, target: m.target };
    }
    case 'performance': {
      const best = Math.max(0, ...sessionsToday.filter((s) => s.game === m.game).map((s) => s.performance));
      return { done: best >= m.target, current: best, target: m.target };
    }
    case 'minutes': {
      const min = sessionsToday.reduce((a, s) => a + s.durationSec, 0) / 60;
      return { done: min >= m.target, current: Math.round(min * 10) / 10, target: m.target };
    }
  }
}
