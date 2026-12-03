import { useContext } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Disc from '../Disc';
import Icon from '../Icon';
import { t } from '../../i18n';
import { useModalMotion } from './useModalMotion';

// Game-over modal announcing the last player standing.
export default function WinnerBanner() {
  const { state } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();

  return (
    <AnimatePresence>
      {state.loaded && state.boardState.winner
        ? (
          <motion.div key="winner-modal" className="modal__overlay" {...backdropMotion}>
            <motion.div className="modal__card winner" role="dialog" aria-label={t('winner.title')} {...modalMotion}>
              <Icon name="trophy" />
              <h2 className="winner__title">{t('winner.title')}</h2>
              <p className="winner__name">
                <Disc
                  name={state.boardState.winner.name}
                  color={state.boardState.winner.color}
                  avatar={state.boardState.winner.avatar}
                />
                {t('winner.name', { name: state.boardState.winner.name })}
              </p>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );
}
