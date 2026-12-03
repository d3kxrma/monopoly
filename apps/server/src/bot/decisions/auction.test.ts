import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import type { BotDifficulty } from '@monopoly/shared';
import { beginAuction } from '../../actions/auction';
import { deleteRoom, getOrCreateRoom, type Room } from '../../rooms';
import type { AppServer } from '../../socket/types';
import { BOT_CONFIGS } from '../config';
import { calculateMaxBid, executeBotAuctionStep } from './auction';

const makeIo = (roomId: string, connectedCount = 1) => {
  const roomEmit = vi.fn();
  const rooms = new Map<string, Set<string>>();
  if (connectedCount > 0) {
    rooms.set(roomId, new Set(Array.from({ length: connectedCount }, (_, i) => `sock-${i}`)));
  }
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    sockets: { adapter: { rooms } },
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
  room.state.boardState.currentPlayer = { id: 'bot-1', hasMoved: true };
  return room;
};

afterEach(() => {
  vi.useRealTimers();
  createdRooms.splice(0).forEach((room) => deleteRoom(room.id));
});

describe('bot auction decision engine', () => {
  it('preparing: broke bot declines auction, solvent bot joins auction', () => {
    vi.useFakeTimers();
    const roomId = 'AUC-PREP';
    const { io } = makeIo(roomId, 0);
    const room = createBotRoom(roomId, 'medium', 'medium');

    // bot-1 is broke ($10 < reserve $180), bot-2 is solvent ($1500).
    room.state.players['bot-1'].accountBalance = 10;
    room.state.players['bot-2'].accountBalance = 1500;

    beginAuction(io, room, 16); // Orange tile ($180)
    expect(room.state.boardState.auction?.phase).toBe('preparing');

    // Broke bot declines.
    expect(executeBotAuctionStep(io, room, 'bot-1')).toBe(true);
    expect(room.state.boardState.auction?.declinedInvite).toContain('bot-1');
    expect(room.state.boardState.auction?.joined).not.toContain('bot-1');

    // Solvent bot joins -> everyone responded -> transitions to bidding with only bot-2 active.
    expect(executeBotAuctionStep(io, room, 'bot-2')).toBe(true);
    expect(room.state.boardState.auction?.phase).toBe('bidding');
    expect(room.state.boardState.auction?.active).toEqual(['bot-2']);
  });

  it('bidding: bids when highestBid < maxBid and passes when highestBid >= maxBid', () => {
    vi.useFakeTimers();
    const roomId = 'AUC-BID-PASS';
    const { io } = makeIo(roomId, 0);
    const room = createBotRoom(roomId, 'medium', 'medium');

    beginAuction(io, room, 1); // Brown tile ($60)
    const auction = room.state.boardState.auction!;
    auction.phase = 'bidding';
    auction.active = ['bot-1', 'bot-2'];
    auction.highestBid = 0;

    const maxBid = calculateMaxBid(room.state, 'bot-1', 1, room.pack, BOT_CONFIGS.medium);
    expect(maxBid).toBeGreaterThan(0);

    // highestBid (0) < maxBid -> bot-1 places a bid.
    expect(executeBotAuctionStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
    expect(room.state.boardState.auction?.highestBidder).toBe('bot-1');
    expect(room.state.boardState.auction?.highestBid).toBeGreaterThan(0);
    expect(room.state.boardState.auction?.highestBid).toBeLessThanOrEqual(maxBid);

    // Now simulate opponent outbidding at or above bot-1's maxBid -> bot-1 passes.
    room.state.boardState.auction!.highestBidder = 'bot-2';
    room.state.boardState.auction!.highestBid = maxBid;
    room.state.boardState.auction!.passed = [];

    expect(executeBotAuctionStep(io, room, 'bot-1', { random: () => 0 })).toBe(true);
    // Since only bot-1 remained to act, passing finalizes the auction in favor of bot-2.
    expect(room.state.boardState.auction).toBeNull();
    expect(room.state.boardState.ownedProps[1]?.id).toBe('bot-2');
  });

  it('2 bots complete an entire auction cleanly without deadlock and winner receives the tile', () => {
    vi.useFakeTimers();
    const roomId = 'AUC-FULL-2BOTS';
    const { io } = makeIo(roomId, 1);
    const room = createBotRoom(roomId, 'hard', 'easy');
    room.botInstantMode = true;

    beginAuction(io, room, 16); // Orange tile ($180)
    expect(room.state.boardState.auction).not.toBeNull();

    // Advance timers enough for all instant-mode scheduled bot reactions to resolve the auction.
    for (let i = 0; i < 60 && room.state.boardState.auction !== null; i += 1) {
      vi.advanceTimersByTime(10);
    }

    expect(room.state.boardState.auction).toBeNull();
    const owner = room.state.boardState.ownedProps[16];
    expect(owner).toBeDefined();
    expect(['bot-1', 'bot-2']).toContain(owner.id);
    // Hard bot has higher multiplier than easy on equal cash, so hard wins.
    expect(owner.id).toBe('bot-1');
    expect(room.state.players['bot-1'].accountBalance).toBeLessThan(1500);
  });

  it('hard computes a higher maxBid than easy on a tile that blocks an opponent monopoly', () => {
    const roomId = 'AUC-BLOCK';
    const room = createBotRoom(roomId, 'hard', 'easy');

    // Add a third player who owns 2/3 of the orange group (16, 18), leaving 19 ($200) to block.
    room.state.players['opp-1'] = {
      name: 'Opponent',
      currentTile: 0,
      color: 'green',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    };
    room.state.boardState.players.push('opp-1');
    room.state.boardState.ownedProps[16] = {
      id: 'opp-1', color: 'green', houses: 0, mortgaged: false,
    };
    room.state.boardState.ownedProps[18] = {
      id: 'opp-1', color: 'green', houses: 0, mortgaged: false,
    };

    const hardMax = calculateMaxBid(room.state, 'bot-1', 19, room.pack, BOT_CONFIGS.hard);
    const easyMax = calculateMaxBid(room.state, 'bot-2', 19, room.pack, BOT_CONFIGS.easy);
    // Compare against an equal-price ($200) non-blocking tile (railroad / unowned group) to confirm blocking bonus applies.
    const hardNonBlockingMax = calculateMaxBid(room.state, 'bot-1', 5, room.pack, BOT_CONFIGS.hard);

    // Tile 19 price = 200 -> hard raises limit above base multiplier (at least 200 * 1.6 = 320); easy = 200 * 0.7 = 140.
    expect(hardMax).toBeGreaterThanOrEqual(320);
    expect(hardMax).toBeGreaterThan(hardNonBlockingMax);
    expect(hardMax).toBeGreaterThan(easyMax);
  });

  it('resolves a 1-participant auction immediately for $1 without stalling', () => {
    vi.useFakeTimers();
    const roomId = 'AUC-SINGLE-BIDDER';
    const { io } = makeIo(roomId, 1);
    const room = createBotRoom(roomId, 'medium', 'medium');
    room.botInstantMode = true;

    // bot-1 is broke, bot-2 is solvent.
    room.state.players['bot-1'].accountBalance = 10;
    room.state.players['bot-2'].accountBalance = 1500;

    beginAuction(io, room, 16);
    for (let i = 0; i < 10 && room.state.boardState.auction !== null; i += 1) {
      vi.advanceTimersToNextTimer();
    }

    expect(room.state.boardState.auction).toBeNull();
    expect(room.state.boardState.ownedProps[16]?.id).toBe('bot-2');
    const winLog = room.state.boardState.logs.find((l) => l.key === 'log.wonAuction');
    expect(winLog?.params).toMatchObject({ tile: 16, price: 1 });
  });

  it('logs a bot pass only once per auction even when later bids reset auction.passed', () => {
    const roomId = 'AUC-SILENT-REPASS';
    const { io } = makeIo(roomId, 0);
    const room = createBotRoom(roomId, 'easy', 'hard');
    room.state.players['human-1'] = {
      name: 'Human',
      currentTile: 0,
      color: 'green',
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
    };
    room.state.boardState.players.push('human-1');

    // Tile 9 (Burford Vale, $120): easy bot maxBid = 84.
    beginAuction(io, room, 9);
    const auction = room.state.boardState.auction!;
    auction.phase = 'bidding';
    auction.active = ['bot-1', 'bot-2', 'human-1'];
    auction.highestBid = 90;
    auction.highestBidder = 'bot-2';
    auction.passed = [];

    // First pass by easy bot logs once.
    expect(executeBotAuctionStep(io, room, 'bot-1')).toBe(true);
    expect(auction.passed).toContain('bot-1');
    expect(
      room.state.boardState.logs.filter((l) => l.key === 'log.passedBid' && l.params?.name === 'Bot One'),
    ).toHaveLength(1);

    // Human raises the bid (which clears auction.passed): easy bot re-passes silently without duplicate log.
    auction.highestBid = 110;
    auction.highestBidder = 'human-1';
    auction.passed = [];

    expect(executeBotAuctionStep(io, room, 'bot-1')).toBe(true);
    expect(auction.passed).toContain('bot-1');
    expect(
      room.state.boardState.logs.filter((l) => l.key === 'log.passedBid' && l.params?.name === 'Bot One'),
    ).toHaveLength(1);
  });
});
