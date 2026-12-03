import { useContext, useState } from 'react';
import { plural, t } from '../i18n';
import stateContext from '../internal';
import { useActivePack } from '../packStore';
import { buildRoomInviteUrl } from '../roomLink';
import { useToast } from './Toast';
import Disc from './Disc';
import Icon from './Icon';
import './style/Lobby.css';

// Fills the middle of the board until the game starts.
export default function Lobby() {
  const {
    state, playerId, socketFunctions, onLeaveRoom,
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
  const hostId = playerIds[0];
  const hostName = hostId ? state.players[hostId]?.name ?? '' : '';
  const isHost = typeof playerId === 'string' && playerId === hostId;
  const isSeated = typeof playerId === 'string' && Boolean(state.players[playerId]);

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
          const { name, color, avatar } = player;
          return (
            <li key={id} className="lobby__player">
              <Disc name={name} color={color} avatar={avatar} />
              <span>{name}</span>
              {id === hostId
                ? (
                  <span className="lobby__host" title={t('lobby.host')}>
                    <Icon name="crown" />
                  </span>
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
            </li>
          );
        })}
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
        <button className="btn" type="button" onClick={onLeaveRoom}>
          <Icon name="leave" />
          {t('leaveRoom.btn')}
        </button>
      </div>
      <p className="lobby__hint">
        {plural(playerIds.length, 'plural.player')} (2–8)
      </p>
    </section>
  );
}
