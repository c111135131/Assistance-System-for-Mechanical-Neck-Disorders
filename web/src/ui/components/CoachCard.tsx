import {notice} from '../notice';
// AI 復健教練卡片：按「今天練得怎麼樣？」→ Agent 讀紀錄、用規則挑下一次訓練、產生白話摘要。
import { useEffect, useState } from 'react';
import { createCoachLlm, runCoach, type CoachResult } from '../../ai';
import { poseHub } from '../../core/pose/PoseHub';
import { getRepo } from '../../data';
import type { CoachNote } from '../../data/types';
import { COACH_RULE_LABEL } from '../../i18n/zh-TW';
import { GAME_INFO } from '../../games/gameInfo';
import { trainingPlanner } from '../../training/planner';
import { useSettings } from '../../state/settings';
import { LevelBadge } from './common';

const LABEL_LEVEL = { ai: 'green', offline: 'na', system: 'na', safety: 'red' } as const;

export function CoachCard({ uid, onSaved }: { uid: string; onSaved?: () => void }) {
  const aiCoach = useSettings((s) => s.aiCoach);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CoachResult | null>(null);
  const [last, setLast] = useState<CoachNote | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void getRepo()
      .listCoachNotes(uid, 1)
      .then((n) => setLast(n[0] ?? null))
      .catch(() => undefined);
  }, [uid]);

  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      const llm = aiCoach ? createCoachLlm() : null;
      const r = await runCoach({
        repo: getRepo(),
        uid,
        llm,
        planner: trainingPlanner,
        // 頭帶連著時震兩下，表示下次訓練已設定好；LLM 不能直接控制硬體
        setHeadbandCue: async ({ vibration }) => {
          if (!vibration || poseHub.source?.kind !== 'ble' || !poseHub.isLive()) return false;
          await poseHub.vibrate(2);
          return true;
        },
      });
      setResult(r);
      onSaved?.();
    } catch (e) {
      setError(`AI 教練暫時無法使用：${notice(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" id="coach" data-state={busy?'thinking':error?'error':result?.labelKey==='offline'?'offline':result?'reply':'idle'} aria-busy={busy}>
      <svg viewBox="0 0 240 125" aria-hidden className="voice">{Array.from({length:50},(_,n)=><path key={n} d={`M0 63 C75 ${-80+n*6} 155 ${240-n*7} 240 63`} fill="none" stroke="currentColor" strokeWidth=".7"/>)}</svg>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>AI 復健教練</h2>
        <button className="btn primary" onClick={() => void ask()} disabled={busy}>
          {busy ? '分析中…' : '今天練得怎麼樣？'}
        </button>
      </div>
      <p className="muted small" style={{ marginTop: 8 }}>
        教練讀你最近 7 次紀錄，用固定規則挑下一次的遊戲與難度，再用白話說明；數字都來自你的紀錄，不做診斷。
        {!aiCoach && '（已在設定關閉 AI，會顯示離線摘要）'}
      </p>
      {error && <div className="alert warn">{error}</div>}
      {result ? (
        <CoachView
          label={result.label}
          level={LABEL_LEVEL[result.labelKey]}
          summary={result.summary}
          rec={result.recommendation}
          rules={result.rulesApplied}
          note={result.error}
        />
      ) : (
        last && (
          <>
            <p className="muted small">上一次（{new Date(last.createdAt).toLocaleString('zh-TW')}）：</p>
            <CoachView label={last.label} level={last.usedLlm ? 'green' : 'na'} summary={last.summary} rec={last.recommendation} rules={last.rulesApplied} />
          </>
        )
      )}
    </div>
  );
}

function CoachView({
  label,
  level,
  summary,
  rec,
  rules,
  note,
}: {
  label: string;
  level: 'green' | 'na' | 'red';
  summary: string;
  rec: CoachResult['recommendation'];
  rules: string[];
  note?: string | null;
}) {
  return (
    <div role="status" className="stack reply" style={{ marginTop: 8 }}>
      <div>
        <LevelBadge level={level}>{label}</LevelBadge>
      </div>
      <p style={{ whiteSpace: 'pre-wrap' }}>{summary}</p>
      {rec && (
        <div className="alert info">
          下次建議：<b>{GAME_INFO[rec.game].name}</b>・Lv {rec.level}
          <div className="small muted">{rec.reason}</div>
        </div>
      )}
      {rules.length > 0 && (
        <p className="muted small">套用的規則：{rules.map((r) => COACH_RULE_LABEL[r] ?? r).join('；')}</p>
      )}
      {note && <p className="muted small">備註：{note}</p>}
    </div>
  );
}
