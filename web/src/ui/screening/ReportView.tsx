import {VoiceControls} from '../../voice/Controls';
import {copy} from '../../voice/catalog';
// 篩檢報告：各項紅黃綠燈、白話說明、下一步、量測來源；可列印成 PDF。
import { SOURCE_LABEL } from '../../i18n/zh-TW';
import type { Domain, ScreeningSummary } from '../../screening/report';
import type { RomResult } from '../../screening/rom/romScoring';
import type { JpeResult } from '../../screening/jpe/jpeScoring';
import type { CvaResult } from '../../screening/cva/cvaGeometry';
import { Disclaimer, LevelBadge } from '../components/common';
import { RomResultTable } from './RomStep';
import { JpeResultTable } from './JpeStep';

const DOMAIN_TITLE: Record<Domain, string> = {
  ndi: '疼痛與日常失能（NDI）',
  rom: '頸椎活動度（ROM）',
  jpe: '閉眼歸位誤差（JPE）',
  cva: '頭部前傾角（CVA）',
};

const MOUNT_TEXT = {
  calibrated: '已做裝戴校正',
  stored: '沿用上次校正',
  preset: '未校正（預設戴法）',
  'not-needed': '',
} as const;

export function ReportView({
  summary,
  createdAt,
  details,
}: {
  summary: ScreeningSummary;
  createdAt: Date;
  details?: { rom?: RomResult | null; jpe?: JpeResult | null; cva?: CvaResult | null; nprs?: number | null };
}) {
  const domains: Domain[] = ['ndi', 'rom', 'jpe', 'cva'];
  return (
    <div className="report">
      {!summary.redFlagPositive&&<div className="no-print"><p className="success-title">{copy.report}</p><VoiceControls text={copy.report} kind="completion" auto/></div>}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>篩檢報告</h2>
          <span className="muted small">
            {createdAt.toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })}・{SOURCE_LABEL[summary.source]}
            {summary.imu ? `（${summary.imu}）` : ''}
            {MOUNT_TEXT[summary.mount] ? `・${MOUNT_TEXT[summary.mount]}` : ''}
          </span>
        </div>
        {summary.redFlagPositive ? <div className="alert danger">{summary.overall}</div> : <p style={{ marginTop: 12 }}>{summary.overall}</p>}
        {summary.source === 'camera' && (
          <div className="alert warn small">這次用鏡頭估計頭部角度，轉頭超過約 60° 會低估；趨勢只和同樣用鏡頭量的紀錄比較。</div>
        )}
        {typeof details?.nprs === 'number' && <p className="pain-result">目前疼痛：{details.nprs} / 10</p>}
      </div>

      {domains.map((d) => {
        const s = summary.domains[d];
        return (
          <div className="card" key={d}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>{DOMAIN_TITLE[d]}</h3>
              <LevelBadge level={s.level} />
            </div>
            <p style={{ marginTop: 8, fontWeight: 600 }}>{s.headline}</p>
            <p>{s.explanation}</p>
            <p>
              <b>下一步：</b>
              {s.nextStep}
            </p>
            {s.notes.length > 0 && (
              <ul className="muted small">
                {s.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            {d === 'rom' && details?.rom && <>
              <div className="rom-plot">{Object.entries(details.rom.directions).map(([key,r])=>{
                const names:Record<string,string>={rotationLeft:'左轉',rotationRight:'右轉',lateralLeft:'左側彎',lateralRight:'右側彎',flexion:'低頭',extension:'抬頭'};
                const max=Math.max(1,...Object.values(details.rom!.directions).map(v=>v.mean??0));
                return <div key={key}><span>{names[key]??key}</span><i style={{width:(r.mean??0)*100/max+'%'}}/>{r.mean==null?'未測':r.mean.toFixed(1)+'°'}</div>
              })}</div>
              <details open><summary>活動度明細</summary><div className="table-scroll"><RomResultTable result={details.rom}/></div></details>
            </>}
            {d === 'jpe' && details?.jpe && <details open><summary>位置感明細</summary><div className="table-scroll"><JpeResultTable result={details.jpe} /></div></details>}
            {d === 'cva' && details?.cva && (
              <p className="muted small">
                {details.cva.n} 次平均 {details.cva.meanDeg.toFixed(1)}°（標準差 {details.cva.sdDeg.toFixed(1)}°）
                {details.cva.meanEarShoulderDeg !== null ? `；自動耳–肩角 ${details.cva.meanEarShoulderDeg.toFixed(1)}°` : ''}
              </p>
            )}
          </div>
        );
      })}

      <div className="card">
        <Disclaimer />
        <p className="muted small">
          活動度是「頭部角度」（單顆感測器量頭在空間中的轉動），和臨床 CROM 量角器的數值不能直接畫上等號。演算法版本 {summary.algoVersion}。
        </p>
        <button className="btn no-print" onClick={() => window.print()}>
          列印／存成 PDF
        </button>
      </div>
    </div>
  );
}
