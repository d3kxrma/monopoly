import { randomUUID } from 'crypto';
import { toPackData, type BotDifficulty, type GameState } from '@monopoly/shared';
import { eliminatePlayer, sanitizeName, sendToLog } from '../game';
import {
  cancelBotTimer,
  clearBotTimers,
  deleteRoom,
  deleteRoomAvatar,
  generateRoomCode,
  getHostId,
  getOrCreateRoom,
  getRoom,
  MAX_PLAYERS,
  normalizeRoomId,
  parseAvatarDataUrl,
  saveRoomAvatar,
  type Room,
} from '../rooms';
import { broadcastRoomUpdate } from '../actions/broadcast';
import { drainAuctionQueue } from '../actions/auction';
import { deleteFinishedRoomIfEmpty, isRoomEmpty } from './offline';
import { reject, type AppServer, type AppSocket } from './types';

const VALID_BOT_DIFFICULTIES = new Set<BotDifficulty>(['easy', 'medium', 'hard']);

const BOT_NAMES = [
  'Bot Alex',
  'Bot Vika',
  'Bot Max',
  'Bot Sofia',
  'Bot Taras',
  'Bot Olya',
  'Bot Ivan',
  'Bot Nika',
];

const isValidBotDifficulty = (value: unknown): value is BotDifficulty => (
  typeof value === 'string' && VALID_BOT_DIFFICULTIES.has(value as BotDifficulty)
);

const pickBotName = (state: GameState): string => {
  const unused = BOT_NAMES.find((name) => !isNameTaken(state, name));
  if (unused) return unused;
  let n = 1;
  while (isNameTaken(state, `Bot ${n}`)) n += 1;
  return `Bot ${n}`;
};

const hasHumanPlayers = (state: GameState): boolean => (
  Object.values(state.players).some((player) => !player.isBot)
);

// Free a player's lobby seat (before game start): return colour, delete avatar and token.
const removeLobbyPlayer = (room: Room, playerId: string): string | null => {
  const player = room.state.players[playerId];
  if (!player) return null;
  if (player.color && player.color !== 'grey') room.colors.push(player.color);
  deleteRoomAvatar(room, player.avatar);
  room.tokens.forEach((seat, token) => {
    if (seat === playerId) room.tokens.delete(token);
  });
  delete room.state.players[playerId];
  room.state.boardState.players = Object.keys(room.state.players);
  if (room.state.boardState.hostId === playerId) {
    room.state.boardState.hostId = room.state.boardState.players.find(
      (id) => !room.state.players[id]?.isBot,
    );
  }
  return player.name;
};

export const isNameTaken = (state: GameState, name: string): boolean => {
  const lower = name.toLowerCase();
  return (
    Object.values(state.players).some((player) => player.name.toLowerCase() === lower)
    || Object.values(state.boardState.finishedPlayers).some((player) => player.name.toLowerCase() === lower)
  );
};

export function registerPlayerHandlers(io: AppServer, socket: AppSocket): void {
  // A player joins a room. This is the only handler that runs before the socket
  // has a room; every other handler resolves the room from `socket.data.roomId`.
  socket.on('new player', (rawName, rawRoomId, rawToken, rawAvatar, rawPackName, mode) => {
    // Ignore duplicate registrations from the same socket (e.g. a resend).
    if (socket.data.roomId) return;

    const rawTrimmed = typeof rawRoomId === 'string' ? rawRoomId.trim() : '';
    const roomId = mode === 'create' && !rawTrimmed
      ? generateRoomCode()
      : normalizeRoomId(rawRoomId);
    const existingRoom = getRoom(roomId);

    if (mode === 'join' && !existingRoom) {
      socket.emit('join error', 'error.roomNotFound');
      return;
    }
    if (mode === 'create' && existingRoom) {
      socket.emit('join error', 'error.roomExists');
      return;
    }

    const seatId = existingRoom?.tokens.get(rawToken);
    const newName = sanitizeName(rawName) || 'Гравець';

    if (!seatId && existingRoom && isNameTaken(existingRoom.state, newName)) {
      socket.emit('join error', 'error.nameTaken');
      return;
    }

    // `join` may return a promise; we don't need to await it before continuing.
    void socket.join(roomId);
    socket.data.roomId = roomId;
    const requestedPack = typeof rawPackName === 'string' ? rawPackName.trim() : undefined;
    const room = existingRoom ?? getOrCreateRoom(roomId, requestedPack);
    const { state } = room;
    const pack = toPackData(room.pack);
    const uploadedAvatar = parseAvatarDataUrl(rawAvatar);

    // A token issued by this room gives its player their old seat back.
    if (seatId) {
      socket.data.playerId = seatId;
      // Private emits are addressed to the player id, so listen on it too.
      void socket.join(seatId);
      // One seat, one connection: drop any older socket (e.g. another tab).
      socket.to(seatId).disconnectSockets();
      const player = state.players[seatId];
      const finished = state.boardState.finishedPlayers[seatId];
      const seat = player ?? finished;
      socket.data.playerName = seat?.name ?? newName;
      if (seat && uploadedAvatar) {
        deleteRoomAvatar(room, seat.avatar);
        seat.avatar = saveRoomAvatar(room, uploadedAvatar);
      }
      if (player && !player.isBot) {
        delete player.botTakeover;
        delete player.botDifficulty;
        cancelBotTimer(room, seatId);
      }
      if (player?.disconnectedAt !== undefined) {
        delete player.disconnectedAt;
        sendToLog(state, 'log.backOnline', { name: player.name });
      }
      socket.emit('joined', {
        playerId: seatId, playerToken: rawToken, roomId, spectator: false, pack,
      });
      broadcastRoomUpdate(io, room);
      return;
    }

    const { id } = socket;
    socket.data.playerName = newName;
    let playerToken = '';
    const roomFull = Object.keys(state.players).length >= MAX_PLAYERS;
    const spectator = state.boardState.gameStarted || roomFull;
    if (!spectator) {
      const avatar = uploadedAvatar ? saveRoomAvatar(room, uploadedAvatar) : undefined;
      state.players[id] = {
        name: newName,
        currentTile: 0,
        color: room.colors.pop() ?? 'grey',
        accountBalance: 1500,
        isJail: false,
        jailRounds: 0,
        getOutOfJailCards: 0,
        ...(avatar ? { avatar } : {}),
      };
      playerToken = randomUUID();
      room.tokens.set(playerToken, id);
      sendToLog(state, 'log.joined', { name: newName, color: state.players[id].color });
      state.boardState.players = Object.keys(state.players);
      if (!state.boardState.hostId || !state.players[state.boardState.hostId] || state.players[state.boardState.hostId].isBot) {
        state.boardState.hostId = id;
      }
    } else if (state.boardState.gameStarted) {
      sendToLog(state, 'log.alreadyStarted', { name: newName });
    } else {
      sendToLog(state, 'log.roomFullSpectator', { name: newName });
    }
    socket.emit('joined', {
      playerId: id, playerToken, roomId, spectator, pack,
    });
    broadcastRoomUpdate(io, room);
  });

  // Host kicks a player (or bot) from the lobby before the game starts.
  socket.on('kick player', (targetId) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted) return;
    if (getHostId(state) !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (typeof targetId !== 'string' || targetId === socket.data.playerId) return;
    const wasBot = Boolean(state.players[targetId]?.isBot);
    const kickedName = removeLobbyPlayer(room, targetId);
    if (!kickedName) return;
    cancelBotTimer(room, targetId);
    if (!wasBot) {
      io.to(targetId).emit('join error', 'error.kicked');
      io.in(targetId).socketsLeave(room.id);
    }
    sendToLog(state, 'log.kicked', { name: kickedName });
    broadcastRoomUpdate(io, room);
  });

  // Host adds an AI bot in the lobby before the game starts.
  socket.on('add bot', (difficulty) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted) return;
    if (getHostId(state) !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (state.boardState.players.length >= MAX_PLAYERS) return;
    const botDifficulty: BotDifficulty = isValidBotDifficulty(difficulty) ? difficulty : 'medium';
    const botId = `bot-${randomUUID().slice(0, 8)}`;
    const botName = pickBotName(state);
    const color = room.colors.pop() ?? 'grey';
    state.players[botId] = {
      name: botName,
      currentTile: 0,
      color,
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      isBot: true,
      botDifficulty,
    };
    state.boardState.players = Object.keys(state.players);
    sendToLog(state, 'log.joined', { name: botName, color });
    broadcastRoomUpdate(io, room);
  });

  // Host changes an existing bot's difficulty in the lobby before the game starts.
  socket.on('set bot difficulty', (targetId, difficulty) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted) return;
    if (getHostId(state) !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (typeof targetId !== 'string' || !isValidBotDifficulty(difficulty)) return;
    const target = state.players[targetId];
    if (!target || !target.isBot) return;
    target.botDifficulty = difficulty;
    broadcastRoomUpdate(io, room);
  });

  // Host enables or disables temporary bot takeover for an offline human player during a game.
  socket.on('toggle offline bot', (targetId, enabled, difficulty) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (!state.boardState.gameStarted || state.boardState.winner) return;
    if (getHostId(state) !== socket.data.playerId) {
      reject(socket, 'rejected.hostOnly');
      return;
    }
    if (typeof targetId !== 'string' || typeof enabled !== 'boolean') return;
    const target = state.players[targetId];
    if (!target || target.isBot || target.disconnectedAt === undefined) return;
    if (enabled) {
      const resolvedDifficulty: BotDifficulty = isValidBotDifficulty(difficulty)
        ? difficulty
        : (target.botDifficulty ?? 'medium');
      if (target.botTakeover) {
        if (target.botDifficulty === resolvedDifficulty) return;
        target.botDifficulty = resolvedDifficulty;
        broadcastRoomUpdate(io, room);
        return;
      }
      target.botTakeover = true;
      target.botDifficulty = resolvedDifficulty;
      sendToLog(state, 'log.offlineBotEnabled', { name: target.name });
      broadcastRoomUpdate(io, room);
    } else {
      if (!target.botTakeover) return;
      delete target.botTakeover;
      cancelBotTimer(room, targetId);
      sendToLog(state, 'log.offlineBotDisabled', { name: target.name });
      broadcastRoomUpdate(io, room);
    }
  });

  // A seated player switches to spectator mode before the game starts.
  socket.on('become spectator', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    if (state.boardState.gameStarted) return;
    const { playerId } = socket.data;
    const name = removeLobbyPlayer(room, playerId);
    if (!name) return;
    socket.data.playerId = socket.id;
    socket.data.playerName = name;
    sendToLog(state, 'log.becameSpectator', { name });
    socket.emit('joined', {
      playerId: socket.id, playerToken: '', roomId: room.id, spectator: true, pack: toPackData(room.pack),
    });
    io.to(room.id).emit('update', state);
  });

  // Explicitly leave the current room (lobby, spectator, or active game forfeit).
  socket.on('leave room', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { playerId } = socket.data;

    void socket.leave(room.id);
    if (playerId) void socket.leave(playerId);
    socket.data.roomId = undefined;

    if (!state.boardState.gameStarted) {
      const leftName = removeLobbyPlayer(room, playerId);
      if (leftName) {
        sendToLog(state, 'log.leftLobby', { name: leftName });
      }
      const remainingSockets = io.sockets.adapter.rooms.get(room.id)?.size ?? 0;
      if (!hasHumanPlayers(state) && remainingSockets === 0) {
        deleteRoom(room.id);
        return;
      }
      broadcastRoomUpdate(io, room);
      return;
    }

    // Remove reconnect tokens for this player so they don't reclaim the seat.
    room.tokens.forEach((seat, token) => {
      if (seat === playerId) room.tokens.delete(token);
    });

    if (state.players[playerId] && !state.boardState.winner) {
      const wasCurrent = state.boardState.currentPlayer.id === playerId;
      eliminatePlayer(state, playerId, 'log.leftGame', wasCurrent, room.pack, room.decks);
      cancelBotTimer(room, playerId);
      if (deleteFinishedRoomIfEmpty(io, room)) return;
      if (isRoomEmpty(io, room.id)) {
        clearBotTimers(room);
      }
      if (drainAuctionQueue(io, room)) return;
      broadcastRoomUpdate(io, room);
      return;
    }

    if (isRoomEmpty(io, room.id)) {
      clearBotTimers(room);
    }
    deleteFinishedRoomIfEmpty(io, room);
  });

  // A player disconnects: in the lobby free their seat right away so offline
  // tabs don't block the room; once the game has started, keep their seat and
  // mark them offline so they can reconnect.
  socket.on('disconnect', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    // Once the game has ended and the last socket leaves, drop the room immediately.
    if (deleteFinishedRoomIfEmpty(io, room)) return;
    if (!room.state.boardState.gameStarted && !hasHumanPlayers(room.state) && isRoomEmpty(io, room.id)) {
      deleteRoom(room.id);
      return;
    }
    const { playerId } = socket.data;
    const player = room.state.players[playerId];
    // Spectators and bankrupt players have no seat to mark.
    if (!player) {
      if (isRoomEmpty(io, room.id)) clearBotTimers(room);
      return;
    }
    // Another socket has already taken this seat over.
    if (io.sockets.adapter.rooms.has(playerId)) return;

    if (!room.state.boardState.gameStarted) {
      const leftName = removeLobbyPlayer(room, playerId);
      if (!hasHumanPlayers(room.state) && isRoomEmpty(io, room.id)) {
        deleteRoom(room.id);
        return;
      }
      if (leftName) {
        sendToLog(room.state, 'log.leftLobby', { name: leftName });
        broadcastRoomUpdate(io, room);
      }
      return;
    }

    player.disconnectedAt = Date.now();
    if (isRoomEmpty(io, room.id)) {
      clearBotTimers(room);
    }
    sendToLog(room.state, 'log.wentOffline', { name: player.name });
    broadcastRoomUpdate(io, room);
  });
}
