import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
export default function AuctionPanel({ tokensSettled = true }: { tokensSettled?: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();
  const [bidInput, setBidInput] = useState(0);
  const [pendingBid, setPendingBid] = useState<number | null>(null);

  const { auction } = state.boardState;
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const pulse = useEffectsOn();

  // Clear pending quick-bid lock once the server advances highestBid or ends the auction.
  useEffect(() => {
    setPendingBid(null);
  }, [auction?.tileID, auction?.highestBid, auction?.phase]);

  const isPreparing = auction?.phase === 'preparing';
  const hasJoined = Boolean(auction && typeof playerId === 'string' && auction.joined.includes(playerId));
  const hasDeclined = Boolean(auction && typeof playerId === 'string' && auction.declinedInvite.includes(playerId));
  const isInvited = Boolean(auction && typeof playerId === 'string' && auction.active.includes(playerId));
  const joinedNames = auction
    ? auction.joined.map((id) => state.players[id]?.name).filter((n): n is string => Boolean(n))
    : [];
  const prepSlot = typeof document !== 'undefined'
    ? document.getElementById('board-notifications-top')
    : null;

  const prepBanner = (
    <AnimatePresence>
      {state.loaded && tokensSettled && auction && isPreparing
        ? (
          <motion.aside
            key="auction-prep"
            className="auction-prep"
            role="region"
            aria-label={t('auction.prepTitle', { tile: tileName(auction.tileID) })}
            {...modalMotion}
          >
            <div className="auction-prep__head">
              <h2 className="auction-prep__title">
                <Icon name="gavel" />
                <TileLogo id={auction.tileID} />
                {t('auction.prepTitle', { tile: tileName(auction.tileID) })}
              </h2>
              <span className="tag tag--turn">{plural(auction.timer, 'plural.second')}</span>
            </div>
            <div className="auction-prep__bar" aria-hidden="true">
              <div
                className="auction-prep__bar-fill"
                style={{ width: `${Math.min(100, Math.max(0, (auction.timer / 120) * 100))}%` }}
              />
            </div>
            <p className="modal__hint">{t('auction.prepHint', { price: formatMoney(auction.price) })}</p>
            <p className="auction-prep__joined">
              {joinedNames.length > 0
                ? t('auction.joinedList', { names: joinedNames.join(', ') })
                : t('auction.noneJoined')}
            </p>
            {isInvited
              ? (
                <div className="modal__actions">
                  {hasJoined
                    ? <p className="modal__hint">{t('auction.youJoined')}</p>
                    : (
                      <>
                        <button
                          className="btn btn--primary btn--small"
                          type="button"
                          onClick={() => socketFunctions.joinAuction()}
                        >
                          {t('auction.joinBtn')}
                        </button>
                        {!hasDeclined
                          ? (
                            <button
                              className="btn btn--small"
                              type="button"
                              onClick={() => socketFunctions.declineAuction()}
                            >
                              {t('auction.declineBtn')}
                            </button>
                          )
                          : <p className="modal__hint">{t('auction.youDeclined')}</p>}
                      </>
                    )}
                </div>
              )
              : <p className="modal__hint">{t('auction.watching')}</p>}
          </motion.aside>
        )
        : null}
    </AnimatePresence>
  );

  return (
    <>
      {prepSlot ? createPortal(prepBanner, prepSlot) : prepBanner}
      <AnimatePresence>
        {state.loaded && tokensSettled && auction && !isPreparing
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
                {myPlayer
                  ? (
                    <>
                      <dt>{t('auction.yourBalance')}</dt>
                      <dd>{formatMoney(myPlayer.accountBalance)}</dd>
                    </>
                  )
                  : null}
              </dl>
              {auction.passed.length > 0
                ? (
                  <p className="modal__hint">
                    {t('auction.passedList', {
                      names: auction.passed
                        .map((id) => state.players[id]?.name)
                        .filter((n): n is string => Boolean(n))
                        .join(', '),
                    })}
                  </p>
                )
                : null}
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
                            disabled={!canQuickBid || pendingBid !== null}
                            title={title}
                            onClick={() => {
                              setPendingBid(targetBid);
                              socketFunctions.placeBid(targetBid);
                            }}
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
                        name="auction-bid"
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
    </>
  );
}
