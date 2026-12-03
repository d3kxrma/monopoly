import { useContext, type CSSProperties, type RefObject } from 'react';
import type { FinishedPlayer } from '@monopoly/shared';
import stateContext from '../internal';
import Disc from './Disc';
import { t } from '../i18n';
import type { Spot } from './boardLayout';

export interface BankruptTokenSpot {
  id: string;
  spot: Spot;
  player: FinishedPlayer;
}

interface TokensProps {
  spots: { id: string; spot: Spot }[];
  bankruptSpots?: BankruptTokenSpot[];
  // Tokens on their way: they skip the CSS transition, the animation moves them.
  moving: string[];
  // Filled with each token's element, for useTokenMoves to animate.
  elements: RefObject<Record<string, HTMLElement | null>>;
}

// All player tokens, each on the track segment of its tile.
export default function Tokens({
  spots, bankruptSpots = [], moving, elements,
}: TokensProps) {
  const { state } = useContext(stateContext);

  return (
    <div className="tokens">
      {bankruptSpots.map(({ id, spot, player }) => (
        <div
          key={`bankrupt-${id}`}
          data-player={id}
          className="token token--bankrupt"
          title={`${player.name} (${t('players.bankrupt')})`}
          style={{ left: spot.x, top: spot.y, '--size': `${spot.size}px` } as CSSProperties}
        >
          <Disc name={player.name} color={player.color} avatar={player.avatar} />
        </div>
      ))}
      {spots.map(({ id, spot }) => {
        const {
          name, color, avatar, isJail,
        } = state.players[id];
        const classes = ['token'];
        if (state.boardState.currentPlayer.id === id) classes.push('token--current');
        if (moving.includes(id)) classes.push('token--moving');
        if (isJail) classes.push('token--jailed');
        return (
          <div
            key={id}
            ref={(element) => { elements.current[id] = element; }}
            data-player={id}
            className={classes.join(' ')}
            title={isJail ? `${name} (${t('players.jail')})` : name}
            style={{ left: spot.x, top: spot.y, '--size': `${spot.size}px` } as CSSProperties}
          >
            <Disc name={name} color={color} avatar={avatar} />
          </div>
        );
      })}
    </div>
  );
}
