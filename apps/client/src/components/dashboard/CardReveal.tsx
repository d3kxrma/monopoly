import { useContext, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { LogEntry } from '@monopoly/shared';
import stateContext from '../../internal';
import { useActivePack } from '../../packStore';
import Icon from '../Icon';
import { cardText, t } from '../../i18n';
import { useModalMotion } from './useModalMotion';
import { useEffectsOn } from '../EffectsToggle';
import { FX } from '../../effects/config';

// How long a drawn card stays up unless it is dismissed.
const SHOW_MS = 6000;

// Shows a clickable face-down Chance / Community Chest prompt when the active
// player lands on a card tile, and reveals drawn cards to everyone once tokens settle.
export default function CardReveal({
  tokensSettled,
  tokenArrived = tokensSettled,
}: {
  tokensSettled: boolean;
  tokenArrived?: boolean;
}) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { chanceCards, chestCards } = useActivePack();
  const cardTask = (key: string): string | undefined => [...chanceCards, ...chestCards]
    .find(card => card.id === key || card.message === key)?.task;
  const { backdropMotion, modalMotion } = useModalMotion();
  // With effects on, the card turns over with a soft glow.
  const flip = useEffectsOn() && !document.hidden;
  const cardMotion = flip
    ? {
      initial: { rotateY: 90, opacity: 0 },
      animate: { rotateY: 0, opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: FX.card.flipMs / 1000, ease: [0.2, 0.8, 0.3, 1] as const },
      style: { transformPerspective: 900 },
    }
    : modalMotion;
  const { logs } = state.boardState;
  const [seen, setSeen] = useState(logs.length);
  const [shown, setShown] = useState<LogEntry | null>(null);

  useEffect(() => {
    if (!tokensSettled || logs.length === seen) return;
    // The first batch is the history we get on joining, not a fresh draw.
    const card = seen > 0 ? logs.slice(seen).filter(entry => entry.key === 'log.card').pop() : undefined;
    if (card) setShown(card);
    setSeen(logs.length);
  }, [tokensSettled, logs, seen]);

  useEffect(() => {
    if (!shown) return undefined;
    const timer = setTimeout(() => setShown(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const pendingDraw = state.loaded && tokenArrived && state.turnInfo.pendingCardDraw?.playerId === playerId
    ? state.turnInfo.pendingCardDraw
    : null;

  return (
    <AnimatePresence>
      {pendingDraw
        ? (
          <motion.div key="card-draw-prompt" className="modal__overlay" {...backdropMotion}>
            <motion.div
              className="modal__card"
              role="dialog"
              aria-label={t(pendingDraw.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
              {...modalMotion}
            >
              <h2 className="modal__title">
                <Icon name={pendingDraw.deckType === 'chance' ? 'chance' : 'chest'} />
                {t(pendingDraw.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
              </h2>
              <p className="modal__hint">{t('cardDraw.hint')}</p>
              <div className="modal__actions">
                <button
                  type="button"
                  className="btn btn--primary btn--big"
                  onClick={() => socketFunctions.drawCard()}
                >
                  {t('cardDraw.btn')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )
        : shown
          ? (
            <div key="card-modal" className="modal__overlay modal__overlay--passive">
              <motion.div className={`modal__card${flip ? ' card--glow' : ''}`} role="status" {...cardMotion}>
                <h2 className="modal__title">
                  <Icon name="chance" />
                  {t('cardReveal.title', { name: shown.params.name })}
                </h2>
                <p className="modal__text">{cardText(String(shown.params.card))}</p>
                {cardTask(String(shown.params.card))
                  ? <p className="card__task" title={t('cardReveal.task')}>{cardTask(String(shown.params.card))}</p>
                  : null}
                <div className="modal__actions">
                  <button type="button" className="btn" onClick={() => setShown(null)}>{t('cardReveal.ok')}</button>
                </div>
              </motion.div>
            </div>
          )
          : null}
    </AnimatePresence>
  );
}
