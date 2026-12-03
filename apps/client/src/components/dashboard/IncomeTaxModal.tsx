import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  calculateIncomeTaxPercent,
  calculateNetWorth,
  type GameState,
  type Tile,
} from '@monopoly/shared';
import stateContext from '../../internal';
import { t } from '../../i18n';
import { useActivePack } from '../../packStore';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

export interface IncomeTaxSummary {
  flatAmount: number;
  percent: number;
  netWorth: number;
  percentAmount: number;
}

export const getIncomeTaxSummary = (
  state: GameState,
  playerId: string | false,
  tiles: Tile[],
): IncomeTaxSummary => {
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const tile = myPlayer ? tiles[myPlayer.currentTile] : undefined;
  const flatAmount = tile?.rent ?? 200;
  const percent = tile?.taxPercent ?? 10;
  const netWorth = typeof playerId === 'string' ? calculateNetWorth(state, playerId, tiles) : 0;
  const percentAmount = calculateIncomeTaxPercent(netWorth, percent);
  return {
    flatAmount,
    percent,
    netWorth,
    percentAmount,
  };
};

// Income Tax prompt: shows the player's total assets (net worth) and lets them
// choose between the flat fee or the percentage of their total assets.
export default function IncomeTaxModal({ tokenArrived }: { tokenArrived: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { tiles } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();
  const {
    flatAmount, percent, netWorth, percentAmount,
  } = getIncomeTaxSummary(state, playerId, tiles);

  const show = state.loaded
    && state.boardState.currentPlayer.id === playerId
    && Boolean(state.turnInfo.pendingTaxChoice)
    && tokenArrived;

  return (
    <AnimatePresence>
      {show
        ? (
          <motion.div key="income-tax-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card" role="dialog" aria-label={t('tax.title')} {...modalMotion}>
              <h2 className="modal__title">{t('tax.title')}</h2>
              <p className="modal__hint">{t('tax.hint', { flat: formatMoney(flatAmount), percent })}</p>
              <dl className="modal__facts">
                <dt>{t('tax.assets')}</dt>
                <dd>{formatMoney(netWorth)}</dd>
              </dl>
              <div className="modal__actions">
                <button
                  className="btn btn--primary btn--big"
                  type="button"
                  onClick={() => socketFunctions.chooseIncomeTax('flat')}
                >
                  {t('tax.payFlat', { price: formatMoney(flatAmount) })}
                </button>
                <button
                  className="btn btn--big"
                  type="button"
                  onClick={() => socketFunctions.chooseIncomeTax('percent')}
                >
                  {t('tax.payPercent', { percent, price: formatMoney(percentAmount) })}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
