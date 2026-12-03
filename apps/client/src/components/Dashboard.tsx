import { useContext, useState, useEffect } from 'react';
import './style/Dashboard.css';
import './style/Modal.css';
import MarketPlace from './MarketPlace';
import stateContext from '../internal';
import displayPositionsContext from '../displayPositionsContext';
import PlayerList from './dashboard/PlayerList';
import BuyPrompt from './dashboard/BuyPrompt';
import SellPrompts from './dashboard/SellPrompts';
import IncomingOffers from './dashboard/IncomingOffers';
import AuctionPanel from './dashboard/AuctionPanel';
import CardReveal from './dashboard/CardReveal';
import WinnerBanner from './dashboard/WinnerBanner';

export default function Dashboard() {
  const { state, playerId } = useContext(stateContext);
  const { moving } = useContext(displayPositionsContext);

  // The buy prompt is driven by authoritative server state, which updates the
  // instant the move resolves — but the token is still walking there. Hold the
  // prompt until our token has landed.
  const tokenArrived = typeof playerId !== 'string' || !moving.includes(playerId);
  const tokensSettled = moving.length === 0;

  // The server flips `currentPlayer` the instant a move resolves, but a token may
  // still be walking to its landing tile. Hold the "now playing" indicator on the
  // last value until every token has settled, so the turn hand-off doesn't spoil
  // watching the current token finish moving.
  const serverActiveId = state.boardState.currentPlayer.id;
  const [activePlayerId, setActivePlayerId] = useState(serverActiveId);
  useEffect(() => {
    if (tokensSettled) setActivePlayerId(serverActiveId);
  }, [tokensSettled, serverActiveId]);

  return (
    <>
      <PlayerList activePlayerId={activePlayerId} />
      <MarketPlace />
      <BuyPrompt tokenArrived={tokenArrived} />
      <SellPrompts />
      <IncomingOffers />
      <AuctionPanel />
      <CardReveal tokensSettled={tokensSettled} />
      <WinnerBanner />
    </>
  );
}
