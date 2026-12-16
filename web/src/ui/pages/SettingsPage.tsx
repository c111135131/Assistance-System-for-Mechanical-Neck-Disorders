// 設定頁：攝影機、語音、大字、AI 教練、切點。
import { useEffect, useState } from 'react';
import { listCameras } from '../../devices/camera/camera';
import { DEFAULT_CLINICAL_CONFIG } from '../../screening/normative';
import { useSettings } from '../../state/settings';
import { AccountCard } from '../components/AccountCard';
import { hasChineseVoice, speak, unlockAudio } from '../feedback';

export function SettingsPage() {
  const s = useSettings();
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    void listCameras().then(setCams);
  }, []);

  return (
    <div>
      <h1>設定</h1>

      <AccountCard />

      <div className="card stack">
        <h2>攝影機</h2>
        <label className="stack">
          <span>正面鏡頭（臉部追蹤、無頭帶模式）</span>
          <select className="btn" value={s.cameraDeviceId ?? ''} onChange={(e) => s.set({ cameraDeviceId: e.target.value || null })}>
            <option value="">預設鏡頭</option>
            {cams.map((c, i) => (
              <option key={c.deviceId || i} value={c.deviceId}>
                {c.label || `鏡頭 ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
        <label className="stack">
          <span>側拍鏡頭（頭部前傾角、縮下巴）</span>
          <select className="btn" value={s.sideCameraDeviceId ?? ''} onChange={(e) => s.set({ sideCameraDeviceId: e.target.value || null })}>
            <option value="">與正面相同</option>
            {cams.map((c, i) => (
              <option key={c.deviceId || i} value={c.deviceId}>
                {c.label || `鏡頭 ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          側拍時人看不到筆電螢幕，建議在側面另放一個 USB 鏡頭，或用 DroidCam、Windows「手機連結」把手機當鏡頭。看不到鏡頭名稱時，先到「裝置」頁開一次鏡頭授權。
        </p>
        <button className="btn" onClick={() => void listCameras().then(setCams)}>
          重新偵測鏡頭
        </button>
      </div>

      <div className="card stack">
        <h2>聲音與顯示</h2>
        <label className="row">
          <input type="checkbox" checked={s.voice} onChange={(e) => s.set({ voice: e.target.checked })} />
          語音提示
        </label>
        <label className="row">
          <input type="checkbox" checked={s.sound} onChange={(e) => s.set({ sound: e.target.checked })} />
          提示音
        </label>
        <label className="row">
          <input type="checkbox" checked={s.largeText} onChange={(e) => s.set({ largeText: e.target.checked })} />
          大字模式
        </label>
        <div className="row">
          <button
            className="btn"
            onClick={() => {
              unlockAudio();
              speak('這是語音測試，聽得到就代表語音正常');
            }}
          >
            測試語音
          </button>
          <span className="muted small">{hasChineseVoice() ? '已找到中文語音' : '找不到中文語音時會改用提示音'}</span>
        </div>
      </div>

      <div className="card stack">
        <h2>AI 復健教練</h2>
        <label className="row">
          <input type="checkbox" checked={s.aiCoach} onChange={(e) => s.set({ aiCoach: e.target.checked })} />
          啟用 AI 教練摘要
        </label>
        <p className="muted small">
          AI 教練只會送出去識別化的統計數字（不含姓名、Email、影像）。Gemini 免費方案送出的內容可能被 Google 用來改善產品；不想送出可以關閉，系統會改用離線摘要。
        </p>
      </div>

      <div className="card stack">
        <h2>篩檢切點</h2>
        <p className="muted small">文獻的切點並不一致，這裡可以調整；改變後只影響之後的報告。</p>
        <label className="row">
          <span style={{ minWidth: 220 }}>頭部前傾角（CVA）切點（度）</span>
          <input
            type="number"
            className="btn"
            style={{ width: 100 }}
            min={40}
            max={60}
            step={0.5}
            value={s.cvaCutoffDeg}
            onChange={(e) => s.set({ cvaCutoffDeg: Number(e.target.value) })}
          />
          <span className="muted small">預設 {DEFAULT_CLINICAL_CONFIG.cvaCutoffDeg}°（文獻 48–50°）</span>
        </label>
        <label className="row">
          <span style={{ minWidth: 220 }}>閉眼歸位誤差（JPE）切點（度）</span>
          <input
            type="number"
            className="btn"
            style={{ width: 100 }}
            min={2}
            max={8}
            step={0.5}
            value={s.jpeCutoffDeg}
            onChange={(e) => s.set({ jpeCutoffDeg: Number(e.target.value) })}
          />
          <span className="muted small">預設 {DEFAULT_CLINICAL_CONFIG.jpeCutoffDeg}°（Revel 1991）</span>
        </label>
      </div>
    </div>
  );
}
