import {
  createDecks,
  sendToLog,
  determineStartingOrder,
} from '../game';
import {
  getHostId,
  getRoom,
  MIN_PLAYERS_TO_START,
  resetRoomForLobby,
} from '../rooms';
import { broadcastRoomUpdate } from '../actions/broadcast';
import {
  executeRollDice,
  executeBuyProperty,
  executeDrawCard,
  executeApplyCard,
  executeChooseIncomeTax,
  executePayDebt,
  executeDeclareBankruptcy,
  executeResolveMortgageDecision,
} from '../actions/turn';
import { reject, type AppServer, type AppSocket } from './types';

export function registerTurnHandlers(io: AppServer, socket: AppSocket): void {
  // Start the game (host only: the first seated non-bot player in the lobby).
  socket.on('start game', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted || !state.players[socket.data.playerId]) return;
    if (getHostId(state) !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (state.boardState.players.length < MIN_PLAYERS_TO_START) {
      reject(socket, 'rejected.needMorePlayers');
      return;
    }
    state.boardState.hostId = getHostId(state);
    state.boardState.gameStarted = true;
    state.boardState.gameStartedAt = Date.now();
    state.boardState.gameEndedAt = undefined;
    room.decks = createDecks(room.pack);
    sendToLog(state, 'log.gameStarted');
    determineStartingOrder(state);
    broadcastRoomUpdate(io, room);
  });

  // Reset a finished (or active) game back to the Lobby with all players restored (host only).
  socket.on('restart lobby', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { playerId } = socket.data;
    const caller = state.players[playerId] ?? state.boardState.finishedPlayers[playerId];
    if (!caller) return;
    const hostId = getHostId(state);
    if (hostId && hostId !== playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    resetRoomForLobby(room);
    sendToLog(room.state, 'log.lobbyRestarted', { name: caller.name });
    broadcastRoomUpdate(io, room);
  });

  // Roll the dice (server-authoritative).
  socket.on('roll dice', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeRollDice(io, room, socket.data.playerId));
  });

  // Buy the property the player is standing on.
  socket.on('buy property', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeBuyProperty(io, room, socket.data.playerId));
  });

  // Step 1: Draw a pending Chance / Community Chest card and reveal its text.
  socket.on('draw card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeDrawCard(io, room, socket.data.playerId));
  });

  // Step 2: Apply the revealed Chance / Community Chest card after the player accepts it.
  socket.on('apply card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeApplyCard(io, room, socket.data.playerId));
  });

  // Income Tax choice: flat $200 vs 10% of total net worth.
  socket.on('choose income tax', (choice) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeChooseIncomeTax(io, room, socket.data.playerId, choice));
  });

  // Settle a pending debt once the debtor has raised enough cash.
  socket.on('pay debt', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executePayDebt(io, room, socket.data.playerId));
  });

  // Declare bankruptcy to settle an unpayable debt (or voluntarily resign).
  socket.on('declare bankruptcy', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeDeclareBankruptcy(io, room, socket.data.playerId));
  });

  // Resolve a newly acquired mortgaged property (lift now vs pay 10% fee).
  socket.on('resolve mortgaged transfer', (tileID, liftNow) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeResolveMortgageDecision(io, room, socket.data.playerId, tileID, liftNow));
  });
}
