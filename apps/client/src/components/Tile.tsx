import { useContext, type CSSProperties } from 'react';
import './style/Board.css';
import stateContext from '../internal';
import { useActivePack } from '../packStore';
import BackOfCard from './BackOfCard';
import cardFlipContext from '../cardFlipContext';
import Disc from './Disc';
import Icon from './Icon';
import TileLogo, { TileName } from './TileLogo';
import { tileCell, tileSide } from './boardLayout';
import { formatMoney } from './dashboard/format';
import { plural, t } from '../i18n';
import type { BoardInitTile } from './BoardInitState';

interface TileProps {
  initState: BoardInitTile;
  id: number;
  // Someone stands here / the player whose turn it is stands here.
  occupied: boolean;
  current: boolean;
}

// Default icons for generic non-property tile types; individual tiles can also
// set `icon` in a pack's tiles.json.
const defaultTypeIcons: Record<string, string> = {
  start: 'start',
  chest: 'chest',
  expense: 'tax',
  chance: 'chance',
  jail: 'jail',
  parking: 'parking',
  gojail: 'gojail',
};

function Tile({
  initState, id, occupied, current,
}: TileProps) {
  const { state } = useContext(stateContext);
  const { cardsBack, dispatch } = useContext(cardFlipContext);
  const { tiles } = useActivePack();

  const handleCardClick = () => {
    const cardsFlipped = cardsBack.map((card, index) => {
      if (card.clicked) return { ...card, clicked: false };
      if (index === id) return { ...card, clicked: true };
      return card;
    });
    dispatch({ type: 'FLIP_CARD', payload: cardsFlipped });
  };

  const isOwned = state.loaded
    && Object.prototype.hasOwnProperty.call(state.boardState.ownedProps, id);
  const owned = isOwned ? state.boardState.ownedProps[id] : undefined;
  const owner = owned ? state.players[owned.id] : undefined;
  const ownerName = owner?.name ?? '';
  const isStreet = initState.color && initState.color !== 'railroad';
  const tile = tiles[id];
  const tileIcon = tile?.icon ?? (tile ? defaultTypeIcons[tile.tileType] : undefined);
  const { row, column } = tileCell(id);

  return (
    <>
      <button
        type="button"
        data-tile={id}
        onClick={handleCardClick}
        className={`Tile tile--${tileSide(id)}${tile?.logo ? ' tile--logo' : ''}${owned ? ' tile--owned' : ''}${owned?.mortgaged ? ' tile--mortgaged' : ''}${occupied ? ' tile--occupied' : ''}${current ? ' tile--current' : ''}`}
        style={{
          gridRow: row,
          gridColumn: column,
          '--owner': owned ? `var(--player-${owned.color})` : undefined,
        } as CSSProperties}
      >
        {isStreet
          ? (
            <span className="tile__strip" style={{ backgroundColor: `var(--group-${initState.color})` }}>
              {owned && owned.houses > 0
                ? (
                  <span
                    className="tile__buildings"
                    title={owned.houses === 5 ? t('hotel') : plural(owned.houses, 'plural.house')}
                  >
                    {owned.houses === 5
                      ? (
                        <span className="tile__building tile__building--hotel" aria-label={t('hotel')}>
                          <Icon name="hotel" />
                        </span>
                      )
                      : Array.from({ length: owned.houses }).map((_unused, index) => (
                        <span key={`house-${index}`} className="tile__building tile__building--house">
                          <Icon name="house" />
                        </span>
                      ))}
                  </span>
                )
                : <Icon name={initState.color ?? ''} />}
            </span>
          )
          : null}
        <span className="tile__body">
          <span className="tile__name">
            <TileName id={id} />
          </span>
          <TileLogo id={id} />
          {tileIcon ? <Icon name={tileIcon} /> : null}
          {initState.price ? <span className="tile__price">{formatMoney(initState.price)}</span> : null}
        </span>
        {owned
          ? (
            <span className="tile__owner" title={t('tileInfo.owner', { name: ownerName })}>
              {owned.mortgaged
                ? <span className="tile__mortgaged" title={t('tileInfo.mortgaged')}>{t('tileInfo.mortgagedMark')}</span>
                : null}
              <Disc name={ownerName} color={owned.color} avatar={owner?.avatar} />
            </span>
          )
          : null}
      </button>
      {cardsBack[id].clicked ? <BackOfCard id={id} handleCardClick={handleCardClick} /> : null}
    </>
  );
}

export default Tile;
