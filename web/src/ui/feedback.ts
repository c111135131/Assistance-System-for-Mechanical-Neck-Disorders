// 執行測驗流程送出的效果：語音（zh-TW）、提示音、頭帶震動、歸零。
// 沒有中文語音時改用提示音；閉眼測驗靠聲音與震動，所以兩者都要可靠。
import { poseHub } from '../core/pose/PoseHub';
import type { Effect } from '../screening/effects';
import { useSettings } from '../state/settings';

let audio: AudioContext | null = null;
let zhVoice: SpeechSynthesisVoice | null | undefined;

function pickVoice(): SpeechSynthesisVoice | null {
  if (zhVoice !== undefined) return zhVoice;
  const voices = window.speechSynthesis?.getVoices() ?? [];
  if (voices.length === 0) return null; // 語音清單還沒載入，下次再試
  zhVoice =
    voices.find((v) => v.lang === 'zh-TW') ??
    voices.find((v) => v.lang.startsWith('zh-Hant')) ??
    voices.find((v) => v.lang.startsWith('zh')) ??
    null;
  return zhVoice;
}

export function hasChineseVoice(): boolean {
  return pickVoice() !== null;
}

export function speak(text: string, { rate = 1, useDefaultVoice = false } = {}): void {
  const synthesis = window.speechSynthesis;
  if (!useSettings.getState().voice || !synthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
  const voice = pickVoice();
  if (!voice && !useDefaultVoice) {
    beep('tick');
    return;
  }
  synthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice?.lang ?? 'zh-TW';
  u.rate = rate;
  synthesis.speak(u);
}

const TONES: Record<string, [number, number][]> = {
  tick: [[660, 0.08]],
  go: [[880, 0.18]],
  ok: [
    [660, 0.1],
    [990, 0.14],
  ],
  warn: [
    [440, 0.12],
    [330, 0.18],
  ],
  done: [
    [660, 0.1],
    [880, 0.1],
    [1320, 0.2],
  ],
};

export function beep(kind: keyof typeof TONES): void {
  if (!useSettings.getState().sound) return;
  try {
    audio ??= new AudioContext();
    let t = audio.currentTime;
    for (const [freq, dur] of TONES[kind]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      t += dur + 0.04;
    }
  } catch {
    // 瀏覽器不允許播放聲音時略過
  }
}

/** 第一次點擊時解鎖音訊（瀏覽器要求使用者互動後才能出聲） */
export function unlockAudio(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    pickVoice();
  } catch {
    // 略過
  }
}

export function runEffects(effects: readonly Effect[]): void {
  for (const e of effects) {
    switch (e.type) {
      case 'speak':
        speak(e.text);
        break;
      case 'beep':
        beep(e.kind);
        break;
      case 'vibrate':
        void poseHub.vibrate(e.pattern);
        break;
      case 'tare':
        poseHub.tare();
        break;
    }
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    zhVoice = undefined;
    pickVoice();
  });
}
