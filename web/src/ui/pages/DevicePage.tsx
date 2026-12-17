import {useBandSync,persistBand} from '../../state/bandSync';
import {notice} from '../notice';
import {VoiceControls} from '../../voice/Controls';
import {wear,copy} from '../../voice/catalog';
// Optional local reference photo. The shared build uses the interactive headband model.
const photo = Object.values(import.meta.glob<string>('../headband-reference.png', { eager: true, import: 'default' }))[0];
import {speak,stopVoice} from '../../voice/manager';
import {FlowHead} from '../FlowHead';
// 裝置頁：選擇姿態來源、連線、頭帶校正、軸向檢查、即時 Dashboard、錄製軌跡。
import { useEffect, useRef, useState } from 'react';
import { poseHub } from '../../core/pose/PoseHub';
import type { HeadPoseSource, SourceKind } from '../../core/pose/types';
import { BleHeadbandSource, bluetoothAvailability } from '../../devices/ble/BleHeadbandSource';
import { MockSource } from '../../devices/mock/MockSource';
import { BOOT_LABEL, VirtualHeadbandSource } from '../../devices/virtual/VirtualHeadbandSource';
import type { BootPose } from '../../sim/sensorModel';
import { Recorder } from '../../devices/recording/Recorder';
import { useDevice } from '../../state/device';
import { ConnectionBadge, LevelBadge } from '../components/common';
import { LiveAngles } from '../components/LiveAngles';
import { MountWizard } from '../components/MountWizard';
import { RotationScaleCard } from '../components/RotationScaleCard';
import { StaticDriftCard } from '../components/StaticDriftCard';
import { unlockAudio } from '../feedback';
import { useHeadAngles } from '../hooks';

const SOURCES: { id: string; kind: SourceKind; virtual?: boolean; title: string; desc: string }[] = [
  { id: 'ble', kind: 'ble', title: 'IMU 頭帶（藍牙）', desc: '最準確。需要電腦版 Chrome／Edge 或 Android Chrome。' },
  { id: 'camera', kind: 'camera', title: '鏡頭（臉部追蹤）', desc: '不需要硬體。轉頭超過約 60° 會低估，報告會標示「鏡頭估計」。' },
  { id: 'mock', kind: 'mock', title: '模擬（鍵盤／滑鼠）', desc: '開發與展示流程用：← → 旋轉、↑ ↓ 抬頭低頭、Q / E 側彎。' },
  {
    id: 'virtual',
    kind: 'mock',
    virtual: true,
    title: '虛擬頭帶（MPU6050 誤差）',
    desc: '還沒有硬體時用：鍵盤控制頭部，資料經過 MPU6050 的誤差模型與藍牙封包，和真的頭帶走同一套流程（要做裝戴校正）。紀錄標示為「模擬」。',
  },
];

const MOUNT_LABEL = {
  'not-needed': '不需要',
  calibrated: '本次已校正',
  stored: '沿用上次校正',
  preset: '預設戴法（未校正）',
} as const;

export function DevicePage() {
  const { kind, source, status, mountState, choose, disconnect } = useDevice();
  const angles = useHeadAngles(15);
  const sync=useBandSync();
  const [bt, setBt] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [error, setError] = useState('');
  const [step,go]=useState(0);
  const [photoOpen,showPhoto]=useState(false);
  const prev=useRef(status.state);
  useEffect(()=>{
   if(status.state==='streaming'&&prev.current!=='streaming'){go(3);speak(copy.connected,{kind:'device'})}
   if(status.state!=='streaming'&&prev.current==='streaming'){stopVoice();speak(copy.disconnected,{kind:'device'})}
   prev.current=status.state;
  },[status.state]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void bluetoothAvailability().then(setBt);
  }, []);

  const connect = async (k: SourceKind, virtual = false) => {
    unlockAudio();
    setError('');
    setBusy(true);
    try {
      await choose(k, { virtual });
    } catch (e) {
      setError(notice(e,'連線失敗，請檢查裝置電源、權限後重試。'));
    } finally {
      setBusy(false);
    }
  };

  const live = status.state === 'streaming' || status.state === 'stale';
  const activeId = source instanceof VirtualHeadbandSource ? 'virtual' : kind;
  const needsMount = !!source?.caps.needsMountCalibration;

  return (
    <div>
      <section className="wear"><div><h1>裝置與連線</h1><p className="substep">頭帶配戴教學　{step+1} / {wear.length}</p>
      <div key={step} className="turn"><h2>{wear[step][0]}</h2><p>{wear[step][1]}</p></div>
      <VoiceControls text={wear[step][1]} auto={step>0}/>
      <div className="row">
       <button className="btn" disabled={!step} onClick={()=>go(step-1)}>上一步</button>
       <button className="btn primary" onClick={()=>{if(step===2&&status.state!=='streaming'){document.getElementById('sources')?.scrollIntoView();return}go((step+1)%4)}}>{step===3?'重新觀看':step===2&&status.state!=='streaming'?'選擇連線方式':step===1?'完成配戴':'下一步'}</button>
       {photo && <button className="btn" aria-pressed={photoOpen} onClick={()=>showPhoto(!photoOpen)}>{photoOpen?'返回模型':'查看實物'}</button>}
      </div>
      {status.state==='streaming'&&<p role="status" className="success-title">{source?.label} · {copy.connected}{needsMount&&MOUNT_LABEL[mountState]}</p>}
      {status.state==='stale'&&<p role="alert" className="alert warn">{copy.disconnected}</p>}
      {status.detail&&!live&&<p role="status">{notice(status.detail,'請檢查裝置後重新連線。')}</p>}</div>
      {photoOpen?<img className="wear-photo" src={photo} alt="頭帶感測盒實物，外殼中央箭頭朝上"/>:<FlowHead mode="device"/>}</section>
      <p id="sources" className="muted">選一種方式取得頭部角度。篩檢與遊戲都會用這裡選的來源。</p>

      <div className="grid">
        {SOURCES.map((s) => {
          const disabled = s.kind === 'ble' && bt !== null && !bt.ok;
          const active = activeId === s.id && live;
          return (
            <div className="card" key={s.id} style={active ? { borderColor: 'var(--primary)' } : undefined}>
              <h3>{s.title}</h3>
              <p className="muted small">{s.desc}</p>
              {s.kind === 'ble' && bt && !bt.ok && <div className="alert warn small">{bt.reason}</div>}
              <div className="row">
                {active ? (
                  <button className="btn" onClick={() => void disconnect()}>
                    中斷連線
                  </button>
                ) : (
                  <button className="btn primary" disabled={disabled || busy} onClick={() => void connect(s.kind, s.virtual)}>
                    {s.kind === 'ble' ? '搜尋並連線頭帶' : '使用這個'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {error && <div className="alert danger">{error}</div>}

      {source && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>即時狀態</h2>
            <ConnectionBadge status={status} label={source.label} />
          </div>
          {status.detail && <div className="alert warn" style={{ marginTop: 12 }}>{notice(status.detail,'請確認裝置電源與連線，必要時重新連接。')}</div>}
          {live && <CalibrationWarning source={source} quality={angles?.quality} />}
          <div className="row" style={{ gap: 24, margin: '12px 0' }}>
            <span>頻率：<b>{status.hz ?? '—'}</b> Hz</span>
            {status.lossPct !== undefined && <span>掉包率：<b>{status.lossPct.toFixed(1)}</b>%</span>}
            {kind === 'ble' && (
              <span>
                電量：<b>{status.battery ? `${status.battery}%` : '—'}</b>
                {status.battery === 0 && <span className="muted small">（USB 供電版不量電池）</span>}
              </span>
            )}
            <span>裝戴校正：<b>{MOUNT_LABEL[mountState]}</b></span>
          </div>
          {kind==='ble'&&status.state==='streaming'&&sync.message&&<div className="row" role="status">{sync.message}{sync.retry&&<button className="btn" onClick={persistBand}>重試同步</button>}</div>}
          <LiveAngles angles={status.state==='streaming'?angles:undefined} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => poseHub.tare()} disabled={status.state!=="streaming"}>
              目前姿勢設為正中
            </button>
            {source instanceof VirtualHeadbandSource && <VirtualControls src={source} />}
            {source instanceof MockSource && <MockControls src={source} />}
            {source instanceof BleHeadbandSource && status.state==="streaming" && <BleControls src={source} />}
          </div>
        </div>
      )}

      {kind === 'camera' && live && (
        <div className="card">
          <h2>鏡頭辨識</h2>
          <p className="muted small">請面向鏡頭並保持光線充足。可在即時狀態查看辨識結果。</p>
        </div>
      )}

      {needsMount && status.state==="streaming" && (
        <div className="card">
          <h2>頭帶裝戴校正</h2>
          <MountWizard />
        </div>
      )}

      {kind === 'ble' && live && <StaticDriftCard />}
      {kind === 'ble' && live && <RotationScaleCard />}

      {source && live && <AxisCheck />}
      {source && live && <RecorderCard />}
    </div>
  );
}

/**
 * MPU6050 版韌體用封包的精度欄位回報開機校正做到哪一步（3 = 都校正、2 = 只有陀螺儀、1 = 沒校正）。
 * BNO085 的精度是晶片自己的估計，意思不同，所以只對 MPU6050 版（含虛擬頭帶）提醒。
 */
function CalibrationWarning({ source, quality }: { source: HeadPoseSource; quality: number | undefined }) {
  const mpu =
    source instanceof VirtualHeadbandSource ||
    (source instanceof BleHeadbandSource && !(source.info?.imu ?? 'MPU6050').toUpperCase().includes('BNO'));
  if (!mpu || quality === undefined || quality > 0.9) return null;
  return (
    <div className="alert warn" style={{ marginTop: 12 }}>
      {quality < 0.5
        ? '頭帶開機時沒有放穩，陀螺儀零點沒有校正，角度會一直飄。請把頭帶直立放在桌上，重新開機（按 RESET 或重插 USB），開機後約 2 秒內不要動。'
        : '頭帶的加速度計還沒校正，低頭與側彎可能差幾度。請把頭帶平放、晶片朝上開機一次（會自動記住），之後再直立放在桌上開機。'}
    </div>
  );
}

function VirtualControls({ src }: { src: VirtualHeadbandSource }) {
  const [boot, setBoot] = useState<BootPose>(src.boot);
  return (
    <select
      className="btn"
      value={boot}
      onChange={(e) => {
        const b = e.target.value as BootPose;
        setBoot(b);
        src.reboot(b);
      }}
      aria-label="模擬的開機方式"
      title="改變後視同重新開機，請重新按「目前姿勢設為正中」"
    >
      {(Object.keys(BOOT_LABEL) as BootPose[]).map((b) => (
        <option key={b} value={b}>
          {BOOT_LABEL[b]}
        </option>
      ))}
    </select>
  );
}

function MockControls({ src }: { src: MockSource }) {
  const [mode, setMode] = useState(src.mode);
  const [noise, setNoise] = useState(src.noise);
  const virtual = src instanceof VirtualHeadbandSource;
  return (
    <>
      <select
        className="btn"
        value={mode}
        onChange={(e) => {
          src.mode = e.target.value as MockSource['mode'];
          setMode(src.mode);
        }}
        aria-label="模擬控制方式"
      >
        <option value="keyboard">鍵盤控制</option>
        <option value="mouse">滑鼠控制</option>
      </select>
      {!virtual && (
        <label className="row small">
          <input
            type="checkbox"
            checked={noise}
            onChange={(e) => {
              src.noise = e.target.checked;
              setNoise(src.noise);
            }}
          />
          加入雜訊
        </label>
      )}
      <button className="btn" onClick={() => src.center()}>
        回到正中
      </button>
    </>
  );
}

function BleControls({ src }: { src: BleHeadbandSource }) {
  const [feedback,show]=useState('');
  async function send(action:()=>Promise<void>){
    try{await action();show('指令已送達頭帶。')}catch{show('指令未送達，請確認頭帶連線後重試。')}
  }
  const [rate, setRate] = useState<25 | 50 | 100>(50);
  return (
    <>
      <select
        className="btn"
        value={rate}
        onChange={(e) => {
          const hz = Number(e.target.value) as 25 | 50 | 100;
          setRate(hz);
          void src.setRate(hz);
        }}
        aria-label="取樣頻率"
      >
        <option value={25}>25 Hz</option>
        <option value={50}>50 Hz（預設）</option>
        <option value={100}>100 Hz（掉包 &lt; 1% 才建議）</option>
      </select>
      <button className="btn" onClick={() => void send(()=>src.identify())}>
        震動識別
      </button>
      <button className="btn" onClick={() => void send(()=>src.saveCalibration())}>
        儲存感測器校正
      </button>
      <small role="status">{feedback}</small>
      {src.info && (
        <span className="muted small">
          韌體 {src.info.fw}・{src.info.imu}
        </span>
      )}
    </>
  );
}

/** 軸向檢查：做三個動作，確認方向與正負號正確 */
function AxisCheck() {
  const angles = useHeadAngles(15);
  const [done, setDone] = useState({ left: false, down: false, right: false });
  useEffect(() => {
    if (!angles) return;
    setDone((d) => ({
      left: d.left || angles.rotation > 20,
      down: d.down || angles.flexion > 20,
      right: d.right || angles.lateral > 15,
    }));
  }, [angles]);
  const items = [
    { key: 'left', text: '頭向左轉 20° 以上', ok: done.left },
    { key: 'down', text: '低頭 20° 以上', ok: done.down },
    { key: 'right', text: '耳朵往右肩側彎 15° 以上', ok: done.right },
  ];
  return (
    <div className="card">
      <h2>軸向檢查</h2>
      <p className="muted small">先按「目前姿勢設為正中」，再依序做下面三個動作。如果做了卻沒有打勾，代表方向設定有誤，請回報。</p>
      <div className="stack">
        {items.map((i) => (
          <div key={i.key} className="row">
            <LevelBadge level={i.ok ? 'green' : 'na'}>{i.ok ? '已通過' : '等待中'}</LevelBadge>
            <span>{i.text}</span>
          </div>
        ))}
      </div>
      <button className="btn ghost" style={{ marginTop: 8 }} onClick={() => setDone({ left: false, down: false, right: false })}>
        重新檢查
      </button>
    </div>
  );
}

function RecorderCard() {
  const rec = useRef(new Recorder());
  const [recording, setRecording] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setCount(rec.current.count), 500);
    return () => clearInterval(id);
  }, [recording]);
  return (
    <div className="card">
      <h2>錄製姿態軌跡（除錯用）</h2>
      <p className="muted small">把原始資料下載成 JSON 檔，用於測試與除錯；不會存進資料庫。</p>
      <div className="row">
        {!recording ? (
          <button
            className="btn"
            onClick={() => {
              if (!poseHub.source) return;
              rec.current.start(poseHub.source);
              setRecording(true);
            }}
          >
            開始錄製
          </button>
        ) : (
          <button
            className="btn"
            onClick={() => {
              rec.current.stop();
              setRecording(false);
              setCount(rec.current.count);
            }}
          >
            停止
          </button>
        )}
        <button className="btn" disabled={recording || count === 0} onClick={() => rec.current.download()}>
          下載 JSON（{count} 筆）
        </button>
      </div>
    </div>
  );
}
