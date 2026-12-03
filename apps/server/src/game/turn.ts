import type { GameState } from '@monopoly/shared';
import { sendToLog } from './text';

// Remove a player from the active game (bankruptcy or offline disqualification),
// releasing their properties and market listings. When `advanceTurn` is true,
// hand the turn on afterwards.
export const eliminatePlayer = (
  state: GameState,
  id: string,
  logKey: string,
  advanceTurn?: boolean,
): void => {
  const player = state.players[id];
  if (!player) return;
  state.boardState.finishedPlayers[id] = {
    name: player.name,
    color: player.color,
    ...(player.avatar ? { avatar: player.avatar } : {}),
  };
  sendToLog(state, logKey, { name: player.name });
  delete state.players[id];
  if (id === state.boardState.currentPlayer.id) {
    const currentPlayer = state.boardState.currentPlayer.id;
    const indexOfCurrentPlayer = state.boardState.players.indexOf(currentPlayer);
    if (indexOfCurrentPlayer > 0) {
      state.boardState.currentPlayer.id = state.boardState.players[indexOfCurrentPlayer - 1];
    } else {
      const playersLength = state.boardState.players;
      state.boardState.currentPlayer.id = state.boardState.players[playersLength.length - 1];
    }
    const { hasMoved } = state.boardState.currentPlayer;
    if (hasMoved) state.boardState.currentPlayer.hasMoved = false;
    // An eliminated player's extra roll or pending buy prompt must not pass to anyone else.
    state.turnInfo = {};
  }
  state.boardState.players = Object.keys(state.players);
  if (advanceTurn && state.boardState.players.length > 0) nextTurn(state);
  for (let i = 0; i < 40; i++) {
    if (state.boardState.ownedProps[i] && state.boardState.ownedProps[i].id === id) {
      delete state.boardState.ownedProps[i];
    }
    if (state.boardState.openMarket[i] && state.boardState.openMarket[i].seller === id) {
      delete state.boardState.openMarket[i];
    }
  }
  checkWinner(state);
};

// Remove any player whose balance went below zero (0 ₴ is broke but still in the
// game), releasing their properties and market listings. When `advanceTurn` is
// true, hand the turn on afterwards.
export const checkBalance = (state: GameState, advanceTurn?: boolean): void => {
  Object.keys(state.players).forEach((e) => {
    if (state.players[e].accountBalance < 0) {
      eliminatePlayer(state, e, 'log.bankrupt', advanceTurn);
    }
  });
  checkWinner(state);
};

// Declare a winner once only one player is left standing and at least one other
// has already gone bankrupt (so a solo game in progress is never "won").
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
    };
    sendToLog(state, 'log.wins', { name: state.players[id].name });
  }
};

// Advance the turn to the next player (wrapping around), unless the current one
// rolled a double and gets to roll again.
export const nextTurn = (state: GameState): void => {
  // Remove any bankrupt players first.
  checkBalance(state);

  const { currentPlayer } = state.boardState;
  const player = state.players[currentPlayer.id];
  if (state.turnInfo.doubles && player && !player.isJail && !state.boardState.winner) {
    currentPlayer.hasMoved = false;
    state.turnInfo = { doubles: state.turnInfo.doubles };
    sendToLog(state, 'log.rollsAgain', { name: player.name });
    return;
  }

  const numberOfPlayers = state.boardState.players.length;
  const currentPlayerIndex = state.boardState.players.indexOf(state.boardState.currentPlayer.id);
  if (currentPlayerIndex + 1 < numberOfPlayers) {
    state.boardState.currentPlayer.id = state.boardState.players[currentPlayerIndex + 1];
  } else {
    const firstPlayer = state.boardState.players[0];
    state.boardState.currentPlayer.id = firstPlayer;
  }
  // A fresh turn always starts before the player has rolled.
  state.boardState.currentPlayer.hasMoved = false;
  state.turnInfo = {};
};
