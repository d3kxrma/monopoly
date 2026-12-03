import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Icon from '../Icon';
import { t, tileName } from '../../i18n';
import { useActivePack } from '../../packStore';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

export function canAffordProperty(
  player: { accountBalance: number } | undefined,
  tile: { price?: number } | undefined,
): boolean {
  return Boolean(player && tile && player.accountBalance >= (tile.price ?? 0));
}

// Offered to the current player when they land on an unowned property: buy it at
// list price, or send it to auction. `tokenArrived` lets Dashboard hold the
// prompt until the player's token has finished walking to the landing tile.
export default function BuyPrompt({ tokenArrived }: { tokenArrived: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { tiles, colorGroups } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const currentTile = myPlayer ? tiles[myPlayer.currentTile] : undefined;
  const canAfford = canAffordProperty(myPlayer, currentTile);
  const group = currentTile?.color ? colorGroups[currentTile.color] : undefined;
  const ownedInGroup = group && typeof playerId === 'string'
    ? group.filter((idx) => state.boardState.ownedProps[idx]?.id === playerId).length
    : 0;

  const show = state.loaded
    && state.boardState.currentPlayer.id === playerId
    && state.turnInfo.canBuyProp
    && tokenArrived;

  return (
    <AnimatePresence>
      {show
        ? (
          <motion.div key="buy-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card" role="dialog" aria-label={t('buy.yes')} {...modalMotion}>
              {myPlayer && currentTile
                ? (
                  <>
                    <h2 className="modal__title">
                      {currentTile.color && group
                        ? <span className="profile-prop__dot" style={{ backgroundColor: `var(--group-${currentTile.color})`, width: '0.85rem', height: '0.85rem' }} />
                        : <Icon name="house" />}
                      {t('buy.title', { tile: tileName(myPlayer.currentTile) })}
                    </h2>
                    <dl className="modal__facts">
                      <dt>{t('buy.price')}</dt>
                      <dd>{formatMoney(currentTile.price ?? 0)}</dd>
                      {currentTile.rent
                        ? (
                          <>
                            <dt>{t('buy.rent')}</dt>
                            <dd>{formatMoney(currentTile.rent)}</dd>
                          </>
                        )
                        : null}
                      {group
                        ? (
                          <>
                            <dt>{t('buy.groupOwned')}</dt>
                            <dd>{`${ownedInGroup} / ${group.length}`}</dd>
                          </>
                        )
                        : null}
                      <dt>{t('buy.balance')}</dt>
                      <dd>{formatMoney(myPlayer.accountBalance)}</dd>
                    </dl>
                  </>
                )
                : <h2 className="modal__title">{t('buy.titleUnknown')}</h2>}
              <div className="modal__actions">
                <button
                  className="btn btn--primary btn--big"
                  type="button"
                  disabled={!canAfford}
                  title={!canAfford ? t('buy.cantAfford', { price: formatMoney(currentTile?.price ?? 0) }) : undefined}
                  onClick={() => socketFunctions.buyProperty()}
                >
                  {t('buy.yes')}
                </button>
                <button className="btn btn--big" type="button" onClick={() => socketFunctions.declineProperty()}>
                  {t('buy.auction')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
