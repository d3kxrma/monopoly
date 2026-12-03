import {
  createDecks,
  sendToLog,
  recordTransaction,
  nextTurn,
  rollDice,
  handleRoll,
  handleJailRoll,
  hasPendingBlockers,
  resolveIncomeTax,
  drawPendingCard,
  applyPendingCard,
  payDebt,
  resolveBankruptcy,
  resolveMortgageDecision,
  determineStartingOrder,
  logNewMonopolies,
} from '../game';
import { getRoom, MIN_PLAYERS_TO_START, resetRoomForLobby } from '../rooms';
import { drainAuctionQueue } from './auction';
import { reject, type AppServer, type AppSocket } from './types';

export function registerTurnHandlers(io: AppServer, socket: AppSocket): void {
  // Start the game (host only: the first seated player in the lobby).
  socket.on('start game', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted || !state.players[socket.data.playerId]) return;
    if (state.boardState.players[0] !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (state.boardState.players.length < MIN_PLAYERS_TO_START) {
      reject(socket, 'rejected.needMorePlayers');
      return;
    }
    state.boardState.gameStarted = true;
    state.boardState.gameStartedAt = Date.now();
    state.boardState.gameEndedAt = undefined;
    room.decks = createDecks(room.pack);
    sendToLog(state, 'log.gameStarted');
    determineStartingOrder(state);
    io.to(room.id).emit('update', state);
  });

  // Reset a finished (or active) game back to the Lobby with all players restored (host only).
  socket.on('restart lobby', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { playerId } = socket.data;
    const caller = state.players[playerId] ?? state.boardState.finishedPlayers[playerId];
    if (!caller) return;
    const hostId = state.boardState.players[0];
    if (hostId && hostId !== playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    resetRoomForLobby(room);
    sendToLog(room.state, 'log.lobbyRestarted', { name: caller.name });
    io.to(room.id).emit('update', room.state);
  });

  // Roll the dice (server-authoritative).
  socket.on('roll dice', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const id = socket.data.playerId;
    const player = state.players[id];
    if (!player) return;
    if (!state.boardState.gameStarted) { reject(socket, 'rejected.notStarted'); return; }
    if (state.boardState.winner) { reject(socket, 'rejected.gameOver'); return; }
    if (hasPendingBlockers(state)) { reject(socket, 'rejected.resolvePending'); return; }
    if (state.boardState.currentPlayer.id !== id) { reject(socket, 'rejected.notYourTurn'); return; }
    if (state.boardState.currentPlayer.hasMoved) { reject(socket, 'rejected.alreadyRolled'); return; }

    const dice = rollDice();
    if (player.isJail) handleJailRoll(state, id, dice, room.pack, { decks: room.decks });
    else handleRoll(state, id, dice, room.pack, { decks: room.decks });
    io.to(room.id).emit('update', state);
  });

  // Buy the property the player is standing on.
  socket.on('buy property', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const player = state.players[socket.data.playerId];
    if (!player) return;
    if (state.boardState.currentPlayer.id !== socket.data.playerId) { reject(socket, 'rejected.notYourTurn'); return; }
    if (!state.turnInfo.canBuyProp) { reject(socket, 'rejected.cantBuyHere'); return; }
    const { currentTile, name } = player;
    const price = room.pack.tiles[currentTile].price ?? 0;
    if (player.accountBalance < price) {
      sendToLog(state, 'log.cantAfford', { name, tile: currentTile });
      io.to(room.id).emit('update', state);
      return;
    }
    player.accountBalance -= price;
    recordTransaction(state, socket.data.playerId, -price, 'tx.buyProperty', { tileID: currentTile });
    state.boardState.ownedProps[currentTile] = {
      id: socket.data.playerId,
      color: player.color,
      houses: 0,
      mortgaged: false,
    };
    state.turnInfo.canBuyProp = false;
    sendToLog(state, 'log.bought', { name, tile: currentTile });
    logNewMonopolies(state, socket.data.playerId, [currentTile], room.pack);
    nextTurn(state);
    io.to(room.id).emit('update', state);
  });

  // Step 1: Draw a pending Chance / Community Chest card and reveal its text.
  socket.on('draw card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const err = drawPendingCard(state, socket.data.playerId, room.pack, { decks: room.decks });
    if (err) { reject(socket, err); return; }
    io.to(room.id).emit('update', state);
  });

  // Step 2: Apply the revealed Chance / Community Chest card after the player accepts it.
  socket.on('apply card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const err = applyPendingCard(state, socket.data.playerId, room.pack, { decks: room.decks });
    if (err) { reject(socket, err); return; }
    io.to(room.id).emit('update', state);
  });

  // Income Tax choice: flat $200 vs 10% of total net worth.
  socket.on('choose income tax', (choice) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    if (choice !== 'flat' && choice !== 'percent') {
      reject(socket, 'rejected.badAmount');
      return;
    }
    const err = resolveIncomeTax(room.state, socket.data.playerId, choice, room.pack);
    if (err) { reject(socket, err); return; }
    io.to(room.id).emit('update', room.state);
  });

  // Settle a pending debt once the debtor has raised enough cash.
  socket.on('pay debt', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const err = payDebt(state, socket.data.playerId);
    if (err) { reject(socket, err); return; }
    if (!hasPendingBlockers(state) && state.boardState.currentPlayer.hasMoved) {
      nextTurn(state);
    }
    io.to(room.id).emit('update', state);
  });

  // Declare bankruptcy to settle an unpayable debt (or voluntarily resign).
  socket.on('declare bankruptcy', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const id = socket.data.playerId;
    if (!state.players[id] || state.boardState.winner) return;
    const hasDebt = state.boardState.pendingDebts?.some((d) => d.debtorId === id);
    if (!hasDebt && state.boardState.currentPlayer.id !== id) {
      reject(socket, 'rejected.notYourTurn');
      return;
    }
    resolveBankruptcy(state, id, room.pack, room.decks);
    if (drainAuctionQueue(io, room)) return;
    io.to(room.id).emit('update', state);
  });

  // Resolve a newly acquired mortgaged property (lift now vs pay 10% fee).
  socket.on('resolve mortgaged transfer', (tileID, liftNow) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const err = resolveMortgageDecision(
      room.state,
      socket.data.playerId,
      Number(tileID),
      Boolean(liftNow),
    );
    if (err) { reject(socket, err); return; }
    io.to(room.id).emit('update', room.state);
  });
}
