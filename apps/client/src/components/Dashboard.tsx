import { useContext, useState, useEffect } from 'react';
import './style/Dashboard.css';
import './style/Modal.css';
import stateContext from '../internal';
import displayPositionsContext from '../displayPositionsContext';
import PlayerList from './dashboard/PlayerList';
import DebtPanel from './dashboard/DebtPanel';
import TradePanel from './dashboard/TradePanel';
import TradeModal from './dashboard/TradeModal';
import BuyPrompt from './dashboard/BuyPrompt';
import IncomeTaxModal from './dashboard/IncomeTaxModal';
import MortgageDecisionModal from './dashboard/MortgageDecisionModal';
import AuctionPanel from './dashboard/AuctionPanel';
import CardReveal from './dashboard/CardReveal';
import WinnerBanner from './dashboard/WinnerBanner';

export default function Dashboard() {
  const { state } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);

  const tokensSettled = moving.length === 0;

  const serverActiveId = state.boardState.currentPlayer.id;
  const [activePlayerId, setActivePlayerId] = useState(serverActiveId);
  useEffect(() => {
    if (tokensSettled) setActivePlayerId(serverActiveId);
  }, [tokensSettled, serverActiveId]);

  return (
    <>
      <PlayerList activePlayerId={activePlayerId} />
      <DebtPanel tokensSettled={tokensSettled} />
      <TradePanel />
      <BuyPrompt tokenArrived={tokensSettled} />
      <IncomeTaxModal tokenArrived={tokensSettled} />
      <MortgageDecisionModal tokensSettled={tokensSettled} />
      <TradeModal />
      <AuctionPanel tokensSettled={tokensSettled} />
      <CardReveal tokensSettled={tokensSettled} tokenArrived={tokensSettled} />
      <WinnerBanner tokensSettled={tokensSettled} />
    </>
  );
}
