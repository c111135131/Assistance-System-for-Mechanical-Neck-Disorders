// 篩檢流程：完整篩檢（紅旗 → 疼痛與 NDI → 活動度 → 閉眼歸位 → 頭部前傾 → 報告）或快速姿勢檢查（只量 CVA）。
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { poseHub } from '../../core/pose/PoseHub';
import { getRepo, useCurrentUser } from '../../data';
import type { CvaResult } from '../../screening/cva/cvaGeometry';
import { DEFAULT_CLINICAL_CONFIG } from '../../screening/normative';
import type { RedFlagResult } from '../../screening/redFlags';
import { buildSummary, type ScreeningSummary } from '../../screening/report';
import { useDevice } from '../../state/device';
import { useSettings } from '../../state/settings';
import { Disclaimer, ProgressBar } from '../components/common';
import { unlockAudio } from '../feedback';
import { buildScreeningRecord, currentImu, type ScreeningParts } from '../records';
import { CvaStep } from '../screening/CvaStep';
import { JpeStep, type JpeStepResult } from '../screening/JpeStep';
import { PainNdiStep, type PainNdiResult } from '../screening/PainNdiStep';
import { RedFlagStop, RedFlagsStep } from '../screening/RedFlagsStep';
import { ReportView } from '../screening/ReportView';
import { RomStep, type RomStepResult } from '../screening/RomStep';

type Step = 'intro' | 'redFlags' | 'pain' | 'device' | 'rom' | 'jpe' | 'cva' | 'saving' | 'report' | 'stopped';

const FULL_STEPS: Step[] = ['redFlags', 'pain', 'device', 'rom', 'jpe', 'cva', 'report'];
const STEP_LABEL: Partial<Record<Step, string>> = {
  redFlags: '安全檢查',
  pain: '疼痛與問卷',
  device: '確認裝置',
  rom: '活動度',
  jpe: '閉眼歸位',
  cva: '頭部前傾',
  report: '報告',
};

export function ScreeningPage() {
  const [params] = useSearchParams();
  const quick = params.get('mode') === 'posture';
  const navigate = useNavigate();
  const user = useCurrentUser();
  const status = useDevice((s) => s.status);
  const settings = useSettings();
  const [step, setStep] = useState<Step>('intro');
  const [redFlags, setRedFlags] = useState<RedFlagResult | null>(null);
  const [pain, setPain] = useState<PainNdiResult | null>(null);
  const [rom, setRom] = useState<RomStepResult | null>(null);
  const [jpe, setJpe] = useState<JpeStepResult | null>(null);
  const [report, setReport] = useState<{ summary: ScreeningSummary; createdAt: Date; cva: CvaResult | null } | null>(null);
  const [saveError, setSaveError] = useState('');

  const live = status.state === 'streaming' || status.state === 'stale';

  const finish = async (cva: CvaResult | null, overrides: Partial<{ redFlags: RedFlagResult }> = {}) => {
    setStep('saving');
    const rf = overrides.redFlags ?? redFlags;
    const { kind, imuName } = currentImu();
    const cfg = { ...DEFAULT_CLINICAL_CONFIG, cvaCutoffDeg: settings.cvaCutoffDeg, jpeCutoffDeg: settings.jpeCutoffDeg };
    const summary = buildSummary(
      {
        source: kind,
        imu: imuName,
        headbandVerified: settings.headbandVerified,
        mount: poseHub.mountState,
        redFlags: rf,
        nprs: pain?.nprs ?? null,
        ndi: pain?.ndi ?? null,
        ndiSkipped: pain !== null && pain.ndi === null,
        rom: rom?.result ?? null,
        jpe: jpe?.result ?? null,
        cva,
      },
      cfg,
    );
    const parts: ScreeningParts = {
      kind: quick ? 'postureOnly' : 'full',
      redFlags: rf,
      nprs: pain?.nprs ?? null,
      ndi: pain?.ndi ?? null,
      rom: rom ? { result: rom.result, trials: rom.trials } : null,
      jpe: jpe ? { result: jpe.result, trials: jpe.trials } : null,
      cva,
    };
    const createdAt = new Date();
    try {
      if (user) await getRepo().addScreening(user.uid, buildScreeningRecord(parts, summary, createdAt));
      setSaveError('');
    } catch (e) {
      setSaveError(`紀錄沒有存成功：${(e as Error).message}`);
    }
    setReport({ summary, createdAt, cva });
    setStep(rf?.positive ? 'stopped' : 'report');
  };

  const stopAll = () => {
    window.speechSynthesis?.cancel();
    setStep('intro');
    navigate('/');
  };

  const stepIndex = FULL_STEPS.indexOf(step);

  return (
    <div>
      <h1>{quick ? '快速姿勢檢查' : '頸部篩檢'}</h1>
      {!quick && stepIndex >= 0 && (
        <div className="card no-print" style={{ padding: 12 }}>
          <div className="row small muted" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            {FULL_STEPS.map((s, i) => (
              <span key={s} style={{ fontWeight: i === stepIndex ? 700 : 400, color: i === stepIndex ? 'var(--primary)' : undefined }}>
                {i + 1}. {STEP_LABEL[s]}
              </span>
            ))}
          </div>
          <ProgressBar value={stepIndex / (FULL_STEPS.length - 1)} />
        </div>
      )}

      {step === 'intro' && (
        <div className="card stack">
          {quick ? (
            <>
              <p>只量頭部前傾角（CVA），約 3 分鐘。需要一個能從側面拍到你的鏡頭。</p>
              <p className="muted small">想知道活動度、位置感與疼痛影響，請做完整篩檢。</p>
            </>
          ) : (
            <>
              <p>完整篩檢約 10–15 分鐘，依序是：安全檢查、疼痛與日常失能問卷、頸椎活動度、閉眼歸位測驗、頭部前傾角。每一項都可以略過，任何時候按「停止」或 Esc 都能結束。</p>
              <p className="muted small">活動度與閉眼測驗需要頭部角度來源（頭帶、鏡頭或模擬）；頭部前傾角需要能從側面拍到你的鏡頭。</p>
            </>
          )}
          <Disclaimer />
          <div className="row">
            <button
              className="btn primary big"
              onClick={() => {
                unlockAudio();
                setStep(quick ? 'cva' : 'redFlags');
              }}
            >
              開始
            </button>
            <Link className="btn" to={quick ? '/screening' : '/screening?mode=posture'}>
              {quick ? '改做完整篩檢' : '只想量姿勢？做快速姿勢檢查'}
            </Link>
          </div>
        </div>
      )}

      {step === 'redFlags' && (
        <RedFlagsStep
          onDone={(r) => {
            setRedFlags(r);
            if (r.positive) void finish(null, { redFlags: r });
            else setStep('pain');
          }}
        />
      )}

      {step === 'pain' && (
        <PainNdiStep
          onDone={(r) => {
            setPain(r);
            setStep('device');
          }}
        />
      )}

      {step === 'device' && (
        <div className="card stack">
          <h2>確認頭部角度來源</h2>
          {live ? (
            <>
              <div className="alert info">已連線：{poseHub.source?.label}。{poseHub.source?.caps.needsMountCalibration && poseHub.mountState !== 'calibrated' ? '建議先到「裝置」頁做一次裝戴校正。' : ''}</div>
              <p>請坐有靠背的椅子，背貼椅背、雙腳踩地、雙手放在大腿上，量測過程中軀幹不要動。</p>
              <div className="row">
                <button className="btn primary big" onClick={() => setStep('rom')}>
                  開始量活動度
                </button>
                <Link className="btn" to="/device">
                  到裝置頁校正
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="alert warn">還沒有頭部角度來源。請先到「裝置」頁連線頭帶，或選擇鏡頭／模擬，再回到這裡。</div>
              <div className="row">
                <Link className="btn primary" to="/device">
                  前往裝置頁
                </Link>
                <button className="btn" onClick={() => setStep('cva')}>
                  略過活動度與閉眼測驗
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {step === 'rom' && (
        <RomStep
          onDone={(r) => {
            setRom(r);
            setStep('jpe');
          }}
          onStop={stopAll}
        />
      )}

      {step === 'jpe' && (
        <JpeStep
          onDone={(r) => {
            setJpe(r);
            setStep('cva');
          }}
          onSkip={() => setStep('cva')}
          onStop={stopAll}
        />
      )}

      {step === 'cva' && <CvaStep onDone={(c) => void finish(c)} onSkip={() => void finish(null)} onStop={stopAll} />}

      {step === 'saving' && <div className="alert info">正在整理報告…</div>}

      {step === 'stopped' && redFlags && (
        <>
          <RedFlagStop result={redFlags} />
          {saveError && <div className="alert warn">{saveError}</div>}
        </>
      )}

      {step === 'report' && report && (
        <>
          {saveError && <div className="alert warn">{saveError}</div>}
          <ReportView summary={report.summary} createdAt={report.createdAt} details={{ rom: rom?.result, jpe: jpe?.result, cva: report.cva, nprs: pain?.nprs }} />
          <div className="row no-print">
            <Link className="btn primary big" to="/train">
              開始訓練
            </Link>
            <Link className="btn" to="/progress">
              看進度
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
