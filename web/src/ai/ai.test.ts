import { describe, expect, it } from 'vitest';
import { LocalRepo, LOCAL_USER } from '../data/localRepo';
import { sampleScreening, sampleSession } from '../data/testFixtures';
import type { LatestScreeningSummary, NewSession, SessionRecord } from '../data/types';
import { runCoach } from './agent';
import {
  checkShortCircuit,
  collectAllowedNumbers,
  containsIdentifiers,
  extractNumbers,
  findUngroundedNumbers,
  numbersAreGrounded,
  violatesContentPolicy,
} from './guardrails';
import { buildTemplateSummary } from './template';
import { analyzeTrend, defaultPlanner, getLatestScreening, getRecentSessions, planOutput } from './tools';
import type { LlmClient, LlmTurn } from './types';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const NOW = new Date('2026-10-16T12:00:00.000Z');
const day = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString();

/** 新到舊 */
function sessions(list: Partial<NewSession>[]): SessionRecord[] {
  return list.map((o, i) => ({ ...sampleSession(o), id: `s${i}` }));
}

async function seededRepo(list: Partial<NewSession>[] = [], screening = true) {
  const repo = new LocalRepo(memoryStorage());
  await repo.ensureProfile({ ...LOCAL_USER, displayName: '王小明' });
  // 依時間由舊到新寫入
  for (const s of [...list].reverse()) {
    await repo.addSession(LOCAL_USER.uid, sampleSession(s), {
      progress: { xp: 0, level: 1, streak: 0, lastActiveDate: null, badges: [] },
      difficulty: {},
    });
  }
  if (screening) await repo.addScreening(LOCAL_USER.uid, sampleScreening({ createdAt: day(3) }));
  return repo;
}

/** 照劇本回應的假 LLM */
function scriptedLlm(script: (msg: unknown, i: number) => LlmTurn): LlmClient & { sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    model: 'fake-model',
    sent,
    startChat: () => ({
      async send(message) {
        sent.push(message);
        return script(message, sent.length - 1);
      },
    }),
  };
}

describe('analyzeTrend', () => {
  const list = sessions([
    { createdAt: day(0), performance: 0.9 },
    { createdAt: day(1), performance: 0.85 },
    { createdAt: day(2), performance: 0.6 },
    { createdAt: day(3), performance: 0.5 },
  ]);

  it('前半段 vs 後半段，四捨五入到一位小數', () => {
    const t = analyzeTrend(list, 'performance');
    expect(t).toMatchObject({ n: 4, earlierMean: 55, recentMean: 87.5, change: 32.5, direction: '上升', unit: '%' });
  });

  it('只比較與最新一筆同來源的紀錄', () => {
    const mixed = sessions([
      { createdAt: day(0), source: 'camera', performance: 0.9 },
      { createdAt: day(1), source: 'ble', performance: 0.1 },
      { createdAt: day(2), source: 'camera', performance: 0.7 },
    ]);
    const t = analyzeTrend(mixed, 'performance');
    expect(t).toMatchObject({ source: '鏡頭估計', n: 2, excludedOtherSource: 1, earlierMean: 70, recentMean: 90 });
  });

  it('變化太小算持平；資料不足時標示', () => {
    const flat = sessions([{ createdAt: day(0), performance: 0.81 }, { createdAt: day(1), performance: 0.8 }]);
    expect(analyzeTrend(flat, 'performance').direction).toBe('持平');
    expect(analyzeTrend(flat.slice(0, 1), 'performance').insufficient).toBe(true);
    expect(analyzeTrend([], 'painChange')).toMatchObject({ n: 0, insufficient: true });
  });

  it('可以只看單一遊戲', () => {
    const t = analyzeTrend(sessions([{ game: 'chinTuck' }, { game: 'romCatch' }, { game: 'chinTuck' }]), 'performance', 'chinTuck');
    expect(t.n).toBe(2);
    expect(t.game).toBe('縮下巴');
  });
});

describe('數字護欄', () => {
  const outputs = { a: { performancePct: 82, change: -3.2, reason: '表現 ≥ 80%：升一級' }, b: [0.45], level: 5 };

  it('數字都出自工具結果才通過（含百分比與絕對值改寫）', () => {
    expect(numbersAreGrounded('平均表現 82%，疼痛下降 3.2 分，下次 Lv5。', outputs)).toBe(true);
    expect(numbersAreGrounded('難度 45% ，超過 80% 就升級', outputs)).toBe(true);
    expect(numbersAreGrounded('平均表現 90%', outputs)).toBe(false);
    expect(findUngroundedNumbers('平均表現 90%、等級 7', outputs)).toEqual([90, 7]);
  });

  it('忽略清單編號，認得全形數字', () => {
    expect(extractNumbers('1. 第一點\n2、第二點\n平均 ８２%')).toEqual([82]);
  });

  it('陣列長度也算（「最近 3 次」）', () => {
    expect(collectAllowedNumbers({ list: [1, 2, 3] })).toContain(3);
  });

  it('擋下診斷與用藥字眼', () => {
    expect(violatesContentPolicy('你得了頸椎退化')).toBe(true);
    expect(violatesContentPolicy('可以服用止痛藥')).toBe(true);
    expect(violatesContentPolicy('今天練得很穩定，繼續保持')).toBe(false);
  });

  it('去識別化檢查', () => {
    expect(containsIdentifiers({ name: '王小明' }, ['王小明'])).toBe(true);
    expect(containsIdentifiers({ n: 3 }, ['王小明', null, 'local-user'])).toBe(false);
  });
});

describe('安全短路', () => {
  const screeningRec = { ...sampleScreening({ redFlags: { answers: { trauma: true }, positive: true } }), id: 'c' };

  it('紅旗陽性時短路；重新篩檢沒有紅旗後不再短路', () => {
    expect(checkShortCircuit([], screeningRec)).toEqual({ kind: 'red-flag' });
    expect(checkShortCircuit([], { ...screeningRec, redFlags: { answers: {}, positive: false } })).toBeNull();
  });

  it('上一次疼痛增加 2 分以上時短路', () => {
    expect(checkShortCircuit(sessions([{ painBefore: 2, painAfter: 5 }]), null)).toEqual({ kind: 'pain-up-2', painIncrease: 3 });
    expect(checkShortCircuit(sessions([{ painBefore: 2, painAfter: 3 }]), null)).toBeNull();
  });

  it('runCoach 短路時不呼叫 LLM，寫入安全提醒', async () => {
    const repo = await seededRepo([{ createdAt: day(0), painBefore: 1, painAfter: 4 }]);
    const llm = scriptedLlm(() => ({ text: '不該被呼叫', calls: [] }));
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm, now: NOW });
    expect(llm.sent).toHaveLength(0);
    expect(r.labelKey).toBe('safety');
    expect(r.summary).toContain('3 分');
    expect(r.rulesApplied).toEqual(['pain-up-2']);
    expect((await repo.listCoachNotes(LOCAL_USER.uid))[0].label).toBe('安全提醒');
  });
});

describe('預設規則（defaultPlanner）', () => {
  const ctx = (list: SessionRecord[], latestScreening: LatestScreeningSummary | null = null) => ({
    sessions: list,
    screening: null,
    latestScreening,
    difficulty: null,
  });

  // 篩檢弱項只有活動度 → 一定挑接星星，才能看出同一個遊戲的升降級
  const onlyRomCatch: LatestScreeningSummary = {
    id: 's',
    createdAt: '2026-10-16T00:00:00.000Z',
    source: 'mock',
    redFlagPositive: false,
    romProfile: {},
    levels: { ndi: 'green', rom: 'yellow', jpe: 'green', cva: 'green' },
    emphasis: { romCatch: 1 },
  };

  it('沿用訓練結束時已調整好的難度，只說明是哪條規則，不再加減', () => {
    expect(defaultPlanner(ctx(sessions([{ performance: 0.85, difficultyBefore: 0.3, difficultyAfter: 0.4 }]), onlyRomCatch))).toMatchObject({ game: 'romCatch', difficulty: 0.4, ruleIds: ['emphasis', 'perf-high'] });
    expect(defaultPlanner(ctx(sessions([{ painBefore: 1, painAfter: 2, difficultyBefore: 0.4, difficultyAfter: 0.4 }]), onlyRomCatch))).toMatchObject({ difficulty: 0.4, ruleIds: ['emphasis', 'pain-up-1'] });
    expect(defaultPlanner(ctx(sessions([{ performance: 0.5, difficultyBefore: 0.5, difficultyAfter: 0.4 }]), onlyRomCatch))).toMatchObject({ difficulty: 0.4, ruleIds: ['emphasis', 'perf-low'] });
    expect(defaultPlanner(ctx(sessions([{ painBefore: 2, painAfter: 4, difficultyBefore: 0.6, difficultyAfter: 0.4 }]), onlyRomCatch))).toMatchObject({ difficulty: 0.4, ruleIds: ['emphasis', 'pain-up-2'] });
  });

  it('NDI 重度以上時難度上限 0.5', () => {
    const screening = { ...sampleScreening({ createdAt: day(3) }), id: 'x' };
    screening.ndi = { answers: [], valid: true, raw: 30, pct: 60, band: 'severe' };
    const r = defaultPlanner({ ...ctx(sessions([{ difficultyBefore: 0.8, difficultyAfter: 0.8 }]), onlyRomCatch), screening });
    expect(r.difficulty).toBe(0.5);
    expect(r.ruleIds).toContain('ndi-cap');
  });

  it('同樣重要時輪替：優先選還沒練過的遊戲', () => {
    expect(defaultPlanner(ctx(sessions([{ game: 'romCatch' }]))).ruleIds).toContain('first-time');
  });

});

describe('離線摘要', () => {
  it('只用工具輸出的數字，一定通過護欄', async () => {
    const list = sessions([
      { createdAt: day(0), performance: 0.9, painBefore: 3, painAfter: 2 },
      { createdAt: day(1), performance: 0.7 },
      { createdAt: day(2), performance: 0.6 },
    ]);
    const snap = { sessions: list, screening: { ...sampleScreening({ createdAt: day(3) }), id: 'c' }, lastNote: null, now: NOW, ctx: { sessions: list, screening: null, latestScreening: null, difficulty: null } };
    const rec = defaultPlanner(snap.ctx);
    const inputs = {
      recent: getRecentSessions(snap, 7),
      screening: getLatestScreening(snap),
      performance: analyzeTrend(list, 'performance'),
      pain: analyzeTrend(list, 'painChange'),
      plan: planOutput(rec),
    };
    const text = buildTemplateSummary(inputs);
    expect(text).toContain('最近 3 次訓練');
    expect(text).toContain('Lv');
    expect(numbersAreGrounded(text, inputs)).toBe(true);
  });

  it('沒有任何資料時給提示', () => {
    const empty = { sessions: [], screening: null, lastNote: null, now: NOW, ctx: { sessions: [], screening: null, latestScreening: null, difficulty: null } };
    const text = buildTemplateSummary({
      recent: getRecentSessions(empty),
      screening: getLatestScreening(empty),
      performance: analyzeTrend([], 'performance'),
      pain: analyzeTrend([], 'painChange'),
      plan: planOutput(defaultPlanner(empty.ctx)),
    });
    expect(text).toContain('還沒有訓練紀錄');
  });

  it('沒有 LLM（本機模式）→ 標示離線摘要並寫入紀錄', async () => {
    const repo = await seededRepo([{ createdAt: day(0) }, { createdAt: day(1) }]);
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm: null, now: NOW });
    expect(r.label).toBe('離線摘要');
    expect(r.usedLlm).toBe(false);
    expect(r.recommendation).not.toBeNull();
    expect(numbersAreGrounded(r.summary, r.toolOutputs)).toBe(true);
    expect(r.noteId).toBeTruthy();
  });
});

describe('runCoach 搭配 LLM', () => {
  it('函式呼叫迴圈：先呼叫工具，再用工具數字寫摘要', async () => {
    const repo = await seededRepo([{ createdAt: day(0), performance: 0.9 }, { createdAt: day(1), performance: 0.7 }]);
    const llm = scriptedLlm((_msg, i) => {
      if (i === 0) return { text: null, calls: [{ name: 'getRecentSessions', args: { n: 7 } }, { name: 'recommendNextPlan', args: {} }] };
      return { text: '這週你練了 2 次，平均表現 80%，表現越來越穩。下次建議繼續練接星星。', calls: [] };
    });
    let cue: unknown = null;
    const r = await runCoach({
      repo,
      uid: LOCAL_USER.uid,
      llm,
      now: NOW,
      setHeadbandCue: async (c) => {
        cue = c;
        return true;
      },
    });
    expect(r.labelKey).toBe('ai');
    expect(r.usedLlm).toBe(true);
    expect(r.model).toBe('fake-model');
    // 第二則訊息是工具結果
    expect(Array.isArray(llm.sent[1])).toBe(true);
    expect((llm.sent[1] as { name: string }[]).map((x) => x.name)).toEqual(['getRecentSessions', 'recommendNextPlan']);
    expect(cue).toMatchObject({ vibration: true });
  });

  it('送給 LLM 的資料不含姓名與 uid', async () => {
    const repo = await seededRepo([{ createdAt: day(0) }]);
    const llm = scriptedLlm((_msg, i) =>
      i === 0
        ? { text: null, calls: [{ name: 'getRecentSessions', args: {} }, { name: 'getLatestScreening', args: {} }] }
        : { text: '繼續保持。', calls: [] },
    );
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm, now: NOW });
    expect(containsIdentifiers(llm.sent, ['王小明', LOCAL_USER.uid])).toBe(false);
    expect(containsIdentifiers(r.toolOutputs, ['王小明', LOCAL_USER.uid])).toBe(false);
  });

  it('數字不在工具結果中 → 要求重寫一次，仍不合格就改用系統摘要', async () => {
    const repo = await seededRepo([{ createdAt: day(0) }]);
    const llm = scriptedLlm(() => ({ text: '你的活動度進步了 37 度！', calls: [] }));
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm, now: NOW });
    expect(llm.sent).toHaveLength(2);
    expect(String(llm.sent[1])).toContain('37');
    expect(r.labelKey).toBe('system');
    expect(r.error).toContain('37');
    expect(numbersAreGrounded(r.summary, r.toolOutputs)).toBe(true);
  });

  it('出現用藥建議 → 改用系統摘要', async () => {
    const repo = await seededRepo([{ createdAt: day(0) }]);
    const llm = scriptedLlm(() => ({ text: '痛的話可以服用止痛藥。', calls: [] }));
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm, now: NOW });
    expect(r.labelKey).toBe('system');
  });

  it('LLM 連線失敗 → 離線摘要並附錯誤原因', async () => {
    const repo = await seededRepo([{ createdAt: day(0) }]);
    const llm: LlmClient = {
      model: 'x',
      startChat: () => ({
        send: async () => {
          throw new Error('App Check token invalid');
        },
      }),
    };
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm, now: NOW });
    expect(r.labelKey).toBe('offline');
    expect(r.error).toContain('App Check');
  });

  it('記得上一次建議有沒有照做', async () => {
    const repo = await seededRepo([{ createdAt: day(2), game: 'chinTuck' }]);
    await repo.addCoachNote(LOCAL_USER.uid, {
      createdAt: day(1),
      schemaVersion: 1,
      algoVersion: '0.1.0',
      label: '離線摘要',
      summary: '',
      usedLlm: false,
      model: null,
      rulesApplied: [],
      recommendation: { game: 'relocation', difficulty: 0.3, level: 3, ruleIds: [], reason: '' },
    });
    const r = await runCoach({ repo, uid: LOCAL_USER.uid, llm: null, now: NOW, save: false });
    const recent = r.toolOutputs.getRecentSessions as ReturnType<typeof getRecentSessions>;
    expect(recent.lastRecommendation).toMatchObject({ game: '暗中尋寶', followed: false, daysAgo: 1 });
  });
});
