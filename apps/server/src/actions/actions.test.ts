import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getOrCreateRoom, type Room } from '../rooms';
import type { AppServer } from '../socket/types';
import { executeRollDice, executeBuyProperty } from './turn';
import { executePayBail } from './jail';
import { executeBuildHouse } from './building';
import { executeDeclineProperty, executeJoinAuction, executePlaceBid } from './auction';
import { executeProposeTrade, executeAcceptTrade } from './trading';

const makeIo = () => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
  } as unknown as AppServer;
  return { io, roomEmit };
};

const createdRooms: Room[] = [];

const createActiveRoom = (roomId: string): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(room);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    'bot-1': {
      name: 'Bot Alex',
      currentTile: 0,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: 'medium',
    },
    'bot-2': {
      name: 'Bot Vika',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: 'hard',
    },
  };
  room.state.boardState.players = ['bot-1', 'bot-2'];
  room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: false };
  return room;
};

afterEach(() => {
  createdRooms.splice(0).forEach((room) => {
    deleteRoom(room.id);
  });
});

describe('headless server actions (without AppSocket)', () => {
  it('executes roll dice and buy property directly for a botId', () => {
    const { io, roomEmit } = makeIo();
    const room = createActiveRoom('ACT-ROLL-BUY');

    const rollErr = executeRollDice(io, room, 'bot-1');
    expect(rollErr).toBeUndefined();
    expect(room.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
    expect(room.state.boardState.diceValue.dice2).toBeGreaterThanOrEqual(1);
    expect(roomEmit).toHaveBeenCalledWith('update', room.state);

    // Set up buyable tile directly for deterministic buy verification.
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
    room.state.players['bot-1'].currentTile = 1;
    room.state.turnInfo = { canBuyProp: true };

    const price = room.pack.tiles[1].price ?? 0;
    const balanceBefore = room.state.players['bot-1'].accountBalance;
    const buyErr = executeBuyProperty(io, room, 'bot-1');
    expect(buyErr).toBeUndefined();
    expect(room.state.boardState.ownedProps[1]?.id).toBe('bot-1');
    expect(room.state.players['bot-1'].accountBalance).toBe(balanceBefore - price);
    expect(room.state.boardState.currentPlayer.id).toBe('bot-2');
  });

  it('executes pay bail directly without a socket', () => {
    const { io, roomEmit } = makeIo();
    const room = createActiveRoom('ACT-BAIL');

    room.state.players['bot-1'].isJail = true;
    room.state.players['bot-1'].jailRounds = 1;

    const err = executePayBail(io, room, 'bot-1');
    expect(err).toBeUndefined();
    expect(room.state.players['bot-1'].isJail).toBe(false);
    expect(room.state.players['bot-1'].jailRounds).toBe(0);
    expect(room.state.players['bot-1'].accountBalance).toBe(1450);
    expect(roomEmit).toHaveBeenCalledWith('update', room.state);
  });

  it('executes build house directly on a completed monopoly', () => {
    const { io, roomEmit } = makeIo();
    const room = createActiveRoom('ACT-BUILD');

    // Brown group in default pack is tiles 1 and 3.
    const brownGroup = room.pack.colorGroups.brown;
    brownGroup.forEach((tileID) => {
      room.state.boardState.ownedProps[tileID] = {
        id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
      };
    });

    const targetTile = brownGroup[0];
    const houseCost = room.pack.tiles[targetTile].houseCost ?? 0;
    const err = executeBuildHouse(io, room, 'bot-1', targetTile);
    expect(err).toBeUndefined();
    expect(room.state.boardState.ownedProps[targetTile].houses).toBe(1);
    expect(room.state.players['bot-1'].accountBalance).toBe(1500 - houseCost);
    expect(roomEmit).toHaveBeenCalledWith('update', room.state);
  });

  it('executes decline property, join auction, and place bid directly', () => {
    const { io } = makeIo();
    const room = createActiveRoom('ACT-AUCTION');

    room.state.players['bot-1'].currentTile = 1;
    room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
    room.state.turnInfo = { canBuyProp: true };

    expect(executeDeclineProperty(io, room, 'bot-1')).toBeUndefined();
    expect(room.state.boardState.auction?.phase).toBe('preparing');

    expect(executeJoinAuction(io, room, 'bot-1')).toBeUndefined();
    expect(executeJoinAuction(io, room, 'bot-2')).toBeUndefined();
    expect(room.state.boardState.auction?.phase).toBe('bidding');

    expect(executePlaceBid(io, room, 'bot-2', 50)).toBeUndefined();
    expect(room.state.boardState.auction?.highestBid).toBe(50);
    expect(room.state.boardState.auction?.highestBidder).toBe('bot-2');
  });

  it('executes propose trade and accept trade directly without sockets', () => {
    const { io } = makeIo();
    const room = createActiveRoom('ACT-TRADE');

    room.state.boardState.ownedProps[1] = {
      id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[3] = {
      id: 'bot-2', color: 'blue', houses: 0, mortgaged: false,
    };

    const proposeErr = executeProposeTrade(io, room, 'bot-1', {
      toPlayerId: 'bot-2',
      offer: { properties: [1], cash: 100, jailCards: 0 },
      request: { properties: [3], cash: 0, jailCards: 0 },
    });
    expect(proposeErr).toBeUndefined();
    expect(room.state.boardState.pendingTrades).toHaveLength(1);

    const tradeId = room.state.boardState.pendingTrades![0].id;
    const acceptErr = executeAcceptTrade(io, room, 'bot-2', tradeId);
    expect(acceptErr).toBeUndefined();
    expect(room.state.boardState.pendingTrades).toHaveLength(0);
    expect(room.state.boardState.ownedProps[1]?.id).toBe('bot-2');
    expect(room.state.boardState.ownedProps[3]?.id).toBe('bot-1');
    expect(room.state.players['bot-1'].accountBalance).toBe(1400);
    expect(room.state.players['bot-2'].accountBalance).toBe(1600);
  });
});
