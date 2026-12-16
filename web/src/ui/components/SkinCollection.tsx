import type { CSSProperties } from 'react';
import { GAME_IDS, type GameId, type SkinTier, type TrainingDays } from '../../data/types';
import { GAME_INFO } from '../../games/gameInfo';
import { availableSkin, SKINS, SKIN_TIERS, skinCssColor } from '../../games/skins';

const SYMBOL = { romCatch: '✦', butterfly: '🦋', relocation: '◆', chinTuck: '●' };

export function SkinSwatch({ game, tier }: { game: GameId; tier: SkinTier }) {
  const { color, accent } = SKINS[game][tier];
  return <span className="skin-swatch" aria-hidden="true" style={{ '--skin': skinCssColor(color), '--skin-accent': skinCssColor(accent) } as CSSProperties}>{SYMBOL[game]}</span>;
}

export function SkinCollection({ days, equipped }: { days: TrainingDays; equipped: Partial<Record<GameId, SkinTier>> }) {
  return (
    <section className="card" aria-labelledby="skin-collection-heading">
      <h2 id="skin-collection-heading">星空圖鑑</h2>
      <p className="muted small">每款遊戲各自累計完成訓練的日期，同一天只計一次。</p>
      <div className="skin-collection">
        {GAME_IDS.map((game) => {
          const count = days[game] ?? 0;
          const current = availableSkin(equipped[game], count);
          return (
            <div className="skin-set game-theme" key={game} data-game={game}>
              <h3>{GAME_INFO[game].name}</h3>
              <p className="muted small">累積 {count} 個練習日</p>
              <ul>
                {SKIN_TIERS.map((tier) => (
                  <li key={tier} className={count < tier ? 'skin-locked' : undefined}>
                    <SkinSwatch game={game} tier={tier} />
                    <div>
                      <strong>{SKINS[game][tier].name}</strong>
                      <div className="muted small">
                        {current === tier ? '使用中' : count >= tier ? '已解鎖'
                          : `${count}／${tier} 天・${tier === 1 ? '首次完成' : '累積練習'}`}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
