import {
  sendToLog,
  recordTransaction,
  nextTurn,
  rollDice,
  handleRoll,
  handleJailRoll,
  hasPendingBlockers,
  resolveIncomeTax,
  drawPendingCard,
  applyPendingCard,
  payDebt,
  resolveBankruptcy,
  resolveMortgageDecision,
  logNewMonopolies,
} from '../game';
import { cancelBotTimer, type Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { drainAuctionQueue } from './auction';
import { broadcastRoomUpdate } from './broadcast';

// Roll the dice (server-authoritative).
export const executeRollDice = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (!state.boardState.gameStarted) return 'rejected.notStarted';
  if (state.boardState.winner) return 'rejected.gameOver';
  if (hasPendingBlockers(state)) return 'rejected.resolvePending';
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (state.boardState.currentPlayer.hasMoved) return 'rejected.alreadyRolled';

  const dice = rollDice();
  if (player.isJail) handleJailRoll(state, playerId, dice, room.pack, { decks: room.decks });
  else handleRoll(state, playerId, dice, room.pack, { decks: room.decks });
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Buy the property the player is standing on.
export const executeBuyProperty = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const player = state.players[playerId];
  if (!player) return undefined;
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (!state.turnInfo.canBuyProp) return 'rejected.cantBuyHere';
  const { currentTile, name } = player;
  const price = room.pack.tiles[currentTile].price ?? 0;
  if (player.accountBalance < price) {
    sendToLog(state, 'log.cantAfford', { name, tile: currentTile });
    broadcastRoomUpdate(io, room);
    return undefined;
  }
  player.accountBalance -= price;
  recordTransaction(state, playerId, -price, 'tx.buyProperty', { tileID: currentTile });
  state.boardState.ownedProps[currentTile] = {
    id: playerId,
    color: player.color,
    houses: 0,
    mortgaged: false,
  };
  state.turnInfo.canBuyProp = false;
  sendToLog(state, 'log.bought', { name, tile: currentTile });
  logNewMonopolies(state, playerId, [currentTile], room.pack);
  nextTurn(state);
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Step 1: Draw a pending Chance / Community Chest card and reveal its text.
export const executeDrawCard = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const err = drawPendingCard(state, playerId, room.pack, { decks: room.decks });
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Step 2: Apply the revealed Chance / Community Chest card after the player accepts it.
export const executeApplyCard = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const err = applyPendingCard(state, playerId, room.pack, { decks: room.decks });
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Income Tax choice: flat $200 vs 10% of total net worth.
export const executeChooseIncomeTax = (
  io: AppServer,
  room: Room,
  playerId: string,
  choice: 'flat' | 'percent',
): string | undefined => {
  if (choice !== 'flat' && choice !== 'percent') return 'rejected.badAmount';
  const err = resolveIncomeTax(room.state, playerId, choice, room.pack);
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Settle a pending debt once the debtor has raised enough cash.
export const executePayDebt = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const err = payDebt(state, playerId);
  if (err) return err;
  if (!hasPendingBlockers(state) && state.boardState.currentPlayer.hasMoved) {
    nextTurn(state);
  }
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Declare bankruptcy to settle an unpayable debt (or voluntarily resign).
export const executeDeclareBankruptcy = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  if (!state.players[playerId] || state.boardState.winner) return undefined;
  const hasDebt = state.boardState.pendingDebts?.some((d) => d.debtorId === playerId);
  if (!hasDebt && state.boardState.currentPlayer.id !== playerId) {
    return 'rejected.notYourTurn';
  }
  resolveBankruptcy(state, playerId, room.pack, room.decks);
  cancelBotTimer(room, playerId);
  if (drainAuctionQueue(io, room)) return undefined;
  broadcastRoomUpdate(io, room);
  return undefined;
};

// Resolve a newly acquired mortgaged property (lift now vs pay 10% fee).
export const executeResolveMortgageDecision = (
  io: AppServer,
  room: Room,
  playerId: string,
  tileID: number,
  liftNow: boolean,
): string | undefined => {
  const err = resolveMortgageDecision(
    room.state,
    playerId,
    Number(tileID),
    Boolean(liftNow),
  );
  if (err) return err;
  broadcastRoomUpdate(io, room);
  return undefined;
};
