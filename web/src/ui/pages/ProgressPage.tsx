import {useConfirm} from '../components/Confirm';
import {Link} from 'react-router-dom';
// 進度頁：等級與連續天數、篩檢趨勢（只比較同一量測來源）、訓練趨勢、AI 教練、匯出 CSV、刪除紀錄。
import { useEffect, useMemo, useState } from 'react';
import type { SourceKind } from '../../core/pose/types';
import { getRepo } from '../../data';
import { downloadCsv, screeningsToCsv, sessionsToCsv } from '../../data/csv';
import type { ScreeningRecord, SessionRecord } from '../../data/types';
import { GAME_INFO } from '../../games/gameInfo';
import { LEVEL_LABEL, SOURCE_LABEL } from '../../i18n/zh-TW';
import { badgeById, currentStreak, taipeiDate, xpForLevel } from '../../training/gamification';
import { useSettings } from '../../state/settings';
import { CoachCard } from '../components/CoachCard';
import { LevelBadge, ProgressBar, Stat } from '../components/common';
import { TrendChart } from '../components/TrendChart';
import { SkinCollection } from '../components/SkinCollection';
import { useUserData } from '../useUserData';

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

const avg = (...v: (number | null | undefined)[]) => {
  const xs = v.filter((x): x is number => typeof x === 'number');
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};

export function ProgressPage() {
  const {confirm,modal}=useConfirm();
  const { data, error, loading, reload,limited } = useUserData(60, true);
  const [range,period]=useState(0);
  const [failure,fail]=useState('');
  const [screenings, setScreenings] = useState<ScreeningRecord[]>([]);
  const [source, setSource] = useState<SourceKind | null>(null);
  const { cvaCutoffDeg, jpeCutoffDeg } = useSettings();

  useEffect(() => {
    if (!data) return;
    fail('');
    void getRepo()
      .listScreenings(data.uid, 30)
      .then((list) => {
        setScreenings(list);
        setSource((s) => s ?? list[0]?.source ?? null);
      }).catch(()=>fail('無法讀取篩檢紀錄，請重試。'));
  }, [data]);

  const sources = useMemo(() => [...new Set(screenings.map((s) => s.source))], [screenings]);
  // 只比較同一來源的紀錄，由舊到新
  const sameSource = useMemo(() => screenings.filter((s) => s.source === source).reverse(), [screenings, source]);

  if (loading && !data) return <p className="muted">載入中…</p>;
  if (error) return <div role="alert" className="alert danger">{error} <button className="btn" onClick={reload}>重試</button></div>;
  if (!data) return null;
  const { profile, sessions, uid } = data;
  const today = taipeiDate(new Date());
  const nextLevelXp = xpForLevel(profile.progress.level + 1);
  const thisLevelXp = xpForLevel(profile.progress.level);

  const since=Date.now()-range*86400000;
  const within=(s:{createdAt:string})=>!range||Date.parse(s.createdAt)>=since;
  const filtered=sessions.filter(within);
  const view=sameSource.filter(within);
  const romRows = view
    .filter((s) => s.rom)
    .map((s) => ({
      label: shortDate(s.createdAt),
      rotation: avg(s.rom?.rotationLeft?.mean, s.rom?.rotationRight?.mean),
      lateral: avg(s.rom?.lateralLeft?.mean, s.rom?.lateralRight?.mean),
      sagittal: s.rom?.flexion?.mean != null && s.rom?.extension?.mean != null ? s.rom.flexion.mean + s.rom.extension.mean : null,
    }));
  const jpeRows = view
    .filter((s) => s.jpe)
    .map((s) => ({ label: shortDate(s.createdAt), ae: avg(s.jpe?.left?.meanAE, s.jpe?.right?.meanAE) }));
  const cvaRows = view.filter((s) => s.cva?.adjustedDeg != null).map((s) => ({ label: shortDate(s.createdAt), cva: s.cva!.adjustedDeg }));
  const sessionRows = [...filtered].reverse().map((s) => ({ label: shortDate(s.createdAt), perf: s.performance * 100, before: s.painBefore, after: s.painAfter }));

  const remove = async (kind: 'screening' | 'session', id: string) => {
    if (!await confirm('確定要刪除這筆紀錄？刪除後無法復原。')) return;
    try { if (kind === 'screening') await getRepo().deleteScreening(uid, id);
    else await getRepo().deleteSession(uid, id);
    await reload(); }catch{fail("刪除失敗，請重新載入紀錄。")}
  };

  return (
    <div>
      {modal}<h1 className="base-heading">我的進度</h1>

      <div className="row"><Link to="/awards">成就與徽章 ↗</Link><Link to="/coach">AI 復健教練 ↗</Link><Link to="/plan">訓練計畫 ↗</Link></div>
      {failure&&<div role="alert">{failure}<button className="btn" onClick={reload}>重新載入</button></div>}
      <div className="card progress-overview">
        <div className="base-stats">
          <Stat value={`Lv ${profile.progress.level}`} label="等級" />
          <Stat value={profile.progress.xp} label="經驗值" />
          <Stat value={currentStreak(profile.progress, today)} label="連續天數" />
          <Stat value={sessions.length} label="最近訓練次數" />
        </div>
        <div className="xp-track">
          <ProgressBar value={(profile.progress.xp - thisLevelXp) / Math.max(1, nextLevelXp - thisLevelXp)} />
          <p className="muted small" style={{ marginTop: 4 }}>距離 Lv {profile.progress.level + 1} 還差 {Math.max(0, nextLevelXp - profile.progress.xp)} 經驗值</p>
        </div>
        {profile.progress.badges.length > 0 && (
          <div className="row achievement-badges" aria-label="已獲得的徽章">
            {profile.progress.badges.map((id) => (
              <span key={id} className="badge" title={badgeById(id)?.description}>
                {badgeById(id)?.name ?? id}
              </span>
            ))}
          </div>
        )}
      </div>

      {limited?<p className="alert warn">伺服器缺少訓練天數，暫時無法查看圖鑑。</p>:<SkinCollection days={data.trainingDays} equipped={profile.skins ?? {}} />}
      <CoachCard uid={uid} />
      <div className="row range">{[7,30,365,0].map(n=><button key={n} className="btn" aria-pressed={range===n} onClick={()=>period(n)}>{n?n+' 天':'全部已載入'}</button>)}
      <span>{filtered.length} 次　{Math.round(filtered.reduce((n,s)=>n+s.durationSec,0)/6)/10} 分鐘</span></div>
      <p className="muted small">圖表與下方列表依最近 60 筆訓練及 30 筆篩檢篩選。匯出保留原有範圍。</p>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>篩檢趨勢</h2>
          {sources.length > 0 && (
            <label className="row small">
              量測來源
              <select className="btn" value={source ?? ''} onChange={(e) => setSource(e.target.value as SourceKind)}>
                {sources.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="muted small">不同量測來源（頭帶、鏡頭）的數值不能直接比較，所以一次只看一種來源。</p>
        {profile.latestScreening && (
          <div className="row">
            {(['ndi', 'rom', 'jpe', 'cva'] as const).map((d) => (
              <LevelBadge key={d} level={profile.latestScreening!.levels[d]}>
                {{ ndi: 'NDI', rom: '活動度', jpe: '閉眼歸位', cva: '頭部前傾' }[d]}：{LEVEL_LABEL[profile.latestScreening!.levels[d]]}
              </LevelBadge>
            ))}
          </div>
        )}
      </div>

      <div className="grid">
        <TrendChart
          title="頸椎活動度"
          rows={romRows}
          unit="°"
          series={[
            { key: 'rotation', label: '旋轉（左右平均）' },
            { key: 'lateral', label: '側彎（左右平均）' },
            { key: 'sagittal', label: '屈曲＋伸展' },
          ]}
          emptyText="還沒有活動度紀錄"
        />
        <TrendChart
          title="閉眼歸位誤差（越低越好）"
          rows={jpeRows}
          unit="°"
          series={[{ key: 'ae', label: '平均誤差' }]}
          reference={{ y: jpeCutoffDeg, label: `切點 ${jpeCutoffDeg}°` }}
          domain={[0, 'auto']}
          emptyText="還沒有閉眼歸位紀錄"
        />
        <TrendChart
          title="頭部前傾角 CVA（越高越好）"
          rows={cvaRows}
          unit="°"
          series={[{ key: 'cva', label: 'CVA' }]}
          reference={{ y: cvaCutoffDeg, label: `切點 ${cvaCutoffDeg}°` }}
          emptyText="還沒有頭部前傾角紀錄"
        />
        <TrendChart title="訓練表現" rows={sessionRows} unit="%" series={[{ key: 'perf', label: '表現' }]} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} emptyText="還沒有訓練紀錄" />
        <TrendChart
          title="訓練前後疼痛"
          rows={sessionRows}
          unit=""
          series={[
            { key: 'before', label: '訓練前' },
            { key: 'after', label: '訓練後' },
          ]}
          domain={[0, 10]}
          ticks={[0, 2, 4, 6, 8, 10]}
          emptyText="還沒有訓練紀錄"
        />
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>紀錄</h2>
          <div className="row">
            <button className="btn" onClick={() => downloadCsv(`訓練紀錄-${today}.csv`, sessionsToCsv(sessions))} disabled={sessions.length === 0}>
              匯出訓練 CSV
            </button>
            <button className="btn" onClick={() => downloadCsv(`篩檢紀錄-${today}.csv`, screeningsToCsv(screenings))} disabled={screenings.length === 0}>
              匯出篩檢 CSV
            </button>
          </div>
        </div>
        <h3 style={{ marginTop: 16 }}>篩檢</h3>
        <div className="table-scroll"><ScreeningList list={screenings.filter(within)} onDelete={(id) => void remove('screening', id)} /></div>
        <h3 style={{ marginTop: 16 }}>訓練</h3>
        <div className="table-scroll"><SessionList list={filtered} onDelete={(id) => void remove('session', id)} /></div>
      </div>
    </div>
  );
}

function ScreeningList({ list, onDelete }: { list: ScreeningRecord[]; onDelete: (id: string) => void }) {
  if (list.length === 0) return <p className="muted">還沒有篩檢紀錄</p>;
  return (
    <table className="data">
      <thead>
        <tr>
          <th>時間</th>
          <th>種類</th>
          <th>來源</th>
          <th>結果</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {list.map((s) => (
          <tr key={s.id}>
            <td>{new Date(s.createdAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td><details><summary>{s.kind === 'postureOnly' ? '快速姿勢' : '完整'}</summary>疼痛 {s.nprs??'未測'}<br/>NDI {s.ndi?.pct==null?'未測':s.ndi.pct+'%'}<br/>CVA {s.cva?.adjustedDeg==null?'未測':s.cva.adjustedDeg+'°'}<br/>{s.summary.notes.join('、')}</details></td>
            <td>{SOURCE_LABEL[s.source]}</td>
            <td>
              {s.redFlags?.positive ? (
                <LevelBadge level="red">建議就醫</LevelBadge>
              ) : (
                <span className="small">
                  {(['ndi', 'rom', 'jpe', 'cva'] as const)
                    .filter((d) => s.summary.levels[d] !== 'na')
                    .map((d) => `${{ ndi: 'NDI', rom: '活動度', jpe: '歸位', cva: '前傾' }[d]} ${LEVEL_LABEL[s.summary.levels[d]]}`)
                    .join('・')}
                </span>
              )}
            </td>
            <td>
              <button className="btn ghost small" onClick={() => onDelete(s.id)} aria-label="刪除這筆篩檢">
                刪除
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SessionList({ list, onDelete }: { list: SessionRecord[]; onDelete: (id: string) => void }) {
  if (list.length === 0) return <p className="muted">還沒有訓練紀錄</p>;
  return (
    <table className="data">
      <thead>
        <tr>
          <th>時間</th>
          <th>遊戲</th>
          <th className="num">表現</th>
          <th className="num">疼痛 前→後</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {list.map((s) => (
          <tr key={s.id}>
            <td>{new Date(s.createdAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td><details><summary>{GAME_INFO[s.game].name}</summary>{s.durationSec} 秒 · {s.score} 分 · {s.xp} XP<br/>{SOURCE_LABEL[s.source]} · {s.stoppedEarly?'提前結束':'已完成'}</details></td>
            <td className="num">{Math.round(s.performance * 100)}%</td>
            <td className="num">
              {s.painBefore} → {s.painAfter}
            </td>
            <td>
              <button className="btn ghost small" onClick={() => onDelete(s.id)} aria-label="刪除這筆訓練">
                刪除
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
