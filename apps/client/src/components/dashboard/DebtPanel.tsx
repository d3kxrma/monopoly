import { useContext } from 'react';
import type { GameState, PendingDebt } from '@monopoly/shared';
import stateContext from '../../internal';
import { t } from '../../i18n';
import { formatMoney } from './format';

export const getVisibleDebt = (
  state: GameState,
  playerId: string | false,
  tokensSettled: boolean,
): PendingDebt | null => {
  if (!state.loaded || !tokensSettled || typeof playerId !== 'string') return null;
  if (!state.players[playerId]) return null;
  return state.boardState.pendingDebts?.find((d) => d.debtorId === playerId) ?? null;
};

// Inline sidebar panel shown when the player owes a debt they cannot currently
// pay. Waits until move animations settle so it never spoils the landing early.
export default function DebtPanel({ tokensSettled = true }: { tokensSettled?: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const myDebt = getVisibleDebt(state, playerId, tokensSettled);
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  if (!myDebt || !myPlayer) return null;

  const creditorName = myDebt.creditorId === 'bank'
    ? t('debt.bank')
    : (state.players[myDebt.creditorId]?.name ?? t('debt.bank'));
  const canPay = myPlayer.accountBalance >= myDebt.amount;
  const shortfall = Math.max(0, myDebt.amount - myPlayer.accountBalance);

  return (
    <section className="panel panel--debt" role="alert">
      <h2 className="panel__title">{t('debt.title')}</h2>
      <p className="panel__text">
        {t('debt.owed', { price: formatMoney(myDebt.amount), creditor: creditorName })}
      </p>
      {shortfall > 0
        ? <p className="panel__text">{t('debt.shortfall', { price: formatMoney(shortfall) })}</p>
        : null}
      <p className="panel__hint">{t('debt.hint')}</p>
      <div className="panel__actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={!canPay}
          onClick={() => socketFunctions.payDebt()}
        >
          {t('debt.pay', { price: formatMoney(myDebt.amount) })}
        </button>
        <button
          type="button"
          className="btn btn--danger"
          onClick={() => socketFunctions.declareBankruptcy()}
        >
          {t('debt.bankrupt')}
        </button>
      </div>
    </section>
  );
}
