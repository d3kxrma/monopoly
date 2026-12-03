import { useContext, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Icon from '../Icon';
import TileLogo from '../TileLogo';
import { plural, t, tileName } from '../../i18n';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';
import { useEffectsOn } from '../EffectsToggle';

export const QUICK_BID_DELTAS = [10, 20, 50] as const;

export function canPlaceQuickBid(
  auction: { highestBid: number; highestBidder: string | null },
  playerId: string | false,
  balance: number | undefined,
  delta: number,
): boolean {
  if (typeof playerId !== 'string' || balance === undefined) return false;
  if (auction.highestBidder === playerId) return false;
  return auction.highestBid + delta <= balance;
}

// Live auction modal: shows the tile, list price, leading bid and countdown.
// Eligible players get quick-bid buttons, a bid form, and a "Pass" action; everyone else watches.
export default function AuctionPanel() {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();
  const [bidInput, setBidInput] = useState(0);

  const { auction } = state.boardState;
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const pulse = useEffectsOn();

  return (
    <AnimatePresence>
      {state.loaded && auction
        ? (
          <motion.div key="auction-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card" role="dialog" aria-label={t('auction.title', { tile: tileName(auction.tileID) })} {...modalMotion}>
              <h2 className="modal__title">
                <Icon name="gavel" />
                <TileLogo id={auction.tileID} big />
                {t('auction.title', { tile: tileName(auction.tileID) })}
              </h2>
              <dl className="modal__facts">
                <dt>{t('auction.listPrice')}</dt>
                <dd>{formatMoney(auction.price)}</dd>
                <dt>{auction.highestBidder ? t('auction.highestBid', { name: auction.highestBidderName ?? '' }) : t('auction.noBids')}</dt>
                {/* A new bid remounts the sum, which pulses once. */}
                <dd key={auction.highestBid} className={pulse && auction.highestBidder ? 'fx-bid' : undefined}>
                  {auction.highestBidder ? formatMoney(auction.highestBid) : '—'}
                </dd>
                <dt>{t('timeLeftLabel')}</dt>
                <dd>{plural(auction.timer, 'plural.second')}</dd>
              </dl>
              {auction.active.includes(playerId as string)
                ? (
                  <>
                    <div className="auction__quick-bids" role="group" aria-label={t('auction.quickBids')}>
                      {QUICK_BID_DELTAS.map(delta => {
                        const targetBid = auction.highestBid + delta;
                        const isLeading = auction.highestBidder === playerId;
                        const canQuickBid = canPlaceQuickBid(auction, playerId, myPlayer?.accountBalance, delta);
                        const title = isLeading
                          ? t('auction.leading')
                          : !canQuickBid
                            ? t('auction.cantAffordBid', { price: formatMoney(targetBid) })
                            : t('auction.quickBidTitle', { price: formatMoney(targetBid) });
                        return (
                          <button
                            key={delta}
                            className="btn btn--small"
                            type="button"
                            disabled={!canQuickBid}
                            title={title}
                            onClick={() => socketFunctions.placeBid(targetBid)}
                          >
                            +{delta}
                          </button>
                        );
                      })}
                    </div>
                    <form
                      className="modal__actions"
                      onSubmit={e => {
                        e.preventDefault();
                        socketFunctions.placeBid(bidInput);
                        setBidInput(0);
                      }}
                    >
                      <input
                        className="field"
                        type="number"
                        min={auction.highestBid + 1}
                        value={bidInput || ''}
                        onChange={e => setBidInput(parseInt(e.target.value, 10) || 0)}
                        placeholder={t('auction.yourBid')}
                        aria-label={t('auction.yourBid')}
                      />
                      <button className="btn btn--primary" type="submit">{t('auction.bid')}</button>
                    </form>
                    {auction.highestBidder === playerId
                      ? <p className="modal__hint">{t('auction.leading')}</p>
                      : auction.passed.includes(playerId as string)
                        ? <p className="modal__hint">{t('auction.declined')}</p>
                        : (
                          <button
                            className="btn btn--danger"
                            type="button"
                            title={t('auction.passTitle')}
                            onClick={() => socketFunctions.passBid()}
                          >
                            {t('auction.pass')}
                          </button>
                        )}
                  </>
                )
                : <p className="modal__hint">{t('auction.watching')}</p>}
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
