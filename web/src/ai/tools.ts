// AI 教練的工具：都從同一份資料快照計算，輸出已去識別化（沒有姓名、Email、uid、文件 id）。
import { trainingPlanner } from '../training/planner';
import type {
  CoachNote,
  GameId,
  Level,
  PlanRecommendation,
  ScreeningRecord,
  SessionRecord,
} from '../data/types';
import { GAME_IDS } from '../data/types';
import { COACH_GAME_LABEL, LEVEL_LABEL, SOURCE_LABEL } from '../i18n/zh-TW';
import type { Planner, PlannerContext, ToolSpec } from './types';

const DAY = 24 * 3600 * 1000;
const r1 = (v: number) => Math.round(v * 10) / 10;
const daysAgo = (iso: string, now: Date) => Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / DAY));
export const levelOf = (d: number) => 1 + Math.floor(Math.max(0, Math.min(1, d)) * 9);

export interface Snapshot {
  sessions: SessionRecord[];
  screening: ScreeningRecord | null;
  ctx: PlannerContext;
  lastNote: CoachNote | null;
  now: Date;
}

// ---------- getRecentSessions ----------

export interface RecentSessionsOutput {
  count: number;
  /** 平均表現（%，一位小數）；沒有紀錄時為 null */
  meanPerformancePct: number | null;
  /** 訓練前後疼痛平均變化（分） */
  meanPainChange: number | null;
  sessions: {
    daysAgo: number;
    game: string;
    source: string;
    performancePct: number;
    level: number;
    painBefore: number;
    painAfter: number;
    painChange: number;
    durationMin: number;
    stoppedEarly: boolean;
  }[];
  lastRecommendation: { daysAgo: number; game: string; level: number; followed: boolean } | null;
}

export function getRecentSessions(snap: Snapshot, n = 7): RecentSessionsOutput {
  const list = snap.sessions.slice(0, Math.max(1, Math.min(14, n)));
  const note = snap.lastNote;
  let lastRecommendation: RecentSessionsOutput['lastRecommendation'] = null;
  if (note?.recommendation) {
    const rec = note.recommendation;
    const followed = snap.sessions.some((s) => s.createdAt > note.createdAt && s.game === rec.game);
    lastRecommendation = {
      daysAgo: daysAgo(note.createdAt, snap.now),
      game: COACH_GAME_LABEL[rec.game],
      level: rec.level,
      followed,
    };
  }
  const avg = (a: number[]) => (a.length ? r1(a.reduce((x, y) => x + y, 0) / a.length) : null);
  return {
    count: list.length,
    meanPerformancePct: avg(list.map((s) => s.performance * 100)),
    meanPainChange: avg(list.map((s) => s.painAfter - s.painBefore)),
    sessions: list.map((s) => ({
      daysAgo: daysAgo(s.createdAt, snap.now),
      game: COACH_GAME_LABEL[s.game],
      source: SOURCE_LABEL[s.source],
      performancePct: Math.round(s.performance * 100),
      level: levelOf(s.difficultyAfter),
      painBefore: s.painBefore,
      painAfter: s.painAfter,
      painChange: s.painAfter - s.painBefore,
      durationMin: r1(s.durationSec / 60),
      stoppedEarly: s.stoppedEarly,
    })),
    lastRecommendation,
  };
}

// ---------- getLatestScreening ----------

export interface LatestScreeningOutput {
  available: boolean;
  daysAgo?: number;
  source?: string;
  kind?: string;
  redFlagPositive?: boolean;
  nprs?: number | null;
  ndiPct?: number | null;
  levels?: Record<'ndi' | 'rom' | 'jpe' | 'cva', string>;
  romDeg?: Record<string, number>;
  romPctNorm?: Record<string, number>;
  jpeMeanErrorDeg?: { left: number | null; right: number | null };
  cvaDeg?: number | null;
}

const ROM_NAME: Record<string, string> = {
  flexion: '低頭',
  extension: '抬頭',
  lateralLeft: '左側彎',
  lateralRight: '右側彎',
  rotationLeft: '左轉',
  rotationRight: '右轉',
};

export function getLatestScreening(snap: Snapshot): LatestScreeningOutput {
  const s = snap.screening;
  if (!s) return { available: false };
  const romDeg: Record<string, number> = {};
  const romPctNorm: Record<string, number> = {};
  for (const [dir, v] of Object.entries(s.rom ?? {})) {
    if (!v) continue;
    if (v.mean !== null) romDeg[ROM_NAME[dir] ?? dir] = r1(v.mean);
    if (v.pctNorm !== null) romPctNorm[ROM_NAME[dir] ?? dir] = Math.round(v.pctNorm);
  }
  const lv = (l: Level) => LEVEL_LABEL[l];
  const cvaRaw = s.cva?.adjustedDeg ?? s.cva?.earShoulderDeg ?? null;
  return {
    available: true,
    daysAgo: daysAgo(s.createdAt, snap.now),
    source: SOURCE_LABEL[s.source],
    kind: s.kind === 'full' ? '完整篩檢' : '快速姿勢檢查',
    redFlagPositive: s.redFlags?.positive ?? false,
    nprs: s.nprs,
    ndiPct: s.ndi?.pct === null || s.ndi?.pct === undefined ? null : Math.round(s.ndi.pct),
    levels: {
      ndi: lv(s.summary.levels.ndi),
      rom: lv(s.summary.levels.rom),
      jpe: lv(s.summary.levels.jpe),
      cva: lv(s.summary.levels.cva),
    },
    romDeg,
    romPctNorm,
    jpeMeanErrorDeg: {
      left: s.jpe?.left?.meanAE === null || s.jpe?.left?.meanAE === undefined ? null : r1(s.jpe.left.meanAE),
      right: s.jpe?.right?.meanAE === null || s.jpe?.right?.meanAE === undefined ? null : r1(s.jpe.right.meanAE),
    },
    cvaDeg: cvaRaw === null ? null : r1(cvaRaw),
  };
}

// ---------- analyzeTrend ----------

export type TrendMetric = 'performance' | 'painChange' | 'duration';

export interface TrendOutput {
  metric: TrendMetric;
  game: string;
  source: string | null;
  n: number;
  /** 不同量測來源的紀錄不比較，被排除的筆數 */
  excludedOtherSource: number;
  insufficient: boolean;
  earlierMean?: number;
  recentMean?: number;
  change?: number;
  direction?: '上升' | '下降' | '持平';
  unit: string;
}

const METRIC_UNIT: Record<TrendMetric, string> = { performance: '%', painChange: '分', duration: '分鐘' };
const FLAT_BAND: Record<TrendMetric, number> = { performance: 5, painChange: 0.5, duration: 0.5 };

function metricValue(s: SessionRecord, m: TrendMetric): number {
  if (m === 'performance') return s.performance * 100;
  if (m === 'painChange') return s.painAfter - s.painBefore;
  return s.durationSec / 60;
}

/** 純函式：只比較與最新一筆同來源的紀錄，前半段 vs 後半段 */
export function analyzeTrend(sessions: readonly SessionRecord[], metric: TrendMetric, game?: GameId): TrendOutput {
  const pool = game ? sessions.filter((s) => s.game === game) : [...sessions];
  const base = {
    metric,
    game: game ? COACH_GAME_LABEL[game] : '全部',
    unit: METRIC_UNIT[metric],
  };
  if (pool.length === 0) return { ...base, source: null, n: 0, excludedOtherSource: 0, insufficient: true };
  const source = pool[0].source;
  const same = pool.filter((s) => s.source === source);
  const out = { ...base, source: SOURCE_LABEL[source], n: same.length, excludedOtherSource: pool.length - same.length };
  if (same.length < 2) return { ...out, insufficient: true };
  // 新到舊 → 轉成舊到新
  const chrono = [...same].reverse().map((s) => metricValue(s, metric));
  const half = Math.floor(chrono.length / 2);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const earlierMean = r1(mean(chrono.slice(0, half)));
  const recentMean = r1(mean(chrono.slice(half)));
  const change = r1(recentMean - earlierMean);
  const direction = Math.abs(change) < FLAT_BAND[metric] ? '持平' : change > 0 ? '上升' : '下降';
  return { ...out, insufficient: false, earlierMean, recentMean, change, direction };
}

// ---------- recommendNextPlan ----------

export interface PlanOutput {
  game: string;
  level: number;
  rules: string[];
  reason: string;
}

export function planOutput(rec: PlanRecommendation): PlanOutput {
  return { game: COACH_GAME_LABEL[rec.game], level: rec.level, rules: rec.ruleIds, reason: rec.reason };
}

/** 預設規則就是訓練模組的規則（難度已在訓練結束時調整，這裡不再加減） */
export const defaultPlanner: Planner = trainingPlanner;

// ---------- 給 LLM 的工具說明 ----------

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: 'getRecentSessions',
    description: '讀取使用者最近幾次的訓練紀錄（遊戲、表現百分比、等級、訓練前後疼痛、時間），以及上一次 AI 建議是否有照做。',
    params: { n: { type: 'integer', description: '要讀幾筆，1–14，預設 7' } },
    optional: ['n'],
  },
  {
    name: 'getLatestScreening',
    description: '讀取最近一次篩檢的結果：各項燈號、活動度（度與常模百分比）、閉眼歸位誤差、頭部前傾角、疼痛與失能分數。',
  },
  {
    name: 'analyzeTrend',
    description: '計算最近訓練的趨勢（只比較同一量測來源），回傳前半段與後半段平均、變化量與方向。',
    params: {
      metric: { type: 'string', description: '要分析的指標', enum: ['performance', 'painChange', 'duration'] },
      game: { type: 'string', description: '只看某個遊戲；不給就看全部', enum: GAME_IDS },
    },
    optional: ['game'],
  },
  {
    name: 'recommendNextPlan',
    description: '依預先設定的規則（疼痛、表現、NDI 重度時的難度上限、篩檢弱項）決定下一次要練的遊戲與等級。下一次的建議只能用這個工具的結果。',
  },
];

/** 執行 LLM 要求的工具；未知工具回傳錯誤訊息而不是丟例外 */
export function executeTool(
  name: string,
  args: Record<string, unknown>,
  snap: Snapshot,
  recommendation: PlanRecommendation,
): object {
  switch (name) {
    case 'getRecentSessions': {
      const n = typeof args.n === 'number' ? args.n : 7;
      return getRecentSessions(snap, n);
    }
    case 'getLatestScreening':
      return getLatestScreening(snap);
    case 'analyzeTrend': {
      const metric = (['performance', 'painChange', 'duration'] as const).find((m) => m === args.metric) ?? 'performance';
      const game = GAME_IDS.find((g) => g === args.game);
      return analyzeTrend(snap.sessions, metric, game);
    }
    case 'recommendNextPlan':
      return planOutput(recommendation);
    default:
      return { error: `沒有這個工具：${name}` };
  }
}
