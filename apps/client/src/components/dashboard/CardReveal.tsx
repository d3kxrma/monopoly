import { useContext } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import type { GameCard, GameState } from '@monopoly/shared';
import stateContext from '../../internal';
import Icon from '../Icon';
import { cardText, resolveLocalizedText, t } from '../../i18n';
import { useModalMotion } from './useModalMotion';
import { useEffectsOn } from '../EffectsToggle';
import { FX } from '../../effects/config';

export type CardRevealView =
  | { mode: 'draw'; deckType: 'chance' | 'chest' }
  | {
      mode: 'apply';
      deckType: 'chance' | 'chest';
      card: GameCard;
      drawerName: string;
      isOwner: boolean;
    };

export const getCardRevealView = (
  state: GameState,
  playerId: string | false,
  tokensSettled: boolean,
): CardRevealView | null => {
  if (!state.loaded || !tokensSettled) return null;
  const { pendingCardDraw, pendingCardApply } = state.turnInfo;
  if (pendingCardApply) {
    const drawerName = state.players[pendingCardApply.playerId]?.name ?? '';
    return {
      mode: 'apply',
      deckType: pendingCardApply.deckType,
      card: pendingCardApply.card,
      drawerName,
      isOwner: typeof playerId === 'string' && pendingCardApply.playerId === playerId,
    };
  }
  if (pendingCardDraw && typeof playerId === 'string' && pendingCardDraw.playerId === playerId) {
    return {
      mode: 'draw',
      deckType: pendingCardDraw.deckType,
    };
  }
  return null;
};

// Shows a clickable face-down Chance / Community Chest prompt when the active
// player lands on a card tile, and reveals the drawn card to everyone (players
// and spectators) until the active player accepts and applies its effect.
export default function CardReveal({
  tokensSettled,
  tokenArrived = tokensSettled,
}: {
  tokensSettled: boolean;
  tokenArrived?: boolean;
}) {
  const { state, socketFunctions, playerId } = useContext(stateContext);
  const { backdropMotion, modalMotion } = useModalMotion();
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

  const view = getCardRevealView(state, playerId, tokensSettled && tokenArrived);
  const boardCenterSlot = typeof document !== 'undefined'
    ? document.getElementById('board-notifications-center')
    : null;

  const spectatorCard = (
    <AnimatePresence>
      {view?.mode === 'apply' && !view.isOwner
        ? (
          <motion.div
            key="card-reveal-shared"
            className={`modal__card board-card-reveal${flip ? ' card--glow' : ''}`}
            role="status"
            {...cardMotion}
          >
            <h2 className="modal__title">
              <Icon name={view.deckType} />
              {t(
                view.deckType === 'chance' ? 'cardReveal.titleChance' : 'cardReveal.titleChest',
                { name: view.drawerName },
              )}
            </h2>
            <p className="modal__text">
              {view.card.text ? resolveLocalizedText(view.card.text) : cardText(view.card.id ?? view.card.message)}
            </p>
            {view.card.task
              ? <p className="card__task" title={t('cardReveal.task')}>{view.card.task}</p>
              : null}
            <p className="modal__hint">{t('cardReveal.waiting', { name: view.drawerName })}</p>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );

  return (
    <>
      <AnimatePresence>
        {view?.mode === 'draw'
          ? (
            <motion.div key="card-draw-prompt" className="modal__overlay" {...backdropMotion}>
              <motion.div
                className="modal__card"
                role="dialog"
                aria-label={t(view.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
                {...modalMotion}
              >
                <h2 className="modal__title">
                  <Icon name={view.deckType} />
                  {t(view.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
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
          : null}
        {view?.mode === 'apply' && view.isOwner
          ? (
            <motion.div key="card-apply-prompt" className="modal__overlay" {...backdropMotion}>
              <motion.div
                className={`modal__card${flip ? ' card--glow' : ''}`}
                role="dialog"
                aria-label={t(view.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
                {...cardMotion}
              >
                <h2 className="modal__title">
                  <Icon name={view.deckType} />
                  {t(view.deckType === 'chance' ? 'cardDraw.titleChance' : 'cardDraw.titleChest')}
                </h2>
                <p className="modal__text">
              {view.card.text ? resolveLocalizedText(view.card.text) : cardText(view.card.id ?? view.card.message)}
            </p>
                {view.card.task
                  ? <p className="card__task" title={t('cardReveal.task')}>{view.card.task}</p>
                  : null}
                <div className="modal__actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--big"
                    onClick={() => socketFunctions.applyCard()}
                  >
                    {t('cardApply.btn')}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )
          : null}
      </AnimatePresence>
      {boardCenterSlot
        ? createPortal(spectatorCard, boardCenterSlot)
        : (
          <div className="modal__overlay modal__overlay--passive">
            {spectatorCard}
          </div>
        )}
    </>
  );
}
