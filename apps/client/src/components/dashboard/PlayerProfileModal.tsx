import { useContext, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Disc from '../Disc';
import Icon from '../Icon';
import { t, tileName } from '../../i18n';
import { useActivePack } from '../../packStore';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

interface PlayerProfileModalProps {
  playerId: string | null;
  onClose: () => void;
}

export default function PlayerProfileModal({ playerId, onClose }: PlayerProfileModalProps) {
  const { state } = useContext(stateContext);
  const { tiles } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();

  const activePlayer = playerId ? state.players[playerId] : undefined;
  const finishedPlayer = playerId ? state.boardState.finishedPlayers[playerId] : undefined;
  const profile = activePlayer ?? finishedPlayer;
  const isBotControlledProfile = Boolean(profile?.isBot || activePlayer?.botTakeover);
  const botDifficulty = profile?.botDifficulty ?? 'medium';

  useEffect(() => {
    if (!playerId || !profile) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerId, profile, onClose]);

  const ownedTileIds = playerId
    ? Object.entries(state.boardState.ownedProps)
      .filter(([, owned]) => owned.id === playerId)
      .map(([id]) => Number(id))
      .sort((a, b) => a - b)
    : [];

  const transactions = playerId
    ? (state.boardState.transactions ?? [])
      .filter((tx) => tx.playerId === playerId)
      .slice()
      .reverse()
    : [];

  return (
    <AnimatePresence>
      {playerId && profile
        ? (
          <motion.div
            key="profile-modal"
            className="modal__overlay"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            {...backdropMotion}
          >
            <motion.div
              className="modal__card modal__card--wide"
              role="dialog"
              aria-label={t('profile.title', { name: profile.name })}
              {...modalMotion}
            >
              <button
                type="button"
                className="icon-btn modal__close"
                aria-label={t('close')}
                onClick={onClose}
              >
                <Icon name="close" />
              </button>
              <h2 className="modal__title">
                <Disc name={profile.name} color={profile.color} avatar={profile.avatar} />
                <span>{profile.name}</span>
                {isBotControlledProfile
                  ? (
                    <span className="tag tag--bot" title={t(`bot.difficulty.${botDifficulty}`)}>
                      {t('bot.badge')}
                    </span>
                  )
                  : null}
              </h2>

              <dl className="modal__facts">
                <dt>{t('profile.balance')}</dt>
                <dd>{activePlayer ? formatMoney(activePlayer.accountBalance) : t('players.bankrupt')}</dd>
                <dt>{t('profile.properties')}</dt>
                <dd>{ownedTileIds.length}</dd>
                {isBotControlledProfile
                  ? (
                    <>
                      <dt>{t('bot.difficulty.label')}</dt>
                      <dd>
                        {activePlayer?.botTakeover
                          ? `${t('bot.takeover.active')} (${t(`bot.difficulty.${botDifficulty}`)})`
                          : t(`bot.difficulty.${botDifficulty}`)}
                      </dd>
                    </>
                  )
                  : null}
              </dl>

              {ownedTileIds.length > 0
                ? (
                  <div className="profile-section">
                    <h3 className="profile-section__title">{t('profile.properties')}</h3>
                    <ul className="profile-props">
                      {ownedTileIds.map((tileID) => {
                        const owned = state.boardState.ownedProps[tileID];
                        const tile = tiles[tileID];
                        return (
                          <li key={tileID} className="profile-prop">
                            {tile?.color
                              ? <span className="profile-prop__dot" style={{ backgroundColor: `var(--group-${tile.color})` }} />
                              : null}
                            <span>{tileName(tileID)}</span>
                            {owned?.mortgaged ? <span className="tag">{t('back.mortgaged')}</span> : null}
                            {owned && owned.houses > 0
                              ? (
                                <span className="tag">
                                  {owned.houses === 5 ? t('hotel') : `×${owned.houses}`}
                                </span>
                              )
                              : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )
                : null}

              <div className="profile-section">
                <h3 className="profile-section__title">{t('profile.transactions')}</h3>
                {transactions.length > 0
                  ? (
                    <ul className="tx-list">
                      {transactions.map((tx) => {
                        const isPos = tx.amount > 0;
                        const signed = `${isPos ? '+' : '-'}${formatMoney(Math.abs(tx.amount))}`;
                        const label = t(tx.reason, {
                          counterparty: tx.counterparty ?? '',
                          tile: typeof tx.tileID === 'number' ? tileName(tx.tileID) : '',
                        });
                        return (
                          <li key={tx.id} className="tx-row">
                            <time className="tx-row__time">{tx.time.slice(0, 5)}</time>
                            <span className="tx-row__reason">{label}</span>
                            <span className={`tx-row__amount ${isPos ? 'tx-row__amount--pos' : 'tx-row__amount--neg'}`}>
                              {signed}
                            </span>
                            <span className="tx-row__after">{formatMoney(tx.balanceAfter)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )
                  : <p className="trade-empty">{t('profile.noTransactions')}</p>}
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
