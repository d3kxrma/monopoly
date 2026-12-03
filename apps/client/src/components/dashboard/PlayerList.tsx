import { useContext, useEffect, useState } from 'react';
import type { BotDifficulty, Transaction } from '@monopoly/shared';
import stateContext from '../../internal';
import displayPositionsContext from '../../displayPositionsContext';
import { useSettledState } from '../../useSettledState';
import Disc from '../Disc';
import Icon from '../Icon';
import LocaleSwitcher from '../LocaleSwitcher';
import SettingsMenu from '../SettingsMenu';
import { formatTime, plural, t } from '../../i18n';
import Balance from './Balance';
import GameTimer from './GameTimer';
import { formatMoney } from './format';
import { BOT_DIFFICULTIES, getHostIdFromState } from '../lobbyHelpers';
import {
  canShowOfflineBotToggle,
  isOfflineBotToggleActive,
  shouldShowBotBadge,
} from './botControls';
import PlayerProfileModal from './PlayerProfileModal';
import { formatSignedDelta, getLatestTransactionByPlayer } from './transactionDelta';

// The "Players" panel: the active roster (with balances, property counts, badges
// and a turn marker) plus a "Bankrupt" list once players start dropping out.
// `activePlayerId` is held by Dashboard so the turn marker only moves once every
// token has finished walking, rather than the instant the server flips turns.
export default function PlayerList({ activePlayerId }: { activePlayerId: string }) {
  const {
    state, playerId, socketFunctions, onLeaveRoom,
  } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [shownLatestTx, setShownLatestTx] = useState<Record<string, Transaction>>({});
  const tokensSettled = moving.length === 0;
  // Hold back roster updates (balances, jail/bankrupt badges, property counts)
  // while tokens are still walking so move outcomes are never spoiled early.
  const settledState = useSettledState(state, tokensSettled, !state.loaded);
  const ownedProps = Object.values(settledState.boardState.ownedProps);
  // Connection and control state (host, offline, bot takeover, winner) updates
  // immediately from live `state` so the robot toggle never lags or reads stale
  // state while a token walk animation is in progress.
  const hostId = getHostIdFromState(state);
  const isHost = typeof playerId === 'string' && playerId === hostId;
  const hasWinner = Boolean(state.boardState.winner);
  const { gameStarted } = state.boardState;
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
          <LocaleSwitcher />
          <SettingsMenu />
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
              const playerData = settledState.players[player];
              const livePlayer = state.players[player] ?? playerData;
              const {
                name, color, avatar, accountBalance, isJail, getOutOfJailCards,
              } = playerData;
              const {
                disconnectedAt, isBot, botDifficulty, botTakeover,
              } = livePlayer;
              const isCurrent = activePlayerId === player;
              const propertyCount = ownedProps.filter(owned => owned.id === player).length;
              const lastTx = shownLatestTx[player];
              const showBotBadge = shouldShowBotBadge(livePlayer);
              const showBotToggle = canShowOfflineBotToggle(isHost, livePlayer, hasWinner, gameStarted);
              const botToggleActive = isOfflineBotToggleActive(livePlayer);
              const difficultyLabel = t(`bot.difficulty.${botDifficulty ?? 'medium'}`);
              const botBadgeTitle = isBot
                ? difficultyLabel
                : `${t('bot.takeover.active')} (${difficultyLabel})`;
              return (
                <li
                  key={player}
                  className={`player-card player-card--clickable${isCurrent ? ' player-card--active' : ''}${disconnectedAt ? ' player-card--offline' : ''}`}
                >
                  <button
                    type="button"
                    className="player-card__main"
                    onClick={() => setSelectedPlayerId(player)}
                  >
                    <Disc name={name} color={color} avatar={avatar} />
                    <div className="player-card__info">
                      <span className="player-card__name-row">
                        <span className="player-card__name">
                          {player === playerId ? t('players.you', { name }) : name}
                        </span>
                        {showBotBadge
                          ? (
                            <span className="tag tag--bot" title={botBadgeTitle}>
                              {botTakeover ? <Icon name="robot" /> : null}
                              {`${t('bot.badge')} · ${difficultyLabel}`}
                            </span>
                          )
                          : null}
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
                  </button>
                  {showBotToggle
                    ? (
                      <div className="player-card__bot-controls">
                        {botToggleActive
                          ? (
                            <select
                              className="player-card__bot-select"
                              name={`offline-bot-difficulty-${player}`}
                              aria-label={`${t('bot.difficulty.label')}: ${name}`}
                              value={botDifficulty ?? 'medium'}
                              onChange={(e) => (
                                socketFunctions.toggleOfflineBot(
                                  player,
                                  true,
                                  e.target.value as BotDifficulty,
                                )
                              )}
                            >
                              {BOT_DIFFICULTIES.map((level) => (
                                <option key={level} value={level}>
                                  {t(`bot.difficulty.${level}`)}
                                </option>
                              ))}
                            </select>
                          )
                          : null}
                        <button
                          type="button"
                          className={`player-card__bot-toggle${botToggleActive ? ' player-card__bot-toggle--active' : ''}`}
                          aria-pressed={botToggleActive}
                          aria-label={t(botToggleActive ? 'bot.takeover.disable' : 'bot.takeover.enable')}
                          title={t(botToggleActive ? 'bot.takeover.disable' : 'bot.takeover.enable')}
                          onClick={() => {
                            if (botToggleActive) {
                              socketFunctions.toggleOfflineBot(player, false);
                            } else {
                              socketFunctions.toggleOfflineBot(player, true, botDifficulty ?? 'medium');
                            }
                          }}
                        >
                          <Icon name="robot" />
                        </button>
                      </div>
                    )
                    : null}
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
                const {
                  name, color, avatar, isBot, botDifficulty,
                } = settledState.boardState.finishedPlayers[player];
                return (
                  <li
                    key={player}
                    className="player-card player-card--clickable player-card--out"
                    data-finished={player}
                  >
                    <button
                      type="button"
                      className="player-card__main"
                      onClick={() => setSelectedPlayerId(player)}
                    >
                      <Disc name={name} color={color} avatar={avatar} />
                      <div className="player-card__info">
                        <span className="player-card__name-row">
                          <span className="player-card__name">{name}</span>
                          {isBot
                            ? (
                              <span className="tag tag--bot" title={t(`bot.difficulty.${botDifficulty ?? 'medium'}`)}>
                                {`${t('bot.badge')} · ${t(`bot.difficulty.${botDifficulty ?? 'medium'}`)}`}
                              </span>
                            )
                            : null}
                        </span>
                      </div>
                      <span className="player-card__count">{t('players.bankrupt')}</span>
                    </button>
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
