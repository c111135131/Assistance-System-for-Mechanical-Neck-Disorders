import {SilkCover} from './SilkCover';
import {FlowHead} from '../FlowHead';
import {VoiceControls} from '../../voice/Controls';
import { GAME_INFO } from '../../games/gameInfo';
import type { GameId } from '../../games/types';
import type { SkinTier } from '../../data/types';
import { SKINS, SKIN_TIERS } from '../../games/skins';
import type { GraphicsMode } from '../../games/three/graphicsQuality';
import { TrainingInput } from './TrainingInput';
import { SkinSwatch } from '../components/SkinCollection';

export function GameIntro({ game, graphicsMode, onGraphicsModeChange, skin, skinDays, skinPending, skinError, onSkinChange, onContinue }: {
  game: GameId;
  graphicsMode: GraphicsMode;
  onGraphicsModeChange: (mode: GraphicsMode) => void;
  skin: SkinTier;
  skinDays: number;
  skinPending: boolean;
  skinError: string;
  onSkinChange: (tier: SkinTier) => void;
  onContinue: () => void;
}) {
  const info = GAME_INFO[game];
  const narration = `${info.name}。${info.instructions.join('。')}。`;

  return (
    <section className="card game-intro game-theme" data-game={game} aria-labelledby="game-intro-title">
      <div className="tutorial"><SilkCover game={game} intro/><details><summary>查看動作示範</summary><FlowHead mode={game}/></details></div>
      <div className="game-intro-content">
        <h2 id="game-intro-title">{info.name}</h2>
        <p className="muted">{info.exercise}</p>
        <VoiceControls text={narration} auto/>
        <ol>
          {info.instructions.map((instruction) => <li key={instruction}>{instruction}</li>)}
        </ol>
        <label className="row">
          <span>畫質</span>
          <select className="btn" value={graphicsMode} onChange={(event) => onGraphicsModeChange(event.target.value === 'low' ? 'low' : 'auto')}>
            <option value="auto">自動</option>
            <option value="low">低畫質（30 FPS 上限）</option>
          </select>
        </label>
        <div className="row skin-picker">
          <SkinSwatch game={game} tier={skin} />
          <label className="row">
            <span>造型</span>
            <select className="btn" value={skin} disabled={skinPending} onChange={(event) => onSkinChange(Number(event.target.value) as SkinTier)}>
              <option value={0}>{SKINS[game][0].name}</option>
              {SKIN_TIERS.map((tier) => (
                <option key={tier} value={tier} disabled={skinDays < tier}>
                  {SKINS[game][tier].name}{skinDays < tier ? `（${skinDays}／${tier} 天）` : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
        {skinError && <p className="alert warn small" role="alert">{skinError}</p>}
        <TrainingInput sideCamera={info.needsPostureCamera} onContinue={onContinue} locked={skinPending} />
      </div>
    </section>
  );
}
