import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  chanceCards,
  defaultPack,
  mortgageInterest,
  unmortgageCost,
  type GameState,
  type Player,
} from '@monopoly/shared';
import {
  sanitizeName,
  movePlayer,
  ownsFullGroup,
  detectNewMonopolies,
  groupHasBuildings,
  calculateNetWorth,
  streetRent,
  enqueueMortgageDecision,
  buildHouse,
  sellHouse,
  mortgageProperty,
  unmortgageProperty,
  handleRoll,
  handleJailRoll,
  applyCard,
  resolveIncomeTax,
  resolveTile,
  resolvePendingCardDraw,
  nextTurn,
  checkBalance,
  chargePlayer,
  payDebt,
  resolveMortgageDecision,
  resolveBankruptcy,
  determineStartingOrder,
  startAuction,
  finalizeAuction,
  createDecks,
  drawCard,
  returnJailCardToDeck,
} from './game';
import { deleteRoom, getOrCreateRoom } from './rooms';
import { registerTurnHandlers } from './socket/turn';
import type { AppServer, AppSocket } from './socket/types';

// ---- Test fixtures ----
//
// A minimal, deterministic game state we can mutate directly. `addPlayer` keeps
// `boardState.players` in sync with the `players` map and seeds the first player
// as the current player, mirroring how the real game is set up.

const makePlayer = (over: Partial<Player> = {}): Player => ({
  name: 'Player',
  currentTile: 0,
  color: 'red',
  accountBalance: 1500,
  isJail: false,
  jailRounds: 0,
  getOutOfJailCards: 0,
  ...over,
});

const makeState = (): GameState => ({
  boardState: {
    gameStarted: true,
    players: [],
    finishedPlayers: {},
    currentPlayer: { id: '', hasMoved: false },
    logs: [],
    diceValue: { dice1: 0, dice2: 0 },
    ownedProps: {},
    winner: null,
    auction: null,
    auctionQueue: [],
    pendingDebts: [],
    pendingMortgageDecisions: [],
    pendingTrades: [],
  },
  players: {},
  turnInfo: {},
  loaded: true,
});

const addPlayer = (state: GameState, id: string, over: Partial<Player> = {}): Player => {
  state.players[id] = makePlayer(over);
  state.boardState.players = Object.keys(state.players);
  if (!state.boardState.currentPlayer.id) state.boardState.currentPlayer.id = id;
  return state.players[id];
};

// Mark a tile as owned by a player with sensible defaults.
const own = (
  state: GameState,
  tileIndex: number,
  id: string,
  over: Partial<GameState['boardState']['ownedProps'][number]> = {},
): void => {
  state.boardState.ownedProps[tileIndex] = {
    id, color: 'red', houses: 0, mortgaged: false, ...over,
  };
};

// Brown group is tiles 1 and 3 (Parker St. / Tyne St.), houseCost 50.
const BROWN = [1, 3];

describe('sanitizeName', () => {
  it('strips markup characters and trims', () => {
    expect(sanitizeName('  <b>Bob</b>  ')).toBe('bBob/b');
  });

  it('caps the name at 20 characters', () => {
    expect(sanitizeName('a'.repeat(50))).toHaveLength(20);
  });
});

describe('movePlayer', () => {
  it('advances without a bonus when it does not pass GO', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 5, accountBalance: 1500 });
    movePlayer(state, 'p1', 3);
    expect(state.players.p1.currentTile).toBe(8);
    expect(state.players.p1.accountBalance).toBe(1500);
  });

  it('wraps the board and pays 200 ₴ for passing GO', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 39, accountBalance: 1500 });
    movePlayer(state, 'p1', 3);
    expect(state.players.p1.currentTile).toBe(2);
    expect(state.players.p1.accountBalance).toBe(1700);
  });

  it('pays the GO bonus when landing exactly on GO', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 38, accountBalance: 1500 });
    movePlayer(state, 'p1', 2);
    expect(state.players.p1.currentTile).toBe(0);
    expect(state.players.p1.accountBalance).toBe(1700);
  });
});

describe('ownsFullGroup / streetRent', () => {
  it('reports a monopoly only when every tile in the group is owned', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    own(state, 1, 'p1');
    expect(ownsFullGroup(state, 'p1', 'brown')).toBe(false);
    own(state, 3, 'p1');
    expect(ownsFullGroup(state, 'p1', 'brown')).toBe(true);
  });

  it('charges base rent for a single owned tile', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    own(state, 1, 'p1');
    expect(streetRent(state, 1)).toBe(2);
  });

  it('doubles base rent for an unbuilt monopoly', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    BROWN.forEach((t) => own(state, t, 'p1'));
    expect(streetRent(state, 1)).toBe(4);
  });

  it('uses the house tier once built up', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    BROWN.forEach((t) => own(state, t, 'p1'));
    state.boardState.ownedProps[1].houses = 2;
    // rentTiers for Parker St. are [10, 30, 90, 160, 250]; index houses-1.
    expect(streetRent(state, 1)).toBe(30);
  });

  it('collects no rent while mortgaged', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    own(state, 1, 'p1', { mortgaged: true });
    expect(streetRent(state, 1)).toBe(0);
  });
});

describe('buildHouse', () => {
  it('builds a house, deducts the cost, and enforces the even-build rule', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    BROWN.forEach((t) => own(state, t, 'p1'));

    buildHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(1);
    expect(state.players.p1.accountBalance).toBe(950);

    // Tile 1 is now ahead of tile 3, so building on it again is blocked.
    buildHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(1);

    // Building on the lagging tile is allowed.
    buildHouse(state, 'p1', 3);
    expect(state.boardState.ownedProps[3].houses).toBe(1);
  });

  it('refuses to build without a full-group monopoly', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    own(state, 1, 'p1');
    buildHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(0);
    expect(state.players.p1.accountBalance).toBe(1000);
  });

  it('refuses to build when a tile in the group is mortgaged', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    own(state, 1, 'p1');
    own(state, 3, 'p1', { mortgaged: true });
    buildHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(0);
  });

  it('caps at a hotel (5) and does not build when unaffordable', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 40 });
    BROWN.forEach((t) => own(state, t, 'p1', { houses: 5 }));
    buildHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(5);
    expect(state.players.p1.accountBalance).toBe(40);
  });

  it('rejects building houses outside the player\'s own turn, while still allowing selling houses off-turn', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    BROWN.forEach((t) => own(state, t, 'p2', { houses: 1 }));
    state.boardState.currentPlayer.id = 'p1';

    expect(buildHouse(state, 'p2', 1)).toBe('rejected.notYourTurn');
    expect(state.boardState.ownedProps[1].houses).toBe(1);
    expect(state.players.p2.accountBalance).toBe(1000);

    // Selling a house off-turn remains allowed (e.g. to raise funds for debt).
    expect(sellHouse(state, 'p2', 1)).toBeUndefined();
    expect(state.boardState.ownedProps[1].houses).toBe(0);
    expect(state.players.p2.accountBalance).toBe(1025);
  });
});

describe('sellHouse', () => {
  it('refunds half the build cost and keeps the group even', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 0 });
    own(state, 1, 'p1', { houses: 2 });
    own(state, 3, 'p1', { houses: 1 });

    // Tile 1 is at the group max, so it can be sold down first.
    sellHouse(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].houses).toBe(1);
    expect(state.players.p1.accountBalance).toBe(25);

    // Now both are level; selling from tile 3 (no longer the max) is blocked.
    own(state, 1, 'p1', { houses: 2 });
    sellHouse(state, 'p1', 3);
    expect(state.boardState.ownedProps[3].houses).toBe(1);
  });
});

describe('mortgageProperty / unmortgageProperty', () => {
  it('mortgages for half the tile price', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 0 });
    own(state, 1, 'p1');
    mortgageProperty(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].mortgaged).toBe(true);
    expect(state.players.p1.accountBalance).toBe(30);
  });

  it('refuses to mortgage a built-up property', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 0 });
    own(state, 1, 'p1', { houses: 1 });
    mortgageProperty(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].mortgaged).toBe(false);
    expect(state.players.p1.accountBalance).toBe(0);
  });

  it('lifts a mortgage for half the price plus 10% interest', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 100 });
    own(state, 1, 'p1', { mortgaged: true });
    unmortgageProperty(state, 'p1', 1);
    // ceil((60 / 2) * 1.1) = ceil(33) = 33.
    expect(state.boardState.ownedProps[1].mortgaged).toBe(false);
    expect(state.players.p1.accountBalance).toBe(67);
  });

  it('charges exactly 10% interest, without float rounding errors', () => {
    // 180 / 2 * 1.1 is 99.00000000000001 in floating point, which used to round up to 100.
    expect(unmortgageCost(180)).toBe(99);
    expect(unmortgageCost(100)).toBe(55);
    expect(unmortgageCost(150)).toBe(83);
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 500 });
    own(state, 16, 'p1', { mortgaged: true });
    unmortgageProperty(state, 'p1', 16);
    expect(state.players.p1.accountBalance).toBe(401);
  });

  it('will not lift a mortgage the player cannot afford', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 10 });
    own(state, 1, 'p1', { mortgaged: true });
    unmortgageProperty(state, 'p1', 1);
    expect(state.boardState.ownedProps[1].mortgaged).toBe(true);
    expect(state.players.p1.accountBalance).toBe(10);
  });
});

describe('handleRoll doubles', () => {
  // Two players with p1 to roll; tile 20 (Free Parking) never needs a decision.
  const start = (over: Partial<Player> = {}) => {
    const state = makeState();
    addPlayer(state, 'p1', over);
    addPlayer(state, 'p2');
    return state;
  };

  it('lets the player roll again after a double', () => {
    const state = start({ currentTile: 16 });
    handleRoll(state, 'p1', { dice1: 2, dice2: 2 });
    expect(state.players.p1.currentTile).toBe(20);
    expect(state.boardState.currentPlayer).toEqual({ id: 'p1', hasMoved: false });
    expect(state.turnInfo.doubles).toBe(1);
  });

  it('passes the turn on after a non-double, also after an extra roll', () => {
    const state = start({ currentTile: 16 });
    handleRoll(state, 'p1', { dice1: 2, dice2: 2 });
    state.players.p1.currentTile = 17;
    handleRoll(state, 'p1', { dice1: 1, dice2: 2 });
    expect(state.boardState.currentPlayer.id).toBe('p2');
    expect(state.turnInfo.doubles).toBeUndefined();
  });

  it('sends the player to jail on the third double without moving', () => {
    const state = start({ currentTile: 38, accountBalance: 1500 });
    state.turnInfo.doubles = 2;
    handleRoll(state, 'p1', { dice1: 6, dice2: 6 });
    expect(state.players.p1.isJail).toBe(true);
    expect(state.players.p1.currentTile).toBe(10);
    expect(state.players.p1.accountBalance).toBe(1500);
    expect(state.boardState.currentPlayer.id).toBe('p2');
    expect(state.turnInfo.doubles).toBeUndefined();
  });

  it('gives no extra roll when the double lands on go-to-jail', () => {
    const state = start({ currentTile: 26 });
    handleRoll(state, 'p1', { dice1: 2, dice2: 2 });
    expect(state.players.p1.isJail).toBe(true);
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });

  it('waits for the buy decision, then lets the player roll again', () => {
    const state = start({ currentTile: 1 });
    handleRoll(state, 'p1', { dice1: 1, dice2: 1 });
    expect(state.turnInfo.canBuyProp).toBe(true);
    expect(state.boardState.currentPlayer.hasMoved).toBe(true);
    nextTurn(state);
    expect(state.boardState.currentPlayer).toEqual({ id: 'p1', hasMoved: false });
    expect(state.turnInfo.canBuyProp).toBeUndefined();
  });

  it('does not pass the extra roll to another player on bankruptcy', () => {
    const state = start({ currentTile: 2, accountBalance: 100 });
    addPlayer(state, 'p3');
    // Income Tax on tile 4 pauses for choice; choosing flat $200 creates debt, then bankruptcy eliminates p1.
    handleRoll(state, 'p1', { dice1: 1, dice2: 1 });
    expect(state.turnInfo.pendingTaxChoice).toBe(true);
    resolveIncomeTax(state, 'p1', 'flat');
    expect(state.boardState.pendingDebts).toHaveLength(1);
    resolveBankruptcy(state, 'p1');
    expect(state.players.p1).toBeUndefined();
    expect(state.boardState.currentPlayer.id).toBe('p2');
    expect(state.turnInfo.doubles).toBeUndefined();
  });

  it('gives no extra roll for a double that gets the player out of jail', () => {
    const state = start({ currentTile: 10, isJail: true });
    // 10 + 6 = 16, an unowned street: the player decides to buy, then the turn passes.
    handleJailRoll(state, 'p1', { dice1: 3, dice2: 3 });
    expect(state.turnInfo.canBuyProp).toBe(true);
    expect(state.boardState.currentPlayer).toEqual({ id: 'p1', hasMoved: true });
    nextTurn(state);
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });
});

describe('handleJailRoll', () => {
  it('escapes on a double and moves by the roll', () => {
    const state = makeState();
    addPlayer(state, 'p2');
    addPlayer(state, 'p1', { isJail: true, jailRounds: 1, currentTile: 10 });
    state.boardState.currentPlayer.id = 'p1';
    handleJailRoll(state, 'p1', { dice1: 3, dice2: 3 });
    expect(state.players.p1.isJail).toBe(false);
    expect(state.players.p1.currentTile).toBe(16);
  });

  it('is released automatically after two rounds', () => {
    const state = makeState();
    addPlayer(state, 'p2');
    addPlayer(state, 'p1', { isJail: true, jailRounds: 2, currentTile: 10 });
    state.boardState.currentPlayer.id = 'p1';
    handleJailRoll(state, 'p1', { dice1: 1, dice2: 2 });
    expect(state.players.p1.isJail).toBe(false);
    expect(state.players.p1.currentTile).toBe(13);
  });

  it('plays out the tile reached on leaving: rent to its owner', () => {
    const state = makeState();
    addPlayer(state, 'p2', { accountBalance: 1500 });
    addPlayer(state, 'p1', { isJail: true, jailRounds: 2, currentTile: 10 });
    state.boardState.currentPlayer.id = 'p1';
    own(state, 13, 'p2');
    handleJailRoll(state, 'p1', { dice1: 1, dice2: 2 });
    // Mandatory $50 bail on 3rd turn + tile 13 base rent of 10 = $60 total.
    expect(state.players.p1.accountBalance).toBe(1440);
    expect(state.players.p2.accountBalance).toBe(1510);
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });

  it('stays jailed and counts the round on a non-double', () => {
    const state = makeState();
    addPlayer(state, 'p2');
    addPlayer(state, 'p1', { isJail: true, jailRounds: 0, currentTile: 10 });
    state.boardState.currentPlayer.id = 'p1';
    handleJailRoll(state, 'p1', { dice1: 1, dice2: 2 });
    expect(state.players.p1.isJail).toBe(true);
    expect(state.players.p1.jailRounds).toBe(1);
    expect(state.players.p1.currentTile).toBe(10);
  });
});

describe('card moves', () => {
  afterEach(() => vi.restoreAllMocks());

  // Make the next card drawn from the Chance deck the one matching `predicate`.
  const drawChance = (predicate: (card: (typeof chanceCards)[number]) => boolean) => {
    const index = chanceCards.findIndex(predicate);
    expect(index).toBeGreaterThanOrEqual(0);
    vi.spyOn(Math, 'random').mockReturnValue((index + 0.5) / chanceCards.length);
  };

  it('plays out the tile an "advance to" card moves the player to', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 7 });
    addPlayer(state, 'p2', { accountBalance: 1500 });
    own(state, 39, 'p2');
    drawChance(card => card.moveToTile === 39);
    resolveTile(state, 'p1', 7);
    resolvePendingCardDraw(state, 'p1');
    expect(state.players.p1.currentTile).toBe(39);
    // Tile 39 has a base rent of 50.
    expect(state.players.p1.accountBalance).toBe(1450);
    expect(state.players.p2.accountBalance).toBe(1550);
  });

  it('offers to buy an unowned tile reached by a card', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 7 });
    addPlayer(state, 'p2');
    drawChance(card => card.moveBy === -3);
    resolveTile(state, 'p1', 7);
    resolvePendingCardDraw(state, 'p1');
    expect(state.players.p1.currentTile).toBe(4);
    // Tile 4 is Income Tax: pauses for flat vs 10% choice, then passes turn once chosen.
    expect(state.turnInfo.pendingTaxChoice).toBe(true);
    resolveIncomeTax(state, 'p1', 'flat');
    expect(state.players.p1.accountBalance).toBe(1300);
    expect(state.boardState.currentPlayer.id).toBe('p2');
    drawChance(card => card.moveToTile === 24);
    state.boardState.currentPlayer.id = 'p1';
    state.players.p1.currentTile = 22;
    resolveTile(state, 'p1', 7);
    resolvePendingCardDraw(state, 'p1');
    expect(state.players.p1.currentTile).toBe(24);
    expect(state.turnInfo.canBuyProp).toBe(true);
    expect(state.boardState.currentPlayer.id).toBe('p1');
  });

  it('does not play out the jail tile after a go-to-jail card', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 7 });
    addPlayer(state, 'p2');
    drawChance(card => Boolean(card.goToJail));
    resolveTile(state, 'p1', 7);
    resolvePendingCardDraw(state, 'p1');
    expect(state.players.p1.isJail).toBe(true);
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });
});

describe('applyCard', () => {
  it('applies rewards and penalties', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 100 });
    applyCard(state, 'p1', { message: 'bank pays you', reward: 50 });
    expect(state.players.p1.accountBalance).toBe(150);
    applyCard(state, 'p1', { message: 'pay the bank', penalty: 30 });
    expect(state.players.p1.accountBalance).toBe(120);
  });

  it('collects from every other player', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 100 });
    addPlayer(state, 'p2', { accountBalance: 100 });
    addPlayer(state, 'p3', { accountBalance: 100 });
    applyCard(state, 'p1', { message: 'birthday', collectFromEachPlayer: 10 });
    expect(state.players.p1.accountBalance).toBe(120);
    expect(state.players.p2.accountBalance).toBe(90);
    expect(state.players.p3.accountBalance).toBe(90);
  });

  it('pays every other player', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 100 });
    addPlayer(state, 'p2', { accountBalance: 100 });
    applyCard(state, 'p1', { message: 'chairman', payEachPlayer: 40 });
    expect(state.players.p1.accountBalance).toBe(60);
    expect(state.players.p2.accountBalance).toBe(140);
  });

  it('grants a get-out-of-jail card and sends a player to jail', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 5 });
    applyCard(state, 'p1', { message: 'free pass', getOutOfJailFree: true });
    expect(state.players.p1.getOutOfJailCards).toBe(1);
    applyCard(state, 'p1', { message: 'go to jail', goToJail: true });
    expect(state.players.p1.isJail).toBe(true);
    expect(state.players.p1.currentTile).toBe(10);
  });

  it('moves relative to the current tile and wraps the board', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 2 });
    applyCard(state, 'p1', { message: 'go back 3', moveBy: -3 });
    expect(state.players.p1.currentTile).toBe(39);
  });

  it('pays the pass-GO bonus twice when Advance to GO follows crossing Start on the same roll', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 37, accountBalance: 1000 });
    movePlayer(state, 'p1', 5); // lands on tile 2 (Chest), +200 for passing Start
    expect(state.players.p1.accountBalance).toBe(1200);

    applyCard(state, 'p1', { message: 'card.chest.advanceToGo', moveToTile: 0, reward: 200 });
    expect(state.players.p1.currentTile).toBe(0);
    expect(state.players.p1.accountBalance).toBe(1400);
  });

  it('awards $200 when a forward moveToTile card wraps past GO, and not when it does not wrap', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 36, accountBalance: 1000 });
    applyCard(state, 'p1', { message: 'advanceToAlbany', moveToTile: 24 });
    expect(state.players.p1.currentTile).toBe(24);
    expect(state.players.p1.accountBalance).toBe(1200);

    state.players.p1.currentTile = 7;
    applyCard(state, 'p1', { message: 'advanceToAlbany', moveToTile: 24 });
    expect(state.players.p1.currentTile).toBe(24);
    expect(state.players.p1.accountBalance).toBe(1200);
  });

  it('charges repairs based on owned houses and hotels (0 when player has none)', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    own(state, 1, 'p1', { houses: 0 });
    applyCard(state, 'p1', { message: 'card.repairs', payPerHouse: 25, payPerHotel: 100 });
    expect(state.players.p1.accountBalance).toBe(1000);

    // 3 houses (75) + 1 hotel (100) = 175
    own(state, 1, 'p1', { houses: 3 });
    own(state, 3, 'p1', { houses: 5 });
    applyCard(state, 'p1', { message: 'card.repairs', payPerHouse: 25, payPerHotel: 100 });
    expect(state.players.p1.accountBalance).toBe(825);
  });
});

describe('resolveTile', () => {
  it('flags an unowned property as buyable', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 1 });
    resolveTile(state, 'p1', 0);
    expect(state.turnInfo.canBuyProp).toBe(true);
  });

  it('transfers street rent to the owner', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 1, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    own(state, 1, 'p2');
    resolveTile(state, 'p1', 0);
    expect(state.players.p1.accountBalance).toBe(998);
    expect(state.players.p2.accountBalance).toBe(1002);
  });

  it('scales railroad rent with the number owned', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 5, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    // p2 owns two railroads: rent is 25 * 2^(2-1) = 50.
    own(state, 5, 'p2', { color: 'railroad' });
    own(state, 15, 'p2', { color: 'railroad' });
    resolveTile(state, 'p1', 0);
    expect(state.players.p1.accountBalance).toBe(950);
    expect(state.players.p2.accountBalance).toBe(1050);
  });

  it('charges company rent based on the dice roll', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 12, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    // One utility owned: rent is diceResult * 4.
    own(state, 12, 'p2', { color: 'company' });
    resolveTile(state, 'p1', 8);
    expect(state.players.p1.accountBalance).toBe(968);
    expect(state.players.p2.accountBalance).toBe(1032);
  });

  it('charges a flat tax tile (Luxury Tax) against the bank and prompts on Income Tax', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 38, accountBalance: 1000 });
    resolveTile(state, 'p1', 0);
    // Luxury Tax on tile 38 is 75.
    expect(state.players.p1.accountBalance).toBe(925);

    state.players.p1.currentTile = 4;
    resolveTile(state, 'p1', 0);
    // Income Tax on tile 4 pauses for choice ($200 vs 10%).
    expect(state.turnInfo.pendingTaxChoice).toBe(true);
    expect(state.players.p1.accountBalance).toBe(925);
  });

  it('sends a player to jail from the go-to-jail tile', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 30 });
    addPlayer(state, 'p2');
    resolveTile(state, 'p1', 0);
    expect(state.players.p1.isJail).toBe(true);
    expect(state.players.p1.currentTile).toBe(10);
  });
});

describe('nextTurn', () => {
  it('advances to the next player and wraps around', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    addPlayer(state, 'p2');
    addPlayer(state, 'p3');
    state.boardState.currentPlayer.id = 'p1';
    nextTurn(state);
    expect(state.boardState.currentPlayer.id).toBe('p2');
    state.boardState.currentPlayer.id = 'p3';
    nextTurn(state);
    expect(state.boardState.currentPlayer.id).toBe('p1');
  });
});

describe('checkBalance / winner', () => {
  it('removes a bankrupt player, releases their property, and declares a winner', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: -1 });
    addPlayer(state, 'p2', { accountBalance: 1500 });
    own(state, 1, 'p1');
    checkBalance(state);
    expect(state.players.p1).toBeUndefined();
    expect(state.boardState.finishedPlayers.p1).toBeDefined();
    expect(state.boardState.ownedProps[1]).toBeUndefined();
    expect(state.boardState.winner?.name).toBe('Player');
  });

  it('keeps a player with exactly 0 in the game', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 0 });
    addPlayer(state, 'p2', { accountBalance: 1500 });
    checkBalance(state);
    expect(state.players.p1).toBeDefined();
    expect(state.boardState.winner).toBeNull();
  });

  it('does not declare a winner while nobody has been eliminated', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1500 });
    checkBalance(state);
    expect(state.boardState.winner).toBeNull();
  });
});

describe('finalizeAuction', () => {
  it('awards the tile to the highest bidder and charges them', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    state.boardState.auction = {
      tileID: 1,
      tileName: 'Parker St.',
      price: 60,
      phase: 'bidding',
      joined: ['p1', 'p2'],
      declinedInvite: [],
      highestBid: 120,
      highestBidder: 'p2',
      highestBidderName: 'Player',
      active: ['p1', 'p2'],
      passed: [],
      timer: 0,
    };
    finalizeAuction(state);
    expect(state.players.p2.accountBalance).toBe(880);
    expect(state.boardState.ownedProps[1].id).toBe('p2');
    expect(state.boardState.auction).toBeNull();
  });

  it('leaves the tile unowned when there were no bids', () => {
    const state = makeState();
    addPlayer(state, 'p1');
    state.boardState.auction = {
      tileID: 1,
      tileName: 'Parker St.',
      price: 60,
      phase: 'bidding',
      joined: ['p1'],
      declinedInvite: [],
      highestBid: 0,
      highestBidder: null,
      highestBidderName: null,
      active: ['p1'],
      passed: [],
      timer: 0,
    };
    finalizeAuction(state);
    expect(state.boardState.ownedProps[1]).toBeUndefined();
    expect(state.boardState.auction).toBeNull();
  });
});

describe('classic Monopoly rules', () => {
  it('refuses to mortgage a tile if another tile in the same color group has houses', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 500 });
    own(state, BROWN[0], 'p1', { houses: 1 });
    own(state, BROWN[1], 'p1', { houses: 0 });
    expect(groupHasBuildings(state, BROWN[1])).toBe(true);
    expect(mortgageProperty(state, 'p1', BROWN[1])).toBe('rejected.sellHousesFirst');
    sellHouse(state, 'p1', BROWN[0]);
    expect(mortgageProperty(state, 'p1', BROWN[1])).toBeUndefined();
    expect(state.boardState.ownedProps[BROWN[1]].mortgaged).toBe(true);
  });

  it('counts all owned railroads (even mortgaged siblings) when charging rent on an unmortgaged railroad', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 5, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    own(state, 5, 'p2', { color: 'railroad', mortgaged: false });
    own(state, 15, 'p2', { color: 'railroad', mortgaged: true });
    resolveTile(state, 'p1', 0);
    // 2 railroads owned -> $50 rent even though tile 15 is mortgaged.
    expect(state.players.p1.accountBalance).toBe(950);
    expect(state.players.p2.accountBalance).toBe(1050);

    // Landing on the mortgaged railroad itself charges $0.
    state.players.p1.currentTile = 15;
    resolveTile(state, 'p1', 0);
    expect(state.players.p1.accountBalance).toBe(950);
  });

  it('cycles shuffled decks without repeating and removes Get Out of Jail Free until returned', () => {
    const decks = createDecks(defaultPack, () => 0.5);
    const totalChance = defaultPack.chanceCards.length;
    const seen = new Set<string>();
    let sawJailCard = false;
    for (let i = 0; i < totalChance; i += 1) {
      const card = drawCard(decks, 'chance', defaultPack);
      seen.add(card.message);
      if (card.getOutOfJailFree) sawJailCard = true;
    }
    expect(seen.size).toBe(totalChance);
    expect(sawJailCard).toBe(true);
    // Jail card stays out of deck while held.
    expect(decks.chance.length).toBe(totalChance - 1);
    expect(decks.chance.some((c) => c.getOutOfJailFree)).toBe(false);

    returnJailCardToDeck(decks, 'chance', defaultPack);
    expect(decks.chance.length).toBe(totalChance);
    expect(decks.chance[decks.chance.length - 1].getOutOfJailFree).toBe(true);
  });

  it('draws Chance and Community Chest sequentially in the initial shuffled order across cycles', () => {
    const decks = createDecks(defaultPack, () => 0.3);
    (['chance', 'chest'] as const).forEach((deckType) => {
      const initialOrder = decks[deckType].map((c) => c.message);
      const firstPass = initialOrder.map(() => drawCard(decks, deckType, defaultPack).message);
      expect(firstPass).toEqual(initialOrder);

      // Regular cards repeat in the exact same order on the next pass (no mid-game reshuffle).
      const remainingOrder = decks[deckType].map((c) => c.message);
      const secondPass = remainingOrder.map(() => drawCard(decks, deckType, defaultPack).message);
      expect(secondPass).toEqual(remainingOrder);
    });
  });

  it('moves to nearest railroad with 2x rent and awards $200 when wrapping past GO', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 36, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    own(state, 5, 'p2', { color: 'railroad' });
    own(state, 15, 'p2', { color: 'railroad' }); // 2 railroads -> base 50, doubled -> 100

    const nearestRail = defaultPack.chanceCards.find((c) => c.moveToNearest === 'railroad')!;
    const decks = { chance: [nearestRail], chest: [...defaultPack.chestCards] };
    resolveTile(state, 'p1', 6, defaultPack, { decks });
    resolvePendingCardDraw(state, 'p1', defaultPack, { decks });

    expect(state.players.p1.currentTile).toBe(5);
    // +200 for passing GO, -100 for 2x railroad rent = +100 net.
    expect(state.players.p1.accountBalance).toBe(1100);
    expect(state.players.p2.accountBalance).toBe(1100);
  });

  it('moves to nearest utility and charges 10x a fresh dice roll', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 22, accountBalance: 1000 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    own(state, 28, 'p2', { color: 'company' });

    const nearestUtil = defaultPack.chanceCards.find((c) => c.moveToNearest === 'company')!;
    const decks = { chance: [nearestUtil], chest: [...defaultPack.chestCards] };
    resolveTile(state, 'p1', 4, defaultPack, {
      decks,
      rollFn: () => ({ dice1: 4, dice2: 5 }), // 9 * 10 = 90
    });
    resolvePendingCardDraw(state, 'p1', defaultPack, {
      decks,
      rollFn: () => ({ dice1: 4, dice2: 5 }), // 9 * 10 = 90
    });

    expect(state.players.p1.currentTile).toBe(28);
    expect(state.players.p1.accountBalance).toBe(910);
    expect(state.players.p2.accountBalance).toBe(1090);
  });

  it('calculates net worth accurately and resolves Income Tax flat vs 10% choice', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 4, accountBalance: 500 });
    addPlayer(state, 'p2');
    // Tile 1: price 60, 2 houses @ 50 = 160; Tile 3: price 60 (mortgaged still counts printed price!) = 60.
    // Total worth = 500 + 60 + 100 + 60 = 720 -> 10% = 72.
    own(state, 1, 'p1', { houses: 2 });
    own(state, 3, 'p1', { mortgaged: true });
    expect(calculateNetWorth(state, 'p1')).toBe(720);

    resolveTile(state, 'p1', 4);
    expect(state.turnInfo.pendingTaxChoice).toBe(true);
    expect(resolveIncomeTax(state, 'p2', 'percent')).toBe('rejected.notYourTurn');
    expect(resolveIncomeTax(state, 'p1', 'percent')).toBeUndefined();
    expect(state.players.p1.accountBalance).toBe(428);
    expect(state.turnInfo.pendingTaxChoice).toBeFalsy();
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });

  it('enforces 10% interest on acquiring a mortgaged property (lift now vs keep mortgaged)', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 500 });
    own(state, 5, 'p1', { mortgaged: true }); // price 200 -> mortgage 100, interest 10, unmortgage 110
    expect(mortgageInterest(200)).toBe(10);

    enqueueMortgageDecision(state, 'p1', 5);
    expect(state.boardState.pendingMortgageDecisions).toHaveLength(1);
    expect(resolveMortgageDecision(state, 'p1', 5, false)).toBeUndefined();
    expect(state.players.p1.accountBalance).toBe(490);
    expect(state.boardState.ownedProps[5].mortgaged).toBe(true);

    // Lifting later costs full mortgage + 10% again (110).
    unmortgageProperty(state, 'p1', 5);
    expect(state.players.p1.accountBalance).toBe(380);
    expect(state.boardState.ownedProps[5].mortgaged).toBe(false);

    // Lifting immediately costs 110 once.
    own(state, 15, 'p1', { mortgaged: true });
    enqueueMortgageDecision(state, 'p1', 15);
    expect(resolveMortgageDecision(state, 'p1', 15, true)).toBeUndefined();
    expect(state.players.p1.accountBalance).toBe(270);
    expect(state.boardState.ownedProps[15].mortgaged).toBe(false);
  });

  it('pauses for debt resolution so a player can raise funds and survive', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 39, accountBalance: 30 });
    addPlayer(state, 'p2', { accountBalance: 1000 });
    own(state, 39, 'p2'); // rent 50
    own(state, 1, 'p1'); // price 60 -> mortgage 30

    state.boardState.currentPlayer.hasMoved = true;
    resolveTile(state, 'p1', 4);
    expect(state.boardState.pendingDebts).toHaveLength(1);
    expect(state.boardState.pendingDebts![0]).toMatchObject({
      debtorId: 'p1', creditorId: 'p2', amount: 50,
    });
    // Creditor does NOT get paid before debtor raises funds.
    expect(state.players.p2.accountBalance).toBe(1000);
    expect(payDebt(state, 'p1')).toBe('rejected.notEnoughMoney');

    // Mortgage tile 1 (+30 -> balance 60), then pay debt!
    mortgageProperty(state, 'p1', 1);
    expect(payDebt(state, 'p1')).toBeUndefined();
    expect(state.players.p1.accountBalance).toBe(10);
    expect(state.players.p2.accountBalance).toBe(1050);
    expect(state.boardState.pendingDebts).toHaveLength(0);
  });

  it('settles bankruptcy to another player by liquidating buildings at 50% and transferring all assets', () => {
    const state = makeState();
    addPlayer(state, 'p1', { accountBalance: 50, getOutOfJailCards: 1, getOutOfJailCardDecks: ['chance'] });
    addPlayer(state, 'p2', { accountBalance: 500, color: 'blue' });
    addPlayer(state, 'p3', { accountBalance: 500 });
    // p1 has 2 houses on tile 1 (houseCost 50 -> liquidation 50) + mortgaged tile 5 (price 200)
    own(state, 1, 'p1', { houses: 2 });
    own(state, 5, 'p1', { mortgaged: true });

    chargePlayer(state, 'p1', 'p2', 400, 'rent');
    resolveBankruptcy(state, 'p1');

    expect(state.players.p1).toBeUndefined();
    // p2 gets p1's $50 cash + $50 building liquidation = +$100 -> 600
    expect(state.players.p2.accountBalance).toBe(600);
    expect(state.players.p2.getOutOfJailCards).toBe(1);
    expect(state.boardState.ownedProps[1]).toMatchObject({ id: 'p2', color: 'blue', houses: 0 });
    expect(state.boardState.ownedProps[5]).toMatchObject({ id: 'p2', color: 'blue', mortgaged: true });
    // Creditor must resolve 10% mortgage fee on inherited mortgaged tile 5
    expect(state.boardState.pendingMortgageDecisions).toHaveLength(1);
    expect(state.boardState.pendingMortgageDecisions![0]).toMatchObject({ playerId: 'p2', tileID: 5, interest: 10 });
  });

  it('settles bankruptcy to the Bank by releasing properties into the Bank auction queue', () => {
    const state = makeState();
    const decks = createDecks(defaultPack);
    // Remove chance jail card as if p1 holds it
    decks.chance = decks.chance.filter((c) => !c.getOutOfJailFree);
    addPlayer(state, 'p1', { accountBalance: 20, getOutOfJailCards: 1, getOutOfJailCardDecks: ['chance'] });
    addPlayer(state, 'p2', { accountBalance: 500 });
    addPlayer(state, 'p3', { accountBalance: 500 });
    own(state, 1, 'p1', { houses: 1 });
    own(state, 5, 'p1', { mortgaged: true });

    chargePlayer(state, 'p1', 'bank', 200, 'incomeTax');
    resolveBankruptcy(state, 'p1', defaultPack, decks);

    expect(state.players.p1).toBeUndefined();
    expect(state.boardState.ownedProps[1]).toBeUndefined();
    expect(state.boardState.ownedProps[5]).toBeUndefined();
    expect(state.boardState.auctionQueue).toEqual([1, 5]);
    // Jail card returned to the bottom of the chance deck
    expect(decks.chance[decks.chance.length - 1].getOutOfJailFree).toBe(true);
  });

  it('determines starting player by highest opening dice roll with tie-breaker rerolls', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice' });
    addPlayer(state, 'p2', { name: 'Bob' });
    addPlayer(state, 'p3', { name: 'Carol' });

    // Round 1: p1=8, p2=8, p3=5 -> p1 & p2 tie. Round 2: p1=4, p2=9 -> p2 wins!
    const rolls = [
      { dice1: 4, dice2: 4 },
      { dice1: 5, dice2: 3 },
      { dice1: 2, dice2: 3 },
      { dice1: 2, dice2: 2 },
      { dice1: 4, dice2: 5 },
    ];
    let idx = 0;
    const winner = determineStartingOrder(state, () => rolls[idx++]);
    expect(winner).toBe('p2');
    expect(state.boardState.currentPlayer.id).toBe('p2');
    expect(state.boardState.players).toEqual(['p2', 'p3', 'p1']);
  });
});

describe('monopoly completion notifications', () => {
  it('detectNewMonopolies returns completed color groups without duplicates and ignores partial groups', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice' });
    own(state, 1, 'p1'); // 1 of 2 brown tiles
    expect(detectNewMonopolies(state, 'p1', [1], defaultPack)).toEqual([]);

    own(state, 3, 'p1'); // 2 of 2 brown tiles
    expect(detectNewMonopolies(state, 'p1', [3], defaultPack)).toEqual(['brown']);
    expect(detectNewMonopolies(state, 'p1', [1, 3], defaultPack)).toEqual(['brown']);

    own(state, 5, 'p1'); // railroad (not a color group)
    expect(detectNewMonopolies(state, 'p1', [5], defaultPack)).toEqual([]);
  });

  it('logs log.monopolyCompleted on direct purchase only when the group is completed', () => {
    const roomId = 'MONOPOLY-BUY';
    const room = getOrCreateRoom(roomId);
    try {
      room.state.boardState.gameStarted = true;
      room.state.players = {
        p1: { name: 'Alice', currentTile: 1, color: 'red', accountBalance: 1500, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
        p2: { name: 'Bob', currentTile: 0, color: 'blue', accountBalance: 1500, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
      };
      room.state.boardState.players = ['p1', 'p2'];
      room.state.boardState.currentPlayer = { id: 'p1', hasMoved: true };
      room.state.turnInfo.canBuyProp = true;

      const handlers: Record<string, (...args: unknown[]) => void> = {};
      const io = { to: vi.fn(() => ({ emit: vi.fn() })) } as unknown as AppServer;
      const socket = {
        id: 'p1',
        data: { roomId, playerId: 'p1' },
        emit: vi.fn(),
        on: (event: string, fn: (...args: unknown[]) => void) => { handlers[event] = fn; },
      } as unknown as AppSocket;
      registerTurnHandlers(io, socket);

      // Buy first brown tile (partial group) -> no monopoly log
      handlers['buy property']();
      expect(room.state.boardState.logs.some((l) => l.key === 'log.monopolyCompleted')).toBe(false);

      // Buy second brown tile -> completes brown monopoly
      room.state.boardState.currentPlayer = { id: 'p1', hasMoved: true };
      room.state.players.p1.currentTile = 3;
      room.state.turnInfo.canBuyProp = true;
      handlers['buy property']();

      const monopolyLogs = room.state.boardState.logs.filter((l) => l.key === 'log.monopolyCompleted');
      expect(monopolyLogs).toHaveLength(1);
      expect(monopolyLogs[0].params).toEqual({ name: 'Alice', color: 'brown' });
    } finally {
      deleteRoom(roomId);
    }
  });

  it('logs log.monopolyCompleted on auction win when completing a color group', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', accountBalance: 500 });
    addPlayer(state, 'p2', { name: 'Bob', accountBalance: 500 });
    own(state, 1, 'p1');

    // Partial lightblue tile 6 -> no monopoly
    startAuction(state, 6, defaultPack);
    state.boardState.auction!.highestBid = 50;
    state.boardState.auction!.highestBidder = 'p1';
    state.boardState.auction!.highestBidderName = 'Alice';
    finalizeAuction(state, defaultPack);
    expect(state.boardState.logs.some((l) => l.key === 'log.monopolyCompleted')).toBe(false);

    // Completing brown tile 3 -> logs brown monopoly
    startAuction(state, 3, defaultPack);
    state.boardState.auction!.highestBid = 60;
    state.boardState.auction!.highestBidder = 'p1';
    state.boardState.auction!.highestBidderName = 'Alice';
    finalizeAuction(state, defaultPack);

    const monopolyLogs = state.boardState.logs.filter((l) => l.key === 'log.monopolyCompleted');
    expect(monopolyLogs).toHaveLength(1);
    expect(monopolyLogs[0].params).toEqual({ name: 'Alice', color: 'brown' });
  });

  it('logs log.monopolyCompleted when a creditor inherits the last tile of a group on bankruptcy', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', accountBalance: 10 });
    addPlayer(state, 'p2', { name: 'Bob', accountBalance: 500 });
    addPlayer(state, 'p3', { name: 'Carol', accountBalance: 500 });
    own(state, 1, 'p2');
    own(state, 3, 'p1');

    chargePlayer(state, 'p1', 'p2', 200, 'rent');
    resolveBankruptcy(state, 'p1', defaultPack);

    const monopolyLogs = state.boardState.logs.filter((l) => l.key === 'log.monopolyCompleted');
    expect(monopolyLogs).toHaveLength(1);
    expect(monopolyLogs[0].params).toEqual({ name: 'Bob', color: 'brown' });
  });

  it('records lastTile on finishedPlayers when a player goes bankrupt', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', currentTile: 24, accountBalance: 10 });
    addPlayer(state, 'p2', { name: 'Bob', currentTile: 5, accountBalance: 500 });
    addPlayer(state, 'p3', { name: 'Carol', currentTile: 10, accountBalance: 500 });

    chargePlayer(state, 'p1', 'bank', 200, 'incomeTax');
    resolveBankruptcy(state, 'p1', defaultPack);

    expect(state.boardState.finishedPlayers.p1?.lastTile).toBe(24);
  });
});

describe('per-player transaction history', () => {
  it('records signed amounts and balanceAfter for GO bonus, rent, build/sell house, mortgage/unmortgage, and cards', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', currentTile: 38, accountBalance: 1000 });
    addPlayer(state, 'p2', { name: 'Bob', currentTile: 0, accountBalance: 1000 });

    // Pass GO (+200)
    movePlayer(state, 'p1', 4);
    expect(state.players.p1.accountBalance).toBe(1200);

    // Rent transfer (p1 pays 50 to p2)
    chargePlayer(state, 'p1', 'p2', 50, 'rent');
    expect(state.players.p1.accountBalance).toBe(1150);
    expect(state.players.p2.accountBalance).toBe(1050);

    // Build & sell house on brown group (1, 3) -> houseCost 50, sell refund 25
    own(state, 1, 'p1');
    own(state, 3, 'p1');
    buildHouse(state, 'p1', 1, defaultPack);
    sellHouse(state, 'p1', 1, defaultPack);

    // Mortgage & unmortgage tile 1 (price 60 -> mortgage +30, unmortgage -33)
    mortgageProperty(state, 'p1', 1, defaultPack);
    unmortgageProperty(state, 'p1', 1, defaultPack);

    // Card reward (+100)
    applyCard(state, 'p1', { message: 'Prize', reward: 100 }, defaultPack);

    const txs = state.boardState.transactions ?? [];
    expect(txs.map(({ playerId, amount, balanceAfter, reason }) => ({
      playerId, amount, balanceAfter, reason,
    }))).toEqual([
      { playerId: 'p1', amount: 200, balanceAfter: 1200, reason: 'tx.passGo' },
      { playerId: 'p1', amount: -50, balanceAfter: 1150, reason: 'tx.rent' },
      { playerId: 'p2', amount: 50, balanceAfter: 1050, reason: 'tx.rent' },
      { playerId: 'p1', amount: -50, balanceAfter: 1100, reason: 'tx.buildHouse' },
      { playerId: 'p1', amount: 25, balanceAfter: 1125, reason: 'tx.sellHouse' },
      { playerId: 'p1', amount: 30, balanceAfter: 1155, reason: 'tx.mortgage' },
      { playerId: 'p1', amount: -33, balanceAfter: 1122, reason: 'tx.unmortgage' },
      { playerId: 'p1', amount: 100, balanceAfter: 1222, reason: 'tx.card' },
    ]);
  });

  it('records buy property transaction on direct purchase', () => {
    const roomId = 'TX-BUY-PROP';
    const room = getOrCreateRoom(roomId);
    try {
      room.state.boardState.gameStarted = true;
      room.state.players = {
        p1: { name: 'Alice', currentTile: 1, color: 'red', accountBalance: 1000, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
        p2: { name: 'Bob', currentTile: 0, color: 'blue', accountBalance: 1000, isJail: false, jailRounds: 0, getOutOfJailCards: 0 },
      };
      room.state.boardState.players = ['p1', 'p2'];
      room.state.boardState.currentPlayer = { id: 'p1', hasMoved: true };
      room.state.turnInfo.canBuyProp = true;

      const handlers: Record<string, (...args: unknown[]) => void> = {};
      const io = { to: vi.fn(() => ({ emit: vi.fn() })) } as unknown as AppServer;
      const socket = {
        id: 'p1',
        data: { roomId, playerId: 'p1' },
        emit: vi.fn(),
        on: (event: string, fn: (...args: unknown[]) => void) => { handlers[event] = fn; },
      } as unknown as AppSocket;
      registerTurnHandlers(io, socket);

      handlers['buy property']();

      const txs = room.state.boardState.transactions ?? [];
      expect(txs).toHaveLength(1);
      expect(txs[0]).toMatchObject({
        playerId: 'p1',
        amount: -60,
        balanceAfter: 940,
        reason: 'tx.buyProperty',
        tileID: 1,
      });
    } finally {
      deleteRoom(roomId);
    }
  });
});

describe('click-to-draw Chance and Community Chest cards', () => {
  it('pauses on pendingCardDraw when landing on Chance/Chest without changing balance or position yet', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', currentTile: 7, accountBalance: 1500 });
    addPlayer(state, 'p2', { name: 'Bob', currentTile: 0, accountBalance: 1500 });

    resolveTile(state, 'p1', 7, defaultPack);

    expect(state.turnInfo.pendingCardDraw).toEqual({ playerId: 'p1', deckType: 'chance' });
    expect(state.players.p1.accountBalance).toBe(1500);
    expect(state.players.p1.currentTile).toBe(7);
    expect(state.boardState.currentPlayer.id).toBe('p1');
  });

  it('rejects non-active player calling drawCard and applies card + advances turn for active player', () => {
    const state = makeState();
    addPlayer(state, 'p1', { name: 'Alice', currentTile: 7, accountBalance: 1500 });
    addPlayer(state, 'p2', { name: 'Bob', currentTile: 0, accountBalance: 1500 });
    const decks = createDecks(defaultPack);
    decks.chance = [{ message: 'Test reward', reward: 150 }];

    resolveTile(state, 'p1', 7, defaultPack, { decks });

    // Non-active player rejected
    expect(resolvePendingCardDraw(state, 'p2', defaultPack, { decks })).toBe('rejected.notYourTurn');
    expect(state.turnInfo.pendingCardDraw).toEqual({ playerId: 'p1', deckType: 'chance' });

    // Active player draws card -> applies effect, clears pendingCardDraw, advances turn
    expect(resolvePendingCardDraw(state, 'p1', defaultPack, { decks })).toBeUndefined();
    expect(state.turnInfo.pendingCardDraw).toBeUndefined();
    expect(state.players.p1.accountBalance).toBe(1650);
    expect(state.boardState.currentPlayer.id).toBe('p2');
  });
});
