import { useEffect, useRef, useState, type ReactNode } from 'react';
import { camera } from '../../devices/camera/camera';

/** 顯示縮下巴的側拍影像，沿用辨識鏡頭已開啟的串流。 */
export function CameraPreview({ deviceId, children }: { deviceId: string | null; children?: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState(() => camera.stream(deviceId));

  useEffect(() => {
    const update = () => setStream(camera.stream(deviceId));
    update();
    return camera.onChange(update);
  }, [deviceId]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    return () => { video.srcObject = null; };
  }, [stream]);

  if (!stream) return null;
  return (
    <div className="video-box">
      <video ref={ref} muted playsInline autoPlay aria-label="即時攝影機畫面" />
      {children}
    </div>
  );
}
