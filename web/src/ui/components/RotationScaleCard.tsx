// 旋轉刻度檢查（到貨驗收）：盒子直立貼著書的一邊歸零，轉 90° 貼另一邊，重複 3 次，算出修正係數。
// MPU6050 的陀螺儀刻度誤差可達 ±3%（規格書），採購前模擬算出 ±2% 以內 ROM 才合格（docs/hardware/00-design-budget.md）。
import { useState } from 'react';
import { mean } from '../../core/math/filters';
import { poseHub } from '../../core/pose/PoseHub';
import { ACCEPTANCE } from '../../devices/acceptance';
import { useSettings } from '../../state/settings';

const TARGET_DEG = 90;
const REPEATS = 3;
const SCALE_LIMIT_PCT = ACCEPTANCE.scalePct;

export function RotationScaleCard() {
  const scale = useSettings((s) => s.headbandRotationScale);
  const setSettings = useSettings((s) => s.set);
  const [readings, setReadings] = useState<number[]>([]);
  const [armed, setArmed] = useState(false);

  const zero = () => {
    if (poseHub.tare()) setArmed(true);
  };
  const record = () => {
    const a = poseHub.latest();
    if (!a) return;
    // 記錄未修正的值，才能算出新的係數
    const raw = Math.abs(a.rotation) / (poseHub.rotationScale || 1);
    setReadings((r) => [...r, raw].slice(-REPEATS));
    setArmed(false);
  };

  const avg = readings.length ? mean(readings) : null;
  const errPct = avg ? (avg / TARGET_DEG - 1) * 100 : null;
  const k = avg ? TARGET_DEG / avg : null;

  return (
    <div className="card">
      <h2>旋轉刻度檢查（到貨驗收）</h2>
      <p className="small">
        MPU6050 的陀螺儀刻度誤差最多 ±3%，轉頭 80° 可能差 2.4°。採購前模擬算出刻度誤差在 ±{SCALE_LIMIT_PCT}% 以內才合格，超過就在這裡修正。先在頭上做完裝戴校正。
      </p>
      <ol className="small">
        <li>把盒子直立放在桌上（和戴在頭上同一個方向），一面貼緊硬皮書的一邊，按「① 歸零」。</li>
        <li>不要抬起盒子，轉 90° 讓同一面貼緊書的另一邊（直角），按「② 記錄」。</li>
        <li>重複 {REPEATS} 次，用平均值算修正係數。</li>
      </ol>
      <div className="row">
        <button className="btn" onClick={zero}>
          ① 歸零
        </button>
        <button className="btn" disabled={!armed} onClick={record}>
          ② 記錄
        </button>
        <span className="small">已記錄：{readings.length ? readings.map((r) => `${r.toFixed(1)}°`).join('、') : '—'}</span>
      </div>
      {avg !== null && errPct !== null && (
        <div className={`alert ${Math.abs(errPct) > SCALE_LIMIT_PCT ? 'warn' : 'info'}`} style={{ marginTop: 12 }}>
          平均 {avg.toFixed(2)}°，刻度誤差 {errPct >= 0 ? '+' : ''}
          {errPct.toFixed(1)}%（合格範圍 ±{SCALE_LIMIT_PCT}%）。
          {readings.length < REPEATS && ` 再做 ${REPEATS - readings.length} 次。`}
        </div>
      )}
      <div className="row" style={{ marginTop: 12 }}>
        <button
          className="btn primary"
          disabled={readings.length < REPEATS || k === null}
          onClick={() => k !== null && setSettings({ headbandRotationScale: Math.round(k * 10000) / 10000 })}
        >
          套用修正係數{k !== null ? ` ${k.toFixed(4)}` : ''}
        </button>
        <button className="btn" onClick={() => setSettings({ headbandRotationScale: 1 })}>
          重設為 1
        </button>
        <span className="muted small">目前的係數：{scale.toFixed(4)}</span>
      </div>
    </div>
  );
}
