import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Disc from '../Disc';
import Icon from '../Icon';
import { t } from '../../i18n';
import { getHostIdFromState } from '../lobbyHelpers';
import { useModalMotion } from './useModalMotion';
import { formatGameDuration } from './GameTimer';

// Game-over modal announcing the last player standing.
export default function WinnerBanner({ tokensSettled = true }: { tokensSettled?: boolean }) {
  const {
    state, socketFunctions, playerId, onLeaveRoom,
  } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();
  const hostId = getHostIdFromState(state);
  const canRestart = typeof playerId === 'string' && (
    hostId
      ? hostId === playerId
      : Boolean(state.players[playerId] || state.boardState.finishedPlayers[playerId])
  );

  return (
    <AnimatePresence>
      {state.loaded && tokensSettled && state.boardState.winner
        ? (
          <motion.div key="winner-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card winner" role="dialog" aria-label={t('winner.title')} {...modalMotion}>
              <Icon name="trophy" />
              <h2 className="winner__title">{t('winner.title')}</h2>
              <p className="winner__name">
                <Disc
                  name={state.boardState.winner.name}
                  color={state.boardState.winner.color}
                  avatar={
                    state.boardState.winner.avatar
                    ?? Object.values(state.players).find((p) => p.name === state.boardState.winner?.name)?.avatar
                  }
                />
                {t('winner.name', { name: state.boardState.winner.name })}
              </p>
              {state.boardState.gameStartedAt && state.boardState.gameEndedAt
                ? (
                  <p className="modal__hint">
                    {t('winner.duration', {
                      time: formatGameDuration(state.boardState.gameEndedAt - state.boardState.gameStartedAt),
                    })}
                  </p>
                )
                : null}
              <div className="modal__actions">
                {canRestart
                  ? (
                    <button
                      type="button"
                      className="btn btn--primary btn--big"
                      onClick={() => socketFunctions.restartLobby()}
                    >
                      {t('winner.restartLobby')}
                    </button>
                  )
                  : null}
                <button
                  type="button"
                  className="btn btn--big"
                  onClick={onLeaveRoom}
                >
                  {t('leaveRoom.btn')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
