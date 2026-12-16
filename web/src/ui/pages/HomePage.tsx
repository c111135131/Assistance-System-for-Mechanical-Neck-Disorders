// 今天的篩檢與訓練入口，以及最近一次紀錄。
import { Link } from 'react-router-dom';
import { LEVEL_LABEL } from '../../i18n/zh-TW';
import { currentStreak, taipeiDate } from '../../training/gamification';
import { Disclaimer, LevelBadge, Stat } from '../components/common';
import { useUserData } from '../useUserData';

const DOMAIN_NAME = { ndi: '疼痛與失能', rom: '活動度', jpe: '閉眼歸位', cva: '頭部前傾' } as const;

export function HomePage() {
  const { data, error } = useUserData(10);

  if (error) return <div className="alert danger">{error}</div>;
  const p = data?.profile;
  const latest = p?.latestScreening;
  const days = latest ? Math.floor((Date.now() - new Date(latest.createdAt).getTime()) / 86400000) : null;

  return (
    <div className="home-page">
      <div className="home-dashboard">
        <section className="card home-hero" aria-labelledby="home-heading">
          <p className="home-hero-label">{p ? `${p.displayName}的訓練基地` : '頸動復健'}</p>
          <h1 id="home-heading">{latest ? '開始今天的訓練' : '先做一次篩檢'}</h1>
          <p className="muted">
            {latest
              ? `上次篩檢是 ${days === 0 ? '今天' : `${days} 天前`}。每次 3–5 分鐘，難度會依你的狀況調整。`
              : '約 10–15 分鐘，量活動度、位置感、頭部前傾與疼痛影響，之後的遊戲會依結果調整。'}
          </p>
          <div className="row">
            {latest ? (
              <>
                <Link className="btn primary big" to="/train">
                  開始訓練
                </Link>
                <Link className="btn" to="/screening">
                  重新篩檢
                </Link>
              </>
            ) : (
              <>
                <Link className="btn primary big" to="/screening">
                  開始篩檢
                </Link>
                <Link className="btn" to="/screening?mode=posture">
                  只量姿勢（3 分鐘）
                </Link>
              </>
            )}
          </div>
        </section>

        {p && (
          <section className="card home-progress">
            <h2>我的進度</h2>
            <div className="base-stats">
              <Stat value={`Lv ${p.progress.level}`} label="等級" />
              <Stat value={currentStreak(p.progress, taipeiDate(new Date()))} label="連續天數" />
              <Stat value={p.progress.badges.length} label="徽章" />
            </div>
            <Link className="btn ghost" to="/progress" style={{ marginTop: 8 }}>
              看趨勢與 AI 教練 →
            </Link>
          </section>
        )}
      </div>

      {latest && (
        <div className="card">
          <h2>最近一次篩檢</h2>
          {latest.redFlagPositive ? (
            <div className="alert danger">安全檢查有需要先就醫的項目，訓練已暫停。</div>
          ) : (
            <div className="row">
              {(Object.keys(DOMAIN_NAME) as (keyof typeof DOMAIN_NAME)[]).map((d) => (
                <LevelBadge key={d} level={latest.levels[d]}>
                  {DOMAIN_NAME[d]}：{LEVEL_LABEL[latest.levels[d]]}
                </LevelBadge>
              ))}
            </div>
          )}
        </div>
      )}

      <Disclaimer />
    </div>
  );
}
