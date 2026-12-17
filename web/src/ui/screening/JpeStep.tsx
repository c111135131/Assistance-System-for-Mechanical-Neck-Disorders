import {useDevice} from '../../state/device';
import {copy} from '../../voice/catalog';
import {VoiceControls} from '../../voice/Controls';
// 閉眼歸位測驗畫面。閉眼期間畫面變暗、不顯示任何角度；全部做完才顯示結果，避免學習效應。
import { useMemo } from 'react';
import { JPE_FLAG_LABEL } from '../../i18n/zh-TW';
import { JpeTest, type JpeTrial } from '../../screening/jpe/jpeMachine';
import { scoreJpe, type JpeResult } from '../../screening/jpe/jpeScoring';
import { DEFAULT_CLINICAL_CONFIG } from '../../screening/normative';
import { useSettings } from '../../state/settings';
import { ProgressBar, StopButton } from '../components/common';
import { useEscape, useMachine } from '../hooks';

export interface JpeStepResult {
  result: JpeResult;
  trials: JpeTrial[];
}

const SIDE = { left: '左', right: '右' } as const;

export function JpeStep({
  onDone,
  onSkip,
  onStop,
}: {
  onDone: (r: JpeStepResult) => void;
  onSkip: () => void;
  onStop: () => void;
}) {
  const signal=useDevice(s=>s.status.state==="streaming");
  const test = useMemo(() => new JpeTest(), []);
  const { view, send } = useMachine(test);
  const voiceEnabled=useSettings(s=>s.voice&&s.actions&&s.volume>0);
  const jpeCutoffDeg = useSettings((s) => s.jpeCutoffDeg);
  const stop = () => {
    send('STOP');
    onStop();
  };
  useEscape(stop);
  if (!view) return null;

  if (view.phase === 'done') {
    const result = scoreJpe(view.trials, { ...DEFAULT_CLINICAL_CONFIG, jpeCutoffDeg });
    return (
      <div className="card">
        <h2 className="success-title">閉眼歸位測驗完成</h2>
        <div className="table-scroll"><JpeResultTable result={result} /></div>
        <button className="btn primary big" style={{ marginTop: 16 }} onClick={() => onDone({ result, trials: view.trials })}>
          下一步
        </button>
      </div>
    );
  }

  const dark = view.eyesClosed;
  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>閉眼歸位測驗</h2>
        <span className="muted">
          左 {view.done.left}・右 {view.done.right}（各 {test.config.trialsPerSide} 次）
        </span>
      </div>
      <ProgressBar value={view.progress} />{signal&&<VoiceControls text={view.phase==='instruct'?copy.jpe:undefined} kind="action"/>}
      <div className={`stage ${dark ? 'dark' : ''}`} style={{ marginTop: 16 }}>
        {view.phase === 'instruct' && (
          <>
            <p className="instruction">測驗頸部的位置感</p>
            <figure className="jpe-demo" aria-label="從上方看的動作示意，先看正中、閉眼後向一側轉頭、再回到自己感覺的正中">
              {['睜眼看正中', '閉眼向一側轉', '閉眼回到正中'].map((title, i) => (
                <div key={title}>
                  <svg viewBox="0 0 96 80" aria-hidden="true">
                    <path d="M48 4v62" stroke="var(--border)" strokeWidth="2" strokeDasharray="4 4" />
                    <path d="M23 67q25-12 50 0" fill="none" stroke="var(--text-2)" strokeWidth="3" strokeLinecap="round" />
                    <g transform={i === 1 ? 'rotate(45 48 44)' : undefined}>
                      <circle cx="48" cy="44" r="17" fill="var(--primary-soft)" stroke="var(--primary)" strokeWidth="2.5" />
                      <path d="m44 28 4-5 4 5" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                    {i === 0 && <circle cx="48" cy="8" r="4" fill="var(--primary)" />}
                    {i === 1 && <path d="M55 11q14 3 19 16m-8-3 8 3 2-8" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
                    {i === 2 && <path d="M73 27Q70 14 57 11m7-3-7 3 3 7" fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
                  </svg>
                  <span>{title}</span>
                </div>
              ))}
            </figure>
            {!voiceEnabled&&<p role="alert" className="alert warn">目前動作語音已關閉或音量為零。閉眼時無法看見提示，請先確認能聽見動作指令，或選擇略過這項。</p>}
            <ol style={{ textAlign: 'left', maxWidth: 520 }}>
              <li>睜眼看著畫面中央的圓點，保持不動。</li>
              <li>聽到「請閉上眼睛」就閉眼。</li>
              <li>聽提示把頭轉到一側底，再回到「你覺得的正中」，停住不動。</li>
              <li>聽到「可以張開眼睛」再張眼。左右交替，各 {test.config.trialsPerSide} 次。</li>
            </ol>
            <p className="muted small">過程中不會顯示你的誤差，全部做完才看結果。轉頭會頭暈的人請略過這項。</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary big" disabled={!signal} onClick={() => send('START')}>
                開始
              </button>
              <button className="btn" onClick={onSkip}>
                略過這項
              </button>
            </div>
          </>
        )}
        {view.phase === 'look_target' && (
          <>
            <svg width="120" height="120" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="40" fill="none" stroke="var(--primary)" strokeWidth="3" />
              <circle cx="60" cy="60" r="8" fill="var(--primary)" />
            </svg>
            <p className="instruction">看著圓點，保持不動</p>
          </>
        )}
        {dark && (
          <>
            <p className="instruction" style={{ color: '#cfd8d2' }}>
              {view.phase === 'close_eyes' && '請閉上眼睛'}
              {(view.phase === 'cue_turn' || view.phase === 'excursion') && view.side && `向${SIDE[view.side]}轉到底`}
              {(view.phase === 'cue_return' || view.phase === 'relocate') && '回到你覺得的正中，停住'}
            </p>
            <p style={{ color: '#7f8a84' }}>請保持閉眼</p>
          </>
        )}
        {view.phase === 'open_eyes' && <p className="instruction">可以張開眼睛了</p>}
      </div>
      <StopButton onStop={stop} />
    </div>
  );
}

export function JpeResultTable({ result }: { result: JpeResult }) {
  const rows = [
    { key: 'left', label: '向左轉後歸位', r: result.left },
    { key: 'right', label: '向右轉後歸位', r: result.right },
  ] as const;
  return (
    <table className="data">
      <thead>
        <tr>
          <th></th>
          <th className="num">平均誤差</th>
          <th className="num">偏向</th>
          <th className="num">穩定度（標準差）</th>
          <th>有效次數</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, label, r }) => (
          <tr key={key}>
            <td>{label}</td>
            <td className="num">{r.meanAE !== null ? `${r.meanAE.toFixed(1)}°` : '—'}</td>
            <td className="num">{r.ce !== null ? (r.ce >= 0 ? `不足 ${r.ce.toFixed(1)}°` : `超過 ${(-r.ce).toFixed(1)}°`) : '—'}</td>
            <td className="num">{r.ve !== null ? `${r.ve.toFixed(1)}°` : '—'}</td>
            <td>
              {r.validCount}
              {r.invalidCount > 0 ? `（無效 ${r.invalidCount}）` : ''}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={5} className="small muted">
            平均誤差超過 {result.cutoffDeg}° 視為位置感較差（Revel 1991 的切點）。無效原因：{Object.values(JPE_FLAG_LABEL).join('、')}。
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
