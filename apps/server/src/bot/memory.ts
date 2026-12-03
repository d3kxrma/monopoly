import type { TradeSide } from '@monopoly/shared';
import type { BotMemory, BotTurnState, Room } from '../rooms';

export const getOrCreateBotMemory = (room: Room, botId: string): BotMemory => {
  let memory = room.botMemory.get(botId);
  if (!memory) {
    memory = {
      turnsPlayed: 0,
      lastTradeTurnByTarget: new Map(),
      rejectedTradePairs: new Map(),
    };
    room.botMemory.set(botId, memory);
  }
  return memory;
};

// Canonical phase key shared by scheduler.ts and decisions/turn.ts so both read/write
// the exact same BotTurnState. Includes state-progressing counters for auctions and
// debt/mortgage liquidations so legitimate multi-step progress never trips the loop guard.
export const getTurnPhaseKey = (room: Room): string => {
  const { boardState, turnInfo } = room.state;
  const doubles = turnInfo.doubles ?? 0;
  const { auction } = boardState;
  const auctionKey = auction
    ? `${auction.tileID}:${auction.phase}:${auction.highestBid}`
    : '-1';

  const debtCount = boardState.pendingDebts?.length ?? 0;
  const mortgageCount = boardState.pendingMortgageDecisions?.length ?? 0;
  if (debtCount > 0 || mortgageCount > 0) {
    let totalHouses = 0;
    let mortgagedProps = 0;
    Object.values(boardState.ownedProps).forEach((owned) => {
      totalHouses += owned.houses;
      if (owned.mortgaged) mortgagedProps += 1;
    });
    return `${boardState.currentPlayer.id}:${Number(boardState.currentPlayer.hasMoved)}:${doubles}:${auctionKey}:d${debtCount}:${mortgageCount}:${totalHouses}:${mortgagedProps}`;
  }

  return `${boardState.currentPlayer.id}:${Number(boardState.currentPlayer.hasMoved)}:${doubles}:${auctionKey}`;
};

export const getOrInitBotTurnState = (room: Room): BotTurnState => {
  const turnKey = getTurnPhaseKey(room);
  if (room.botTurnState && room.botTurnState.turnKey === turnKey) {
    return room.botTurnState;
  }
  const fresh: BotTurnState = {
    turnKey,
    actionCount: 0,
    preRollBuilds: 0,
  };
  room.botTurnState = fresh;
  return fresh;
};

export const makeTradePairKey = (
  targetId: string,
  offerProps: number[],
  requestProps: number[],
): string => {
  const sortedOffer = [...offerProps].sort((a, b) => a - b).join(',');
  const sortedReq = [...requestProps].sort((a, b) => a - b).join(',');
  return `${targetId}|o:${sortedOffer}|r:${sortedReq}`;
};

export const recordRejectedTrade = (
  room: Room,
  fromPlayerId: string,
  toPlayerId: string,
  offer: TradeSide,
  request: TradeSide,
): void => {
  const fromMem = getOrCreateBotMemory(room, fromPlayerId);
  fromMem.rejectedTradePairs.set(
    makeTradePairKey(toPlayerId, offer.properties, request.properties),
    fromMem.turnsPlayed,
  );
  const toMem = getOrCreateBotMemory(room, toPlayerId);
  toMem.rejectedTradePairs.set(
    makeTradePairKey(fromPlayerId, request.properties, offer.properties),
    toMem.turnsPlayed,
  );
};
