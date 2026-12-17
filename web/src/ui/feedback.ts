// 執行測驗流程送出的效果：語音（zh-TW）、提示音、頭帶震動、歸零。
// 沒有中文語音時改用提示音；閉眼測驗靠聲音與震動，所以兩者都要可靠。
import { poseHub } from '../core/pose/PoseHub';
import type { GameId } from '../games/types';
import type { Effect } from '../screening/effects';
import { useSettings } from '../state/settings';

let audio: AudioContext | null = null;
const musicBuffers = new Map<GameId, Promise<AudioBuffer>>();
let activeMusic: { refreshVolume: () => void } | undefined;
let duckingUtterance: SpeechSynthesisUtterance | undefined;
let duckingTimer: ReturnType<typeof setTimeout> | undefined;
let zhVoice: SpeechSynthesisVoice | null | undefined;

const GAME_MUSIC: Record<GameId, { name: string; volume: number }> = {
  romCatch: { name: 'star-catching', volume: 0.10 },
  butterfly: { name: 'butterfly', volume: 0.12 },
  relocation: { name: 'treasure', volume: 0.085 },
  chinTuck: { name: 'chin-tuck', volume: 0.075 },
};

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

export function speak(text: string, { rate = 1, useDefaultVoice = false, duckMusic = false } = {}): void {
  const synthesis = window.speechSynthesis;
  if (!useSettings.getState().voice || !synthesis || typeof SpeechSynthesisUtterance === 'undefined') return;
  const voice = pickVoice();
  if (!voice && !useDefaultVoice) {
    beep('tick');
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice?.lang ?? 'zh-TW';
  u.rate = rate;
  clearTimeout(duckingTimer);
  duckingUtterance = duckMusic ? u : undefined;
  activeMusic?.refreshVolume();
  if (duckMusic) {
    const release = () => {
      if (duckingUtterance !== u) return;
      clearTimeout(duckingTimer);
      duckingUtterance = undefined;
      activeMusic?.refreshVolume();
    };
    u.addEventListener('end', release, { once: true });
    u.addEventListener('error', release, { once: true });
    // 部分語音引擎在取消或播放失敗時不送事件。
    duckingTimer = setTimeout(release, Math.max(4000, text.length * 450 / rate + 1500));
  }
  synthesis.cancel();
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

export function playGameMusic(game: GameId) {
  const track = GAME_MUSIC[game];
  let stopped = false;
  let silenced = false;
  let source: AudioBufferSourceNode | undefined;
  let volume: GainNode | undefined;
  const targetVolume = () => {
    if (silenced) return 0;
    const preferredVolume = useSettings.getState().musicVolume / 100;
    const duck = game === 'chinTuck' && duckingUtterance ? 0.22 : 1;
    return track.volume * preferredVolume * duck;
  };
  const controls = {
    refreshVolume() {
      if (!volume) return;
      const now = volume.context.currentTime;
      volume.gain.cancelScheduledValues(now);
      volume.gain.setTargetAtTime(targetVolume(), now, silenced ? 0.09 : 0.12);
    },
    setSilenced(next: boolean) {
      silenced = next;
      controls.refreshVolume();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (activeMusic === controls) activeMusic = undefined;
      unsubscribe();
      source?.stop();
      source?.disconnect();
      volume?.disconnect();
    },
  };
  const unsubscribe = useSettings.subscribe((settings, previous) => {
    if (settings.musicVolume !== previous.musicVolume) controls.refreshVolume();
  });
  activeMusic = controls;

  async function play() {
    const context = audio ??= new AudioContext();
    let cached = musicBuffers.get(game);
    if (!cached) {
      cached = fetch(`/training/${track.name}-bgm.wav`)
        .then((response) => {
          if (!response.ok) throw new Error('無法載入背景音樂');
          return response.arrayBuffer();
        })
        .then((bytes) => context.decodeAudioData(bytes))
        .catch((error) => {
          musicBuffers.delete(game);
          throw error;
        });
      musicBuffers.set(game, cached);
    }
    const buffer = await cached;
    if (stopped) return;

    volume = context.createGain();
    volume.gain.value = targetVolume();
    const loop = context.createBufferSource();
    loop.buffer = buffer;
    loop.loop = true;
    loop.connect(volume).connect(context.destination);
    loop.start();
    source = loop;
  }

  void play().catch(() => { /* 背景音樂載入失敗時，繼續遊戲。 */ });
  return controls;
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
