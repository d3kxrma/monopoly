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
