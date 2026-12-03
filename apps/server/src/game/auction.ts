import { defaultPack, type GameState, type LoadedPack } from '@monopoly/shared';
import { logNewMonopolies } from './property';
import { recordTransaction, sendToLog } from './text';
import { nextTurn } from './turn';

export const AUCTION_PREP_SECONDS = 120;
export const AUCTION_BID_SECONDS = 30;

// Start an auction for the tile the current player declined to buy.
// Begins in a 120-second preparation phase so players can raise funds before opting in.
export const startAuction = (
  state: GameState,
  tileID: number,
  pack: LoadedPack = defaultPack,
): void => {
  const tile = pack.tiles[tileID];
  state.turnInfo.canBuyProp = false;
  state.boardState.auction = {
    tileID,
    tileName: tile.streetName,
    price: tile.price ?? 0,
    phase: 'preparing',
    joined: [],
    declinedInvite: [],
    highestBid: 0,
    highestBidder: null,
    highestBidderName: null,
    active: Object.keys(state.players),
    passed: [],
    timer: AUCTION_PREP_SECONDS,
  };
  sendToLog(state, 'log.auctionStarted', { tile: tileID });
};

// Transition from 'preparing' to 'bidding' (if at least one player joined), or
// return false if nobody joined so the caller can finalize immediately.
export const transitionAuctionToBidding = (state: GameState): boolean => {
  const { auction } = state.boardState;
  if (!auction || auction.phase !== 'preparing') return false;
  const participants = auction.joined.filter((id) => Boolean(state.players[id]));
  if (participants.length === 0) return false;
  auction.phase = 'bidding';
  auction.active = [...participants];
  auction.passed = [];
  auction.timer = AUCTION_BID_SECONDS;
  sendToLog(state, 'log.auctionBiddingStarted', { tile: auction.tileID });
  return true;
};

// Award the auctioned tile to the highest bidder (if any) and pass the turn on.
export const finalizeAuction = (
  state: GameState,
  pack: LoadedPack = defaultPack,
): void => {
  const auction = state.boardState.auction;
  if (!auction) return;
  if (auction.highestBidder && auction.highestBid > 0 && state.players[auction.highestBidder]) {
    const winner = state.players[auction.highestBidder];
    winner.accountBalance -= auction.highestBid;
    recordTransaction(state, auction.highestBidder, -auction.highestBid, 'tx.auctionWin', { tileID: auction.tileID });
    state.boardState.ownedProps[auction.tileID] = {
      id: auction.highestBidder,
      color: winner.color,
      houses: 0,
      mortgaged: false,
    };
    sendToLog(state, 'log.wonAuction', { name: winner.name, tile: auction.tileID, price: auction.highestBid });
    logNewMonopolies(state, auction.highestBidder, [auction.tileID], pack);
  } else {
    sendToLog(state, 'log.noBids', { tile: auction.tileID });
  }
  state.boardState.auction = null;
  nextTurn(state);
};
