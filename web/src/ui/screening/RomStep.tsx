import {notice} from '../notice';
import {CountCue} from '../components/CountCue';
import {useDevice} from '../../state/device';
import {DeviceStatus} from '../FlowHead';
import {VoiceControls} from '../../voice/Controls';
// 頸椎活動度量測畫面。流程邏輯在 RomTest，這裡只負責顯示、按鈕與（選配的）鏡頭肩膀檢查。
import { useEffect, useMemo, useRef, useState } from 'react';
import { LM, PostureCamera } from '../../devices/camera/posture';
import { ROM_LABEL, ROM_SPEECH } from '../../i18n/zh-TW';
import type { RomDirection } from '../../screening/normative';
import { ROM_FLAG_TEXT, RomTest, type RomTrial } from '../../screening/rom/romMachine';
import { scoreRom, type RomResult } from '../../screening/rom/romScoring';
import { checkTrunk, type ShoulderPair } from '../../screening/rom/trunkCheck';
import { useSettings } from '../../state/settings';
import { ProgressBar, StopButton } from '../components/common';
import { useEscape, useMachine } from '../hooks';

export interface RomStepResult {
  result: RomResult;
  trials: RomTrial[];
  skipped: RomDirection[];
  trunkChecked: boolean;
}

export function RomStep({ onDone, onStop }: { onDone: (r: RomStepResult) => void; onStop: () => void }) {
  const signal=useDevice(s=>s.status.state==="streaming");
  const test = useMemo(() => new RomTest(), []);
  const [trunkCam, setTrunkCam] = useState(false);
  const [camError, setCamError] = useState('');
  const baseline = useRef<ShoulderPair | null>(null);
  const cameraDeviceId = useSettings((s) => s.cameraDeviceId);

  const { view, send } = useMachine(test, {
    onEffects: (fx) => {
      // 歸零時順便記下肩膀基準
      if (fx.some((e) => e.type === 'tare')) baseline.current = null;
    },
  });

  // 選配：鏡頭檢查肩膀或軀幹代償
  useEffect(() => {
    if (!trunkCam || view?.phase === 'done') return;
    const controller = new AbortController();
    const cam = new PostureCamera(cameraDeviceId);
    setCamError('');
    let unsub = () => {};
    cam
      .start(controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        unsub = cam.onFrame((f) => {
          const lm = f.landmarks;
          if (!lm) return;
          const l = lm[LM.leftShoulder];
          const r = lm[LM.rightShoulder];
          if ((l.visibility ?? 0) < 0.6 || (r.visibility ?? 0) < 0.6) return;
          const pair: ShoulderPair = {
            left: { x: l.x * f.width, y: l.y * f.height },
            right: { x: r.x * f.width, y: r.y * f.height },
          };
          const phase = test.view.phase;
          if (phase === 'countdown' && !baseline.current) baseline.current = pair;
          if ((phase === 'moving' || phase === 'return') && baseline.current) {
            if (checkTrunk(baseline.current, pair).compensated) test.reportTrunkCompensation();
          }
        });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setCamError(notice(e,'無法開啟鏡頭，請檢查權限或關閉其他使用鏡頭的程式再試。'));
        setTrunkCam(false);
      });
    return () => {
      controller.abort();
      unsub();
      cam.stop();
    };
  }, [trunkCam, cameraDeviceId, test, view?.phase === 'done']);

  const stop = () => {
    send('STOP');
    onStop();
  };
  useEscape(stop);

  if (!view) return null;
  const dir = view.direction;
  const total = test.config.directions.length;

  if (view.phase === 'done') {
    const result = scoreRom(view.trials, view.skipped);
    return (
      <div className="card">
        <h2 className="success-title">活動度量測完成</h2>
        <div className="table-scroll"><RomResultTable result={result} /></div>
        <button className="btn primary big" style={{ marginTop: 16 }} onClick={() => onDone({ result, trials: view.trials, skipped: view.skipped, trunkChecked: trunkCam })}>
          下一步
        </button>
      </div>
    );
  }

  const elapsed = view.lastT - view.phaseStart;
  const countdownTotal = view.rep === 0 && view.extraUsed === 0 ? test.config.firstCountdownMs : test.config.repCountdownMs;
  const repLabel = view.rep === 0 ? '練習' : `第 ${view.rep} 次（共 ${test.config.measuredReps} 次）`;

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>頸椎活動度</h2>
        <span className="muted">
          方向 {Math.min(view.dirIndex + 1, total)} / {total}
        </span>
      </div>
      <ProgressBar value={view.progress} />
      <div className="row"><DeviceStatus/>{signal&&<VoiceControls text={view.phase==='instruct'&&dir?ROM_SPEECH[dir]:undefined} kind="action"/>}</div>

      <div className="stage" data-phase={view.phase} style={{ marginTop: 16 }}>
        {view.phase === 'instruct' && dir && (
          <>
            <svg className="demo-neck" viewBox="0 0 140 104" aria-hidden="true">
            <path d="M15 98 Q16 82 60 76L60 62M80 62V76Q125 82 125 98" fill="none" stroke="currentColor" strokeWidth="3"/>
            <g className={dir}><ellipse cx="70" cy="39" rx="24" ry="30" fill="var(--surface)" stroke="currentColor" strokeWidth="3"/><path d="M59 34h3m16 0h3M70 36v10h5" stroke="currentColor" strokeWidth="3" fill="none"/></g>
            </svg><div className="muted">下一個方向</div>
            <div key={dir} className="big-number" style={{ fontSize: '2.4rem' }}>{ROM_LABEL[dir]}</div>
            <p className="instruction">{ROM_SPEECH[dir]}</p>
            <p className="muted">先練習 1 次，再正式量 3 次。動作慢慢做，到底停住，聽到提示音再回正中。會痛就停在會痛之前。</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary big" disabled={!signal} onClick={() => send('START')}>
                開始
              </button>
              <button className="btn" onClick={() => send('SKIP')}>
                略過這個方向
              </button>
            </div>
          </>
        )}
        {view.phase === 'neutral' && (
          <>
            <p className="instruction">看正前方，保持不動</p>
            <p className="muted">背靠椅背、雙手放在大腿上</p>
          </>
        )}
        {view.phase === 'countdown' && (
          <>
            <div className="muted">{repLabel}</div>
            {signal&&<CountCue value={Math.max(1,Math.ceil((countdownTotal-elapsed)/1000))} fraction={1-elapsed/countdownTotal}/>}
          </>
        )}
        {view.phase === 'moving' && dir && (
          <>
            <div className="muted">{repLabel}</div>
            <p className="instruction">{ROM_SPEECH[dir]}</p>
            <div className="big-number">{Math.max(0, view.current).toFixed(0)}°</div>
          </>
        )}
        {view.phase === 'return' && <p className="instruction">很好，慢慢回到正中</p>}
        {view.lastTrial && view.phase !== 'moving' && view.phase !== 'instruct' && view.lastTrial.direction === dir && (
          <p className="muted" style={{ marginTop: 16 }}>
            上一次：{view.lastTrial.value.toFixed(0)}°
            {view.lastTrial.practice ? '（練習）' : ''}
            {view.lastTrial.flags.length > 0 && `・無效：${view.lastTrial.flags.map((f) => ROM_FLAG_TEXT[f]).join('、')}`}
          </p>
        )}
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <label className="row">
          <input type="checkbox" checked={trunkCam} onChange={(e) => setTrunkCam(e.target.checked)} />
          用正面鏡頭檢查肩膀有沒有跟著動（建議；鏡頭要拍到兩邊肩膀）
        </label>
        {camError && <div className="alert warn small">{camError}</div>}
      </div>

      <StopButton onStop={stop} />
    </div>
  );
}

export function RomResultTable({ result }: { result: RomResult }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th>方向</th>
          <th className="num">平均</th>
          <th className="num">最大</th>
          <th className="num">達常模</th>
          <th>備註</th>
        </tr>
      </thead>
      <tbody>
        {(Object.keys(result.directions) as RomDirection[]).map((d) => {
          const r = result.directions[d];
          return (
            <tr key={d}>
              <td>{ROM_LABEL[d]}</td>
              <td className="num">{r.mean !== null ? `${r.mean.toFixed(0)}°` : '—'}</td>
              <td className="num">{r.max !== null ? `${r.max.toFixed(0)}°` : '—'}</td>
              <td className="num">{r.pctNorm !== null ? `${r.pctNorm.toFixed(0)}%` : '—'}</td>
              <td className="small muted">
                {r.skipped ? '略過' : ''}
                {r.inconsistent ? '三次差距大' : ''}
                {r.invalidCount > 0 ? `無效 ${r.invalidCount} 次` : ''}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={5} className="small muted">
            左右差：側彎 {fmtAsym(result.asymmetry.lateral)}、旋轉 {fmtAsym(result.asymmetry.rotation)}
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function fmtAsym(a: RomResult['asymmetry']['lateral']): string {
  if (!a) return '—';
  return `${a.diffDeg.toFixed(0)}°（${a.diffPct.toFixed(0)}%）${a.flagged ? '，不對稱' : ''}`;
}
