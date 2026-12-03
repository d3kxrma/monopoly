import { useContext, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import sellPromptContext from '../../sellPromptContext';
import { useActivePack } from '../../packStore';
import { t, tileName } from '../../i18n';
import Icon from '../Icon';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

// Multi-asset player-to-player Trade modal: properties (only from unbuilt
// colour groups), cash, and Get Out of Jail Free cards on both sides.
export default function TradeModal() {
  const { state, playerId, socketFunctions } = useContext(stateContext);
  const { tradeDraft, closeTrade } = useContext(sellPromptContext);
  const { tiles, colorGroups } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();

  const otherIds = Object.keys(state.players).filter((id) => id !== playerId);
  const [targetId, setTargetId] = useState('');
  const [offerProps, setOfferProps] = useState<number[]>([]);
  const [requestProps, setRequestProps] = useState<number[]>([]);
  const [offerCash, setOfferCash] = useState('');
  const [requestCash, setRequestCash] = useState('');
  const [offerJail, setOfferJail] = useState(0);
  const [requestJail, setRequestJail] = useState(0);

  useEffect(() => {
    if (!tradeDraft) return;
    const initialTarget = tradeDraft.targetPlayerId && state.players[tradeDraft.targetPlayerId]
      ? tradeDraft.targetPlayerId
      : (otherIds[0] ?? '');
    setTargetId(initialTarget);
    setOfferProps(tradeDraft.offerTileID !== undefined ? [tradeDraft.offerTileID] : []);
    setRequestProps(tradeDraft.requestTileID !== undefined ? [tradeDraft.requestTileID] : []);
    setOfferCash('');
    setRequestCash('');
    setOfferJail(0);
    setRequestJail(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeDraft]);

  useEffect(() => {
    if (!tradeDraft) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeTrade();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tradeDraft, closeTrade]);

  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const targetPlayer = targetId ? state.players[targetId] : undefined;

  const groupHasHouses = (tileID: number): boolean => {
    const tile = tiles[tileID];
    if (tile?.tileType === 'normal' && tile.color) {
      const group = colorGroups[tile.color] ?? [tileID];
      return group.some((idx) => (state.boardState.ownedProps[idx]?.houses ?? 0) > 0);
    }
    return (state.boardState.ownedProps[tileID]?.houses ?? 0) > 0;
  };

  const tradeablePropsOf = (ownerId: string): number[] => Object.entries(state.boardState.ownedProps)
    .filter(([, owned]) => owned.id === ownerId)
    .map(([idx]) => Number(idx))
    .filter((idx) => !groupHasHouses(idx));

  const myProps = typeof playerId === 'string' ? tradeablePropsOf(playerId) : [];
  const theirProps = targetId ? tradeablePropsOf(targetId) : [];

  const toggle = (list: number[], id: number, setter: (next: number[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const parsedOfferCash = Math.max(0, Math.floor(Number(offerCash) || 0));
  const parsedRequestCash = Math.max(0, Math.floor(Number(requestCash) || 0));
  const hasAsset = offerProps.length > 0 || requestProps.length > 0 || offerJail > 0 || requestJail > 0;
  const canSubmit = Boolean(
    myPlayer
    && targetPlayer
    && hasAsset
    && parsedOfferCash <= myPlayer.accountBalance
    && parsedRequestCash <= targetPlayer.accountBalance
    && offerJail <= myPlayer.getOutOfJailCards
    && requestJail <= targetPlayer.getOutOfJailCards,
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    socketFunctions.proposeTrade({
      toPlayerId: targetId,
      offer: { properties: offerProps, cash: parsedOfferCash, jailCards: offerJail },
      request: { properties: requestProps, cash: parsedRequestCash, jailCards: requestJail },
    });
    closeTrade();
  };

  return (
    <AnimatePresence>
      {tradeDraft && myPlayer
        ? (
          <motion.div
            key="trade-modal"
            className="modal__overlay"
            onClick={(e) => { if (e.target === e.currentTarget) closeTrade(); }}
            {...backdropMotion}
          >
            <motion.form
              className="modal__card modal__card--wide"
              role="dialog"
              aria-label={t('trade.title')}
              onSubmit={handleSubmit}
              {...modalMotion}
            >
              <button
                type="button"
                className="icon-btn modal__close"
                aria-label={t('close')}
                onClick={closeTrade}
              >
                <Icon name="close" />
              </button>
              <h2 className="modal__title">{t('trade.title')}</h2>
              <label className="trade-field">
                <span>{t('trade.partner')}</span>
                <select
                  className="field"
                  name="trade-partner"
                  value={targetId}
                  onChange={(e) => {
                    setTargetId(e.target.value);
                    setRequestProps([]);
                    setRequestJail(0);
                  }}
                >
                  {otherIds.map((id) => (
                    <option key={id} value={id}>{state.players[id]?.name}</option>
                  ))}
                </select>
              </label>

              <div className="trade-columns">
                <div className="trade-col">
                  <h3 className="trade-col__title">{t('trade.yourOffer', { balance: formatMoney(myPlayer.accountBalance) })}</h3>
                  <div className="trade-props">
                    {myProps.length === 0
                      ? <p className="trade-empty">{t('trade.noProps')}</p>
                      : myProps.map((id) => {
                        const tileColor = tiles[id]?.color;
                        return (
                          <label key={id} className="trade-prop">
                            <input
                              type="checkbox"
                              name={`trade-offer-prop-${id}`}
                              checked={offerProps.includes(id)}
                              onChange={() => toggle(offerProps, id, setOfferProps)}
                            />
                            {tileColor && tileColor !== 'railroad'
                              ? <span className="profile-prop__dot" style={{ backgroundColor: `var(--group-${tileColor})` }} />
                              : null}
                            <span>
                              {tileName(id)}
                              {state.boardState.ownedProps[id]?.mortgaged ? ` (${t('back.mortgaged')})` : ''}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                  <label className="trade-field">
                    <span>{t('trade.cash')}</span>
                    <input
                      className="field"
                      name="trade-offer-cash"
                      type="number"
                      min={0}
                      max={myPlayer.accountBalance}
                      value={offerCash}
                      onChange={(e) => setOfferCash(e.target.value)}
                      placeholder="0"
                    />
                  </label>
                  {myPlayer.getOutOfJailCards > 0
                    ? (
                      <label className="trade-field">
                        <span>{t('trade.jailCard')} (0–{myPlayer.getOutOfJailCards})</span>
                        <input
                          className="field"
                          name="trade-offer-jail"
                          type="number"
                          min={0}
                          max={myPlayer.getOutOfJailCards}
                          value={offerJail}
                          onChange={(e) => setOfferJail(Math.max(0, Math.min(myPlayer.getOutOfJailCards, Number(e.target.value) || 0)))}
                        />
                      </label>
                    )
                    : null}
                </div>

                {targetPlayer
                  ? (
                    <div className="trade-col">
                      <h3 className="trade-col__title">{t('trade.theirOffer', { name: targetPlayer.name, balance: formatMoney(targetPlayer.accountBalance) })}</h3>
                      <div className="trade-props">
                        {theirProps.length === 0
                          ? <p className="trade-empty">{t('trade.noProps')}</p>
                          : theirProps.map((id) => {
                            const tileColor = tiles[id]?.color;
                            return (
                              <label key={id} className="trade-prop">
                                <input
                                  type="checkbox"
                                  name={`trade-request-prop-${id}`}
                                  checked={requestProps.includes(id)}
                                  onChange={() => toggle(requestProps, id, setRequestProps)}
                                />
                                {tileColor
                                  ? <span className="profile-prop__dot" style={{ backgroundColor: `var(--group-${tileColor})` }} />
                                  : null}
                                <span>
                                  {tileName(id)}
                                  {state.boardState.ownedProps[id]?.mortgaged ? ` (${t('back.mortgaged')})` : ''}
                                </span>
                              </label>
                            );
                          })}
                      </div>
                      <label className="trade-field">
                        <span>{t('trade.cash')}</span>
                        <input
                          className="field"
                          name="trade-request-cash"
                          type="number"
                          min={0}
                          max={targetPlayer.accountBalance}
                          value={requestCash}
                          onChange={(e) => setRequestCash(e.target.value)}
                          placeholder="0"
                        />
                      </label>
                      {targetPlayer.getOutOfJailCards > 0
                        ? (
                          <label className="trade-field">
                            <span>{t('trade.jailCard')} (0–{targetPlayer.getOutOfJailCards})</span>
                            <input
                              className="field"
                              name="trade-request-jail"
                              type="number"
                              min={0}
                              max={targetPlayer.getOutOfJailCards}
                              value={requestJail}
                              onChange={(e) => setRequestJail(Math.max(0, Math.min(targetPlayer.getOutOfJailCards, Number(e.target.value) || 0)))}
                            />
                          </label>
                        )
                        : null}
                    </div>
                  )
                  : null}
              </div>

              <div className="modal__actions">
                <button className="btn btn--primary" type="submit" disabled={!canSubmit}>
                  {t('trade.sendBtn')}
                </button>
                <button className="btn" type="button" onClick={closeTrade}>
                  {t('cancel')}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
