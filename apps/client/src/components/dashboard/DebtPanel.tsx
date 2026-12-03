import { useContext } from 'react';
import stateContext from '../../internal';
import { t } from '../../i18n';
import { formatMoney } from './format';

// Inline sidebar panel shown when the player owes a debt they cannot currently
// pay. Kept inline (not a blocking modal) so the debtor can click board tiles
// to sell houses, mortgage properties, or propose trades to raise funds.
export default function DebtPanel() {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  if (!state.loaded || typeof playerId !== 'string') return null;

  const myDebt = state.boardState.pendingDebts?.find((d) => d.debtorId === playerId);
  const myPlayer = state.players[playerId];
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
