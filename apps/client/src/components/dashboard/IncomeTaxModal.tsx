import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import { t } from '../../i18n';
import { useActivePack } from '../../packStore';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

// Classic Income Tax prompt: player must choose flat $200 OR 10% of total worth
// BEFORE seeing the computed 10% figure.
export default function IncomeTaxModal({ tokenArrived }: { tokenArrived: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { tiles } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const tile = myPlayer ? tiles[myPlayer.currentTile] : undefined;
  const flatAmount = tile?.rent ?? 200;
  const percent = tile?.taxPercent ?? 10;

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
                  {t('tax.payPercent', { percent })}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
