import { useContext } from 'react';
import { t, tileName } from '../i18n';
import stateContext from '../internal';
import Icon from './Icon';
import { formatMoney } from './dashboard/format';
import './style/MarketPlace.css';

const MarketPlace = () => {
  const { socketFunctions, state, playerId } = useContext(stateContext);
  const { openMarket } = state.boardState;
  const items = Object.keys(openMarket);

  if (!state.loaded || items.length === 0) return null;

  return (
    <section className="panel market">
      <h2 className="panel__title">{t('market.title')}</h2>
      <ul className="market__list">
        {items.map((item) => {
          const { seller, sellerName, price } = openMarket[Number(item)];
          return (
            <li key={item} className="market__item">
              <div className="market__info">
                <span className="market__tile">{tileName(Number(item))}</span>
                <span className="market__seller">{t('market.seller', { name: sellerName })}</span>
              </div>
              <span className="market__price">{formatMoney(price)}</span>
              {seller === playerId
                ? (
                  <button type="button" className="btn btn--small btn--danger" title={t('market.removeTitle')} onClick={() => socketFunctions.removeSale(item)}>
                    <Icon name="close" />
                    {t('market.remove')}
                  </button>
                )
                : <button type="button" className="btn btn--small btn--primary" onClick={() => socketFunctions.makeSale(item)}>{t('market.buy')}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default MarketPlace;
