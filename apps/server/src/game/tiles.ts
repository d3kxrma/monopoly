import {
  defaultPack,
  type GameCard,
  type GameState,
  type DiceValue,
  type LoadedPack,
} from '@monopoly/shared';
import { sendToLog } from './text';
import { movePlayer } from './dice';
import { nextTurn } from './turn';
import { streetRent } from './property';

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

// Apply the effects of a drawn Chance / Community Chest card to a player, then
// log the card's message. Turn advancement is handled by the caller.
export const applyCard = (state: GameState, playerId: string, card: GameCard): void => {
  const player = state.players[playerId];
  if (!player) return;

  if (card.reward) {
    // Avoid paying the pass-GO bonus twice if the roll already crossed Start this turn.
    const alreadyPassedStart = card.moveToTile === 0 && Boolean(state.turnInfo.passedStart);
    if (!alreadyPassedStart) {
      player.accountBalance += card.reward;
      if (card.moveToTile === 0) state.turnInfo.passedStart = true;
    }
  }
  if (card.penalty) player.accountBalance -= card.penalty;

  if (typeof card.payPerHouse === 'number' || typeof card.payPerHotel === 'number') {
    const perHouse = card.payPerHouse ?? 0;
    const perHotel = card.payPerHotel ?? 0;
    let total = 0;
    Object.values(state.boardState.ownedProps).forEach((owned) => {
      if (owned.id !== playerId || owned.houses <= 0) return;
      total += owned.houses === 5 ? perHotel : owned.houses * perHouse;
    });
    player.accountBalance -= total;
  }

  if (typeof card.collectFromEachPlayer === 'number') {
    const amount = card.collectFromEachPlayer;
    Object.keys(state.players).forEach((otherId) => {
      if (otherId === playerId) return;
      state.players[otherId].accountBalance -= amount;
      player.accountBalance += amount;
    });
  }

  if (typeof card.payEachPlayer === 'number') {
    const amount = card.payEachPlayer;
    Object.keys(state.players).forEach((otherId) => {
      if (otherId === playerId) return;
      state.players[otherId].accountBalance += amount;
      player.accountBalance -= amount;
    });
  }

  if (card.getOutOfJailFree) {
    player.getOutOfJailCards += 1;
  }

  if (card.goToJail) {
    player.currentTile = 10;
    player.isJail = true;
    player.jailRounds = 0;
  } else if (typeof card.moveToTile === 'number') {
    // Money for advance cards is handled explicitly via `reward`, so no
    // automatic "pass GO" bonus is added here.
    player.currentTile = card.moveToTile;
  } else if (typeof card.moveBy === 'number') {
    player.currentTile = ((player.currentTile + card.moveBy) % 40 + 40) % 40;
  }

  sendToLog(state, 'log.card', { name: player.name, card: card.message });
};

// Resolve whatever tile a player has just landed on: pay rent, draw a card, go to
// jail, pay tax, or offer to buy an unowned property. Advances the turn itself for
// every outcome except an unowned buyable tile (which waits for buy / end turn).
export const resolveTile = (
  state: GameState,
  playerId: string,
  diceResult: number,
  pack: LoadedPack = defaultPack,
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
        player.accountBalance -= rentDue;
        state.players[currentTileOwner].accountBalance += rentDue;
        sendToLog(state, 'log.paidRent', { name: playerName, price: rentDue, owner: state.players[currentTileOwner].name });
      });
      break;
    case 'expense':
      player.accountBalance -= rent;
      sendToLog(state, 'log.paidTax', { name: playerName, price: rent });
      nextTurn(state);
      break;
    case 'railroad':
      checkOwned(state, playerId, currentTile, () => {
        const ownerId = state.boardState.ownedProps[currentTile].id;
        if (state.boardState.ownedProps[currentTile].mortgaged) {
          sendToLog(state, 'log.noRent', { name: playerName, tile: currentTile });
          return;
        }
        let ownedRailroads = 0;
        pack.tiles.forEach((candidate, tileNumb) => {
          if (
            candidate.tileType === 'railroad'
            && state.boardState.ownedProps[tileNumb]
            && state.boardState.ownedProps[tileNumb].id === ownerId
            && !state.boardState.ownedProps[tileNumb].mortgaged
          ) {
            ownedRailroads += 1;
          }
        });
        const priceToPay = 25 * 2 ** (ownedRailroads - 1);
        player.accountBalance -= priceToPay;
        state.players[ownerId].accountBalance += priceToPay;
        if (ownedRailroads > 1) {
          sendToLog(state, 'log.paidRailroads', {
            name: playerName, price: priceToPay, railroads: ownedRailroads, owner: state.players[ownerId].name,
          });
        } else {
          sendToLog(state, 'log.paidRent', { name: playerName, price: priceToPay, owner: state.players[ownerId].name });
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
        const companyIndices = pack.tiles.reduce<number[]>((acc, candidate, index) => {
          if (candidate.tileType === 'company') acc.push(index);
          return acc;
        }, []);
        const ownsAllUtilities = companyIndices.length > 1 && companyIndices.every(
          (index) => state.boardState.ownedProps[index]?.id === ownerId,
        );
        const priceToPay = ownsAllUtilities ? diceResult * 10 : diceResult * 4;
        player.accountBalance -= priceToPay;
        state.players[ownerId].accountBalance += priceToPay;
        sendToLog(state, 'log.paidRent', { name: playerName, price: priceToPay, owner: state.players[ownerId].name });
      });
      break;
    case 'chance':
    case 'chest': {
      const deck = tile.tileType === 'chance' ? pack.chanceCards : pack.chestCards;
      const card = deck[Math.floor(Math.random() * deck.length)];
      applyCard(state, playerId, card);
      // A card that moves the player (other than to jail) plays out the tile
      // they land on: rent, an offer to buy, tax or another card.
      if (!card.goToJail && player.currentTile !== currentTile) {
        resolveTile(state, playerId, diceResult, pack);
      } else {
        nextTurn(state);
      }
      break;
    }
    default:
      nextTurn(state);
      break;
  }
};

// Resolve a normal roll: move and resolve the landed tile. A double earns another
// roll (see nextTurn); the third double in a row sends the player to jail instead.
export const handleRoll = (
  state: GameState,
  playerId: string,
  dice: DiceValue,
  pack: LoadedPack = defaultPack,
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
  resolveTile(state, playerId, diceResult, pack);
};

// Resolve a roll made from jail: escape on a double or after waiting two rounds
// and play out the tile reached, otherwise stay put and pass the turn on. A
// double that gets the player out earns no extra roll.
export const handleJailRoll = (
  state: GameState,
  playerId: string,
  dice: DiceValue,
  pack: LoadedPack = defaultPack,
): void => {
  const player = state.players[playerId];
  if (!player) return;
  const { jailRounds, name } = player;
  const diceResult = dice.dice1 + dice.dice2;
  state.boardState.diceValue = dice;
  state.boardState.currentPlayer.hasMoved = true;
  state.turnInfo.doubles = 0;

  if (jailRounds !== 2 && dice.dice1 !== dice.dice2) {
    player.jailRounds += 1;
    sendToLog(state, 'log.staysInJail', { name });
    nextTurn(state);
    return;
  }
  player.isJail = false;
  player.jailRounds = 0;
  sendToLog(state, jailRounds === 2 ? 'log.waitedOutJail' : 'log.escapedJail', { name });
  movePlayer(state, playerId, diceResult);
  resolveTile(state, playerId, diceResult, pack);
};
