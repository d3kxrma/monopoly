import { useContext, useState } from 'react';
import type { BotDifficulty } from '@monopoly/shared';
import { plural, t } from '../i18n';
import stateContext from '../internal';
import { useActivePack } from '../packStore';
import { buildRoomInviteUrl } from '../roomLink';
import { useToast } from './Toast';
import Disc from './Disc';
import Icon from './Icon';
import {
  BOT_DIFFICULTIES,
  canShowAddBotButton,
  getHostIdFromState,
  MAX_LOBBY_PLAYERS,
} from './lobbyHelpers';
import './style/Lobby.css';

// Fills the middle of the board until the game starts.
export default function Lobby() {
  const {
    state, playerId, socketFunctions,
  } = useContext(stateContext);
  const pack = useActivePack();
  const toast = useToast();
  // Saved by App the moment this tab joined the room.
  const [roomId] = useState(localStorage.getItem('roomId') ?? '');
  const [isStarting, setIsStarting] = useState(false);

  const copyRoomLink = () => {
    const url = buildRoomInviteUrl(window.location.origin, window.location.pathname, roomId);
    void navigator.clipboard?.writeText(url).then(() => {
      toast.show(t('toast.linkCopied'));
    }).catch(() => {});
  };
  const playerIds = state.boardState.players;
  const hostId = getHostIdFromState(state);
  const hostName = hostId ? state.players[hostId]?.name ?? '' : '';
  const isHost = typeof playerId === 'string' && playerId === hostId;
  const isSeated = typeof playerId === 'string' && Boolean(state.players[playerId]);
  const showAddBot = canShowAddBotButton(isHost, playerIds.length);

  if (!state.loaded) return <p>{t('loading')}</p>;

  return (
    <section className="lobby">
      <h1 className="lobby__title">{t('lobby.title')}</h1>
      <p className="lobby__hint">{t('lobby.hint')}</p>
      <div className="lobby__code-row">
        <p className="lobby__code">{roomId}</p>
        <button type="button" className="btn btn--small" onClick={copyRoomLink}>
          {t('lobby.copyLink')}
        </button>
      </div>
      <p className="lobby__hint">{t('lobby.pack', { pack: pack.name })}</p>
      <ul className="lobby__players">
        {playerIds.map((id) => {
          const player = state.players[id];
          if (!player) return null;
          const {
            name, color, avatar, isBot, botDifficulty,
          } = player;
          const difficulty: BotDifficulty = botDifficulty ?? 'medium';
          const showRowControls = Boolean(isBot || (isHost && id !== playerId));
          return (
            <li key={id} className="lobby__player">
              <Disc name={name} color={color} avatar={avatar} />
              <span className="lobby__player-name">{name}</span>
              {isBot
                ? (
                  <span className="tag tag--bot" title={t(`bot.difficulty.${difficulty}`)}>
                    {t('bot.badge')}
                  </span>
                )
                : null}
              {id === hostId
                ? (
                  <span className="lobby__host" title={t('lobby.host')}>
                    <Icon name="crown" />
                  </span>
                )
                : null}
              {showRowControls
                ? (
                  <span className="lobby__player-controls">
                    {isBot
                      ? (
                        isHost
                          ? (
                            <select
                              className="lobby__bot-select"
                              name={`bot-difficulty-${id}`}
                              aria-label={`${t('bot.difficulty.label')}: ${name}`}
                              value={difficulty}
                              onChange={(e) => (
                                socketFunctions.setBotDifficulty(id, e.target.value as BotDifficulty)
                              )}
                            >
                              {BOT_DIFFICULTIES.map((level) => (
                                <option key={level} value={level}>
                                  {t(`bot.difficulty.${level}`)}
                                </option>
                              ))}
                            </select>
                          )
                          : (
                            <span className="lobby__bot-difficulty">
                              {t(`bot.difficulty.${difficulty}`)}
                            </span>
                          )
                      )
                      : null}
                    {isHost && id !== playerId
                      ? (
                        <button
                          type="button"
                          className="lobby__kick"
                          title={t('lobby.kick', { name })}
                          aria-label={t('lobby.kick', { name })}
                          onClick={() => socketFunctions.kickPlayer(id)}
                        >
                          <Icon name="close" />
                        </button>
                      )
                      : null}
                  </span>
                )
                : null}
            </li>
          );
        })}
        {showAddBot
          ? (
            <li className="lobby__add-bot-item">
              <button
                type="button"
                className="lobby__add-bot"
                onClick={() => socketFunctions.addBot('medium')}
              >
                <Icon name="plus" />
                <span>{t('lobby.addBot')}</span>
              </button>
            </li>
          )
          : null}
      </ul>
      <div className="lobby__actions">
        {isHost
          ? (
            <button
              className="btn btn--primary btn--big"
              type="button"
              disabled={playerIds.length < 2 || isStarting}
              title={playerIds.length < 2 ? t('rejected.needMorePlayers') : undefined}
              onClick={() => {
                setIsStarting(true);
                socketFunctions.startGame();
              }}
            >
              {t('startGame')}
            </button>
          )
          : (
            <p className="lobby__hint">
              {isSeated
                ? t('lobby.waitingHost', { name: hostName })
                : t('lobby.youAreSpectator')}
            </p>
          )}
        {isSeated
          ? (
            <button className="btn lobby__spectator-btn" type="button" onClick={() => socketFunctions.becomeSpectator()}>
              <Icon name="eye" />
              {t('lobby.becomeSpectator')}
            </button>
          )
          : null}
      </div>
      <p className="lobby__hint">
        {plural(playerIds.length, 'plural.player')} (2–{MAX_LOBBY_PLAYERS})
      </p>
    </section>
  );
}
