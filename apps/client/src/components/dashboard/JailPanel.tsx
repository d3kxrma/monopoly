import { useContext } from 'react';
import stateContext from '../../internal';
import displayPositionsContext from '../../displayPositionsContext';
import Icon from '../Icon';
import { t } from '../../i18n';

// Shown to the current player while they're in jail on their own turn: pay bail
// or spend a Get Out Of Jail Free card (they can still roll for a double too).
export default function JailPanel() {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;

  if (!state.loaded
    || moving.length > 0
    || state.boardState.currentPlayer.id !== playerId
    || !myPlayer?.isJail) {
    return null;
  }

  return (
    <section className="jail-panel">
      <h3 className="jail-panel__title">
        <Icon name="lock" />
        {t('jail.title')}
      </h3>
      <p className="jail-panel__hint">{t('jail.hint')}</p>
      <div className="jail-panel__actions">
        <button
          className="btn"
          type="button"
          disabled={myPlayer.accountBalance < 50}
          onClick={() => socketFunctions.payBail()}
        >
          {t('jail.payBail')}
        </button>
        {myPlayer.getOutOfJailCards > 0
          ? (
            <button
              className="btn"
              type="button"
              onClick={() => socketFunctions.useJailCard()}
            >
              {t('jail.useCard', { count: myPlayer.getOutOfJailCards })}
            </button>
          )
          : null}
      </div>
    </section>
  );
}
