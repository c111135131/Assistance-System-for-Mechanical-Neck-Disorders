// AI 教練用的「下一次訓練」規則。難度在每次訓練結束時已由 nextDifficulty 調整並存進使用者資料，
// 這裡只負責挑遊戲、套上限（NDI 重度），並說明上一次是哪條規則讓難度變成現在這樣——不會再加減一次。
import type { Planner } from '../ai/types';
import { COACH_RULE_LABEL } from '../i18n/zh-TW';
import { GAME_IDS, type GameId } from '../data/types';
import { difficultyCap, levelOf, shouldRetestRom } from './difficulty';

export const trainingPlanner: Planner = (ctx) => {
  const pool = GAME_IDS;
  const emphasis = ctx.latestScreening?.emphasis ?? {};
  const lastPlayed = (g: GameId) => ctx.sessions.find((s) => s.game === g)?.createdAt ?? '';
  // 篩檢弱項優先；權重相同時挑最久沒練的
  const game = [...pool].sort((a, b) => {
    const e = (emphasis[b] ?? 0) - (emphasis[a] ?? 0);
    if (e !== 0) return e;
    return lastPlayed(a) < lastPlayed(b) ? -1 : lastPlayed(a) > lastPlayed(b) ? 1 : 0;
  })[0];

  const ruleIds: string[] = [];
  if ((emphasis[game] ?? 0) > 0) ruleIds.push('emphasis');

  const last = ctx.sessions.find((s) => s.game === game);
  let d = ctx.difficulty?.[game] ?? last?.difficultyAfter ?? 0.3;
  if (!last) {
    ruleIds.push('first-time');
  } else {
    const pain = last.painAfter - last.painBefore;
    if (pain >= 2) ruleIds.push('pain-up-2');
    else if (pain === 1) ruleIds.push('pain-up-1');
    else if (last.difficultyAfter > last.difficultyBefore + 1e-9) ruleIds.push('perf-high');
    else if (last.difficultyAfter < last.difficultyBefore - 1e-9) ruleIds.push('perf-low');
    else ruleIds.push('perf-ok');
  }

  const cap = difficultyCap({ ndiBand: ctx.screening?.ndi?.band ?? null });
  if (d > cap) {
    d = cap;
    ruleIds.push('ndi-cap');
  }

  // 由舊到新
  const history = ctx.sessions
    .filter((s) => s.game === game)
    .reverse()
    .map((s) => ({ difficulty: s.difficultyBefore, performance: s.performance }));
  if (shouldRetestRom(history)) ruleIds.push('retest-rom');

  d = Math.round(Math.max(0, Math.min(1, d)) * 100) / 100;
  return { game, difficulty: d, level: levelOf(d), ruleIds, reason: ruleIds.map((id) => COACH_RULE_LABEL[id] ?? id).join('；') };
};
