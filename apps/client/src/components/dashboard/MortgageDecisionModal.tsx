import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import TileLogo, { TileName } from '../TileLogo';
import { t } from '../../i18n';
import { useModalMotion } from './useModalMotion';
import { formatMoney } from './format';

// Shown when a player acquires a mortgaged property (via trade or bankruptcy
// inheritance): must either lift the mortgage now (principal + 10%) or pay the
// 10% Bank fee now and keep it mortgaged.
export default function MortgageDecisionModal({ tokensSettled = true }: { tokensSettled?: boolean }) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();

  const myDecisions = typeof playerId === 'string'
    ? (state.boardState.pendingMortgageDecisions ?? []).filter((d) => d.playerId === playerId)
    : [];
  const decision = myDecisions[0];
  const myPlayer = typeof playerId === 'string' ? state.players[playerId] : undefined;
  const canLift = Boolean(decision && myPlayer && myPlayer.accountBalance >= decision.unmortgageTotal);

  return (
    <AnimatePresence>
      {state.loaded && tokensSettled && decision
        ? (
          <motion.div key={`mortgage-decision-${decision.tileID}`} className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card" role="dialog" aria-label={t('mortgageTransfer.title')} {...modalMotion}>
              <h2 className="modal__title">
                {t('mortgageTransfer.title')}
                {myDecisions.length > 1 ? ` (1 / ${myDecisions.length})` : ''}
              </h2>
              <dl className="modal__facts">
                <dt>{t('mortgageTransfer.property')}</dt>
                <dd className="modal__tile">
                  <TileLogo id={decision.tileID} big />
                  <TileName id={decision.tileID} />
                </dd>
                <dt>{t('mortgageTransfer.unmortgageNow')}</dt>
                <dd>{formatMoney(decision.unmortgageTotal)}</dd>
                <dt>{t('mortgageTransfer.feeOnly')}</dt>
                <dd>{formatMoney(decision.interest)}</dd>
              </dl>
              <div className="modal__actions">
                <button
                  className="btn btn--primary"
                  type="button"
                  disabled={!canLift}
                  onClick={() => socketFunctions.resolveMortgagedTransfer(decision.tileID, true)}
                >
                  {t('mortgageTransfer.liftBtn', { price: formatMoney(decision.unmortgageTotal) })}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => socketFunctions.resolveMortgagedTransfer(decision.tileID, false)}
                >
                  {t('mortgageTransfer.keepBtn', { price: formatMoney(decision.interest) })}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
