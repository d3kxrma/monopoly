import { useContext } from 'react';
import type { TradeSide } from '@monopoly/shared';
import stateContext from '../../internal';
import sellPromptContext from '../../sellPromptContext';
import { t, tileName } from '../../i18n';
import { formatMoney } from './format';

const describeSide = (side: TradeSide): string => {
  const parts: string[] = [];
  side.properties.forEach((id) => parts.push(tileName(id)));
  if (side.cash > 0) parts.push(formatMoney(side.cash));
  if (side.jailCards > 0) parts.push(`${t('trade.jailCard')} ×${side.jailCards}`);
  return parts.length > 0 ? parts.join(', ') : '—';
};

// Sidebar panel replacing the old Open Market: lets any active player open the
// multi-asset Trade dialog and review/respond to pending trade proposals.
export default function TradePanel() {
  const { state, playerId, socketFunctions } = useContext(stateContext);
  const { openTrade } = useContext(sellPromptContext);

  if (!state.loaded || !state.boardState.gameStarted || state.boardState.winner) return null;
  const isSeated = typeof playerId === 'string' && Boolean(state.players[playerId]);
  const otherPlayersCount = Object.keys(state.players).filter((id) => id !== playerId).length;
  const trades = (state.boardState.pendingTrades ?? []).filter(
    (tr) => tr.fromPlayerId === playerId || tr.toPlayerId === playerId,
  );

  if (!isSeated && trades.length === 0) return null;

  return (
    <section className="panel panel--trades">
      <div className="panel__head">
        <h2 className="panel__title">{t('trade.panelTitle')}</h2>
        {isSeated && otherPlayersCount > 0
          ? (
            <button type="button" className="btn btn--primary" onClick={() => openTrade({})}>
              {t('trade.newBtn')}
            </button>
          )
          : null}
      </div>
      {trades.length > 0
        ? (
          <ul className="trade-list">
            {trades.map((tr) => {
              const isIncoming = tr.toPlayerId === playerId;
              return (
                <li key={tr.id} className="trade-item">
                  <p className="trade-item__title">
                    {isIncoming
                      ? t('trade.incomingFrom', { name: tr.fromPlayerName })
                      : t('trade.outgoingTo', { name: tr.toPlayerName })}
                  </p>
                  <p className="trade-item__line">
                    <strong>{t('trade.gives', { name: tr.fromPlayerName })}:</strong> {describeSide(tr.offer)}
                  </p>
                  <p className="trade-item__line">
                    <strong>{t('trade.wants', { name: tr.toPlayerName })}:</strong> {describeSide(tr.request)}
                  </p>
                  <div className="trade-item__actions">
                    {isIncoming
                      ? (
                        <>
                          <button type="button" className="btn btn--primary" onClick={() => socketFunctions.acceptTrade(tr.id)}>
                            {t('offer.accept')}
                          </button>
                          <button type="button" className="btn btn--danger" onClick={() => socketFunctions.declineTrade(tr.id)}>
                            {t('offer.decline')}
                          </button>
                        </>
                      )
                      : (
                        <button type="button" className="btn" onClick={() => socketFunctions.cancelTrade(tr.id)}>
                          {t('cancel')}
                        </button>
                      )}
                  </div>
                </li>
              );
            })}
          </ul>
        )
        : null}
    </section>
  );
}
