import {VoiceControls} from '../../voice/Controls';
import {painText} from '../../voice/catalog';
// 共用的小元件。
import type { ReactNode } from 'react';
import type { SourceStatus } from '../../core/pose/types';
import { LEVEL_LABEL } from '../../i18n/zh-TW';

export type Level = keyof typeof LEVEL_LABEL;

export function LevelBadge({ level, children }: { level: Level; children?: ReactNode }) {
  return (
    <span className={`badge ${level}`}>
      <span className="dot" />
      {children ?? LEVEL_LABEL[level]}
    </span>
  );
}

const STATE_LABEL: Record<SourceStatus['state'], string> = {
  idle: '未連線',
  connecting: '連線中',
  streaming: '訊號正常',
  stale: '訊號中斷',
  error: '錯誤',
};

const STATE_LEVEL: Record<SourceStatus['state'], Level> = {
  idle: 'na',
  connecting: 'yellow',
  streaming: 'green',
  stale: 'yellow',
  error: 'red',
};

export function ConnectionBadge({ status, label }: { status: SourceStatus; label?: string }) {
  return (
    <LevelBadge level={STATE_LEVEL[status.state]}>
      {label ? `${label}・` : ''}
      {STATE_LABEL[status.state]}
      {status.state === 'streaming' && typeof status.battery === 'number' ? `・電量 ${status.battery}%` : ''}
    </LevelBadge>
  );
}

/** 0–10 疼痛量表 */
export function PainScale({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label?: string }) {
  return (
    <div className="stack pain">
      <VoiceControls text={painText(label??'疼痛分數')} kind="question" auto/>
      <output aria-live="polite">{value===null?'尚未作答':value+' / 10'}</output>
      {label && <div className="instruction" style={{ fontSize: '1.15rem' }}>{label}</div>}
      <div className="choice-row" role="radiogroup" aria-label={label ?? '疼痛分數'}>
        {Array.from({ length: 11 }, (_, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={value === i}
            className={`choice ${value === i ? 'selected' : ''}`}
            onKeyDown={e=>{
                const delta:Record<string,number>={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1};
                if(!delta[e.key])return;
                e.preventDefault();const n=Math.max(0,Math.min(10,i+delta[e.key]));
                (e.currentTarget.parentElement?.children[n] as HTMLElement).focus();onChange(n)
              }}
              onClick={() => onChange(i)}
          >
            {i}
          </button>
        ))}
      </div>
      <div className="row muted small" style={{ justifyContent: 'space-between' }}>
        <span>0 完全不痛</span>
        <span>5 中等疼痛</span>
        <span>10 能想像最痛</span>
      </div>
    </div>
  );
}

export function StopButton({ onStop, label = '停止' }: { onStop: () => void; label?: string }) {
  return (
    <button type="button" className="stop-button" onClick={onStop} aria-label="停止並結束">
      ■ {label}
    </button>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="stat">
      <span className="value">{value}</span>
      <span className="label">{label}</span>
    </div>
  );
}

export function Disclaimer() {
  return (
    <p className="muted small">
      本系統為篩檢與復健輔助工具，不能取代醫師或物理治療師的診斷。運動時若疼痛明顯增加、頭暈、手麻，請立即停止並就醫。
    </p>
  );
}

/** 方向名稱 + 正值，例如「左 32°」 */
export function fmtDir(value: number, pos: string, neg: string, digits = 0): string {
  const v = Math.abs(value).toFixed(digits);
  if (Math.abs(value) < 0.5) return `0°`;
  return `${value > 0 ? pos : neg} ${v}°`;
}
