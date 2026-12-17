import {notice} from '../notice';
import {VoiceControls} from '../../voice/Controls';
// 頭部前傾角（CVA）：側拍 → 凍結畫面 → 拖曳耳屏與 C7 兩點微調 → 量 3 次取平均。
// 只存點的座標與角度，不存影像。使用者每次微調 C7 都會累積成擬合資料（本機）。
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { LM, PostureCamera, type PostureFrame } from '../../devices/camera/posture';
import { DEFAULT_C7_OFFSETS, estimateC7, fitC7Offsets, type C7Sample } from '../../screening/cva/c7Estimator';
import {
  cvaDeg,
  earShoulderAngleDeg,
  extractSide,
  measureCva,
  summarizeCva,
  type CvaMeasurement,
  type CvaResult,
  type Facing,
  type Pt,
} from '../../screening/cva/cvaGeometry';
import { useSettings } from '../../state/settings';
import { StopButton } from '../components/common';
import { speak } from '../feedback';
import { useEscape } from '../hooks';

const SAMPLES_KEY = 'neckrehab.c7samples';
const REPEATS = 3;
const SIDE_GUIDE = '請側身坐，讓耳朵和肩膀都入鏡';

function framingGuide(frame: PostureFrame): string {
  const visible = [LM.nose, LM.leftEar, LM.rightEar, LM.leftShoulder, LM.rightShoulder]
    .map((id) => frame.landmarks?.[id])
    .flatMap((point) => point && (point.visibility ?? 0) >= 0.5 ? [point.x] : []);
  if (visible.length && visible.every((x) => x < 0.25)) return '請往畫面右側移一點，讓耳朵和肩膀入鏡';
  if (visible.length && visible.every((x) => x > 0.75)) return '請往畫面左側移一點，讓耳朵和肩膀入鏡';
  return SIDE_GUIDE;
}

function loadSamples(): C7Sample[] {
  try {
    return JSON.parse(localStorage.getItem(SAMPLES_KEY) ?? '[]') as C7Sample[];
  } catch {
    return [];
  }
}

function saveSample(s: C7Sample): void {
  try {
    const all = [...loadSamples(), s].slice(-50);
    localStorage.setItem(SAMPLES_KEY, JSON.stringify(all));
  } catch {
    // 存不了就略過
  }
}

/** 已累積的手動標定擬合出來的係數；不足 3 筆時用預設值 */
export function currentC7Offsets() {
  return fitC7Offsets(loadSamples()) ?? DEFAULT_C7_OFFSETS;
}

interface Frozen {
  url: string;
  width: number;
  height: number;
  s: Facing;
  ear: Pt;
  shoulder: Pt;
  tragus: Pt;
  c7: Pt;
}

export function CvaStep({ onDone, onSkip, onStop }: { onDone: (r: CvaResult) => void; onSkip?: () => void; onStop: () => void }) {
  const deviceId = useSettings((s) => s.sideCameraDeviceId ?? s.cameraDeviceId);
  const cvaCutoffDeg = useSettings((s) => s.cvaCutoffDeg);
  const cam = useRef<PostureCamera | null>(null);
  const latest = useRef<PostureFrame | null>(null);
  const [live, setLive] = useState<{ cva: number; es: number } | null>(null);
  const [error, setError] = useState('');
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [measurements, setMeasurements] = useState<CvaMeasurement[]>([]);
  const [cameraReady, setCameraReady] = useState(false);
  const [guide, setGuide] = useState(SIDE_GUIDE);
  const complete = measurements.length >= REPEATS;

  useEscape(onStop);

  useEffect(() => {
    if (complete) return;
    const controller = new AbortController();
    const c = new PostureCamera(deviceId);
    cam.current = c;
    latest.current = null;
    setCameraReady(false);
    setGuide(SIDE_GUIDE);
    setError('');
    setLive(null);
    let unsub = () => {};
    let last = 0;
    c.start(controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        setCameraReady(true);
        unsub = c.onFrame((f) => {
          latest.current = f;
          const now = performance.now();
          if (now - last < 100) return;
          last = now;
          const side = extractSide(f.landmarks, f.width, f.height);
          if (!side || side.visibility < 0.5) {
            setGuide(framingGuide(f));
            setLive(null);
            return;
          }
          const c7 = estimateC7(side.ear, side.shoulder, side.s, currentC7Offsets());
          setLive({ cva: cvaDeg(side.ear, c7, side.s), es: earShoulderAngleDeg(side.ear, side.shoulder, side.s) });
        });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(notice(e,'無法開啟鏡頭，請檢查權限或關閉其他使用鏡頭的程式再試。'));
      });
    return () => {
      controller.abort();
      unsub();
      c.stop();
    };
  }, [deviceId, complete]);

  const canCapture = live !== null;
  useEffect(() => {
    if (!cameraReady || canCapture || frozen || complete) return;
    const timer = window.setTimeout(() => speak(guide), 1500);
    return () => window.clearTimeout(timer);
  }, [cameraReady, canCapture, frozen, complete, guide]);

  const freeze = useCallback(() => {
    const f = latest.current;
    const video = cam.current?.video;
    if (!f || !video) return;
    const side = extractSide(f.landmarks, f.width, f.height);
    const fresh = performance.now() - f.t <= 500;
    if (!side || side.visibility < 0.5 || !fresh) {
      speak(fresh ? framingGuide(f) : SIDE_GUIDE);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = f.width;
    canvas.height = f.height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, f.width, f.height);
    setError('');
    speak('畫面已凍結');
    setFrozen({
      url: canvas.toDataURL('image/jpeg', 0.9),
      width: f.width,
      height: f.height,
      s: side.s,
      ear: side.ear,
      shoulder: side.shoulder,
      tragus: side.ear,
      c7: estimateC7(side.ear, side.shoulder, side.s, currentC7Offsets()),
    });
  }, []);

  useEffect(() => {
    if (!cameraReady || frozen || complete) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('button, input, select, textarea, a'))) return;
      e.preventDefault();
      freeze();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraReady, frozen, complete, freeze]);

  const confirm = (fz: Frozen) => {
    const n = (p: Pt) => ({ x: p.x / fz.width, y: p.y / fz.height });
    const m = measureCva({ tragus: n(fz.tragus), c7: n(fz.c7), s: fz.s, width: fz.width, height: fz.height, ear: n(fz.ear), shoulder: n(fz.shoulder) });
    saveSample({ ear: fz.ear, shoulder: fz.shoulder, c7: fz.c7, s: fz.s });
    setFrozen(null);
    setMeasurements((ms) => [...ms, m]);
  };

  const summary = complete ? summarizeCva(measurements) : null;

  if (summary) {
    return (
      <div className="card">
        <h2 className="success-title">頭部前傾角量測完成</h2><VoiceControls text="頭部前傾角量測完成" kind="completion" auto/>
        <p>
          CVA 平均 <b>{summary.meanDeg.toFixed(1)}°</b>（{summary.n} 次，標準差 {summary.sdDeg.toFixed(1)}°）。
          {summary.meanDeg < cvaCutoffDeg ? `低於 ${cvaCutoffDeg}°，有頭部前傾的傾向。` : `在 ${cvaCutoffDeg}° 以上。`}
        </p>
        <button className="btn primary big" onClick={() => onDone(summary)}>
          下一步
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>頭部前傾角（側拍）</h2>
        <span className="muted">
          已量 {measurements.length} / {REPEATS} 次
        </span>
      </div>
      <VoiceControls text={frozen?'畫面已凍結':guide} kind="action"/>
      {error && <div className="alert warn">{error}</div>}

      {!frozen && (
        <div className="card">
          <ol>
            <li>側身坐，讓鏡頭從側面拍到耳朵和肩膀；鏡頭約與肩同高、放平。</li>
            <li>建議在 C7（低頭時頸後最突出的骨頭）貼一個小貼紙，比較好對準。</li>
            <li>坐直、看正前方、放鬆，按 <kbd>空白鍵</kbd> 凍結畫面。</li>
          </ol>
          <div className="row" style={{ marginTop: 12 }}>
            {live ? (
              <span className="muted">已偵測到位置。按空白鍵凍結，再手動對準。自動估計 CVA 約 {live.cva.toFixed(0)}°（耳–肩角 {live.es.toFixed(0)}°）。</span>
            ) : !error && (
              <span className="muted">{cameraReady ? guide : '正在開啟側拍鏡頭…'}</span>
            )}
            {onSkip && (
              <button className="btn" onClick={onSkip}>
                略過這項
              </button>
            )}
          </div>
        </div>
      )}

      {frozen && <LandmarkAdjuster frozen={frozen} onChange={setFrozen} onConfirm={confirm} onRetake={() => setFrozen(null)} />}

      <StopButton onStop={onStop} />
    </div>
  );
}

function LandmarkAdjuster({
  frozen,
  onChange,
  onConfirm,
  onRetake,
}: {
  frozen: Frozen;
  onChange: (f: Frozen) => void;
  onConfirm: (f: Frozen) => void;
  onRetake: () => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [selected, setSelected] = useState<'tragus' | 'c7'>('c7');
  const [dragging, setDragging] = useState(false);
  const { width: w, height: h } = frozen;
  const angle = cvaDeg(frozen.tragus, frozen.c7, frozen.s);

  useEffect(() => {
    const i = new Image();
    i.src = frozen.url;
    i.onload = () => {
      img.current = i;
      drawLoupe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frozen.url]);

  const drawLoupe = () => {
    const c = loupeRef.current;
    const i = img.current;
    if (!c || !i) return;
    const p = frozen[selected];
    const ctx = c.getContext('2d')!;
    const zoom = 3;
    const src = c.width / zoom;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(i, p.x - src / 2, p.y - src / 2, src, src, 0, 0, c.width, c.height);
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(c.width / 2, 0);
    ctx.lineTo(c.width / 2, c.height);
    ctx.moveTo(0, c.height / 2);
    ctx.lineTo(c.width, c.height / 2);
    ctx.stroke();
  };
  useEffect(drawLoupe);

  const toImage = (e: PointerEvent): Pt | null => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.max(0, Math.min(w, pt.x)), y: Math.max(0, Math.min(h, pt.y)) };
  };

  const move = (key: 'tragus' | 'c7', p: Pt) => onChange({ ...frozen, [key]: p });

  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 1;
    const p = frozen[selected];
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const v = d[e.key];
    if (!v) return;
    e.preventDefault();
    move(selected, { x: p.x + v[0], y: p.y + v[1] });
  };

  const r = w / 110;
  return (
    <div className="card">
      <p>
        拖曳兩個點：<b style={{ color: '#2e9e86' }}>綠點對準耳屏</b>（耳朵前面那塊小軟骨）、<b style={{ color: '#c9861f' }}>橘點對準 C7</b>。選取後可以用方向鍵微調（按住 Shift 一次移 5 格）。
      </p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="video-box" style={{ flex: '1 1 480px' }} tabIndex={0} onKeyDown={onKey} aria-label="點位調整區，方向鍵可微調">
          <img src={frozen.url} alt="凍結的側拍畫面" style={{ display: 'block', width: '100%' }} />
          <svg
            ref={svgRef}
            className="overlay"
            viewBox={`0 0 ${w} ${h}`}
            preserveAspectRatio="none"
            onPointerMove={(e) => {
              if (!dragging) return;
              const p = toImage(e);
              if (p) move(selected, p);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerLeave={() => setDragging(false)}
            style={{ touchAction: 'none' }}
          >
            <line x1={frozen.c7.x - w / 8} y1={frozen.c7.y} x2={frozen.c7.x + w / 8} y2={frozen.c7.y} stroke="#e0a94a" strokeWidth={w / 500} strokeDasharray="8 6" />
            <line x1={frozen.c7.x} y1={frozen.c7.y} x2={frozen.tragus.x} y2={frozen.tragus.y} stroke="#5bb8a3" strokeWidth={w / 400} />
            {(['tragus', 'c7'] as const).map((k) => (
              <circle
                key={k}
                cx={frozen[k].x}
                cy={frozen[k].y}
                r={selected === k ? r * 1.3 : r}
                fill={k === 'tragus' ? '#2e9e86' : '#c9861f'}
                fillOpacity={0.85}
                stroke="#fff"
                strokeWidth={w / 600}
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setSelected(k);
                  setDragging(true);
                }}
              />
            ))}
          </svg>
        </div>
        <div className="stack" style={{ flex: '0 0 180px' }}>
          <div className="muted small">放大鏡（{selected === 'tragus' ? '耳屏' : 'C7'}）</div>
          <canvas ref={loupeRef} width={180} height={180} style={{ borderRadius: 8, border: '1px solid var(--border)', background: '#000' }} />
          <div className="choice-row">
            <button className={`choice ${selected === 'tragus' ? 'selected' : ''}`} onClick={() => setSelected('tragus')}>
              耳屏
            </button>
            <button className={`choice ${selected === 'c7' ? 'selected' : ''}`} onClick={() => setSelected('c7')}>
              C7
            </button>
          </div>
          <div className="stat">
            <span className="value">{angle.toFixed(1)}°</span>
            <span className="label">這次的 CVA</span>
          </div>
        </div>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary big" onClick={() => onConfirm(frozen)}>
          確認這次
        </button>
        <button className="btn" onClick={onRetake}>
          重拍
        </button>
      </div>
    </div>
  );
}
