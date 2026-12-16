import { useEffect, useState } from 'react';
import type { PostureCamera, PostureFrame } from '../../devices/camera/posture';
import { DEFAULT_FRAME_CHECK, frameFromLandmarks } from '../../screening/cva/chinTuckMetric';
import { CameraPreview } from '../components/CameraPreview';

const POINTS = [
  { key: 'nose', label: '鼻尖', color: '#67e8f9' },
  { key: 'ear', label: '耳朵', color: '#6ee7b7' },
  { key: 'shoulder', label: '肩膀', color: '#fde68a' },
] as const;

interface ChinTuckPreviewProps {
  deviceId: string | null;
  posture: PostureCamera | null;
  paused: boolean;
  error: string;
  onRetry: () => void;
  onExit: () => void;
}

export function ChinTuckPreview({ deviceId, posture, paused, error, onRetry, onExit }: ChinTuckPreviewProps) {
  const [frame, setFrame] = useState<PostureFrame | null>(null);

  useEffect(() => {
    setFrame(posture?.latestFrame ?? null);
    let lastUpdate = -Infinity;
    return posture?.onFrame((next) => {
      if (next.t - lastUpdate < 66) return;
      lastUpdate = next.t;
      setFrame(next);
    });
  }, [posture]);

  const landmarks = frame ? frameFromLandmarks(frame.landmarks, frame.width, frame.height, frame.t) : null;
  const visible = frame && landmarks ? POINTS.filter(({ key }) => (
    landmarks.pointVisibility[key] >= DEFAULT_FRAME_CHECK.minVisibility
    && landmarks[key].x >= 0 && landmarks[key].x <= frame.width
    && landmarks[key].y >= 0 && landmarks[key].y <= frame.height
  )) : [];
  const missing = POINTS.filter((point) => !visible.includes(point)).map((point) => point.label);
  const guide = visible.length > 0 && missing.length > 0
    ? `側拍定位不完整，已暫停。請調整坐位或鏡頭，讓${missing.join('、')}也能清楚入鏡。`
    : '側拍鏡頭看不到你，已暫停。請側身坐，讓鼻尖、耳朵和肩膀都入鏡。';
  const expanded = !posture || paused;

  return (
    <div className={`chin-tuck-preview ${expanded ? 'expanded' : ''} ${error ? 'has-error' : ''}`}>
      {error ? (
        <div className="chin-tuck-recovery">
          <p role="alert">{error}</p>
          <div className="row">
            <button className="btn primary" onClick={onRetry}>重試</button>
            <button className="btn" onClick={onExit}>返回訓練列表</button>
          </div>
        </div>
      ) : (
        <>
          {expanded && (
            <p role="status">{posture ? guide : '正在開啟側拍鏡頭與載入姿勢模型…'}</p>
          )}
          <CameraPreview deviceId={deviceId}>
            {frame && landmarks && visible.length > 0 && (
              <svg
                className="overlay chin-tuck-landmarks"
                viewBox={`0 0 ${frame.width} ${frame.height}`}
                role="img"
                aria-label={`已偵測點位：${visible.map((point) => point.label).join('、')}`}
              >
                {visible.map(({ key, label, color }) => (
                  <circle
                    key={key}
                    cx={landmarks[key].x}
                    cy={landmarks[key].y}
                    r={frame.width / 60}
                    fill={color}
                    stroke="#0b1725"
                    strokeWidth={frame.width / 180}
                  >
                    <title>{label}</title>
                  </circle>
                ))}
              </svg>
            )}
          </CameraPreview>
        </>
      )}
    </div>
  );
}
