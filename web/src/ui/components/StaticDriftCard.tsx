// 靜置飄移測試（到貨驗收）：頭帶直立放在桌上 5 分鐘，量水平方向每分鐘飄幾度。
// 通過後 MPU6050 頭帶的閉眼歸位才判定燈號（screening/report.ts）。
import { useEffect, useRef, useState } from 'react';
import { poseHub } from '../../core/pose/PoseHub';
import { ACCEPTANCE, evaluateDrift, type DriftResult, type TimedDeg } from '../../devices/acceptance';
import { useSettings } from '../../state/settings';

export function StaticDriftCard() {
  const verified = useSettings((s) => s.headbandVerified);
  const lastDpm = useSettings((s) => s.headbandDriftDpm);
  const setSettings = useSettings((s) => s.set);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<DriftResult | null>(null);
  const points = useRef<TimedDeg[]>([]);

  useEffect(() => {
    if (!running) return;
    const t0 = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const a = poseHub.latest();
      // 記錄未修正刻度的旋轉角
      if (a) points.current.push({ t: now - t0, v: a.rotation / (poseHub.rotationScale || 1) });
      const s = (now - t0) / 1000;
      setElapsed(s);
      if (s >= ACCEPTANCE.durationS) {
        setRunning(false);
        const r = evaluateDrift(points.current);
        setResult(r);
        if (!r.moved && !r.tooShort) setSettings({ headbandDriftDpm: r.dpm, headbandVerified: r.pass });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [running, setSettings]);

  const start = () => {
    if (!poseHub.tare()) return;
    points.current = [];
    setResult(null);
    setElapsed(0);
    setRunning(true);
  };

  const live = running ? evaluateDrift(points.current) : null;

  return (
    <div className="card">
      <h2>靜置飄移測試（到貨驗收）</h2>
      <p className="small">
        MPU6050 沒有磁力計，水平方向會慢慢飄。採購前模擬算出飄移在每分鐘 {ACCEPTANCE.driftDegPerMin}° 以內，閉眼歸位的量測誤差才夠小；通過後，篩檢報告才會判定閉眼歸位的燈號。
      </p>
      <ol className="small">
        <li>頭帶直立放在桌上（和戴在頭上同方向），開機並完成校正後連線。</li>
        <li>按「開始」，{ACCEPTANCE.durationS / 60} 分鐘內不要碰頭帶或桌子。</li>
      </ol>
      <div className="row">
        {running ? (
          <button className="btn" onClick={() => setRunning(false)}>
            取消
          </button>
        ) : (
          <button className="btn primary" onClick={start}>
            開始（{ACCEPTANCE.durationS / 60} 分鐘）
          </button>
        )}
        {running && (
          <span className="small">
            {Math.floor(elapsed)} / {ACCEPTANCE.durationS} 秒，目前約 {live ? live.dpm.toFixed(1) : '—'} °/分
          </span>
        )}
        {!running && (
          <span className="muted small">
            {verified ? '已通過' : '尚未通過'}
            {lastDpm !== null ? `（上次 ${lastDpm.toFixed(1)} °/分）` : ''}
          </span>
        )}
      </div>
      {result && (
        <div className={`alert ${result.pass ? 'info' : 'warn'}`} style={{ marginTop: 12 }}>
          {result.moved
            ? '測試中頭帶被碰到了（偏離超過 2°），請重做。'
            : result.tooShort
              ? '資料不夠（連線中斷？），請重做。'
              : result.pass
                ? `通過：水平飄移 ${result.dpm.toFixed(1)} °/分（上限 ${ACCEPTANCE.driftDegPerMin}）。`
                : `沒通過：水平飄移 ${result.dpm.toFixed(1)} °/分，超過 ${ACCEPTANCE.driftDegPerMin}。先確認是直立放桌上開機、開機時沒有動，重開機後再測一次。`}
        </div>
      )}
    </div>
  );
}
