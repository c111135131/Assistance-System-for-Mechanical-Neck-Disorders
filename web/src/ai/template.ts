// 不呼叫 LLM 的固定格式摘要：只用工具輸出的數字，所以一定通過數字護欄。
import { COACH_TEXT } from '../i18n/zh-TW';
import type { LatestScreeningOutput, PlanOutput, RecentSessionsOutput, TrendOutput } from './tools';

export interface TemplateInputs {
  recent: RecentSessionsOutput;
  screening: LatestScreeningOutput;
  performance: TrendOutput;
  pain: TrendOutput;
  plan: PlanOutput;
}

export function buildTemplateSummary(t: TemplateInputs): string {
  if (t.recent.count === 0 && !t.screening.available) return `${COACH_TEXT.noData}`;
  const parts: string[] = [];

  if (t.recent.count > 0) {
    let line = `最近 ${t.recent.count} 次訓練平均表現 ${t.recent.meanPerformancePct}%`;
    if (!t.performance.insufficient && t.performance.direction) {
      line +=
        t.performance.direction === '持平'
          ? '，和前幾次差不多'
          : `，比前幾次${t.performance.direction}了 ${Math.abs(t.performance.change ?? 0)}%`;
    }
    parts.push(line + '。');
    const painAvg = t.recent.meanPainChange ?? 0;
    parts.push(painAvg <= 0 ? '訓練後疼痛沒有增加，強度合適。' : `訓練後疼痛平均增加 ${painAvg} 分，記得動作放慢、量力而為。`);
  }

  if (t.screening.available && t.screening.levels) {
    const lv = t.screening.levels;
    parts.push(
      `最近一次篩檢在 ${t.screening.daysAgo} 天前（${t.screening.source}）：活動度${lv.rom}、閉眼歸位${lv.jpe}、頭部前傾${lv.cva}。`,
    );
  }

  parts.push(`下次建議練「${t.plan.game}」Lv${t.plan.level}（${t.plan.reason}）。`);
  return parts.join('');
}
