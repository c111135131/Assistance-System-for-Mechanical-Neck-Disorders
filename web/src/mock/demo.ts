import { LocalRepo } from '../data/localRepo';
import { ALGO_VERSION, SCHEMA_VERSION, GAME_IDS } from '../data/types';
import { applySession, taipeiDate } from '../training/gamification';
import { dailyMissions } from '../training/missions';
import { gamesToEmphasis } from '../ui/records';

// 展示資料只存在這個分頁的記憶體，重新整理即重設。
export async function createDemo() {
  const store = new Map<string, string>();
  const repo = new LocalRepo({
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => { store.set(k, v); },
    removeItem: k => { store.delete(k); },
  });
  const user = { uid: 'preview', displayName: '小晴' };
  const { uid } = user;
  const date = (n: number) => new Date(Date.now() - n * 86400000);
  const profile = await repo.ensureProfile(user);
  await repo.updateProfile(uid, { consentAt: date(8).toISOString() });
  const source = { schemaVersion: SCHEMA_VERSION, algoVersion: ALGO_VERSION, source: 'mock', imu: 'none', mount: 'not-needed' } as const;
  await repo.addScreening(uid, { ...source, createdAt: date(3).toISOString(), kind: 'full',
    redFlags: { answers: {}, positive: false }, nprs: 2, ndi: null, rom: null, romAsymmetry: null, jpe: null, cva: { earShoulderDeg: 52, adjustedDeg: 52, captures: 1, side: 'left' },
    summary: { levels: { ndi: 'na', rom: 'na', jpe: 'na', cva: 'green' }, emphasis: {}, notes: [] } });
  let progress = profile.progress;
  const tasks = dailyMissions(uid, taipeiDate(date(0)), gamesToEmphasis({}), GAME_IDS);
  for (let i = 6; i >= -1; i--) {
    const game = (i > 0 ? GAME_IDS[i % 4] : tasks[-i].game) ?? 'romCatch';
    const when = date(Math.max(i, 0));
    const result = { game, durationSec: 60, performance: .82, score: 82, metrics: {}, stoppedEarly: false };
    const reward = applySession(progress, result, .3, when);
    progress = reward.progress;
    await repo.addSession(uid, { ...source, ...result, createdAt: when.toISOString(), difficultyBefore: .3,
      difficultyAfter: .3, xp: reward.xpGained, painBefore: 1, painAfter: 1 }, { progress, difficulty: {} });
  }
  return { repo, user };
}
