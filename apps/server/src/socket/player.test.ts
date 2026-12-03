import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { deleteRoom, getRoom, getRoomAvatar } from '../rooms';
import { registerChatHandlers } from './chat';
import { registerPlayerHandlers } from './player';
import { registerTurnHandlers } from './turn';
import type { AppServer, AppSocket } from './types';

type SocketHandler = (...args: never[]) => void;

// 1x1 transparent PNG
const SAMPLE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const createdRooms: string[] = [];

const makeIo = () => {
  const roomEmit = vi.fn();
  const socketsLeave = vi.fn();
  const io = {
    to: vi.fn(() => ({ emit: roomEmit })),
    in: vi.fn(() => ({ socketsLeave })),
    sockets: { adapter: { rooms: new Map() } },
  } as unknown as AppServer;
  return { io, roomEmit, socketsLeave };
};

const makeSocket = (id: string) => {
  const handlers: Record<string, (...args: unknown[]) => void> = {};
  const emit = vi.fn();
  const join = vi.fn();
  const leave = vi.fn();
  const disconnectSockets = vi.fn();
  const socket = {
    id,
    data: { playerId: id },
    on: vi.fn((event: string, fn: SocketHandler) => {
      handlers[event] = fn as (...args: unknown[]) => void;
    }),
    emit,
    join,
    leave,
    to: vi.fn(() => ({ disconnectSockets })),
  } as unknown as AppSocket;
  return {
    socket, handlers, emit, join, leave, disconnectSockets,
  };
};

afterEach(() => {
  while (createdRooms.length > 0) {
    const id = createdRooms.pop();
    if (id) deleteRoom(id);
  }
});

describe('registerPlayerHandlers duplicate nickname check', () => {
  it('allows unique names and rejects duplicate names in the same room (case-insensitive)', () => {
    const { io } = makeIo();
    const roomId = 'TEST-DUP-1';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Марічка', roomId, '');

    expect(first.emit).toHaveBeenCalledWith('joined', expect.objectContaining({ playerId: 's1', roomId }));

    // Exact match
    const second = makeSocket('s2');
    registerPlayerHandlers(io, second.socket);
    second.handlers['new player']('Марічка', roomId, '');

    expect(second.emit).toHaveBeenCalledWith('join error', 'error.nameTaken');
    expect(second.emit).not.toHaveBeenCalledWith('joined', expect.anything());
    expect(second.join).not.toHaveBeenCalled();
    expect(second.socket.data.roomId).toBeUndefined();

    // Case-insensitive + extra spaces
    const third = makeSocket('s3');
    registerPlayerHandlers(io, third.socket);
    third.handlers['new player']('  марічка  ', roomId, '');

    expect(third.emit).toHaveBeenCalledWith('join error', 'error.nameTaken');
    expect(third.emit).not.toHaveBeenCalledWith('joined', expect.anything());

    // Different name in the same room succeeds
    const fourth = makeSocket('s4');
    registerPlayerHandlers(io, fourth.socket);
    fourth.handlers['new player']('Олег', roomId, '');

    expect(fourth.emit).toHaveBeenCalledWith('joined', expect.objectContaining({ playerId: 's4', roomId }));
    expect(Object.keys(getRoom(roomId)?.state.players ?? {})).toEqual(['s1', 's4']);
  });

  it('allows the same nickname in a different room', () => {
    const { io } = makeIo();
    createdRooms.push('ROOM-A', 'ROOM-B');

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Марічка', 'ROOM-A', '');

    const second = makeSocket('s2');
    registerPlayerHandlers(io, second.socket);
    second.handlers['new player']('Марічка', 'ROOM-B', '');

    expect(second.emit).toHaveBeenCalledWith('joined', expect.objectContaining({ playerId: 's2', roomId: 'ROOM-B' }));
  });

  it('allows a player to reconnect with their own token', () => {
    const { io } = makeIo();
    const roomId = 'TEST-RECONNECT';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Марічка', roomId, '');

    const joinedPayload = first.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { playerToken: string };
    expect(joinedPayload.playerToken).toBeTruthy();

    const reconnect = makeSocket('s2');
    registerPlayerHandlers(io, reconnect.socket);
    reconnect.handlers['new player']('Марічка', roomId, joinedPayload.playerToken);

    expect(reconnect.emit).toHaveBeenCalledWith('joined', expect.objectContaining({
      playerId: 's1',
      playerToken: joinedPayload.playerToken,
      roomId,
    }));
    expect(reconnect.emit).not.toHaveBeenCalledWith('join error', expect.anything());
  });
});

describe('registerPlayerHandlers avatars', () => {
  it('stores uploaded avatar, keeps it on reconnect when no new one is chosen, and replaces it when a new one is chosen', () => {
    const { io } = makeIo();
    const roomId = 'TEST-AVATAR-1';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Марічка', roomId, '', SAMPLE_PNG);

    const room = getRoom(roomId);
    const firstAvatarUrl = room?.state.players.s1.avatar;
    expect(firstAvatarUrl).toMatch(new RegExp(`^/avatars/${roomId}/`));
    const firstAvatarId = firstAvatarUrl!.split('/').pop()!;
    expect(getRoomAvatar(roomId, firstAvatarId)?.mime).toBe('image/png');

    const joinedPayload = first.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { playerToken: string };

    // Reconnect without selecting a new avatar -> keeps old avatar
    const reconnectSame = makeSocket('s2');
    registerPlayerHandlers(io, reconnectSame.socket);
    reconnectSame.handlers['new player']('Марічка', roomId, joinedPayload.playerToken);

    expect(room?.state.players.s1.avatar).toBe(firstAvatarUrl);
    expect(getRoomAvatar(roomId, firstAvatarId)?.mime).toBe('image/png');

    // Reconnect with a new avatar -> replaces old avatar and removes old bytes
    const reconnectNew = makeSocket('s3');
    registerPlayerHandlers(io, reconnectNew.socket);
    reconnectNew.handlers['new player']('Марічка', roomId, joinedPayload.playerToken, SAMPLE_JPEG);

    const newAvatarUrl = room?.state.players.s1.avatar;
    expect(newAvatarUrl).toBeTruthy();
    expect(newAvatarUrl).not.toBe(firstAvatarUrl);
    expect(getRoomAvatar(roomId, firstAvatarId)).toBeUndefined();
    const newAvatarId = newAvatarUrl!.split('/').pop()!;
    expect(getRoomAvatar(roomId, newAvatarId)?.mime).toBe('image/jpeg');
  });

  it('auto-deletes room avatars when the room is deleted', () => {
    const { io } = makeIo();
    const roomId = 'TEST-AVATAR-DEL';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Олег', roomId, '', SAMPLE_PNG);

    const avatarUrl = getRoom(roomId)?.state.players.s1.avatar;
    expect(avatarUrl).toBeTruthy();
    const avatarId = avatarUrl!.split('/').pop()!;
    expect(getRoomAvatar(roomId, avatarId)).toBeDefined();

    deleteRoom(roomId);
    expect(getRoom(roomId)).toBeUndefined();
    expect(getRoomAvatar(roomId, avatarId)).toBeUndefined();
  });

  it('ignores invalid avatar payloads without rejecting join', () => {
    const { io } = makeIo();
    const roomId = 'TEST-AVATAR-BAD';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Іван', roomId, '', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');

    expect(first.emit).toHaveBeenCalledWith('joined', expect.objectContaining({ playerId: 's1', roomId }));
    expect(getRoom(roomId)?.state.players.s1.avatar).toBeUndefined();
    expect(getRoom(roomId)?.avatars.size).toBe(0);
  });
});

describe('lobby disconnect and spectator mode', () => {
  it('frees the seat, color, token, and avatar when a player disconnects in the lobby before start', () => {
    const { io } = makeIo();
    const roomId = 'TEST-LOBBY-LEAVE';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Марічка', roomId, '', SAMPLE_PNG);

    const room = getRoom(roomId)!;
    const avatarId = room.state.players.s1.avatar!.split('/').pop()!;
    const colorsCountBefore = room.colors.length;
    expect(room.state.boardState.players).toEqual(['s1']);

    first.handlers.disconnect();

    expect(room.state.players.s1).toBeUndefined();
    expect(room.state.boardState.players).toEqual([]);
    expect(room.tokens.size).toBe(0);
    expect(room.colors.length).toBe(colorsCountBefore + 1);
    expect(getRoomAvatar(roomId, avatarId)).toBeUndefined();

    // Another player can now join with the same name
    const second = makeSocket('s2');
    registerPlayerHandlers(io, second.socket);
    second.handlers['new player']('Марічка', roomId, '');
    expect(second.emit).toHaveBeenCalledWith('joined', expect.objectContaining({
      playerId: 's2', roomId, spectator: false,
    }));
  });

  it('marks late joiners as explicit spectators and preserves their name in chat', () => {
    const { io } = makeIo();
    const roomId = 'TEST-SPECTATOR';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    host.handlers['new player']('Олена', roomId, '');

    const room = getRoom(roomId)!;
    room.state.boardState.gameStarted = true;

    const viewer = makeSocket('s2');
    registerPlayerHandlers(io, viewer.socket);
    registerChatHandlers(io, viewer.socket);
    viewer.handlers['new player']('Богдан', roomId, '');

    expect(viewer.emit).toHaveBeenCalledWith('joined', expect.objectContaining({
      playerId: 's2', playerToken: '', roomId, spectator: true,
    }));

    viewer.handlers['send chat']('Привіт з трибун!');
    const lastLog = room.state.boardState.logs[room.state.boardState.logs.length - 1];
    expect(lastLog.key).toBe('log.chat');
    expect(lastLog.params).toMatchObject({
      name: 'Богдан',
      spectator: 1,
      message: 'Привіт з трибун!',
    });
  });

  it('allows only the lobby host (first player) to start the game and kick players', () => {
    const { io, roomEmit, socketsLeave } = makeIo();
    const roomId = 'TEST-HOST';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    registerTurnHandlers(io, host.socket);
    host.handlers['new player']('Олена', roomId, '');

    const guest = makeSocket('s2');
    registerPlayerHandlers(io, guest.socket);
    registerTurnHandlers(io, guest.socket);
    guest.handlers['new player']('Богдан', roomId, '');

    const room = getRoom(roomId)!;

    // Guest cannot start or kick
    guest.handlers['start game']('');
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.boardState.gameStarted).toBe(false);

    guest.handlers['kick player']('s1');
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.players.s1).toBeDefined();

    // Host kicks guest
    host.handlers['kick player']('s2');
    expect(room.state.players.s2).toBeUndefined();
    expect(roomEmit).toHaveBeenCalledWith('join error', 'error.kicked');
    expect(socketsLeave).toHaveBeenCalledWith(roomId);

    // Host cannot start with only 1 player seated (classic rule: 2-8 players)
    host.handlers['start game']('');
    expect(host.emit).toHaveBeenCalledWith('rejected', 'rejected.needMorePlayers');
    expect(room.state.boardState.gameStarted).toBe(false);

    // Second player joins, now host can start game
    const guest2 = makeSocket('s3');
    registerPlayerHandlers(io, guest2.socket);
    guest2.handlers['new player']('Тарас', roomId, '');
    host.handlers['start game']('');
    expect(room.state.boardState.gameStarted).toBe(true);
  });

  it('caps seated players at 8 and admits the 9th joiner as a spectator', () => {
    const { io } = makeIo();
    const roomId = 'TEST-MAX-PLAYERS';
    createdRooms.push(roomId);

    for (let i = 1; i <= 8; i += 1) {
      const s = makeSocket(`p${i}`);
      registerPlayerHandlers(io, s.socket);
      s.handlers['new player'](`Гравець ${i}`, roomId, '');
    }

    const room = getRoom(roomId)!;
    expect(Object.keys(room.state.players)).toHaveLength(8);
    // All 8 players got unique non-grey colors
    const colors = new Set(Object.values(room.state.players).map((p) => p.color));
    expect(colors.size).toBe(8);
    expect(colors.has('grey')).toBe(false);

    // 9th user joins as spectator automatically
    const ninth = makeSocket('p9');
    registerPlayerHandlers(io, ninth.socket);
    ninth.handlers['new player']('Глядач', roomId, '');

    expect(Object.keys(room.state.players)).toHaveLength(8);
    expect(room.state.players.p9).toBeUndefined();
    const joinedCall = ninth.emit.mock.calls.find(([event]) => event === 'joined');
    expect(joinedCall?.[1]).toMatchObject({ spectator: true, playerToken: '' });
  });

  it('lets a seated player become a spectator in the lobby and hands host to the next player', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BECOME-SPEC';
    createdRooms.push(roomId);

    const first = makeSocket('s1');
    registerPlayerHandlers(io, first.socket);
    first.handlers['new player']('Олена', roomId, '', SAMPLE_PNG);

    const second = makeSocket('s2');
    registerPlayerHandlers(io, second.socket);
    second.handlers['new player']('Богдан', roomId, '');

    const room = getRoom(roomId)!;
    expect(room.state.boardState.players).toEqual(['s1', 's2']);

    // Host switches to spectator -> seat freed, s2 becomes host
    first.handlers['become spectator']();
    expect(room.state.players.s1).toBeUndefined();
    expect(room.state.boardState.players).toEqual(['s2']);
    expect(first.emit).toHaveBeenCalledWith('joined', expect.objectContaining({
      playerId: 's1', playerToken: '', roomId, spectator: true,
    }));
  });
});

describe('finished room automatic cleanup on disconnect', () => {
  it('deletes a finished room immediately when the last player disconnects', () => {
    const { io } = makeIo();
    const roomId = 'TEST-FIN-LAST';
    createdRooms.push(roomId);

    const p1 = makeSocket('s1');
    registerPlayerHandlers(io, p1.socket);
    p1.handlers['new player']('Олена', roomId, '');

    const room = getRoom(roomId)!;
    room.state.boardState.gameStarted = true;
    room.state.boardState.winner = { name: 'Олена', color: 'red' };
    room.auctionTimer = setInterval(() => {}, 10_000);

    // Adapter has no remaining sockets in roomId after s1 disconnects.
    p1.handlers.disconnect();

    expect(getRoom(roomId)).toBeUndefined();
    expect(room.auctionTimer).toBeUndefined();
  });

  it('keeps a finished room alive while a spectator is still connected, then deletes it when the spectator leaves', () => {
    const { io } = makeIo();
    const roomId = 'TEST-FIN-SPEC';
    createdRooms.push(roomId);

    const p1 = makeSocket('s1');
    registerPlayerHandlers(io, p1.socket);
    p1.handlers['new player']('Олена', roomId, '');

    const room = getRoom(roomId)!;
    room.state.boardState.gameStarted = true;

    const spec = makeSocket('spec1');
    registerPlayerHandlers(io, spec.socket);
    spec.handlers['new player']('Глядач', roomId, '');

    room.state.boardState.winner = { name: 'Олена', color: 'red' };

    // Player disconnects while spectator is still in the room -> room stays alive.
    io.sockets.adapter.rooms.set(roomId, new Set(['spec1']));
    p1.handlers.disconnect();
    expect(getRoom(roomId)).toBeDefined();

    // Last spectator disconnects -> room is now empty and deleted immediately.
    io.sockets.adapter.rooms.delete(roomId);
    spec.handlers.disconnect();
    expect(getRoom(roomId)).toBeUndefined();
  });

  it('does not delete an unfinished game immediately when all players disconnect', () => {
    const { io } = makeIo();
    const roomId = 'TEST-UNFIN-DISC';
    createdRooms.push(roomId);

    const p1 = makeSocket('s1');
    registerPlayerHandlers(io, p1.socket);
    p1.handlers['new player']('Олена', roomId, '');

    const room = getRoom(roomId)!;
    room.state.boardState.gameStarted = true;

    p1.handlers.disconnect();

    expect(getRoom(roomId)).toBeDefined();
    expect(room.state.players.s1.disconnectedAt).toBeTypeOf('number');
  });
});

describe('join and create room modes', () => {
  it('emits error.roomNotFound when joining a non-existent room in join mode', () => {
    const { io } = makeIo();
    const s1 = makeSocket('s1');
    registerPlayerHandlers(io, s1.socket);

    s1.handlers['new player']('Олена', 'NO-SUCH-ROOM', '', undefined, undefined, 'join');

    expect(s1.emit).toHaveBeenCalledWith('join error', 'error.roomNotFound');
    expect(getRoom('NO-SUCH-ROOM')).toBeUndefined();
  });

  it('creates a room in create mode (with pack and auto-generated code) and rejects duplicate room codes', () => {
    const { io } = makeIo();

    // Auto-generated room code when blank
    const autoSock = makeSocket('s-auto');
    registerPlayerHandlers(io, autoSock.socket);
    autoSock.handlers['new player']('Олена', '', '', undefined, 'work', 'create');

    const autoJoined = autoSock.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { roomId: string; pack?: { name: string } } | undefined;
    expect(autoJoined).toBeDefined();
    expect(autoJoined!.roomId).toMatch(/^[A-Z0-9]{6}$/);
    expect(autoJoined!.pack?.name).toBe('work');
    createdRooms.push(autoJoined!.roomId);

    // Explicit room code
    const s1 = makeSocket('s1');
    registerPlayerHandlers(io, s1.socket);
    s1.handlers['new player']('Богдан', 'MY-ROOM', '', undefined, 'work', 'create');
    createdRooms.push('MY-ROOM');
    expect(getRoom('MY-ROOM')?.pack.name).toBe('work');

    // Duplicate room code rejected in create mode
    const dup = makeSocket('s2');
    registerPlayerHandlers(io, dup.socket);
    dup.handlers['new player']('Іван', 'MY-ROOM', '', undefined, 'default', 'create');
    expect(dup.emit).toHaveBeenCalledWith('join error', 'error.roomExists');
  });

  it('allows joining an existing room in join mode and preserves its existing pack', () => {
    const { io } = makeIo();
    const roomId = 'EXISTING-JOIN';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    host.handlers['new player']('Олена', roomId, '', undefined, 'work', 'create');

    const guest = makeSocket('s2');
    registerPlayerHandlers(io, guest.socket);
    guest.handlers['new player']('Богдан', roomId, '', undefined, 'default', 'join');

    const guestJoined = guest.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { roomId: string; pack?: { name: string } } | undefined;
    expect(guestJoined?.roomId).toBe(roomId);
    expect(guestJoined?.pack?.name).toBe('work');
  });
});

describe('leave room', () => {
  it('removes a lobby player, promotes next host, and deletes room when last player leaves', () => {
    const { io } = makeIo();
    const roomId = 'LEAVE-LOBBY';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');

    const room = getRoom(roomId)!;
    expect(room.state.boardState.players).toEqual(['s1', 's2']);

    host.handlers['leave room']();
    expect(host.leave).toHaveBeenCalledWith(roomId);
    expect(host.socket.data.roomId).toBeUndefined();
    expect(room.state.players.s1).toBeUndefined();
    expect(room.state.boardState.players).toEqual(['s2']);
    expect(room.state.boardState.logs.some((l) => l.key === 'log.leftLobby')).toBe(true);

    // Last player leaves -> room is deleted.
    guest.handlers['leave room']();
    expect(getRoom(roomId)).toBeUndefined();
  });

  it('allows a spectator to leave without affecting seated players', () => {
    const { io } = makeIo();
    const roomId = 'LEAVE-SPEC';
    createdRooms.push(roomId);

    const p1 = makeSocket('s1');
    const p2 = makeSocket('s2');
    registerPlayerHandlers(io, p1.socket);
    registerPlayerHandlers(io, p2.socket);
    p1.handlers['new player']('Alice', roomId, '');
    p2.handlers['new player']('Bob', roomId, '');

    const room = getRoom(roomId)!;
    room.state.boardState.gameStarted = true;
    io.sockets.adapter.rooms.set(roomId, new Set(['s1', 's2', 'spec1']));

    const spec = makeSocket('spec1');
    registerPlayerHandlers(io, spec.socket);
    spec.handlers['new player']('Watcher', roomId, '');

    spec.handlers['leave room']();
    expect(spec.leave).toHaveBeenCalledWith(roomId);
    expect(spec.socket.data.roomId).toBeUndefined();
    expect(room.state.boardState.players).toEqual(['s1', 's2']);
    expect(room.state.boardState.winner).toBeNull();
  });

  it('eliminates a seated player who leaves mid-game, advances turn, and crowns the last remaining player', () => {
    const { io } = makeIo();
    const roomId = 'LEAVE-MIDGAME';
    createdRooms.push(roomId);

    const p1 = makeSocket('s1');
    const p2 = makeSocket('s2');
    registerPlayerHandlers(io, p1.socket);
    registerPlayerHandlers(io, p2.socket);
    registerTurnHandlers(io, p1.socket);

    p1.handlers['new player']('Alice', roomId, '');
    p2.handlers['new player']('Bob', roomId, '');
    p1.handlers['start game']();

    const room = getRoom(roomId)!;
    io.sockets.adapter.rooms.set(roomId, new Set(['s2']));
    room.state.boardState.currentPlayer = { id: 's1', hasMoved: false };

    p1.handlers['leave room']();

    expect(p1.leave).toHaveBeenCalledWith(roomId);
    expect(room.state.players.s1).toBeUndefined();
    expect(room.state.boardState.finishedPlayers.s1?.name).toBe('Alice');
    expect(room.state.boardState.winner?.name).toBe('Bob');
    expect(room.state.boardState.logs.some((l) => l.key === 'log.leftGame')).toBe(true);
    expect([...room.tokens.values()]).not.toContain('s1');
  });
});

describe('bot management, host resolution, and offline takeover', () => {
  it('allows host to add bots with easy/medium/hard difficulty, rejects non-host, and enforces lobby & MAX_PLAYERS limits', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BOT-ADD';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);
    registerTurnHandlers(io, host.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');

    const room = getRoom(roomId)!;

    // Non-host rejected
    guest.handlers['add bot']('easy');
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.boardState.players).toHaveLength(2);

    // Host adds easy, medium (default), and hard bots
    host.handlers['add bot']('easy');
    host.handlers['add bot']();
    host.handlers['add bot']('hard');

    const botIds = room.state.boardState.players.filter((id) => room.state.players[id]?.isBot);
    expect(botIds).toHaveLength(3);
    expect(room.state.players[botIds[0]].botDifficulty).toBe('easy');
    expect(room.state.players[botIds[1]].botDifficulty).toBe('medium');
    expect(room.state.players[botIds[2]].botDifficulty).toBe('hard');

    // Fill to MAX_PLAYERS (8)
    for (let i = 0; i < 5; i += 1) {
      host.handlers['add bot']('medium');
    }
    expect(room.state.boardState.players).toHaveLength(8);

    // Kick one bot to test blocking after gameStarted
    const kickedBotId = botIds[0];
    host.handlers['kick player'](kickedBotId);
    expect(room.state.boardState.players).toHaveLength(7);

    host.handlers['start game']();
    expect(room.state.boardState.gameStarted).toBe(true);
    host.handlers['add bot']('hard');
    expect(room.state.boardState.players).toHaveLength(7);
  });

  it('allows host to change bot difficulty in lobby and ignores non-host or non-bot targets', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BOT-DIFF';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');
    host.handlers['add bot']('easy');

    const room = getRoom(roomId)!;
    const botId = room.state.boardState.players.find((id) => room.state.players[id]?.isBot)!;

    // Non-host rejected
    guest.handlers['set bot difficulty'](botId, 'hard');
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.players[botId].botDifficulty).toBe('easy');

    // Non-bot target ignored
    host.handlers['set bot difficulty']('s2', 'hard');
    expect(room.state.players.s2.botDifficulty).toBeUndefined();

    // Host updates bot difficulty
    host.handlers['set bot difficulty'](botId, 'hard');
    expect(room.state.players[botId].botDifficulty).toBe('hard');
  });

  it('returns bot color to room.colors when kicked from the lobby', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BOT-KICK';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    host.handlers['new player']('Alice', roomId, '');

    const room = getRoom(roomId)!;
    const colorsBeforeBot = room.colors.length;

    host.handlers['add bot']('medium');
    expect(room.colors.length).toBe(colorsBeforeBot - 1);

    const botId = room.state.boardState.players.find((id) => room.state.players[id]?.isBot)!;
    const botColor = room.state.players[botId].color;

    host.handlers['kick player'](botId);
    expect(room.state.players[botId]).toBeUndefined();
    expect(room.colors).toContain(botColor);
    expect(room.colors.length).toBe(colorsBeforeBot);
  });

  it('promotes the next human (never a bot) to host when the first human leaves', () => {
    const { io } = makeIo();
    const roomId = 'TEST-HOST-HUMAN';
    createdRooms.push(roomId);

    const h1 = makeSocket('s1');
    const h2 = makeSocket('s2');
    registerPlayerHandlers(io, h1.socket);
    registerPlayerHandlers(io, h2.socket);
    registerTurnHandlers(io, h2.socket);

    h1.handlers['new player']('Alice', roomId, '');
    h1.handlers['add bot']('medium');
    h2.handlers['new player']('Bob', roomId, '');

    const room = getRoom(roomId)!;
    io.sockets.adapter.rooms.set(roomId, new Set(['s2']));

    // First human leaves -> boardState.players now starts with a bot, followed by s2
    h1.handlers['leave room']();
    expect(room.state.players[room.state.boardState.players[0]].isBot).toBe(true);

    // s2 is now the host and can add another bot and start the game
    h2.handlers['add bot']('hard');
    expect(h2.emit).not.toHaveBeenCalledWith('rejected', 'rejected.hostOnly');
    expect(room.state.boardState.players).toHaveLength(3);

    h2.handlers['start game']();
    expect(room.state.boardState.gameStarted).toBe(true);
  });

  it('toggles offline bot takeover (enable/disable) and cancels pending bot timer on disable or reconnect', () => {
    const { io } = makeIo();
    const roomId = 'TEST-OFFLINE-BOT';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);
    registerTurnHandlers(io, host.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');
    const guestJoined = guest.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { playerToken: string };

    host.handlers['start game']();
    const room = getRoom(roomId)!;
    io.sockets.adapter.rooms.set(roomId, new Set(['s1', 's2']));

    // Rejected on online player
    host.handlers['toggle offline bot']('s2', true, 'hard');
    expect(room.state.players.s2.botTakeover).toBeUndefined();

    // Non-host rejected
    guest.handlers['toggle offline bot']('s1', true);
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');

    // Guest goes offline
    io.sockets.adapter.rooms.set(roomId, new Set(['s1']));
    guest.handlers.disconnect();
    expect(room.state.players.s2.disconnectedAt).toBeTypeOf('number');

    // Host enables takeover
    host.handlers['toggle offline bot']('s2', true, 'hard');
    expect(room.state.players.s2.botTakeover).toBe(true);
    expect(room.state.players.s2.botDifficulty).toBe('hard');
    expect(room.state.boardState.logs.some((l) => l.key === 'log.offlineBotEnabled')).toBe(true);

    // Simulate a pending bot timer and disable takeover -> timer cancelled & botTakeover cleared
    const timerFn = vi.fn();
    room.botTimers.set('s2', setTimeout(timerFn, 60_000));
    host.handlers['toggle offline bot']('s2', false);
    expect(room.state.players.s2.botTakeover).toBeUndefined();
    expect(room.botTimers.has('s2')).toBe(false);
    expect(room.state.boardState.logs.some((l) => l.key === 'log.offlineBotDisabled')).toBe(true);

    // Re-enable takeover, set timer, then reconnect with token -> clears takeover & timer
    host.handlers['toggle offline bot']('s2', true, 'easy');
    room.botTimers.set('s2', setTimeout(timerFn, 60_000));
    expect(room.state.players.s2.botTakeover).toBe(true);

    const reconnected = makeSocket('s2-new');
    registerPlayerHandlers(io, reconnected.socket);
    reconnected.handlers['new player']('Bob', roomId, guestJoined.playerToken);

    expect(room.state.players.s2.disconnectedAt).toBeUndefined();
    expect(room.state.players.s2.botTakeover).toBeUndefined();
    expect(room.state.players.s2.botDifficulty).toBeUndefined();
    expect(room.botTimers.has('s2')).toBe(false);
    expect(room.state.boardState.logs.some((l) => l.key === 'log.backOnline')).toBe(true);
  });

  it('deletes a lobby room containing only bots when the last human leaves', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BOT-ONLY-LOBBY';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    host.handlers['new player']('Alice', roomId, '');
    host.handlers['add bot']('medium');

    host.handlers['leave room']();
    expect(getRoom(roomId)).toBeUndefined();
  });

  it('preserves host across turn-order rotation and falls back to an online human if host goes offline', () => {
    const { io } = makeIo();
    const roomId = 'TEST-HOST-STABILITY';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);
    registerTurnHandlers(io, host.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');
    host.handlers['start game']();

    const room = getRoom(roomId)!;
    // Force turn order so s2 is at index 0 — s1 must still remain host!
    room.state.boardState.players = ['s2', 's1'];
    io.sockets.adapter.rooms.set(roomId, new Set(['s1', 's2']));

    guest.handlers['toggle offline bot']('s1', true);
    expect(guest.emit).toHaveBeenCalledWith('rejected', 'rejected.hostOnly');

    // If host s1 goes offline, online human s2 can enable bot takeover for s1
    io.sockets.adapter.rooms.set(roomId, new Set(['s2']));
    host.handlers.disconnect();
    guest.handlers['toggle offline bot']('s1', true, 'hard');
    expect(room.state.players.s1.botTakeover).toBe(true);
    expect(room.state.players.s1.botDifficulty).toBe('hard');
  });

  it('keeps toggle offline bot idempotent, validates boolean enabled, and clears botDifficulty on disable -> reconnect', () => {
    const { io } = makeIo();
    const roomId = 'TEST-BOT-EDGE';
    createdRooms.push(roomId);

    const host = makeSocket('s1');
    const guest = makeSocket('s2');
    registerPlayerHandlers(io, host.socket);
    registerPlayerHandlers(io, guest.socket);
    registerTurnHandlers(io, host.socket);

    host.handlers['new player']('Alice', roomId, '');
    guest.handlers['new player']('Bob', roomId, '');
    const guestJoined = guest.emit.mock.calls.find(([event]) => event === 'joined')?.[1] as { playerToken: string };

    host.handlers['start game']();
    const room = getRoom(roomId)!;
    io.sockets.adapter.rooms.set(roomId, new Set(['s1']));
    guest.handlers.disconnect();

    // Invalid non-boolean enabled payload is ignored
    host.handlers['toggle offline bot']('s2', 'false');
    expect(room.state.players.s2.botTakeover).toBeUndefined();

    // Disabling when already disabled is a no-op (no log)
    host.handlers['toggle offline bot']('s2', false);
    expect(room.state.boardState.logs.filter((l) => l.key === 'log.offlineBotDisabled')).toHaveLength(0);

    // Enabling twice with same difficulty logs only once
    host.handlers['toggle offline bot']('s2', true, 'hard');
    host.handlers['toggle offline bot']('s2', true, 'hard');
    expect(room.state.boardState.logs.filter((l) => l.key === 'log.offlineBotEnabled')).toHaveLength(1);

    // Disable takeover, then reconnect -> stale botDifficulty must be cleared
    host.handlers['toggle offline bot']('s2', false);
    expect(room.state.players.s2.botTakeover).toBeUndefined();

    const reconnected = makeSocket('s2-back');
    registerPlayerHandlers(io, reconnected.socket);
    reconnected.handlers['new player']('Bob', roomId, guestJoined.playerToken);
    expect(room.state.players.s2.botTakeover).toBeUndefined();
    expect(room.state.players.s2.botDifficulty).toBeUndefined();
  });

  it('deletes a bot-only lobby immediately when a spectator disconnects, and clears botTimers when last human disconnects mid-game', () => {
    const { io } = makeIo();
    const lobbyRoomId = 'TEST-SPEC-BOT-LOBBY';
    createdRooms.push(lobbyRoomId);

    const host = makeSocket('s1');
    registerPlayerHandlers(io, host.socket);
    host.handlers['new player']('Alice', lobbyRoomId, '');
    host.handlers['add bot']('medium');
    host.handlers['become spectator']();
    // No sockets left in adapter -> disconnecting spectator drops bot-only lobby
    host.handlers.disconnect();
    expect(getRoom(lobbyRoomId)).toBeUndefined();

    const activeRoomId = 'TEST-HUMAN-TIMERS';
    createdRooms.push(activeRoomId);
    const p1 = makeSocket('p1');
    registerPlayerHandlers(io, p1.socket);
    registerTurnHandlers(io, p1.socket);
    p1.handlers['new player']('Alice', activeRoomId, '');
    p1.handlers['add bot']('medium');
    p1.handlers['start game']();

    const activeRoom = getRoom(activeRoomId)!;
    activeRoom.botTimers.set('bot-1', setTimeout(() => {}, 60_000));
    p1.handlers.disconnect();
    expect(activeRoom.botTimers.size).toBe(0);
  });
});
