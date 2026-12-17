import { useRef, useState } from 'react';
import { VirtualHeadbandSource } from '../../devices/virtual/VirtualHeadbandSource';
import { useDevice } from '../../state/device';
import { ConnectionBadge } from '../components/common';

const OPTIONS = [
  { id: 'ble', kind: 'ble', label: '藍牙頭帶', virtual: false },
  { id: 'camera', kind: 'camera', label: '鏡頭辨識', virtual: false },
  { id: 'mock', kind: 'mock', label: '鍵盤／滑鼠模擬', virtual: false },
  { id: 'virtual', kind: 'mock', label: '虛擬頭帶', virtual: true },
] as const;

export function TrainingInput({ sideCamera, onContinue, locked = false }: { sideCamera: boolean; onContinue: () => void; locked?: boolean }) {
  const { kind, source, status, choose, disconnect } = useDevice();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = status.state === 'streaming' || status.state === 'stale';
  const active = source instanceof VirtualHeadbandSource ? 'virtual' : kind;

  async function changeInput(option?: (typeof OPTIONS)[number]) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (option) await choose(option.kind, { virtual: option.virtual });
      else await disconnect();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <details className="training-input" open={!sideCamera && !ready ? true : undefined}>
        <summary>輸入來源：{sideCamera ? (ready && kind === 'ble' ? '側拍鏡頭＋頭帶輔助' : '側拍鏡頭') : ready ? source?.label : '請選擇'}</summary>
        {sideCamera && <p className="muted small">開始遊戲時開啟側拍鏡頭。也可連線頭帶輔助判斷俯仰。</p>}
        {!sideCamera && <ConnectionBadge status={status} />}
        <div className="row">
          {sideCamera && (
            <button type="button" className="btn" disabled={busy || !ready} onClick={() => void changeInput()}>
              只用側拍鏡頭
            </button>
          )}
          {(sideCamera ? OPTIONS.slice(0, 1) : OPTIONS).map((option) => (
            <button key={option.id} type="button" className="btn"
              aria-pressed={ready && active === option.id}
              disabled={busy || (ready && active === option.id)}
              onClick={() => void changeInput(option)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </details>
      {busy && <p className="muted small" role="status">正在切換輸入來源…</p>}
      {error && <p className="alert warn small" role="alert">{error}</p>}
      <button className="btn primary big" disabled={locked || busy || (!sideCamera && status.state !== 'streaming')} onClick={onContinue}>開始前檢查</button>
    </>
  );
}
