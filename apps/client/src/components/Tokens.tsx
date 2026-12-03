import { useContext, type CSSProperties, type RefObject } from 'react';
import stateContext from '../internal';
import Disc from './Disc';
import type { Spot } from './boardLayout';

interface TokensProps {
  spots: { id: string; spot: Spot }[];
  // Tokens on their way: they skip the CSS transition, the animation moves them.
  moving: string[];
  // Filled with each token's element, for useTokenMoves to animate.
  elements: RefObject<Record<string, HTMLElement | null>>;
}

// All player tokens, each on the track segment of its tile.
export default function Tokens({ spots, moving, elements }: TokensProps) {
  const { state } = useContext(stateContext);

  return (
    <div className="tokens">
      {spots.map(({ id, spot }) => {
        const { name, color, avatar } = state.players[id];
        const classes = ['token'];
        if (state.boardState.currentPlayer.id === id) classes.push('token--current');
        if (moving.includes(id)) classes.push('token--moving');
        return (
          <div
            key={id}
            ref={(element) => { elements.current[id] = element; }}
            data-player={id}
            className={classes.join(' ')}
            style={{ left: spot.x, top: spot.y, '--size': `${spot.size}px` } as CSSProperties}
          >
            <Disc name={name} color={color} avatar={avatar} />
          </div>
        );
      })}
    </div>
  );
}
