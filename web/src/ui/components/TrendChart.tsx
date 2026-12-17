import {useContext} from 'react';
import {Appearance} from '../FlowHead';
// 趨勢折線圖（Recharts）：最多 3 條線、單一 y 軸、可加參考線（切點），附數據表切換。
// 折線與座標軸使用共用配色，數據表則可查閱每個精確數值。
import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface Series {
  key: string;
  label: string;
}

const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

export function TrendChart({
  title,
  rows,
  series,
  unit,
  reference,
  domain,
  ticks,
  emptyText = '還沒有資料',
}: {
  title: string;
  rows: Record<string, number | string | null>[];
  series: Series[];
  unit: string;
  reference?: { y: number; label: string };
  domain?: [number | 'auto', number | 'auto'];
  ticks?: number[];
  emptyText?: string;
}) {
  const {reduce}=useContext(Appearance);
  const [table, setTable] = useState(false);
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <button className="btn ghost small" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? '看圖表' : '看數據表'}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{emptyText}</p>
      ) : table ? (
        <table className="data" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>日期</th>
              {series.map((s) => (
                <th key={s.key} className="num">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.label}</td>
                {series.map((s) => (
                  <td key={s.key} className="num">
                    {typeof r[s.key] === 'number' ? `${(r[s.key] as number).toFixed(1)}${unit}` : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 16, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: 'var(--text-2)', fontSize: 12 }} stroke="var(--border)" />
              <YAxis
                tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                stroke="var(--border)"
                width={44}
                domain={domain ?? ['auto', 'auto']}
                ticks={ticks}
                tickFormatter={(v: number) => `${v}${unit}`}
              />
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
                formatter={(v) => (typeof v === 'number' ? `${v.toFixed(1)}${unit}` : String(v))}
              />
              {series.length > 1 && <Legend wrapperStyle={{ color: 'var(--text-2)', fontSize: 13 }} />}
              {reference && (
                <ReferenceLine
                  y={reference.y}
                  stroke="var(--text-2)"
                  strokeDasharray="6 4"
                  label={{ value: reference.label, position: 'insideTopRight', fill: 'var(--text-2)', fontSize: 12 }}
                />
              )}
              {series.map((s, i) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={COLORS[i]}
                  strokeWidth={2}
                  dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: COLORS[i] }}
                  activeDot={{ r: 6 }}
                  connectNulls
                  isAnimationActive={!reduce} animationDuration={550}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
