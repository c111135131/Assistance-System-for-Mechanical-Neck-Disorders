import {SilkCover} from '../train/SilkCover';
import {notice} from '../notice';
import {VoiceControls} from '../../voice/Controls';
import {copy} from '../../voice/catalog';
import {stopVoice} from '../../voice/manager';
import {Ring} from '../MotionParts';
// 訓練：選遊戲 → 快速安全檢查 → 訓練前疼痛 → 遊戲 → 訓練後疼痛 → 結果（經驗值、徽章、下次難度）。
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getRepo } from '../../data';
import { SCHEMA_VERSION, type GameId, type NewSession, type SkinTier } from '../../data/types';
import { GAME_INFO } from '../../games/gameInfo';
import { GAME_IDS, type SessionResult } from '../../games/types';
import { availableSkin, SKINS, SKIN_TIERS } from '../../games/skins';
import { poseHub } from '../../core/pose/PoseHub';
import { ALGO_VERSION } from '../../screening/report';
import { QUICK_CHECK_QUESTIONS } from '../../screening/redFlags';
import { difficultyCap, levelOf, shouldRetestRom } from '../../training/difficulty';
import { applySession, currentStreak, badgeById, taipeiDate, type ApplySessionResult } from '../../training/gamification';
import { dailyMissions, missionProgress } from '../../training/missions';
import { trainingPlanner } from '../../training/planner';
import {
  answerQuickCheck,
  continueDespitePain,
  finishGame,
  sessionRecord,
  setPainAfter,
  setPainBefore,
  startSession,
  type SessionFlowState,
} from '../../training/sessionFlow';
import { useDevice } from '../../state/device';
import { LevelBadge, PainScale, ProgressBar } from '../components/common';
import { SkinSwatch } from '../components/SkinCollection';
import { beep, speak, unlockAudio } from '../feedback';
import { currentImu, gamesToEmphasis, romProfileFrom } from '../records';
import { YesNoList } from '../screening/RedFlagsStep';
import { GamePlay } from '../train/GamePlay';
import { GameIntro } from '../train/GameIntro';
import type { GraphicsMode } from '../../games/three/graphicsQuality';
import { useUserData, type UserData } from '../useUserData';

export function TrainPage() {
  const { data, error, loading, reload,limited } = useUserData(40, true);
  const [params] = useSearchParams();
  const requested=params.get('game') as GameId;
  const [game,setGame]=useState<GameId|null>(GAME_IDS.includes(requested)?requested:null);
  const [round,nextRound]=useState(0);
  useEffect(()=>{window.scrollTo(0,0)},[game,round]);

  if (loading && (!data || !game)) return <p className="muted">載入中…</p>;
  if (error) return <div role="alert" className="alert danger">{error} <button className="btn" onClick={reload}>重試</button></div>;
  if (!data) return null;

  if(limited)return <><div className="alert warn">後端缺少訓練天數與結算資訊，目前只能查看任務及遊戲。請連接新版伺服器再開始。<button className="btn" onClick={reload}>重試</button></div><GamePicker limited data={data} onPick={setGame}/></>;
  if (game) return <SessionRunner key={game+round} again={()=>{void reload().then(()=>nextRound(n=>n+1))}} data={data} game={game} onExit={() => { setGame(null); void reload(); }} />;
  return <GamePicker data={data} onPick={setGame} />;
}

function GamePicker({ data, onPick,limited }: {limited?:boolean; data: UserData; onPick: (g: GameId) => void }) {
  const { profile, sessions, uid } = data;
  const today = taipeiDate(new Date());
  const rec = trainingPlanner({ sessions, screening: data.latestScreening, latestScreening: profile.latestScreening, difficulty: profile.difficulty });
  const missions = dailyMissions(uid, today, gamesToEmphasis(profile.latestScreening?.emphasis), GAME_IDS);
  const todayResults: SessionResult[] = sessions
    .filter((s) => taipeiDate(new Date(s.createdAt)) === today)
    .map((s) => ({ game: s.game, durationSec: s.durationSec, performance: s.performance, score: s.score, metrics: {}, stoppedEarly: s.stoppedEarly }));
  const blocked = profile.latestScreening?.redFlagPositive;
  const [selected,pick]=useState<GameId>(rec.game??GAME_IDS[0]);
  const completed=missions.filter(m=>missionProgress(m,todayResults).done).length;

  return (
    <div>
      <h1 className="base-heading">復健訓練</h1>
      {blocked && (
        <div className="alert danger">
          最近一次篩檢的安全檢查有需要先就醫的項目，訓練已暫停。醫師確認可以運動後，請重新做一次篩檢。
        </div>
      )}
      {!profile.latestScreening && (
        <div className="alert info">
          還沒有篩檢紀錄，遊戲會先用一般人的活動度當基準。建議先做一次 <Link to="/screening">篩檢</Link>，難度才會依你的狀況調整。
        </div>
      )}

      <div className="card mission-panel">
        <div><h2>今日任務</h2><Ring percent={Math.round(completed*100/missions.length)}/></div>
        <div className="mission-list">
          {missions.map((m) => {
            const p = missionProgress(m, todayResults);
            return (
              <div key={m.id}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>{m.title}</span>
                  <LevelBadge level={p.done ? 'green' : 'na'}>{p.done ? '完成' : `${formatProgress(m.kind, p.current)} / ${formatProgress(m.kind, p.target)}`}</LevelBadge>
                </div>
                <ProgressBar value={p.target ? Math.min(1, p.current / p.target) : 0} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="row training-links">連續訓練 {currentStreak(profile.progress,today)} 天<Link to="/plan">每週計畫 ↗</Link><Link to="/progress">個人紀錄 ↗</Link></div>
      <div className="picker">{GAME_IDS.map((g,i)=><button key={g} aria-pressed={selected===g} onClick={()=>pick(g)}><small>0{i+1}</small> {GAME_INFO[g].name}</button>)}</div>
      <div className="level-grid">
        {GAME_IDS.map((g) => {
          const info = GAME_INFO[g];
          const d = profile.difficulty[g] ?? 0.3;
          return (
            <article data-selected={selected===g} className="card level-card game-theme" key={g} data-game={g} aria-labelledby={`level-${g}`}>
              <div className="level-cover" tabIndex={0} aria-label={info.name+" 封面，按空白鍵播放動畫"} onPointerMove={e=>{
                if(e.pointerType!=='mouse')return;
                const b=e.currentTarget.getBoundingClientRect();
                e.currentTarget.style.setProperty('--tilt',((e.clientX-b.left)/b.width-.5)*7+'deg')
              }} onPointerLeave={e=>e.currentTarget.style.setProperty('--tilt','0deg')}>
                <SilkCover game={g}/>
                <div className="level-cover-title">
                  <div>
                    <p>{info.exercise}</p>
                    <h2 id={`level-${g}`}>{info.name}</h2>
                  </div>
                  <span className="badge">Lv {levelOf(d)}</span>
                </div>
              </div>
              <div className="level-details">
                <p>{info.howTo}</p>
                {rec.game === g && <p className="level-recommendation small">今天推薦：{rec.reason}</p>}
                {info.needsPostureCamera && <p className="muted small">需要側拍鏡頭</p>}
                <button
                  className="btn level-start"
                  disabled={!!blocked||limited}
                  onClick={() => {
                    unlockAudio();
                    if(document.startViewTransition&&!document.documentElement.classList.contains('quiet')&&!matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(()=>onPick(g));
                    else onPick(g);
                  }}
                >
                  開始<span aria-hidden="true">→</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function formatProgress(kind: string, v: number): string {
  if (kind === 'performance') return `${Math.round(v * 100)}%`;
  if (kind === 'minutes') return `${Math.floor(v)} 分`;
  return String(v);
}

function SessionRunner({ data, game, onExit,again }: { again:()=>void; data: UserData; game: GameId; onExit: () => void }) {
  const { profile, uid, sessions } = data;
  const input = useDevice((s) => s.kind);
  const kind = game==='chinTuck' && input!=='ble'?'camera':input;
  const ndiBand = data.latestScreening?.ndi?.band ?? null;
  const [flow, setFlow] = useState<SessionFlowState>(() =>
    startSession({
      difficulty: profile.difficulty[game] ?? 0.3,
      cap: difficultyCap({ ndiBand }),
      redFlagPositive: !!profile.latestScreening?.redFlagPositive,
    }),
  );
  const [quick, setQuick] = useState<Record<string, boolean>>({});
  useEffect(()=>{window.scrollTo(0,0)},[flow.step]);
  const [showIntro, setShowIntro] = useState(true);
  const [graphicsMode, setGraphicsMode] = useState<GraphicsMode>('auto');
  const [skinDays, setSkinDays] = useState(data.trainingDays[game] ?? 0);
  const [skin, setSkin] = useState(() => availableSkin(profile.skins?.[game], skinDays));
  const [newSkins, setNewSkins] = useState<SkinTier[]>([]);
  const [skinPending, setSkinPending] = useState(false);
  const [skinError, setSkinError] = useState('');
  const [pain, setPain] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<(ApplySessionResult & { retest: boolean }) | null>(null);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (flow.step !== 'painAfter') return;

    if (game === 'relocation') {
      beep('done');
      speak('訓練已結束，可以張開眼睛', {kind:'safety'});
      return stopVoice;
    }
  }, [game, flow.step]);

  const config = useMemo(
    () => ({
      game,
      graphicsMode,
      skin,
      difficulty: flow.difficultyBefore,
      romProfile: romProfileFrom(profile.latestScreening?.romProfile),
      durationSec: GAME_INFO[game].defaultDurationSec,
      source: kind ?? 'mock',
      seed: `${uid}|${taipeiDate(new Date())}|${sessions.length}`,
    }),
    // 只在進入遊戲階段時建立一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flow.step === 'play', graphicsMode, skin],
  );

  const equipSkin = async (tier: SkinTier) => {
    if (skinPending || availableSkin(tier, skinDays) !== tier) return;
    setSkinPending(true);
    setSkinError('');
    try {
      await getRepo().updateProfile(uid, { skins: { [game]: tier } });
      setSkin(tier);
    } catch (e) {
      setSkinError(`造型套用失敗：${notice(e)}`);
    } finally {
      setSkinPending(false);
    }
  };

  const save = async (state: SessionFlowState) => {
    const rec = sessionRecord(state);
    if (!rec || !state.result) return;
    const now = new Date();
    const gameHistory = sessions.filter((s) => s.game === game).reverse();
    const applied = applySession(profile.progress, state.result, rec.difficultyBefore, now, {
      sessionCount: sessions.length + 1,
      gamesPlayed: [...new Set([...sessions.map((s) => s.game), game])],
    });
    const retest = shouldRetestRom([
      ...gameHistory.map((s) => ({ difficulty: s.difficultyBefore, performance: s.performance })),
      { difficulty: rec.difficultyBefore, performance: rec.performance },
    ]);
    const { imu } = currentImu();
    const session: NewSession = {
      schemaVersion: SCHEMA_VERSION,
      algoVersion: ALGO_VERSION,
      source: kind ?? 'mock',
      imu:kind==='camera'?'camera':imu,
      mount: kind==='camera'?'not-needed':poseHub.mountState,
      createdAt: now.toISOString(),
      game,
      durationSec: rec.durationSec,
      difficultyBefore: rec.difficultyBefore,
      difficultyAfter: rec.difficultyAfter,
      performance: Math.round(rec.performance * 1000) / 1000,
      score: rec.score,
      xp: applied.xpGained,
      painBefore: rec.painBefore,
      painAfter: rec.painAfter,
      stoppedEarly: rec.stoppedEarly,
      metrics: rec.metrics,
    };
    try {
      const saved = await getRepo().addSession(uid, session, { progress: applied.progress, difficulty: { [game]: rec.difficultyAfter } });
      setSkinDays(saved.daysAfter);
      setNewSkins(SKIN_TIERS.filter((tier) => saved.daysBefore < tier && saved.daysAfter >= tier));
    } catch (e) {
      setSaveError(`紀錄沒有存成功：${notice(e)}`);
      return;
    }
    setOutcome({ ...applied, retest });
  };

  const info = GAME_INFO[game];

  return (
    <div>
      <div className="row no-print" style={{ marginBottom: 12 }}>
        {flow.step !== 'play' && (
          <button className="btn ghost" onClick={onExit}>
            ← 回到遊戲列表
          </button>
        )}
      </div>

      {flow.step === 'blocked' && (
        <div className="card">
          <h2>先暫停訓練</h2><VoiceControls text={copy.blocked} kind="safety" auto/>
          <div className="alert danger">{flow.blockedReasons.join('；')}</div>
          <p>出現新的手臂麻木無力或轉頭頭暈時，請先就醫確認，今天不要做頸部運動。</p>
        </div>
      )}

      {flow.step === 'quickCheck' && showIntro && (
        <GameIntro game={game} graphicsMode={graphicsMode} onGraphicsModeChange={setGraphicsMode}
          skin={skin} skinDays={skinDays} skinPending={skinPending} skinError={skinError}
          onSkinChange={(tier) => void equipSkin(tier)} onContinue={() => {setShowIntro(false);window.scrollTo(0,0)}} />
      )}

      {flow.step === 'quickCheck' && !showIntro && (
        <div className="card">
          <h2>{info.name}・開始前的安全確認</h2>
          <YesNoList questions={QUICK_CHECK_QUESTIONS} answers={quick} onChange={setQuick} onDone={()=>setFlow(answerQuickCheck(flow,quick))} />
        </div>
      )}

      {flow.step === 'painBefore' && (
        <div className="card">
          {game === 'chinTuck' && (
            <figure className="chin-tuck-demo">
              <svg viewBox="0 0 160 100" aria-hidden="true">
                <path d="M35 91q2-18 22-19l8-4v-9q-7-9-7-20c0-13 9-24 23-24 14 0 23 9 23 22l8 11-8 3-2 10q-1 5-12 4l1 11q18 2 26 15" fill="none" stroke="var(--text-2)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M134 60h-19m7-7-7 7 7 7" fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <figcaption>頭保持水平，下巴向後收。</figcaption>
            </figure>
          )}
          <PainScale value={pain} onChange={setPain} label="開始前，頸部的疼痛是幾分？" />
          <button
            className="btn primary big"
            style={{ marginTop: 16 }}
            disabled={pain === null}
            onClick={() => {
              unlockAudio();
              setFlow(setPainBefore(flow, pain!));
              setPain(null);
            }}
          >
            開始遊戲
          </button>
        </div>
      )}

      {flow.step === 'rest' && (
        <div className="card">
          <h2>今天先休息比較好</h2>
          <div className="alert warn">疼痛 {flow.painBefore} 分偏高，建議今天休息、熱敷或做輕鬆的伸展；持續疼痛請諮詢專業人員。</div>
          <div className="row">
            <button className="btn primary" onClick={onExit}>
              好，今天休息
            </button>
            <button className="btn" onClick={() => setFlow(continueDespitePain(flow))}>
              我仍想做輕量練習
            </button>
          </div>
        </div>
      )}

      {flow.step === 'play' && <GamePlay config={config} onEnd={(r) => setFlow(finishGame(flow, r))} onExit={onExit} />}

      {flow.step === 'painAfter' && (
        <div className="card">
          {game==='relocation'&&<p>訓練已結束，可以張開眼睛</p>}
          {flow.result && (
            <p>
              這局表現 <b>{Math.round(flow.result.performance * 100)}%</b>・分數 {flow.result.score}
              {flow.result.stoppedEarly ? '（提前結束）' : ''}
            </p>
          )}
          <PainScale value={pain} onChange={setPain} label="結束後，頸部的疼痛是幾分？" />
          <button
            className="btn primary big"
            style={{ marginTop: 16 }}
            disabled={pain === null}
            onClick={() => {
              const next = setPainAfter(flow, pain!);
              setFlow(next);
              void save(next);
            }}
          >
            完成
          </button>
        </div>
      )}

      {flow.step === 'done' && (
        <div className="card result-panel game-theme" data-game={game}>
          <h2 className="success-title">完成！</h2><p>{copy.gameDone}</p><VoiceControls text={copy.gameDone} kind="completion" auto/>
          {flow.result&&<p className="scoreline">{info.name}　{flow.result.score} 分 · {Math.round(flow.result.performance*100)}%　{flow.result.stoppedEarly?'提前結束':''}</p>}
          {!outcome&&!saveError&&<p role="status">正在儲存本次紀錄…</p>}
          {saveError && <div className="alert warn">{saveError}</div>}
          {flow.painIncreased && <div className="alert warn">疼痛比開始前高 2 分以上，下次會自動降低難度。今天請多休息；疼痛持續請諮詢專業人員。</div>}
          {outcome && (
            <div className="row" style={{ gap: 32, margin: '12px 0' }}>
              <div className="stat">
                <span className="value">+{outcome.xpGained}</span>
                <span className="label">經驗值</span>
              </div>
              <div className="stat">
                <span className="value">Lv {outcome.progress.level}</span>
                <span className="label">{outcome.leveledUp ? '升級了！' : '等級'}</span>
              </div>
              <div className="stat">
                <span className="value">{outcome.progress.streak}</span>
                <span className="label">連續天數</span>
              </div>
              <div className="stat">
                <span className="value">Lv {levelOf(flow.difficultyAfter ?? flow.difficultyBefore)}</span>
                <span className="label">下次難度</span>
              </div>
            </div>
          )}
          {outcome && outcome.newBadges.length > 0 && (
            <p>
              獲得徽章：
              {outcome.newBadges.map((id) => (
                <span key={id} className="badge green" style={{ marginRight: 6 }}>
                  {badgeById(id)?.name ?? id}
                </span>
              ))}
            </p>
          )}
          {outcome?.retest && <div className="alert info">你已經連續在高難度表現很好，建議重新做一次篩檢量活動度，遊戲的目標範圍會跟著擴大。</div>}
          {newSkins.length > 0 && (
            <section className="skin-rewards" aria-labelledby="skin-rewards-heading">
              <h3 id="skin-rewards-heading">已解鎖造型</h3>
              {newSkins.map((tier) => (
                <div className="row" key={tier}>
                  <SkinSwatch game={game} tier={tier} />
                  <strong>{SKINS[game][tier].name}</strong>
                  <button className="btn" disabled={skinPending || skin === tier} onClick={() => void equipSkin(tier)}>
                    {skin === tier ? '已套用' : '立即套用'}
                  </button>
                </div>
              ))}
              {skinError && <p className="alert warn small" role="alert">{skinError}</p>}
            </section>
          )}
          <div className="row">
            <button className="btn primary" disabled={skinPending||!outcome||!!saveError} onClick={again}>
              再玩一局
            </button>
            <Link className="btn" to="/progress">
              看進度與 AI 教練
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
