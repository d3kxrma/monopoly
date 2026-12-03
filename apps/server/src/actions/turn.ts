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
import {
  CARD_FLIP_MS,
  JUMP_MS,
  estimateJailStayAnimationMs,
  estimateMoveAnimationMs,
} from '../bot/timing';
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

  const wasInJail = player.isJail;
  const prevTile = player.currentTile;
  const prevDoubles = state.turnInfo.doubles ?? 0;
  const dice = rollDice();
  const wasThirdDouble = !wasInJail && dice.dice1 === dice.dice2 && prevDoubles === 2;
  if (wasInJail) handleJailRoll(state, playerId, dice, room.pack, { decks: room.decks });
  else handleRoll(state, playerId, dice, room.pack, { decks: room.decks });

  const steps = dice.dice1 + dice.dice2;
  let animMs: number;
  if (wasInJail) {
    animMs = player.isJail || player.currentTile === prevTile
      ? estimateJailStayAnimationMs()
      : estimateMoveAnimationMs(steps, false);
  } else if (wasThirdDouble) {
    // 3rd double jumps straight to Jail without walking.
    animMs = estimateMoveAnimationMs(0, true);
  } else if (player.isJail) {
    // Landing on Go To Jail (tile 30) walks `steps` tiles first, then jumps to Jail.
    animMs = estimateMoveAnimationMs(steps, false) + JUMP_MS;
  } else {
    animMs = estimateMoveAnimationMs(steps, false);
  }

  broadcastRoomUpdate(io, room, animMs);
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
  broadcastRoomUpdate(io, room, CARD_FLIP_MS);
  return undefined;
};

// Step 2: Apply the revealed Chance / Community Chest card after the player accepts it.
export const executeApplyCard = (
  io: AppServer,
  room: Room,
  playerId: string,
): string | undefined => {
  const { state } = room;
  const pendingCard = state.turnInfo.pendingCardApply?.card;
  const prevTile = state.players[playerId]?.currentTile;
  const err = applyPendingCard(state, playerId, room.pack, { decks: room.decks });
  if (err) return err;
  const nextTile = state.players[playerId]?.currentTile;
  let animMs = 0;
  if (prevTile !== undefined && nextTile !== undefined && nextTile !== prevTile) {
    if (typeof pendingCard?.moveBy === 'number' && !pendingCard.goToJail) {
      animMs = estimateMoveAnimationMs(Math.abs(pendingCard.moveBy), false);
    } else {
      animMs = estimateMoveAnimationMs(0, true);
    }
  }
  broadcastRoomUpdate(io, room, animMs);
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
