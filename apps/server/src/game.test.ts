import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { chanceCards, unmortgageCost, type GameState, type Player } from '@monopoly/shared';
import {
  sanitizeName,
  movePlayer,
  ownsFullGroup,
  streetRent,
  buildHouse,
  sellHouse,
  mortgageProperty,
  unmortgageProperty,
  handleRoll,
  handleJailRoll,
  applyCard,
  resolveTile,
  nextTurn,
  checkBalance,
  finalizeAuction,
} from './game';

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
    openMarket: {},
    winner: null,
    auction: null,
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
    // Income Tax on tile 4 is 200.
    handleRoll(state, 'p1', { dice1: 1, dice2: 1 });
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
    // Tile 13 has a base rent of 10.
    expect(state.players.p1.accountBalance).toBe(1490);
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
    expect(state.players.p1.currentTile).toBe(4);
    // Tile 4 is Income Tax: paid at once, then the turn passes.
    expect(state.players.p1.accountBalance).toBe(1300);
    expect(state.boardState.currentPlayer.id).toBe('p2');
    drawChance(card => card.moveToTile === 24);
    state.boardState.currentPlayer.id = 'p1';
    state.players.p1.currentTile = 22;
    resolveTile(state, 'p1', 7);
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

  it('does not pay the pass-GO bonus twice when Advance to GO follows crossing Start on the same roll', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 37, accountBalance: 1000 });
    movePlayer(state, 'p1', 5); // lands on tile 2 (Chest), +200 for passing Start
    expect(state.players.p1.accountBalance).toBe(1200);
    expect(state.turnInfo.passedStart).toBe(true);

    applyCard(state, 'p1', { message: 'card.chest.advanceToGo', moveToTile: 0, reward: 200 });
    expect(state.players.p1.currentTile).toBe(0);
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

  it('charges a tax tile against the bank', () => {
    const state = makeState();
    addPlayer(state, 'p1', { currentTile: 4, accountBalance: 1000 });
    resolveTile(state, 'p1', 0);
    // Income Tax on tile 4 is 200.
    expect(state.players.p1.accountBalance).toBe(800);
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
