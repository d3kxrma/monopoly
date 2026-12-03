import { useContext, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import stateContext from '../../internal';
import Icon from '../Icon';
import TileLogo from '../TileLogo';
import { t, tileName } from '../../i18n';
import sellPromptContext from '../../sellPromptContext';
import { useModalMotion } from './useModalMotion';

// The two owner-initiated sale dialogs, driven by sellPromptContext: put a
// property on the open market at a set price, or make a private offer for one.
// Both are dismissible by clicking the backdrop or the ❌.
export default function SellPrompts() {
  const { state, socketFunctions } = useContext(stateContext);
  const {
    openSale, setOpenSale, privateSale, setPrivateSale,
  } = useContext(sellPromptContext);
  const { backdropMotion, modalMotion } = useModalMotion();
  const [priceInput, setPriceInput] = useState(0);
  const [offer, setOffer] = useState(0);

  const removeSellPropPrompt = () => {
    setOpenSale(false);
    setPrivateSale(false);
  };

  return (
    <>
      <AnimatePresence>
        {state.loaded && openSale
          ? (
            <motion.div
              key="open-sale-modal"
              className="modal__overlay"
              role="presentation"
              onClick={removeSellPropPrompt}
              {...backdropMotion}
            >
              <motion.article
                className="modal__card"
                role="dialog"
                onClick={e => e.stopPropagation()}
                aria-label={t('market.title')}
                {...modalMotion}
              >
                <button type="button" className="icon-btn modal__close" aria-label={t('close')} onClick={removeSellPropPrompt}><Icon name="close" /></button>
                <h2 className="modal__title">
                  <TileLogo id={openSale.tileID} big />
                  {t('sell.title', { tile: tileName(openSale.tileID) })}
                </h2>
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (openSale) {
                      socketFunctions.putOpenMarket({ ...openSale, price: priceInput });
                    }
                    setPriceInput(0);
                    setOpenSale(false);
                  }}
                  className="modal__form"
                >
                  <label className="modal__hint" htmlFor="open-sale-price">{t('sell.hint')}</label>
                  <div className="modal__actions">
                    <input
                      id="open-sale-price"
                      className="field"
                      onChange={e => setPriceInput(parseInt(e.target.value, 10))}
                      type="number"
                      min="20"
                      autoFocus
                    />
                    <button className="btn btn--primary" type="submit">{t('sell.submit')}</button>
                  </div>
                </form>
              </motion.article>
            </motion.div>
          )
          : null}
      </AnimatePresence>
      <AnimatePresence>
        {state.loaded && privateSale
          ? (
            <motion.div
              key="private-sale-modal"
              className="modal__overlay"
              role="presentation"
              onClick={removeSellPropPrompt}
              {...backdropMotion}
            >
              <motion.article
                className="modal__card"
                role="dialog"
                onClick={e => e.stopPropagation()}
                aria-label={t('sell.offerSubmit')}
                {...modalMotion}
              >
                <button type="button" className="icon-btn modal__close" aria-label={t('close')} onClick={removeSellPropPrompt}><Icon name="close" /></button>
                <h2 className="modal__title">
                  <TileLogo id={privateSale.tileID} big />
                  {t('sell.offerTitle', { tile: tileName(privateSale.tileID) })}
                </h2>
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (privateSale) socketFunctions.makeOffer({ ...privateSale, price: offer });
                    setOffer(0);
                    setPrivateSale(false);
                  }}
                  className="modal__form"
                >
                  <label className="modal__hint" htmlFor="private-offer-price">{t('sell.hint')}</label>
                  <div className="modal__actions">
                    <input
                      id="private-offer-price"
                      className="field"
                      onChange={e => setOffer(parseInt(e.target.value, 10))}
                      type="number"
                      min="20"
                      autoFocus
                    />
                    <button className="btn btn--primary" type="submit">{t('sell.offerSubmit')}</button>
                  </div>
                </form>
              </motion.article>
            </motion.div>
          )
          : null}
      </AnimatePresence>
    </>
  );
}
