import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import Icon from '../Icon';
import { cardText, resolveLocalizedText, t } from '../../i18n';
import { useActivePack } from '../../packStore';
import { useModalMotion } from './useModalMotion';

export type DeckTab = 'chance' | 'chest';

interface DeckViewerModalProps {
  open: boolean;
  initialDeck?: DeckTab;
  onClose: () => void;
}

// Displays every possible Chance & Community Chest card in the active pack
// without exposing the live server shuffle order.
export default function DeckViewerModal({
  open,
  initialDeck = 'chance',
  onClose,
}: DeckViewerModalProps) {
  const { chanceCards, chestCards } = useActivePack();
  const { backdropMotion, modalMotion } = useModalMotion();
  const [activeTab, setActiveTab] = useState<DeckTab>(initialDeck);

  useEffect(() => {
    if (open) setActiveTab(initialDeck);
  }, [open, initialDeck]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const cards = activeTab === 'chance' ? chanceCards : chestCards;

  const modal = (
    <AnimatePresence>
      {open
        ? (
          <motion.div
            key="deck-viewer-modal"
            className="modal__overlay"
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
            {...backdropMotion}
          >
            <motion.div
              className="modal__card modal__card--wide"
              role="dialog"
              aria-label={t('deckViewer.title')}
              {...modalMotion}
            >
              <button
                type="button"
                className="icon-btn modal__close"
                aria-label={t('close')}
                onClick={onClose}
              >
                <Icon name="close" />
              </button>
              <h2 className="modal__title">
                <Icon name="card" />
                {t('deckViewer.title')}
              </h2>
              <p className="modal__hint">{t('deckViewer.hint')}</p>

              <div className="deck-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'chance'}
                  className={`btn btn--small deck-tab${activeTab === 'chance' ? ' deck-tab--active' : ''}`}
                  onClick={() => setActiveTab('chance')}
                >
                  {t('tile.chance')} ({chanceCards.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'chest'}
                  className={`btn btn--small deck-tab${activeTab === 'chest' ? ' deck-tab--active' : ''}`}
                  onClick={() => setActiveTab('chest')}
                >
                  {t('tile.chest')} ({chestCards.length})
                </button>
              </div>

              <ul className="deck-cards">
                {cards.map((card, index) => {
                  const text = card.text
                    ? resolveLocalizedText(card.text)
                    : cardText(card.id ?? card.message);
                  return (
                    <li key={card.id ?? `${activeTab}-${index}`} className="deck-card">
                      <span className="deck-card__text">{text}</span>
                      {card.task ? <span className="card__task">{card.task}</span> : null}
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          </motion.div>
        )
        : null}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
