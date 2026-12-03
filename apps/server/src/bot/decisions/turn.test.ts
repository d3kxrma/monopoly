import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import type { BotDifficulty } from '@monopoly/shared';
import { deleteRoom, getOrCreateRoom, type Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { enqueueMortgageDecision } from '../../game';
import { executeBotTurnStep } from './turn';

const makeIo = () => {
  const roomEmit = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
  } as unknown as AppServer;
  return { io, roomEmit };
};

const createdRooms: Room[] = [];

const createBotRoom = (
  roomId: string,
  bot1Diff: BotDifficulty = 'hard',
  bot2Diff: BotDifficulty = 'easy',
): Room => {
  const room = getOrCreateRoom(roomId);
  createdRooms.push(room);
  room.state.boardState.gameStarted = true;
  room.state.players = {
    'bot-1': {
      name: 'Bot One',
      currentTile: 0,
      color: 'red',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: bot1Diff,
    },
    'bot-2': {
      name: 'Bot Two',
      currentTile: 0,
      color: 'blue',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty: bot2Diff,
    },
  };
  room.state.boardState.players = ['bot-1', 'bot-2'];
  room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: false };
  return room;
};

afterEach(() => {
  createdRooms.splice(0).forEach((room) => deleteRoom(room.id));
});

describe('bot turn decision engine', () => {
  describe('Income Tax', () => {
    it('hard picks percent ($150) at netWorth = 1500 and flat ($200) at netWorth = 2500', () => {
      const { io } = makeIo();

      const room1 = createBotRoom('TURN-TAX-PERCENT', 'hard');
      room1.state.players['bot-1'].currentTile = 4; // Income Tax
      room1.state.players['bot-1'].accountBalance = 1500;
      room1.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room1.state.turnInfo.pendingTaxChoice = true;

      expect(executeBotTurnStep(io, room1, 'bot-1')).toBe(true);
      expect(room1.state.turnInfo.pendingTaxChoice).toBeFalsy();
      // 10% of 1500 = 150 < 200
      expect(room1.state.players['bot-1'].accountBalance).toBe(1350);

      const room2 = createBotRoom('TURN-TAX-FLAT', 'hard');
      room2.state.players['bot-1'].currentTile = 4;
      room2.state.players['bot-1'].accountBalance = 2500;
      room2.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room2.state.turnInfo.pendingTaxChoice = true;

      expect(executeBotTurnStep(io, room2, 'bot-1')).toBe(true);
      expect(room2.state.turnInfo.pendingTaxChoice).toBeFalsy();
      // flat 200 < 10% of 2500 (250)
      expect(room2.state.players['bot-1'].accountBalance).toBe(2300);
    });

    it('easy with taxMistakeChance = 1 picks the worse option', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-TAX-MISTAKE', 'easy');
      room.state.players['bot-1'].currentTile = 4;
      room.state.players['bot-1'].accountBalance = 1500; // optimal is 150 (percent), worse is 200 (flat)
      room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room.state.turnInfo.pendingTaxChoice = true;

      expect(
        executeBotTurnStep(io, room, 'bot-1', {
          configOverride: { taxMistakeChance: 1 },
          random: () => 0,
        }),
      ).toBe(true);
      expect(room.state.players['bot-1'].accountBalance).toBe(1300);
    });
  });

  describe('Jail decisions', () => {
    it('on an empty board, hard uses a jail card first or pays $50 bail', () => {
      const { io } = makeIo();

      const roomCard = createBotRoom('TURN-JAIL-CARD', 'hard');
      roomCard.state.players['bot-1'].currentTile = 10;
      roomCard.state.players['bot-1'].isJail = true;
      roomCard.state.players['bot-1'].getOutOfJailCards = 1;
      roomCard.state.players['bot-1'].getOutOfJailCardDecks = ['chance'];

      expect(executeBotTurnStep(io, roomCard, 'bot-1')).toBe(true);
      expect(roomCard.state.players['bot-1'].isJail).toBe(false);
      expect(roomCard.state.players['bot-1'].getOutOfJailCards).toBe(0);
      expect(roomCard.state.players['bot-1'].accountBalance).toBe(1500);

      const roomBail = createBotRoom('TURN-JAIL-BAIL', 'hard');
      roomBail.state.players['bot-1'].currentTile = 10;
      roomBail.state.players['bot-1'].isJail = true;
      roomBail.state.players['bot-1'].accountBalance = 1000;

      expect(executeBotTurnStep(io, roomBail, 'bot-1')).toBe(true);
      expect(roomBail.state.players['bot-1'].isJail).toBe(false);
      expect(roomBail.state.players['bot-1'].accountBalance).toBe(950);
    });

    it('on a dangerous board with opponent hotels, hard stays in jail and rolls while easy pays $50', () => {
      const { io } = makeIo();

      const setupDangerousBoard = (room: Room) => {
        // Give bot-2 the orange monopoly with hotels (tiles 16, 18, 19).
        room.pack.colorGroups.orange.forEach((tileID) => {
          room.state.boardState.ownedProps[tileID] = {
            id: 'bot-2',
            color: 'blue',
            houses: 5,
            mortgaged: false,
          };
        });
        room.state.players['bot-1'].currentTile = 10;
        room.state.players['bot-1'].isJail = true;
        room.state.players['bot-1'].accountBalance = 1000;
      };

      const hardRoom = createBotRoom('TURN-JAIL-HARD-STAY', 'hard');
      setupDangerousBoard(hardRoom);
      expect(executeBotTurnStep(io, hardRoom, 'bot-1')).toBe(true);
      // Hard chose to roll from jail instead of paying bail.
      expect(hardRoom.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
      expect(hardRoom.state.players['bot-1'].accountBalance).toBe(1000);

      const easyRoom = createBotRoom('TURN-JAIL-EASY-PAY', 'easy');
      setupDangerousBoard(easyRoom);
      expect(executeBotTurnStep(io, easyRoom, 'bot-1')).toBe(true);
      // Easy paid $50 bail to leave jail.
      expect(easyRoom.state.players['bot-1'].isJail).toBe(false);
      expect(easyRoom.state.players['bot-1'].accountBalance).toBe(950);
      expect(easyRoom.state.boardState.diceValue).toEqual({ dice1: 0, dice2: 0 });
    });
  });

  describe('Debt liquidation and bankruptcy', () => {
    it('mortgages singleton first, then sells a house, then pays debt without going bankrupt', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-DEBT-LIQUIDATE', 'hard');

      // Bot has $20 cash and owes $150 to the bank.
      // Singleton: tile 5 (Reading Railroad, price $200 -> mortgage = $100).
      // Built monopoly: brown (tiles 1 & 3, houseCost $50 -> sell refund = $25 each).
      // After mortgaging tile 5 (+$100 -> $120), bot still needs $30, so it sells 2 houses (+$50 -> $170), then pays $150!
      room.state.players['bot-1'].accountBalance = 20;
      room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room.state.boardState.pendingDebts = [{
        debtorId: 'bot-1',
        creditorId: 'bank',
        amount: 150,
        reason: 'tax',
      }];
      room.state.boardState.ownedProps[5] = {
        id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
      };
      room.pack.colorGroups.brown.forEach((tileID) => {
        room.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 1, mortgaged: false,
        };
      });

      // Tick 1: mortgages singleton tile 5 (+100 -> 120).
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.boardState.ownedProps[5].mortgaged).toBe(true);
      expect(room.state.players['bot-1'].accountBalance).toBe(120);

      // Tick 2: sells 1 house on brown monopoly (+25 -> 145).
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.players['bot-1'].accountBalance).toBe(145);

      // Tick 3: sells 2nd house on brown monopoly (+25 -> 170).
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.players['bot-1'].accountBalance).toBe(170);

      // Tick 4: pays the $150 debt -> balance 20, debt cleared, bot survives!
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.boardState.pendingDebts).toHaveLength(0);
      expect(room.state.players['bot-1']).toBeDefined();
      expect(room.state.players['bot-1'].accountBalance).toBe(20);
    });

    it('declares bankruptcy when insolvent with no liquidatable assets', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-BANKRUPT', 'medium');

      room.state.players['bot-1'].accountBalance = 10;
      room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room.state.boardState.pendingDebts = [{
        debtorId: 'bot-1',
        creditorId: 'bank',
        amount: 200,
        reason: 'tax',
      }];

      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.players['bot-1']).toBeUndefined();
      expect(room.state.boardState.finishedPlayers['bot-1']).toBeDefined();
      expect(room.state.boardState.winner?.name).toBe('Bot Two');
    });
  });

  describe('Building houses', () => {
    it('respects even-building (minHouses), preserves reserve, and hard prioritizes high-ROI groups', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-BUILD-ROI', 'hard');

      // Give bot-1 both brown (low ROI) and orange (highest ROI) monopolies.
      room.pack.colorGroups.brown.forEach((tileID) => {
        room.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
        };
      });
      room.pack.colorGroups.orange.forEach((tileID) => {
        room.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
        };
      });
      // Put 1 house already on orange[0] to test even-building (must build on orange[1] or orange[2]).
      const orangeGroup = room.pack.colorGroups.orange;
      room.state.boardState.ownedProps[orangeGroup[0]].houses = 1;
      room.state.players['bot-1'].accountBalance = 600; // > reserve (250) + houseCost (100)

      expect(executeBotTurnStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
      // Hard builds on orange (high ROI) and specifically on orange[1] (minHouses = 0), not brown or orange[0].
      expect(room.state.boardState.ownedProps[orangeGroup[0]].houses).toBe(1);
      expect(room.state.boardState.ownedProps[orangeGroup[1]].houses).toBe(1);
      expect(room.state.boardState.ownedProps[room.pack.colorGroups.brown[0]].houses).toBe(0);

      // Now drop cash so building would violate reserve (250): bot should roll instead of building.
      room.state.players['bot-1'].accountBalance = 260; // 260 - 50 (brown) < 250
      expect(executeBotTurnStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
      expect(room.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
    });

    it('caps pre-roll builds per turn so a rich bot still rolls the dice', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-BUILD-CAP', 'easy');

      room.pack.colorGroups.brown.forEach((tileID) => {
        room.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
        };
      });
      room.pack.colorGroups.lightblue.forEach((tileID) => {
        room.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 0, mortgaged: false,
        };
      });
      room.state.players['bot-1'].accountBalance = 5000;

      // Easy builds at most 2 houses per turn, then rolls on tick 3.
      expect(executeBotTurnStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
      expect(executeBotTurnStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
      expect(room.state.boardState.diceValue).toEqual({ dice1: 0, dice2: 0 });

      expect(executeBotTurnStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
      expect(room.state.boardState.diceValue.dice1).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Cards and mortgage decisions', () => {
    it('transitions pendingCardDraw -> pendingCardApply -> applies card', () => {
      const { io } = makeIo();
      const room = createBotRoom('TURN-CARDS', 'medium');

      room.state.players['bot-1'].currentTile = 7;
      room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      room.state.turnInfo.pendingCardDraw = {
        playerId: 'bot-1',
        deckType: 'chance',
      };

      // Step 1: draw card
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.turnInfo.pendingCardDraw).toBeUndefined();
      expect(room.state.turnInfo.pendingCardApply?.playerId).toBe('bot-1');

      // Override with deterministic reward card so Step 2 outcome is predictable.
      room.state.turnInfo.pendingCardApply!.card = { message: 'test_reward', reward: 100 };

      // Step 2: apply card
      expect(executeBotTurnStep(io, room, 'bot-1')).toBe(true);
      expect(room.state.turnInfo.pendingCardApply).toBeUndefined();
      expect(room.state.players['bot-1'].accountBalance).toBe(1600);
    });

    it('chooses liftNow for a valuable monopoly tile with surplus cash, and 10% fee when low on cash', () => {
      const { io } = makeIo();

      // Case 1: Rich bot with mortgaged tile in a completed monopoly -> liftNow = true.
      const richRoom = createBotRoom('TURN-MORT-LIFT', 'medium');
      richRoom.pack.colorGroups.brown.forEach((tileID) => {
        richRoom.state.boardState.ownedProps[tileID] = {
          id: 'bot-1', color: 'red', houses: 0, mortgaged: tileID === 1,
        };
      });
      richRoom.state.players['bot-1'].accountBalance = 1000;
      enqueueMortgageDecision(richRoom.state, 'bot-1', 1, richRoom.pack);

      expect(executeBotTurnStep(io, richRoom, 'bot-1')).toBe(true);
      expect(richRoom.state.boardState.pendingMortgageDecisions).toHaveLength(0);
      expect(richRoom.state.boardState.ownedProps[1].mortgaged).toBe(false);

      // Case 2: Low-cash bot -> pays 10% fee and keeps tile mortgaged.
      const poorRoom = createBotRoom('TURN-MORT-FEE', 'medium');
      poorRoom.state.boardState.ownedProps[1] = {
        id: 'bot-1', color: 'red', houses: 0, mortgaged: true,
      };
      poorRoom.state.players['bot-1'].accountBalance = 100;
      enqueueMortgageDecision(poorRoom.state, 'bot-1', 1, poorRoom.pack);

      expect(executeBotTurnStep(io, poorRoom, 'bot-1')).toBe(true);
      expect(poorRoom.state.boardState.pendingMortgageDecisions).toHaveLength(0);
      expect(poorRoom.state.boardState.ownedProps[1].mortgaged).toBe(true);
      expect(poorRoom.state.players['bot-1'].accountBalance).toBe(97); // 10% of $30 mortgage = $3
    });
  });

  describe('Buying vs declining property', () => {
    it('buys when cash stays above reserve, and declines to start an auction when low on cash', () => {
      const { io } = makeIo();

      const buyRoom = createBotRoom('TURN-BUY-YES', 'hard');
      buyRoom.state.players['bot-1'].currentTile = 1; // price $60
      buyRoom.state.players['bot-1'].accountBalance = 500;
      buyRoom.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      buyRoom.state.turnInfo.canBuyProp = true;

      expect(executeBotTurnStep(io, buyRoom, 'bot-1', { random: () => 0.99 })).toBe(true);
      expect(buyRoom.state.boardState.ownedProps[1]?.id).toBe('bot-1');

      const declineRoom = createBotRoom('TURN-BUY-NO', 'hard');
      declineRoom.state.players['bot-1'].currentTile = 39; // price $400
      declineRoom.state.players['bot-1'].accountBalance = 420; // 420 - 400 = 20 < early-game buy reserve (100)
      declineRoom.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
      declineRoom.state.turnInfo.canBuyProp = true;

      expect(executeBotTurnStep(io, declineRoom, 'bot-1', { random: () => 0.99 })).toBe(true);
      expect(declineRoom.state.boardState.ownedProps[39]).toBeUndefined();
      expect(declineRoom.state.boardState.auction?.tileID).toBe(39);
    });
  });
});
