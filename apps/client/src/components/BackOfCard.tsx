import { useState, useContext, useEffect } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { houseSellRefund, unmortgageCost as costToUnmortgage } from '@monopoly/shared';
import cardFlipContext from '../cardFlipContext';
import stateContext from '../internal';
import { useActivePack } from '../packStore';
import sellPromptContext from '../sellPromptContext';
import { formatMoney } from './dashboard/format';
import { plural, t } from '../i18n';
import Disc from './Disc';
import Icon from './Icon';
import TileLogo, { TileName } from './TileLogo';
import DeckViewerModal, { type DeckTab } from './dashboard/DeckViewerModal';
import './style/BackOfCard.css';

interface BackOfCardProps {
  id: number;
  handleCardClick: () => void;
}

export const isBuildAllowedForTurn = (
  gameStarted: boolean,
  currentPlayerId: string,
  playerId: string | false,
): boolean => gameStarted && typeof playerId === 'string' && currentPlayerId === playerId;

const BackOfCard = ({ id, handleCardClick }: BackOfCardProps) => {
  const { cardsBack } = useContext(cardFlipContext);
  const backOfCard = cardsBack[id];
  const [ownership, setOwnership] = useState<string | false>(false);
  const [deckViewer, setDeckViewer] = useState<DeckTab | null>(null);
  const { state, playerId, socketFunctions } = useContext(stateContext);
  const { openTrade } = useContext(sellPromptContext);
  const reduced = useReducedMotion() ?? false;
  const { tiles, colorGroups } = useActivePack();
  const owned = state.boardState.ownedProps[id];
  const tile = tiles[id];

  // Mirror the server's build/mortgage rules so buttons can be enabled/disabled
  // (the server still validates every action authoritatively).
  const isStreet = tile?.tileType === 'normal' && typeof tile.houseCost === 'number';
  const group = tile?.color ? colorGroups[tile.color] : undefined;
  const ownsGroup = !!group && group.every(t => state.boardState.ownedProps[t]?.id === playerId);
  const groupHouses = group ? group.map(t => state.boardState.ownedProps[t]?.houses ?? 0) : [];
  const minGroupHouses = groupHouses.length ? Math.min(...groupHouses) : 0;
  const maxGroupHouses = groupHouses.length ? Math.max(...groupHouses) : 0;
  const groupHasMortgage = !!group && group.some(t => state.boardState.ownedProps[t]?.mortgaged);
  const myBalance = typeof playerId === 'string' ? state.players[playerId]?.accountBalance ?? 0 : 0;
  const houseCost = tile?.houseCost ?? 0;
  const houseSellValue = houseSellRefund(houseCost);
  const houses = owned?.houses ?? 0;
  const isMortgaged = !!owned?.mortgaged;
  const mortgageValue = Math.floor((tile?.price ?? 0) / 2);
  const unmortgageCost = costToUnmortgage(tile?.price ?? 0);

  const groupHasHouses = !!group && group.some(t => (state.boardState.ownedProps[t]?.houses ?? 0) > 0);
  const isMyTurn = isBuildAllowedForTurn(
    state.boardState.gameStarted,
    state.boardState.currentPlayer.id,
    playerId,
  );
  const canBuild = isMyTurn && isStreet && ownsGroup && !groupHasMortgage && !isMortgaged
    && houses < 5 && houses === minGroupHouses && myBalance >= houseCost;
  const canSellHouse = isStreet && houses > 0 && houses === maxGroupHouses;
  const canMortgage = !isMortgaged && houses === 0 && !groupHasHouses;
  const canUnmortgage = isMortgaged && myBalance >= unmortgageCost;

  const buildTitle = (() => {
    if (canBuild) return t('back.canBuild', { price: formatMoney(houseCost) });
    if (!isMyTurn) return t('back.onlyOnYourTurn');
    if (!ownsGroup) return t('back.needGroup');
    if (groupHasMortgage || isMortgaged) return t('back.unmortgageFirst');
    if (houses >= 5) return t('back.hasHotel');
    if (houses !== minGroupHouses) return t('back.buildEvenly');
    return t('back.cantAffordHouse', { price: formatMoney(houseCost) });
  })();
  const sellHouseTitle = (() => {
    if (canSellHouse) return t('back.canSellHouse', { price: formatMoney(houseSellValue) });
    if (houses === 0) return t('back.noHouses');
    return t('back.sellEvenly');
  })();
  const mortgageTitle = (() => {
    if (canMortgage) return t('back.canMortgage', { price: formatMoney(mortgageValue) });
    if (houses > 0 || groupHasHouses) return t('back.sellHousesFirst');
    return t('back.alreadyMortgaged');
  })();
  const unmortgageTitle = canUnmortgage
    ? t('back.canUnmortgage', { price: formatMoney(unmortgageCost) })
    : t('back.cantUnmortgage', { price: formatMoney(unmortgageCost) });

  useEffect(() => {
    if (Object.prototype.hasOwnProperty.call(state.boardState.ownedProps, id)) {
      setOwnership(state.boardState.ownedProps[id].id);
    } else {
      setOwnership(false);
    }
  }, [state.boardState.ownedProps, id]);

  const owner = owned ? state.players[owned.id] : undefined;
  const isSeatedPlayer = typeof playerId === 'string' && Boolean(state.players[playerId]);
  const isGroup = backOfCard.color && colorGroups[backOfCard.color];
  const isRailroad = tile?.tileType === 'railroad';
  const isCompany = tile?.tileType === 'company';
  const ownerRailroadCount = owned && isRailroad
    ? tiles.reduce((n, item, idx) => (
      item.tileType === 'railroad' && state.boardState.ownedProps[idx]?.id === owned.id ? n + 1 : n
    ), 0)
    : 0;
  const ownerCompanyCount = owned && isCompany
    ? tiles.reduce((n, item, idx) => (
      item.tileType === 'company' && state.boardState.ownedProps[idx]?.id === owned.id ? n + 1 : n
    ), 0)
    : 0;
  const ownerHasMonopoly = Boolean(
    owned && group && group.every((idx) => state.boardState.ownedProps[idx]?.id === owned.id),
  );

  useEffect(() => {
    if (deckViewer !== null) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCardClick();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deckViewer, handleCardClick]);

  // "label|price" lines; lines without a price are plain text.
  const details = [
    backOfCard.details1, backOfCard.details2, backOfCard.details3, backOfCard.details4, backOfCard.details5,
  ].filter(line => line !== undefined);

  return (
    <>
      <div className="property-card__scrim" aria-hidden="true" onClick={handleCardClick} />
      <motion.article
        className="property-card"
        initial={reduced ? { opacity: 0 } : { rotateY: -90, opacity: 0 }}
        animate={reduced ? { opacity: 1 } : { rotateY: 0, opacity: 1 }}
        transition={reduced ? { duration: 0 } : { duration: 0.25, ease: 'easeOut' }}
        style={{ transformPerspective: 900 }}
      >
        <header className="property-card__header" style={isGroup ? { backgroundColor: `var(--group-${backOfCard.color})` } : undefined}>
          {isGroup ? <Icon name={backOfCard.color ?? ''} /> : null}
          <TileLogo id={id} big />
          <h3>
            <TileName id={id} />
          </h3>
          <button type="button" className="icon-btn" aria-label={t('close')} onClick={handleCardClick}><Icon name="close" /></button>
        </header>
        <div className="property-card__body">
          {backOfCard.price
            ? (
              <p className="property-card__prices">
                <span>{t('back.price', { price: formatMoney(backOfCard.price) })}</span>
                {backOfCard.rent ? <span>{t('back.rent', { price: formatMoney(backOfCard.rent) })}</span> : null}
              </p>
            )
            : null}
          {details.length > 0
            ? (
              <ul className="property-card__details">
                {isStreet && backOfCard.rent
                  ? (
                    <li className={ownerHasMonopoly && houses === 0 && !isMortgaged ? 'property-card__detail--active' : undefined}>
                      <span>{t('back.monopolyRent')}</span>
                      <span>{formatMoney(backOfCard.rent * 2)}</span>
                    </li>
                  )
                  : null}
                {details.map((line, index) => {
                  const [label, price] = line.split('|');
                  const isActiveTier = !isMortgaged && (
                    (isStreet && houses === index + 1)
                    || (isRailroad && ownerRailroadCount === index + 1)
                    || (isCompany && ownerCompanyCount === index + 1)
                  );
                  return (
                    <li key={line} className={isActiveTier ? 'property-card__detail--active' : undefined}>
                      <span>{label}</span>
                      {price ? <span>{price}</span> : null}
                    </li>
                  );
                })}
              </ul>
            )
            : null}
          {(backOfCard.houseCost || backOfCard.mortgage)
            ? (
              <p className="property-card__meta">
                {backOfCard.houseCost ? <span>{t('back.houseCost', { price: formatMoney(backOfCard.houseCost) })}</span> : null}
                {backOfCard.mortgage ? <span>{t('back.mortgageValue', { price: formatMoney(backOfCard.mortgage) })}</span> : null}
              </p>
            )
            : null}
          {owned
            ? (
              <p className="property-card__owner">
                <Disc name={owner?.name ?? ''} color={owned.color} avatar={owner?.avatar} />
                <span>{ownership === playerId ? t('back.yours') : owner?.name}</span>
                {owned.mortgaged ? <span className="tag tag--bad">{t('back.mortgaged')}</span> : null}
                {owned.houses > 0
                  ? (
                    <span className="tag">
                      <Icon name={owned.houses === 5 ? 'hotel' : 'house'} />
                      {owned.houses === 5 ? t('hotel') : plural(owned.houses, 'plural.house')}
                    </span>
                  )
                  : null}
              </p>
            )
            : null}
          {ownership && isSeatedPlayer
            ? ownership !== playerId
              ? (
                <section className="property-card__buttons">
                  <button
                    type="button"
                    disabled={groupHasHouses || houses > 0}
                    title={groupHasHouses || houses > 0 ? t('back.sellHousesFirst') : undefined}
                    onClick={() => openTrade({ targetPlayerId: ownership, requestTileID: id })}
                    className="btn btn--primary"
                  >
                    {t('back.makeOffer')}
                  </button>
                </section>
              )
              : (
                <section className="property-card__buttons">
                  {isStreet && !isMortgaged
                    ? (
                      <>
                        <button type="button" disabled={!canBuild} title={buildTitle} onClick={() => socketFunctions.buildHouse(id)} className="btn btn--primary btn--small">{t('back.buildPrice', { price: formatMoney(houseCost) })}</button>
                        <button type="button" disabled={!canSellHouse} title={sellHouseTitle} onClick={() => socketFunctions.sellHouse(id)} className="btn btn--small">{t('back.sellHouse', { price: formatMoney(houseSellValue) })}</button>
                      </>
                    )
                    : null}
                  {isMortgaged
                    ? <button type="button" disabled={!canUnmortgage} title={unmortgageTitle} onClick={() => socketFunctions.unmortgageProperty(id)} className="btn btn--small">{t('back.unmortgagePrice', { price: formatMoney(unmortgageCost) })}</button>
                    : <button type="button" disabled={!canMortgage} title={mortgageTitle} onClick={() => socketFunctions.mortgageProperty(id)} className="btn btn--small">{t('back.mortgagePrice', { price: formatMoney(mortgageValue) })}</button>}
                  <button
                    type="button"
                    disabled={groupHasHouses || houses > 0}
                    title={groupHasHouses || houses > 0 ? t('back.sellHousesFirst') : t('trade.newBtn')}
                    onClick={() => openTrade({ offerTileID: id })}
                    className="btn btn--small"
                  >
                    {t('trade.newBtn')}
                  </button>
                </section>
              )
            : null}
          {tile?.tileType === 'chance' || tile?.tileType === 'chest'
            ? (
              <section className="property-card__buttons">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setDeckViewer(tile.tileType === 'chance' ? 'chance' : 'chest')}
                >
                  {t('back.viewCards')}
                </button>
              </section>
            )
            : null}
        </div>
        <DeckViewerModal
          open={deckViewer !== null}
          initialDeck={deckViewer ?? 'chance'}
          onClose={() => setDeckViewer(null)}
        />
      </motion.article>
    </>
  );
};

export default BackOfCard;
