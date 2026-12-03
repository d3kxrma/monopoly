import {
  defaultPack,
  type DiceValue,
  type GameState,
  type LoadedPack,
} from '@monopoly/shared';
import { recordTransaction, sendToLog } from './text';
import { rollDice } from './dice';
import { enqueueMortgageDecision, logNewMonopolies } from './property';
import { returnJailCardToDeck, type GameDecks } from './decks';

// True when something requires resolution before the turn can advance or a
// new roll can happen (debts, mortgaged-transfer fee decisions, auctions, or
// Income Tax choice). `canBuyProp` is intentionally excluded because `nextTurn`
// itself is called once a buy/decline completes.
export const hasPendingBlockers = (state: GameState): boolean => (
  (state.boardState.pendingDebts?.length ?? 0) > 0
  || (state.boardState.pendingMortgageDecisions?.length ?? 0) > 0
  || Boolean(state.boardState.auction)
  || (state.boardState.auctionQueue?.length ?? 0) > 0
  || Boolean(state.turnInfo.pendingTaxChoice)
  || Boolean(state.turnInfo.pendingCardDraw)
  || Boolean(state.turnInfo.pendingCardApply)
);

const chargeReasonToTx = (reason: string): string => {
  if (reason === 'rent') return 'tx.rent';
  if (reason === 'tax' || reason === 'incomeTax' || reason === 'luxuryTax') return 'tx.tax';
  if (reason === 'bail' || reason === 'forcedBail') return 'tx.bail';
  if (reason === 'mortgageInterest') return 'tx.mortgageFee';
  if (reason.startsWith('card')) return 'tx.card';
  return 'tx.payment';
};

// Charge `debtorId` an amount owed to `creditorId` (another player or 'bank').
// If the debtor can pay immediately, transfer funds and return true.
// Otherwise, record a PendingDebt so the debtor can raise funds (sell houses,
// mortgage, trade) or declare bankruptcy, and return false.
export const chargePlayer = (
  state: GameState,
  debtorId: string,
  creditorId: string,
  amount: number,
  reason: string,
): boolean => {
  if (amount <= 0) return true;
  const debtor = state.players[debtorId];
  if (!debtor) return true;
  if (debtor.accountBalance >= amount) {
    debtor.accountBalance -= amount;
    const txReason = chargeReasonToTx(reason);
    const creditor = creditorId !== 'bank' ? state.players[creditorId] : undefined;
    recordTransaction(state, debtorId, -amount, txReason, creditor ? { counterparty: creditor.name } : {});
    if (creditor) {
      creditor.accountBalance += amount;
      recordTransaction(state, creditorId, amount, txReason, { counterparty: debtor.name });
    }
    return true;
  }
  if (!state.boardState.pendingDebts) {
    state.boardState.pendingDebts = [];
  }
  state.boardState.pendingDebts.push({
    debtorId,
    creditorId,
    amount,
    reason,
  });
  const creditorName = creditorId === 'bank'
    ? ''
    : (state.players[creditorId]?.name ?? '');
  sendToLog(
    state,
    creditorId === 'bank' ? 'log.owesBank' : 'log.owesPlayer',
    creditorId === 'bank'
      ? { name: debtor.name, price: amount }
      : { name: debtor.name, price: amount, owner: creditorName },
  );
  return false;
};

// Attempt to pay the player's oldest pending debt once they have raised funds.
// Returns a rejection key on failure, or undefined on success.
export const payDebt = (
  state: GameState,
  playerId: string,
): string | undefined => {
  const debts = state.boardState.pendingDebts;
  if (!debts || debts.length === 0) return 'rejected.noDebt';
  const index = debts.findIndex((d) => d.debtorId === playerId);
  if (index === -1) return 'rejected.noDebt';
  const debt = debts[index];
  const player = state.players[playerId];
  if (!player) return 'rejected.noDebt';
  if (player.accountBalance < debt.amount) return 'rejected.notEnoughMoney';

  player.accountBalance -= debt.amount;
  const creditor = debt.creditorId !== 'bank' ? state.players[debt.creditorId] : undefined;
  recordTransaction(state, playerId, -debt.amount, 'tx.debt', creditor ? { counterparty: creditor.name } : {});
  if (creditor) {
    creditor.accountBalance += debt.amount;
    recordTransaction(state, debt.creditorId, debt.amount, 'tx.debt', { counterparty: player.name });
  }
  debts.splice(index, 1);
  sendToLog(state, 'log.paidDebt', { name: player.name, price: debt.amount });
  return undefined;
};

// Resolve a pending mortgaged-property transfer decision (lift now vs pay 10%
// interest and keep mortgaged). Returns a rejection key if invalid.
export const resolveMortgageDecision = (
  state: GameState,
  playerId: string,
  tileID: number,
  liftNow: boolean,
): string | undefined => {
  const decisions = state.boardState.pendingMortgageDecisions;
  if (!decisions || decisions.length === 0) return 'rejected.noMortgageDecision';
  const index = decisions.findIndex((d) => d.playerId === playerId && d.tileID === tileID);
  if (index === -1) return 'rejected.noMortgageDecision';
  const decision = decisions[index];
  const player = state.players[playerId];
  const owned = state.boardState.ownedProps[tileID];
  if (!player || !owned || owned.id !== playerId) {
    decisions.splice(index, 1);
    return undefined;
  }

  if (liftNow) {
    if (player.accountBalance < decision.unmortgageTotal) {
      return 'rejected.notEnoughMoney';
    }
    player.accountBalance -= decision.unmortgageTotal;
    recordTransaction(state, playerId, -decision.unmortgageTotal, 'tx.unmortgage', { tileID });
    owned.mortgaged = false;
    decisions.splice(index, 1);
    sendToLog(state, 'log.unmortgaged', {
      name: player.name,
      tile: tileID,
      price: decision.unmortgageTotal,
    });
  } else {
    decisions.splice(index, 1);
    chargePlayer(state, playerId, 'bank', decision.interest, 'mortgageInterest');
    sendToLog(state, 'log.paidMortgageFee', {
      name: player.name,
      tile: tileID,
      price: decision.interest,
    });
  }

  // If that was the last blocker and the current player already finished moving,
  // resume turn progression.
  if (
    !hasPendingBlockers(state)
    && state.boardState.currentPlayer.hasMoved
    && !state.boardState.winner
  ) {
    nextTurn(state);
  }
  return undefined;
};

// Remove a player seat from `state.players`, moving `currentPlayer` pointer
// safely back one slot so a subsequent `nextTurn` lands on the next player.
const removePlayerSeat = (state: GameState, id: string): boolean => {
  const player = state.players[id];
  if (!player) return false;
  state.boardState.finishedPlayers[id] = {
    name: player.name,
    color: player.color,
    lastTile: player.currentTile,
    ...(player.avatar ? { avatar: player.avatar } : {}),
    ...(player.isBot ? { isBot: true } : {}),
    ...(player.isBot && player.botDifficulty ? { botDifficulty: player.botDifficulty } : {}),
  };
  delete state.players[id];

  // Clear any pending trades involving this player.
  if (state.boardState.pendingTrades) {
    state.boardState.pendingTrades = state.boardState.pendingTrades.filter(
      (t) => t.fromPlayerId !== id && t.toPlayerId !== id,
    );
  }
  // Clear any pending mortgage decisions for this player.
  if (state.boardState.pendingMortgageDecisions) {
    state.boardState.pendingMortgageDecisions = state.boardState.pendingMortgageDecisions.filter(
      (d) => d.playerId !== id,
    );
  }
  // Reassign any debts owed TO this eliminated player to the Bank so debtors
  // never pay a removed seat.
  if (state.boardState.pendingDebts) {
    state.boardState.pendingDebts.forEach((d) => {
      if (d.creditorId === id) d.creditorId = 'bank';
    });
  }

  const wasCurrent = id === state.boardState.currentPlayer.id;
  if (wasCurrent) {
    const indexOfCurrentPlayer = state.boardState.players.indexOf(id);
    if (indexOfCurrentPlayer > 0) {
      state.boardState.currentPlayer.id = state.boardState.players[indexOfCurrentPlayer - 1];
    } else {
      state.boardState.currentPlayer.id = state.boardState.players[state.boardState.players.length - 1];
    }
    state.boardState.currentPlayer.hasMoved = false;
    state.turnInfo = {};
  }
  state.boardState.players = Object.keys(state.players);
  if (state.boardState.hostId === id) {
    state.boardState.hostId = state.boardState.players.find((pid) => !state.players[pid]?.isBot);
  }
  return wasCurrent;
};

// Classic Monopoly bankruptcy settlement:
// - If owed to another player: liquidate debtor's buildings at 50% to Bank,
//   transfer all cash, Get Out of Jail Free cards, and properties to creditor,
//   and enqueue 10% mortgage-transfer decisions for any mortgaged properties.
// - If owed to the Bank: return buildings & jail cards to Bank/decks, release
//   all properties unmortgaged, and queue them for immediate Bank auctions.
export const resolveBankruptcy = (
  state: GameState,
  debtorId: string,
  pack: LoadedPack = defaultPack,
  decks?: GameDecks,
): void => {
  const debtor = state.players[debtorId];
  if (!debtor) return;

  const debts = state.boardState.pendingDebts ?? [];
  const primaryDebt = debts.find((d) => d.debtorId === debtorId);
  const creditorId = primaryDebt?.creditorId ?? 'bank';

  // Remove all pending debts owed by this debtor.
  if (state.boardState.pendingDebts) {
    state.boardState.pendingDebts = state.boardState.pendingDebts.filter(
      (d) => d.debtorId !== debtorId,
    );
  }

  const creditor = creditorId !== 'bank' ? state.players[creditorId] : undefined;

  if (creditor && creditorId !== 'bank') {
    // 1. Sell all buildings back to the Bank at half price.
    let buildingCash = 0;
    const inheritedTiles: number[] = [];
    const mortgagedTiles: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const owned = state.boardState.ownedProps[i];
      if (!owned || owned.id !== debtorId) continue;
      const tile = pack.tiles[i];
      if (owned.houses > 0 && tile?.houseCost) {
        buildingCash += Math.floor((owned.houses * tile.houseCost) / 2);
        owned.houses = 0;
      }
      owned.id = creditorId;
      owned.color = creditor.color;
      inheritedTiles.push(i);
      if (owned.mortgaged) mortgagedTiles.push(i);
    }

    // 2. Transfer all remaining cash + liquidated building proceeds to creditor.
    const cashToTransfer = Math.max(0, debtor.accountBalance) + buildingCash;
    creditor.accountBalance += cashToTransfer;
    if (cashToTransfer > 0) {
      recordTransaction(state, creditorId, cashToTransfer, 'tx.bankruptcy', { counterparty: debtor.name });
    }

    // 3. Transfer Get Out of Jail Free cards (preserving deck origins).
    if (debtor.getOutOfJailCards > 0) {
      creditor.getOutOfJailCards += debtor.getOutOfJailCards;
      if (debtor.getOutOfJailCardDecks?.length) {
        if (!creditor.getOutOfJailCardDecks) creditor.getOutOfJailCardDecks = [];
        creditor.getOutOfJailCardDecks.push(...debtor.getOutOfJailCardDecks);
      }
    }

    sendToLog(state, 'log.bankruptToPlayer', {
      name: debtor.name,
      creditor: creditor.name,
    });
    logNewMonopolies(state, creditorId, inheritedTiles, pack);

    const wasCurrent = removePlayerSeat(state, debtorId);
    checkWinner(state);

    // 4. Creditor must resolve 10% interest on each inherited mortgaged tile (unless game ended).
    if (!state.boardState.winner) {
      mortgagedTiles.forEach((tileID) => {
        enqueueMortgageDecision(state, creditorId, tileID, pack);
      });
      if ((wasCurrent || state.boardState.currentPlayer.hasMoved) && !hasPendingBlockers(state)) {
        nextTurn(state);
      }
    }
    return;
  }

  // Bank bankruptcy: release all properties & return jail cards to decks.
  const releasedTiles: number[] = [];
  for (let i = 0; i < 40; i += 1) {
    const owned = state.boardState.ownedProps[i];
    if (owned && owned.id === debtorId) {
      delete state.boardState.ownedProps[i];
      releasedTiles.push(i);
    }
  }
  if (debtor.getOutOfJailCardDecks?.length) {
    debtor.getOutOfJailCardDecks.forEach((deckType) => {
      returnJailCardToDeck(decks, deckType, pack);
    });
  }

  sendToLog(state, 'log.bankrupt', { name: debtor.name });
  const wasCurrent = removePlayerSeat(state, debtorId);
  checkWinner(state);

  if (!state.boardState.winner) {
    if (releasedTiles.length > 0) {
      if (!state.boardState.auctionQueue) state.boardState.auctionQueue = [];
      state.boardState.auctionQueue.push(...releasedTiles);
    } else if ((wasCurrent || state.boardState.currentPlayer.hasMoved) && !hasPendingBlockers(state)) {
      nextTurn(state);
    }
  }
};

// Remove a player from the active game (offline disqualification or direct
// elimination). If they have a pending debt, settle it via `resolveBankruptcy`
// so creditor/Bank rules are honoured.
export const eliminatePlayer = (
  state: GameState,
  id: string,
  logKey: string,
  advanceTurn?: boolean,
  pack: LoadedPack = defaultPack,
  decks?: GameDecks,
): void => {
  const player = state.players[id];
  if (!player) return;

  if (state.boardState.pendingDebts?.some((d) => d.debtorId === id)) {
    resolveBankruptcy(state, id, pack, decks);
    return;
  }

  sendToLog(state, logKey, { name: player.name });
  removePlayerSeat(state, id);
  for (let i = 0; i < 40; i += 1) {
    if (state.boardState.ownedProps[i]?.id === id) {
      delete state.boardState.ownedProps[i];
    }
  }
  if (player.getOutOfJailCardDecks?.length) {
    player.getOutOfJailCardDecks.forEach((deckType) => {
      returnJailCardToDeck(decks, deckType, pack);
    });
  }
  if (advanceTurn && state.boardState.players.length > 0 && !hasPendingBlockers(state)) {
    nextTurn(state);
  }
  checkWinner(state);
};

// Legacy compatibility helper: bankrupt any player whose balance somehow went
// below zero directly. Normal gameplay routes through `chargePlayer` + `payDebt`
// / `resolveBankruptcy`.
export const checkBalance = (
  state: GameState,
  advanceTurn?: boolean,
  pack: LoadedPack = defaultPack,
  decks?: GameDecks,
): void => {
  Object.keys(state.players).forEach((e) => {
    if (state.players[e].accountBalance < 0) {
      eliminatePlayer(state, e, 'log.bankrupt', advanceTurn, pack, decks);
    }
  });
  checkWinner(state);
};

// Declare a winner once only one player is left standing and at least one other
// has already been eliminated (so a solo test state is never prematurely "won").
export const checkWinner = (state: GameState): void => {
  if (state.boardState.winner) return;
  if (!state.boardState.gameStarted) return;
  const remaining = Object.keys(state.players);
  const someoneEliminated = Object.keys(state.boardState.finishedPlayers).length > 0;
  if (remaining.length === 1 && someoneEliminated) {
    const [id] = remaining;
    state.boardState.winner = {
      name: state.players[id].name,
      color: state.players[id].color,
      ...(state.players[id].avatar ? { avatar: state.players[id].avatar } : {}),
      ...(state.players[id].isBot ? { isBot: true } : {}),
      ...(state.players[id].isBot && state.players[id].botDifficulty
        ? { botDifficulty: state.players[id].botDifficulty }
        : {}),
    };
    state.boardState.gameEndedAt = Date.now();
    state.boardState.auctionQueue = [];
    state.boardState.pendingDebts = [];
    state.boardState.pendingMortgageDecisions = [];
    sendToLog(state, 'log.wins', { name: state.players[id].name });
  }
};

// Roll 2 dice for each seated player (re-rolling ties for highest total) to
// determine who goes first, rotating `boardState.players` so the winner is at
// index 0.
export const determineStartingOrder = (
  state: GameState,
  rollFn: () => DiceValue = rollDice,
): string | null => {
  const playerIds = Object.keys(state.players);
  if (playerIds.length === 0) return null;
  if (playerIds.length === 1) {
    state.boardState.players = playerIds;
    state.boardState.currentPlayer = { id: playerIds[0], hasMoved: false };
    state.turnInfo = {};
    return playerIds[0];
  }

  let contenders = [...playerIds];
  let winnerId = contenders[0];

  while (contenders.length > 1) {
    let bestTotal = -1;
    let tied: string[] = [];
    contenders.forEach((id) => {
      const dice = rollFn();
      const total = dice.dice1 + dice.dice2;
      sendToLog(state, 'log.startingRoll', { name: state.players[id].name, result: total });
      if (total > bestTotal) {
        bestTotal = total;
        tied = [id];
      } else if (total === bestTotal) {
        tied.push(id);
      }
    });
    if (tied.length === 1) {
      winnerId = tied[0];
      break;
    }
    contenders = tied;
  }

  const startIdx = playerIds.indexOf(winnerId);
  const rotated = [...playerIds.slice(startIdx), ...playerIds.slice(0, startIdx)];
  state.boardState.players = rotated;
  state.boardState.currentPlayer = { id: winnerId, hasMoved: false };
  state.turnInfo = {};
  sendToLog(state, 'log.startsFirst', { name: state.players[winnerId].name });
  return winnerId;
};

// Advance the turn to the next player (wrapping around), unless the current one
// rolled a double and gets to roll again, or a blocking action is pending.
export const nextTurn = (state: GameState): void => {
  checkBalance(state);
  if (state.boardState.winner) return;
  if (hasPendingBlockers(state)) return;

  const { currentPlayer } = state.boardState;
  const player = state.players[currentPlayer.id];
  if (state.turnInfo.doubles && player && !player.isJail) {
    currentPlayer.hasMoved = false;
    state.turnInfo = { doubles: state.turnInfo.doubles };
    sendToLog(state, 'log.rollsAgain', { name: player.name });
    return;
  }

  const numberOfPlayers = state.boardState.players.length;
  if (numberOfPlayers === 0) return;
  const currentPlayerIndex = state.boardState.players.indexOf(state.boardState.currentPlayer.id);
  if (currentPlayerIndex + 1 < numberOfPlayers) {
    state.boardState.currentPlayer.id = state.boardState.players[currentPlayerIndex + 1];
  } else {
    state.boardState.currentPlayer.id = state.boardState.players[0];
  }
  state.boardState.currentPlayer.hasMoved = false;
  state.turnInfo = {};
};
