import { useContext, useEffect, useState } from 'react';
import type { Transaction } from '@monopoly/shared';
import stateContext from '../../internal';
import displayPositionsContext from '../../displayPositionsContext';
import { useSettledState } from '../../useSettledState';
import Disc from '../Disc';
import Icon from '../Icon';
import EffectsToggle from '../EffectsToggle';
import LocaleSwitcher from '../LocaleSwitcher';
import SoundControls from '../SoundControls';
import { formatTime, plural, t } from '../../i18n';
import Balance from './Balance';
import GameTimer from './GameTimer';
import { formatMoney } from './format';
import PlayerProfileModal from './PlayerProfileModal';
import { formatSignedDelta, getLatestTransactionByPlayer } from './transactionDelta';

// The "Players" panel: the active roster (with balances, property counts, badges
// and a turn marker) plus a "Bankrupt" list once players start dropping out.
// `activePlayerId` is held by Dashboard so the turn marker only moves once every
// token has finished walking, rather than the instant the server flips turns.
export default function PlayerList({ activePlayerId }: { activePlayerId: string }) {
  const { state, playerId, onLeaveRoom } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [shownLatestTx, setShownLatestTx] = useState<Record<string, Transaction>>({});
  const tokensSettled = moving.length === 0;
  // Hold back roster updates (balances, jail/bankrupt badges, property counts)
  // while tokens are still walking so move outcomes are never spoiled early.
  const settledState = useSettledState(state, tokensSettled, !state.loaded);
  const ownedProps = Object.values(settledState.boardState.ownedProps);
  const isActiveSeatedPlayer = typeof playerId === 'string'
    && Boolean(state.players[playerId])
    && state.boardState.gameStarted
    && !state.boardState.winner;

  const handleLeaveClick = () => {
    if (isActiveSeatedPlayer) {
      setConfirmLeave(true);
    } else {
      onLeaveRoom();
    }
  };

  // Sync the displayed last-transaction badge only when tokens have settled so
  // an in-progress walk is not spoiled early.
  useEffect(() => {
    if (moving.length > 0) return;
    setShownLatestTx(getLatestTransactionByPlayer(state.boardState.transactions));
  }, [moving.length, state.boardState.transactions]);

  return (
    <section className="panel players">
      <div className="players__head">
        <div className="players__title-group">
          <h2 className="panel__title">{t('players.title')}</h2>
          <GameTimer />
        </div>
        <div className="players__controls">
          <SoundControls />
          <LocaleSwitcher />
          <EffectsToggle />
          <button
            type="button"
            className="sound-controls__btn"
            aria-label={t('leaveRoom.btn')}
            title={t('leaveRoom.btn')}
            onClick={handleLeaveClick}
          >
            <Icon name="leave" />
          </button>
        </div>
      </div>

      {settledState.loaded
        ? (
          <ul className="player-list">
            {Object.keys(settledState.players).map((player) => {
              const {
                name, color, avatar, accountBalance, isJail, getOutOfJailCards, disconnectedAt,
              } = settledState.players[player];
              const isCurrent = activePlayerId === player;
              const propertyCount = ownedProps.filter(owned => owned.id === player).length;
              const lastTx = shownLatestTx[player];
              return (
                <li
                  key={player}
                  className={`player-card player-card--clickable${isCurrent ? ' player-card--active' : ''}${disconnectedAt ? ' player-card--offline' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedPlayerId(player)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedPlayerId(player);
                    }
                  }}
                >
                  <Disc name={name} color={color} avatar={avatar} />
                  <div className="player-card__info">
                    <span className="player-card__name-row">
                      <span className="player-card__name">
                        {player === playerId ? t('players.you', { name }) : name}
                      </span>
                      {lastTx
                        ? (
                          <span className={`tx-delta ${lastTx.amount > 0 ? 'tx-delta--pos' : 'tx-delta--neg'}`}>
                            {formatSignedDelta(lastTx.amount, formatMoney)}
                          </span>
                        )
                        : null}
                    </span>
                    <span className="player-card__tags">
                      {isCurrent
                        ? <span className="tag tag--turn">{t(player === playerId ? 'turn.yours' : 'players.nowPlaying')}</span>
                        : null}
                      {disconnectedAt
                        ? (
                          <span
                            className="tag tag--bad"
                            title={t('players.offlineSince', { time: formatTime(disconnectedAt) })}
                          >
                            <Icon name="offline" />
                            {t('players.offline')}
                          </span>
                        )
                        : null}
                      {isJail
                        ? (
                          <span className="tag" title={t('players.inJail')}>
                            <Icon name="lock" />
                            {t('players.jail')}
                          </span>
                        )
                        : null}
                      {getOutOfJailCards > 0
                        ? (
                          <span
                            className="tag"
                            title={t('players.jailCards', { cards: plural(getOutOfJailCards, 'plural.card') })}
                          >
                            <Icon name="key" />
                            {getOutOfJailCards}
                          </span>
                        )
                        : null}
                    </span>
                  </div>
                  <div className="player-card__money">
                    <Balance value={accountBalance} />
                    <span className="player-card__count">{plural(propertyCount, 'plural.property')}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )
        : t('loading')}

      {settledState.loaded && Object.keys(settledState.boardState.finishedPlayers).length > 0
        ? (
          <>
            <h2 className="panel__title players__bankrupt">{t('players.bankruptTitle')}</h2>
            <ul className="player-list">
              {Object.keys(settledState.boardState.finishedPlayers).map((player) => {
                const { name, color, avatar } = settledState.boardState.finishedPlayers[player];
                return (
                  <li
                    key={player}
                    className="player-card player-card--clickable player-card--out"
                    data-finished={player}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedPlayerId(player)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPlayerId(player);
                      }
                    }}
                  >
                    <Disc name={name} color={color} avatar={avatar} />
                    <div className="player-card__info">
                      <span className="player-card__name">{name}</span>
                    </div>
                    <span className="player-card__count">{t('players.bankrupt')}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )
        : null}

      <PlayerProfileModal
        playerId={selectedPlayerId}
        onClose={() => setSelectedPlayerId(null)}
      />

      {confirmLeave
        ? (
          <div className="modal__overlay" role="presentation" onClick={() => setConfirmLeave(false)}>
            <div
              className="modal__card"
              role="dialog"
              aria-label={t('leaveRoom.confirmTitle')}
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="modal__title">{t('leaveRoom.confirmTitle')}</h2>
              <p className="modal__hint">{t('leaveRoom.confirmHint')}</p>
              <div className="modal__actions">
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={() => {
                    setConfirmLeave(false);
                    onLeaveRoom();
                  }}
                >
                  {t('leaveRoom.confirmBtn')}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setConfirmLeave(false)}
                >
                  {t('leaveRoom.cancel')}
                </button>
              </div>
            </div>
          </div>
        )
        : null}
    </section>
  );
}
