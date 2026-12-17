import {notice} from '../notice';
import {CountCue} from '../components/CountCue';
import {VoiceControls} from '../../voice/Controls';
import {stopVoice} from '../../voice/manager';
import { MusicControls } from '../Navigation';
// 共用 3D 遊戲、HTML 操作介面與側拍鏡頭。
import { useEffect, useMemo, useRef, useState } from 'react';
import { PostureCamera } from '../../devices/camera/posture';
import { EventBus } from '../../games/EventBus';
import { ThreeGame, stopGame, type GamePerformance } from '../../games/ThreeGame';
import { GAME_INFO } from '../../games/gameInfo';
import type { GameStartConfig, PauseReason, SessionResult } from '../../games/types';
import { frameFromLandmarks } from '../../screening/cva/chinTuckMetric';
import { useDevice } from '../../state/device';
import { useSettings } from '../../state/settings';
import { StopButton } from '../components/common';
import { playGameMusic, speak } from '../feedback';
import { ChinTuckPreview } from './ChinTuckPreview';

const PAUSE_TEXT: Record<PauseReason, string> = {
  signal: '訊號中斷，已暫停。請確認頭帶或鏡頭，恢復後會自動繼續。',
  hidden: '已暫停（切換到其他分頁）。',
  camera: '側拍鏡頭看不到你，已暫停。請讓耳朵和肩膀入鏡。',
  graphics: '3D 顯示暫時中斷，遊戲已暫停。恢復後會自動繼續。',
};

export function GamePlay({ config, onEnd, onExit }: {
  config: Omit<GameStartConfig, 'chinTuckProvider' | 'useImuPitchGuard'>;
  onEnd: (r: SessionResult) => void;
  onExit: () => void;
}) {
  const info = GAME_INFO[config.game];
  const gameSurface = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const sideCam = useSettings((s) => s.sideCameraDeviceId ?? s.cameraDeviceId);
  const music = useSettings((s) => s.music);
  const kind = useDevice((s) => s.kind);
  const status = useDevice((s) => s.status);
  const posture = useRef<PostureCamera | null>(null);
  const [cameraReady, setCameraReady] = useState(!info.needsPostureCamera);
  const [cameraError, setCameraError] = useState('');
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [paused, setPaused] = useState<PauseReason | null>(null);
  const [message, setMessage] = useState('');
  const [graphicsUnavailable, setGraphicsUnavailable] = useState(false);
  const [performance, setPerformance] = useState<GamePerformance | null>(null);
  const [score, setScore] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const poseReady = status.state === 'streaming' || status.state === 'stale';
  const [poseSeen, setPoseSeen] = useState(poseReady);
  const [musicSilenced, setMusicSilenced] = useState(false);
  const musicPlayer = useRef<ReturnType<typeof playGameMusic> | null>(null);
  const [ending,confirmEnd]=useState(false);
  const [held,hold]=useState(false);
  useEffect(()=>stopVoice,[]);
  const count=message.match(/\n([123])$/);
  const playMusic = !held && music && cameraReady && (!info.needsPose || poseReady || poseSeen) && !paused && !graphicsUnavailable;

  useEffect(() => EventBus.on('game:music-silence', setMusicSilenced), []);
  useEffect(() => {
    if (!playMusic) return;
    const player = playGameMusic(config.game);
    musicPlayer.current = player;
    return () => {
      player.stop();
      musicPlayer.current = null;
    };
  }, [config.game, playMusic]);
  useEffect(() => {
    if (playMusic) musicPlayer.current?.setSilenced(musicSilenced);
  }, [config.game, musicSilenced, playMusic]);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === gameSurface.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    if (!fullscreen && !expanded) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (document.fullscreenElement === gameSurface.current) void document.exitFullscreen().catch(() => undefined);
      setExpanded(false);
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [fullscreen, expanded]);

  const toggleFullscreen = async () => {
    const surface = gameSurface.current;
    if (!surface) return;
    if (document.fullscreenElement === surface) {
      await document.exitFullscreen().catch(() => undefined);
    } else if (expanded) {
      setExpanded(false);
    } else {
      try {
        if (surface.requestFullscreen) {
          await surface.requestFullscreen();
          return;
        }
      } catch {
        // 瀏覽器限制原生全螢幕時，改用遊戲填滿目前頁面。
      }
      if (surface.isConnected) setExpanded(true);
    }
  };

  useEffect(() => {
    if (poseReady) setPoseSeen(true);
  }, [poseReady]);

  useEffect(() => {
    if (!info.needsPostureCamera) return;
    const controller = new AbortController();
    const cam = new PostureCamera(sideCam);
    posture.current = cam;
    setCameraReady(false);
    setCameraError('');
    cam
      .start(controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setCameraReady(true);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setCameraError(notice(e,'無法開啟鏡頭，請檢查權限或關閉其他使用鏡頭的程式再試。'));
      });
    return () => {
      controller.abort();
      cam.stop();
      posture.current = null;
      stopVoice();
    };
  }, [info.needsPostureCamera, sideCam, cameraAttempt]);

  const fullConfig = useMemo<GameStartConfig>(
    () => ({
      ...config,
      chinTuckProvider: info.needsPostureCamera
        ? () => {
            const f = posture.current?.latestFrame;
            return f ? frameFromLandmarks(f.landmarks, f.width, f.height, f.t) : null;
          }
        : undefined,
      useImuPitchGuard: kind === 'ble',
    }),
    // 只在遊戲開始時決定一次；中途狀態改變不重開遊戲
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config],
  );

  if (info.needsPose && !poseReady && !poseSeen) {
    return (
      <div className="alert warn">
        <p>還沒有頭部姿態來源。請先到「裝置」頁連線頭帶，或選擇鏡頭／模擬。</p>
        <button className="btn" onClick={onExit}>返回訓練列表</button>
      </div>
    );
  }
  const sidePreviewExpanded = info.needsPostureCamera && (!cameraReady || paused === 'camera');
  const remaining = Math.max(0, config.durationSec - elapsed);

  return (
    <div className="game-theme" data-game={config.game} data-skin-tier={config.skin ?? 0}>
      <p className="muted small">
        {info.howTo}。{info.needsPose && '按空白鍵可以重新設定正中。'}按右下角按鈕停止。全螢幕時可按 Esc 返回。
      </p>
      <div ref={gameSurface} className={`game-wrap ${config.game === 'butterfly' ? 'butterfly' : ''} ${info.needsPostureCamera ? 'chin-tuck' : ''} ${expanded ? 'is-expanded' : ''}`}>
        {cameraReady && !graphicsUnavailable && <ThreeGame held={held}
          config={fullConfig}
          onEnd={onEnd}
          onProgress={(p) => {
            setScore(p.score);
            setElapsed(p.elapsedSec);
          }}
          onPause={(reason) => {
            setPaused(reason);
            stopVoice();if(reason!=='hidden')speak(PAUSE_TEXT[reason],{kind:'device'});
          }}
          onResume={() => {
            stopVoice();setPaused(null);
            if (info.needsPostureCamera) speak('已恢復，請繼續', { duckMusic: true });
          }}
          onStatus={setMessage}
          onPerformance={setPerformance}
          onUnavailable={() => setGraphicsUnavailable(true)}
        />}
        {info.needsPostureCamera && !graphicsUnavailable && (
          <ChinTuckPreview
            deviceId={sideCam}
            posture={cameraReady ? posture.current : null}
            paused={paused === 'camera'}
            error={cameraError}
            onRetry={() => {
              setCameraError('');
              setCameraAttempt((attempt) => attempt + 1);
            }}
            onExit={onExit}
          />
        )}
        <header className="game-hud">
          <h2>{info.name}<span>{info.exercise}</span></h2>
          <div className="game-hud-stats">
            <span>分數 <b>{score}</b></span>
            <span>剩餘 <b>{Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</b></span>
            {!graphicsUnavailable&&cameraReady&&<button className="game-fullscreen" type="button" onClick={()=>{stopVoice();confirmEnd(false);hold(!held)}}>{held?'繼續':'暫停'}</button>}
            <button className="game-fullscreen" type="button" onClick={() => void toggleFullscreen()}>
              {fullscreen || expanded ? '退出全螢幕' : '全螢幕'}
            </button>
          </div>
        </header>
        {held&&<div className="countdown">{ending?'確定要結束這次訓練嗎？':'已暫停'}<VoiceControls text={info.howTo}/><div className="pause-music"><MusicControls/></div><button className="btn primary" onClick={()=>{stopVoice();confirmEnd(false);hold(false)}}>繼續遊戲</button>{ending?<button className="btn danger" onClick={stopGame}>確認結束</button>:<button className="btn" onClick={()=>confirmEnd(true)}>結束訓練</button>}</div>}
        {count&&!held&&!paused&&<div className="countdown cue-overlay"><span>{message.split('\n')[0]}</span><CountCue value={Number(count[1])} fraction={Number(count[1])/3}/></div>}
        {message && !count && !held && !paused && !graphicsUnavailable && (
          <p className="game-live-cue" role="status">{message}</p>
        )}
        {graphicsUnavailable && (
          <div className="game-retry">
            <p role="alert">無法啟動 3D 顯示。請使用支援 WebGL 2 的瀏覽器並開啟硬體加速。</p>
            <div className="row">
              <button className="btn primary" onClick={() => setGraphicsUnavailable(false)}>重試 3D</button>
              <button className="btn" onClick={onExit}>返回訓練列表</button>
            </div>
          </div>
        )}
        {paused && !sidePreviewExpanded && (fullscreen || expanded) && (
          <p className="game-live-cue" role="status">{PAUSE_TEXT[paused]}</p>
        )}
        <StopButton onStop={cameraReady && !graphicsUnavailable ? stopGame : onExit} />
      </div>
      {performance && !graphicsUnavailable && (
        <details className="game-performance muted small">
          <summary>效能資訊</summary>
          <div data-quality={performance.quality}>
            {config.graphicsMode === 'low' ? '手動・' : '自動・'}
            {{ standard: '標準畫質', reduced: '簡化畫質', low: '低畫質（30 FPS 上限）' }[performance.quality]}
            ・畫面 {performance.fps} FPS・姿態 {performance.poseHz} Hz
          </div>
        </details>
      )}
      {paused && !sidePreviewExpanded && <div className="alert warn" style={{ marginTop: 8 }}>{PAUSE_TEXT[paused]}</div>}
    </div>
  );
}
