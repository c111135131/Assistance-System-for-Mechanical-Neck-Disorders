import {VoiceControls} from '../../voice/Controls';
// 頭帶兩步裝戴校正：正中靜止 1.5 秒 → 低頭停住 1 秒。成功後自動記住，下次沿用。
import { useEffect, useRef, useState } from 'react';
import { poseHub } from '../../core/pose/PoseHub';
import { DEG, angleBetween, type Quat } from '../../core/math/quat';
import { useDevice } from '../../state/device';
import { beep, speak } from '../feedback';

type Step = 'idle' | 'neutral' | 'nod' | 'done' | 'failed';

const REASON: Record<string, string> = {
  'nod-too-small': '低頭的幅度不夠（至少 20°），請再低一點並停住',
  'axis-not-horizontal': '偵測到的是轉頭或歪頭，請「只」往下點頭',
};

export function MountWizard({ onDone }: { onDone?: () => void }) {
  const [step, setStep] = useState<Step>('idle');
  const [message, setMessage] = useState('');
  const [failures, setFailures] = useState(0);
  const neutral = useRef<Quat | null>(null);
  const refreshMount = useDevice((s) => s.refreshMount);

  useEffect(() => {
    if (step !== 'neutral' && step !== 'nod') return;
    const started = performance.now();
    const id = setInterval(() => {
      if (step === 'neutral') {
        const q = poseHub.captureStillRaw(1500, 2);
        if (q) {
          neutral.current = q;
          beep('ok');
          speak('現在慢慢低頭，下巴往胸口靠，停住');
          setStep('nod');
        } else if (performance.now() - started > 10000) {
          setMessage('一直偵測不到靜止，請把頭放穩、看正前方');
        }
        return;
      }
      // nod：等到離開正中超過 20° 並靜止 1 秒
      const q = poseHub.captureStillRaw(1000, 2);
      if (!q || !neutral.current) return;
      if (angleBetween(neutral.current, q) * DEG < 15) return;
      const r = poseHub.finishMount(neutral.current, q);
      if (r.ok) {
        beep('done');
        speak('校正完成',{kind:'completion'});
        setMessage(`校正完成：低頭 ${r.nodDeg.toFixed(0)}°，軸向偏差 ${r.axisTiltDeg.toFixed(0)}°`);
        setStep('done');
        refreshMount();
        poseHub.tare();
        onDone?.();
      } else {
        beep('warn');
        setFailures((f) => f + 1);
        setMessage(REASON[r.reason] ?? '校正失敗');
        setStep('failed');
      }
    }, 200);
    return () => clearInterval(id);
  }, [step, onDone, refreshMount]);

  const start = () => {
    setMessage('');
    neutral.current = null;
    speak('請看正前方，保持不動');
    setStep('neutral');
  };

  return (
    <div className="stack">
      <VoiceControls text={step==='neutral'?'請看正前方，保持不動':step==='nod'?'現在慢慢低頭，下巴往胸口靠，停住':step==='done'?'校正完成':'每次戴上頭帶先做一次：看正前方不動 1.5 秒，聽到提示音後慢慢低頭停住 1 秒。'}/>
      <p>
        每次戴上頭帶先做一次：<b>看正前方不動 1.5 秒</b>，聽到提示音後<b>慢慢低頭停住 1 秒</b>。系統會自動算出頭帶怎麼戴，所以盒子角度不必很準，但頭帶要戴緊、不能晃。
      </p>
      {step === 'neutral' && <div className="alert info">① 看正前方，保持不動…</div>}
      {step === 'nod' && <div className="alert info">② 慢慢低頭（約 30°），停住…</div>}
      {message && <div className={`alert ${step === 'done' ? 'info' : 'warn'}`}>{message}</div>}
      {step === 'failed' && failures >= 2 && (
        <div className="alert warn">
          已失敗 {failures} 次。目前先沿用{poseHub.mountState === 'stored' ? '上次的校正' : '預設戴法（盒子平貼後腦、↑UP 朝上）'}，量測可能有幾度誤差。
        </div>
      )}
      <div className="row">
        <button className="btn primary" onClick={start} disabled={step === 'neutral' || step === 'nod'}>
          {step === 'done' ? '重新校正' : step === 'failed' ? '再試一次' : '開始校正'}
        </button>
      </div>
    </div>
  );
}
