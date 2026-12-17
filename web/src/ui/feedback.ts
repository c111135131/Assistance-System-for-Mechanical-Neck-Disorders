// 執行測驗流程送出的效果：語音（zh-TW）、提示音、頭帶震動、歸零。
// 沒有中文語音時改用提示音；閉眼測驗靠聲音與震動，所以兩者都要可靠。
import { poseHub } from '../core/pose/PoseHub';
import type { GameId } from '../games/types';
import type { Effect } from '../screening/effects';
import { useSettings } from '../state/settings';

let audio: AudioContext | null = null;
const musicBuffers = new Map<GameId, Promise<AudioBuffer>>();
let activeMusic: { refreshVolume: () => void } | undefined;
import { speak, useVoice,stopVoice } from '../voice/manager';
export {speak};
useVoice.subscribe((s,prev)=>{if(s.phase!==prev.phase)activeMusic?.refreshVolume()});

const GAME_MUSIC: Record<GameId, { name: string; volume: number }> = {
  romCatch: { name: 'star-catching', volume: 0.10 },
  butterfly: { name: 'butterfly', volume: 0.12 },
  relocation: { name: 'treasure', volume: 0.085 },
  chinTuck: { name: 'chin-tuck', volume: 0.075 },
};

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
    const duck = useVoice.getState().phase === 'playing' ? 0.22 : 1;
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
  const lines=effects.flatMap(e=>e.type==='speak'?[e.text]:[]);
  if(lines.length&&lines[0].endsWith('完成'))stopVoice();
  if(lines.length) speak(lines.join('。'),{kind:lines.length===1&&lines[0].endsWith('完成')?'completion':'action'});
  for (const e of effects) {
    switch (e.type) {
      case 'speak':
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
