import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import TileLogo, { TileName } from '../TileLogo';
import { plural, t } from '../../i18n';
import { useModalMotion } from './useModalMotion';
import { useIncomingOffers } from './useIncomingOffers';
import { formatMoney } from './format';

// Modal listing the pending buy offers on this player's properties, each with a
// live countdown and accept/decline actions. Offer state lives in the
// useIncomingOffers hook.
export default function IncomingOffers() {
  const { state } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();
  const { offers, acceptOffer, declineOffer } = useIncomingOffers();

  return (
    <AnimatePresence>
      {state.loaded && offers.length !== 0
        ? (
          <motion.div key="offers-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card" role="dialog" aria-label={t('offer.title')} {...modalMotion}>
              {offers.map(current => (
                <section key={current.tileID} className="offer">
                  <h2 className="modal__title">{t('offer.from', { name: current.buyerName })}</h2>
                  <dl className="modal__facts">
                    <dt>{t('offer.tile')}</dt>
                    <dd className="modal__tile">
                      <TileLogo id={current.tileID} big />
                      <TileName id={current.tileID} />
                    </dd>
                    <dt>{t('offer.price')}</dt>
                    <dd>{formatMoney(current.price)}</dd>
                    <dt>{t('timeLeftLabel')}</dt>
                    <dd>{plural(current.timer, 'plural.second')}</dd>
                  </dl>
                  <div className="modal__actions">
                    <button
                      className="btn btn--primary"
                      onClick={() => acceptOffer(current)}
                      type="button"
                    >
                      {t('offer.accept')}
                    </button>
                    <button
                      className="btn btn--danger"
                      onClick={() => declineOffer(current)}
                      type="button"
                    >
                      {t('offer.decline')}
                    </button>
                  </div>
                </section>
              ))}
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
