// 即時頭部角度條：中間是正中，往左右延伸代表方向與大小。
import type { HeadAngles } from '../../core/pose/types';
import { fmtDir } from './common';

const ROWS = [
  { key: 'rotation', label: '旋轉', pos: '左', neg: '右', range: 90 },
  { key: 'flexion', label: '低頭／抬頭', pos: '低頭', neg: '抬頭', range: 80 },
  { key: 'lateral', label: '側彎', pos: '右', neg: '左', range: 60 },
] as const;

export function LiveAngles({ angles }: { angles: HeadAngles | undefined }) {
  return (
    <div className="angle-bars" aria-live="off">
      {ROWS.map((r) => {
        const v = angles ? angles[r.key] : 0;
        // 旋轉「左」為正，但畫面上左邊比較直覺，所以旋轉軸反過來畫
        const display = r.key === 'rotation' ? -v : v;
        const frac = Math.max(-1, Math.min(1, display / r.range));
        const left = frac < 0 ? 50 + frac * 50 : 50;
        const width = Math.abs(frac) * 50;
        return (
          <div key={r.key} style={{ display: 'contents' }}>
            <span className="muted">{r.label}</span>
            <div className="angle-bar">
              <div className="fill" style={{ left: `${left}%`, width: `${width}%` }} />
              <div className="center" />
            </div>
            <span style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
              {angles ? fmtDir(v, r.pos, r.neg) : '—'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
