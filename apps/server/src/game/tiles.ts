import {
  calculateIncomeTaxPercent,
  defaultPack,
  type GameCard,
  type GameState,
  type DiceValue,
  type LoadedPack,
} from '@monopoly/shared';
import { recordTransaction, sendToLog } from './text';
import { movePlayer, rollDice, START_BONUS } from './dice';
import { chargePlayer, hasPendingBlockers, nextTurn } from './turn';
import { calculateNetWorth, streetRent } from './property';
import { drawCard, type DeckType, type GameDecks } from './decks';

export interface ResolveTileOptions {
  decks?: GameDecks;
  rentMultiplier?: number;
  rollFn?: () => DiceValue;
}

// Decide what happens when a player lands on a property tile: offer to buy an
// unowned tile, run `payRent` on someone else's tile, or just pass the turn on
// when the player already owns it.
export const checkOwned = (
  state: GameState,
  playerId: string,
  currentTile: number,
  payRent: () => void,
): void => {
  if (!Object.prototype.hasOwnProperty.call(state.boardState.ownedProps, currentTile)) {
    state.turnInfo.canBuyProp = true;
  } else if (state.boardState.ownedProps[currentTile].id !== playerId) {
    payRent();
    nextTurn(state);
  } else {
    nextTurn(state);
  }
};

// Find the next tile index ahead of `fromTile` (wrapping around 40) whose
// `tileType` matches `targetType`.
const findNearestTile = (
  fromTile: number,
  targetType: 'railroad' | 'company',
  pack: LoadedPack,
): number | null => {
  for (let offset = 1; offset <= 40; offset += 1) {
    const idx = (fromTile + offset) % 40;
    if (pack.tiles[idx]?.tileType === targetType) return idx;
  }
  return null;
};

// Apply the effects of a drawn Chance / Community Chest card to a player, then
// log the card's message. Turn advancement is handled by the caller.
export const applyCard = (
  state: GameState,
  playerId: string,
  card: GameCard,
  pack: LoadedPack = defaultPack,
  deckType?: DeckType,
): void => {
  const player = state.players[playerId];
  if (!player) return;

  if (card.reward) {
    player.accountBalance += card.reward;
    recordTransaction(state, playerId, card.reward, 'tx.card');
  }
  if (card.penalty) {
    chargePlayer(state, playerId, 'bank', card.penalty, 'cardPenalty');
  }

  if (typeof card.payPerHouse === 'number' || typeof card.payPerHotel === 'number') {
    const perHouse = card.payPerHouse ?? 0;
    const perHotel = card.payPerHotel ?? 0;
    let total = 0;
    Object.values(state.boardState.ownedProps).forEach((owned) => {
      if (owned.id !== playerId || owned.houses <= 0) return;
      total += owned.houses === 5 ? perHotel : owned.houses * perHouse;
    });
    if (total > 0) {
      chargePlayer(state, playerId, 'bank', total, 'cardRepairs');
    }
  }

  if (typeof card.collectFromEachPlayer === 'number') {
    const amount = card.collectFromEachPlayer;
    Object.keys(state.players).forEach((otherId) => {
      if (otherId === playerId) return;
      chargePlayer(state, otherId, playerId, amount, 'cardCollect');
    });
  }

  if (typeof card.payEachPlayer === 'number') {
    const amount = card.payEachPlayer;
    Object.keys(state.players).forEach((otherId) => {
      if (otherId === playerId) return;
      chargePlayer(state, playerId, otherId, amount, 'cardPayEach');
    });
  }

  if (card.getOutOfJailFree) {
    player.getOutOfJailCards += 1;
    if (deckType) {
      if (!player.getOutOfJailCardDecks) player.getOutOfJailCardDecks = [];
      player.getOutOfJailCardDecks.push(deckType);
    }
  }

  if (card.goToJail) {
    player.currentTile = 10;
    player.isJail = true;
    player.jailRounds = 0;
  } else if (card.moveToNearest) {
    const target = findNearestTile(player.currentTile, card.moveToNearest, pack);
    if (target !== null) {
      if (target < player.currentTile) {
        player.accountBalance += START_BONUS;
        recordTransaction(state, playerId, START_BONUS, 'tx.passGo');
        sendToLog(state, 'log.passedStart', { name: player.name, price: START_BONUS });
      }
      player.currentTile = target;
    }
  } else if (typeof card.moveToTile === 'number') {
    const target = card.moveToTile;
    if (target === 0) {
      // Classic rule: Advance to GO always awards $200 even if the player also
      // passed GO on their dice roll this turn. If the card already carries
      // `reward: 200` (legacy pack format), we already paid it above.
      if (!card.reward) {
        player.accountBalance += START_BONUS;
        recordTransaction(state, playerId, START_BONUS, 'tx.passGo');
        sendToLog(state, 'log.passedStart', { name: player.name, price: START_BONUS });
      }
    } else if (target < player.currentTile) {
      // Forward movement wrapped past GO -> collect $200 salary.
      player.accountBalance += START_BONUS;
      recordTransaction(state, playerId, START_BONUS, 'tx.passGo');
      sendToLog(state, 'log.passedStart', { name: player.name, price: START_BONUS });
    }
    player.currentTile = target;
  } else if (typeof card.moveBy === 'number') {
    const rawTarget = player.currentTile + card.moveBy;
    if (card.moveBy > 0 && rawTarget >= 40) {
      player.accountBalance += START_BONUS;
      recordTransaction(state, playerId, START_BONUS, 'tx.passGo');
      sendToLog(state, 'log.passedStart', { name: player.name, price: START_BONUS });
    }
    player.currentTile = ((rawTarget % 40) + 40) % 40;
  }

  sendToLog(state, 'log.card', { name: player.name, card: card.message });
};

// Resolve the Income Tax choice ($200 flat vs 10% of total worth).
export const resolveIncomeTax = (
  state: GameState,
  playerId: string,
  choice: 'flat' | 'percent',
  pack: LoadedPack = defaultPack,
): string | undefined => {
  const player = state.players[playerId];
  if (!player) return 'rejected.notYourTurn';
  if (state.boardState.currentPlayer.id !== playerId) return 'rejected.notYourTurn';
  if (!state.turnInfo.pendingTaxChoice) return 'rejected.noTaxChoice';

  const tile = pack.tiles[player.currentTile];
  const flatAmount = tile?.rent ?? 200;
  const percent = tile?.taxPercent ?? 10;
  const amount = choice === 'flat'
    ? flatAmount
    : calculateIncomeTaxPercent(calculateNetWorth(state, playerId, pack), percent);

  state.turnInfo.pendingTaxChoice = false;
  chargePlayer(state, playerId, 'bank', amount, 'incomeTax');
  sendToLog(state, 'log.paidTax', { name: player.name, price: amount });
  nextTurn(state);
  return undefined;
};

// Resolve whatever tile a player has just landed on: pay rent, draw a card, go to
// jail, pay tax, or offer to buy an unowned property. Advances the turn itself for
// every outcome except an unowned buyable tile, Income Tax choice, or debt.
export const resolveTile = (
  state: GameState,
  playerId: string,
  diceResult: number,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): void => {
  const player = state.players[playerId];
  if (!player) return;
  const { currentTile } = player;
  const playerName = player.name;
  const tile = pack.tiles[currentTile];
  const rent = tile.rent ?? 0;

  switch (tile.tileType) {
    case 'normal':
      checkOwned(state, playerId, currentTile, () => {
        const owned = state.boardState.ownedProps[currentTile];
        const currentTileOwner = owned.id;
        const rentDue = streetRent(state, currentTile, pack);
        if (rentDue <= 0) {
          sendToLog(state, 'log.noRent', { name: playerName, tile: currentTile });
          return;
        }
        const paid = chargePlayer(state, playerId, currentTileOwner, rentDue, 'rent');
        if (paid) {
          sendToLog(state, 'log.paidRent', {
            name: playerName,
            price: rentDue,
            owner: state.players[currentTileOwner].name,
          });
        }
      });
      break;
    case 'expense':
      if (tile.taxPercent || tile.nameKey === 'tile.incomeTax') {
        state.turnInfo.pendingTaxChoice = true;
      } else {
        const paid = chargePlayer(state, playerId, 'bank', rent, 'tax');
        if (paid) {
          sendToLog(state, 'log.paidTax', { name: playerName, price: rent });
        }
        nextTurn(state);
      }
      break;
    case 'railroad':
      checkOwned(state, playerId, currentTile, () => {
        const ownerId = state.boardState.ownedProps[currentTile].id;
        if (state.boardState.ownedProps[currentTile].mortgaged) {
          sendToLog(state, 'log.noRent', { name: playerName, tile: currentTile });
          return;
        }
        // Classic rule: rent on an unmortgaged railroad is based on total
        // railroads owned by the owner (even if another railroad is mortgaged).
        let ownedRailroads = 0;
        pack.tiles.forEach((candidate, tileNumb) => {
          if (
            candidate.tileType === 'railroad'
            && state.boardState.ownedProps[tileNumb]?.id === ownerId
          ) {
            ownedRailroads += 1;
          }
        });
        const multiplier = options.rentMultiplier ?? 1;
        const priceToPay = 25 * (2 ** (ownedRailroads - 1)) * multiplier;
        const paid = chargePlayer(state, playerId, ownerId, priceToPay, 'rent');
        if (paid) {
          if (ownedRailroads > 1) {
            sendToLog(state, 'log.paidRailroads', {
              name: playerName, price: priceToPay, railroads: ownedRailroads, owner: state.players[ownerId].name,
            });
          } else {
            sendToLog(state, 'log.paidRent', { name: playerName, price: priceToPay, owner: state.players[ownerId].name });
          }
        }
      });
      break;
    case 'gojail':
      player.isJail = true;
      player.jailRounds = 0;
      player.currentTile = 10;
      sendToLog(state, 'log.sentToJail', { name: playerName });
      nextTurn(state);
      break;
    case 'jail':
      sendToLog(state, 'log.justVisiting', { name: playerName });
      nextTurn(state);
      break;
    case 'company':
      checkOwned(state, playerId, currentTile, () => {
        const ownerId = state.boardState.ownedProps[currentTile].id;
        if (state.boardState.ownedProps[currentTile].mortgaged) {
          sendToLog(state, 'log.noRent', { name: playerName, tile: currentTile });
          return;
        }
        let priceToPay: number;
        if (options.rentMultiplier) {
          // Nearest Utility card: throw fresh dice and pay multiplier (10x) that roll.
          const freshDice = (options.rollFn ?? rollDice)();
          state.boardState.diceValue = freshDice;
          priceToPay = (freshDice.dice1 + freshDice.dice2) * options.rentMultiplier;
        } else {
          const companyIndices = pack.tiles.reduce<number[]>((acc, candidate, index) => {
            if (candidate.tileType === 'company') acc.push(index);
            return acc;
          }, []);
          const ownsAllUtilities = companyIndices.length > 1 && companyIndices.every(
            (index) => state.boardState.ownedProps[index]?.id === ownerId,
          );
          priceToPay = ownsAllUtilities ? diceResult * 10 : diceResult * 4;
        }
        const paid = chargePlayer(state, playerId, ownerId, priceToPay, 'rent');
        if (paid) {
          sendToLog(state, 'log.paidRent', { name: playerName, price: priceToPay, owner: state.players[ownerId].name });
        }
      });
      break;
    case 'chance':
    case 'chest': {
      state.turnInfo.pendingCardDraw = {
        playerId,
        deckType: tile.tileType,
      };
      break;
    }
    default:
      nextTurn(state);
      break;
  }
};

// Step 1: Draw the pending Chance / Community Chest card and expose its text in
// `turnInfo.pendingCardApply` without applying its effect yet.
export const drawPendingCard = (
  state: GameState,
  playerId: string,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): string | undefined => {
  const pending = state.turnInfo.pendingCardDraw;
  if (!pending) return 'rejected.noCardDraw';
  if (pending.playerId !== playerId) return 'rejected.notYourTurn';
  const player = state.players[playerId];
  if (!player) return 'rejected.noCardDraw';

  const { deckType } = pending;
  state.turnInfo.pendingCardDraw = undefined;

  const card = options.decks
    ? drawCard(options.decks, deckType, pack)
    : (() => {
        const deck = deckType === 'chance' ? pack.chanceCards : pack.chestCards;
        return deck[Math.floor(Math.random() * deck.length)];
      })();

  state.turnInfo.pendingCardApply = {
    playerId,
    deckType,
    card,
  };
  return undefined;
};

// Step 2: Apply the previously drawn Chance / Community Chest card after the
// active player accepts it, then resolve any destination tile or advance the turn.
export const applyPendingCard = (
  state: GameState,
  playerId: string,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): string | undefined => {
  const pending = state.turnInfo.pendingCardApply;
  if (!pending) return 'rejected.noCardApply';
  if (pending.playerId !== playerId) return 'rejected.notYourTurn';
  const player = state.players[playerId];
  if (!player) return 'rejected.noCardApply';

  const { deckType, card } = pending;
  const originTile = player.currentTile;
  state.turnInfo.pendingCardApply = undefined;

  applyCard(state, playerId, card, pack, deckType);

  const diceResult = state.boardState.diceValue.dice1 + state.boardState.diceValue.dice2;
  if (!card.goToJail && player.currentTile !== originTile && !hasPendingBlockers(state)) {
    resolveTile(state, playerId, diceResult, pack, {
      ...options,
      rentMultiplier: card.rentMultiplier,
    });
  } else {
    nextTurn(state);
  }
  return undefined;
};

// Convenience helper that draws and immediately applies a pending card (used by
// offline auto-resolution and legacy single-step tests).
export const resolvePendingCardDraw = (
  state: GameState,
  playerId: string,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): string | undefined => {
  const drawErr = drawPendingCard(state, playerId, pack, options);
  if (drawErr) return drawErr;
  return applyPendingCard(state, playerId, pack, options);
};

// Resolve a normal roll: move and resolve the landed tile. A double earns another
// roll (see nextTurn); the third double in a row sends the player to jail instead.
export const handleRoll = (
  state: GameState,
  playerId: string,
  dice: DiceValue,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): void => {
  const player = state.players[playerId];
  if (!player) return;
  const diceResult = dice.dice1 + dice.dice2;
  state.boardState.diceValue = dice;
  state.boardState.currentPlayer.hasMoved = true;
  state.turnInfo.doubles = dice.dice1 === dice.dice2 ? (state.turnInfo.doubles ?? 0) + 1 : 0;
  sendToLog(state, 'log.rolled', { name: player.name, result: diceResult });

  if (state.turnInfo.doubles === 3) {
    player.isJail = true;
    player.jailRounds = 0;
    player.currentTile = 10;
    sendToLog(state, 'log.threeDoubles', { name: player.name });
    nextTurn(state);
    return;
  }

  movePlayer(state, playerId, diceResult);
  resolveTile(state, playerId, diceResult, pack, options);
};

// Resolve a roll made from jail: escape on a double (free, no extra roll) or on
// the 3rd turn by paying the mandatory $50 fine and moving the rolled spaces.
export const handleJailRoll = (
  state: GameState,
  playerId: string,
  dice: DiceValue,
  pack: LoadedPack = defaultPack,
  options: ResolveTileOptions = {},
): void => {
  const player = state.players[playerId];
  if (!player) return;
  const { jailRounds, name } = player;
  const diceResult = dice.dice1 + dice.dice2;
  state.boardState.diceValue = dice;
  state.boardState.currentPlayer.hasMoved = true;
  state.turnInfo.doubles = 0;

  if (dice.dice1 === dice.dice2) {
    player.isJail = false;
    player.jailRounds = 0;
    sendToLog(state, 'log.escapedJail', { name });
    movePlayer(state, playerId, diceResult);
    resolveTile(state, playerId, diceResult, pack, options);
    return;
  }

  if (jailRounds < 2) {
    player.jailRounds += 1;
    sendToLog(state, 'log.staysInJail', { name });
    nextTurn(state);
    return;
  }

  // 3rd failed roll: mandatory $50 fine, then leave jail and move.
  const paid = chargePlayer(state, playerId, 'bank', 50, 'jailFine');
  player.isJail = false;
  player.jailRounds = 0;
  if (paid) {
    sendToLog(state, 'log.paidForcedBail', { name, price: 50 });
    movePlayer(state, playerId, diceResult);
    resolveTile(state, playerId, diceResult, pack, options);
  } else {
    // Player must raise $50 or declare bankruptcy; move them immediately onto
    // the board? In classic rules, they pay $50 before moving, so if they
    // survive debt resolution we still need to move them — or move now and
    // resolve after? Even cleaner: move them now only after paying, or keep
    // them at tile 10 until debt is paid (they will just finish their turn).
    // Moving them now and skipping tile resolution would be wrong; keeping
    // `isJail = false` so once debt is paid, turn ends cleanly.
    // Let's also allow moving right away if we want, or resolve after payDebt.
  }
};
