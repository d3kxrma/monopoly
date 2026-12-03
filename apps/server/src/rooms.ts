import { randomUUID } from 'crypto';
import type { GameState, LoadedPack } from '@monopoly/shared';
import { createDecks, type GameDecks } from './game';
import { resolvePack } from './packs';

export const MAX_PLAYERS = 8;
export const MIN_PLAYERS_TO_START = 2;

export interface AvatarData {
  buffer: Buffer;
  mime: string;
}

const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_AVATAR_BYTES = 256 * 1024;
const DATA_URL_RE = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/;

// One independent game per room. `state` is mutated in place by the game logic
// and socket handlers; `colors` is that room's pool of player colours (taken
// with pop() on join). `tokens` maps each secret player token to its player id;
// `avatars` holds uploaded player photos for this room and is cleared when the
// room is deleted. Both live outside `state` so raw bytes and secrets are never
// broadcast, as do the pending `offers`.
export interface Room {
  id: string;
  state: GameState;
  pack: LoadedPack;
  decks: GameDecks;
  colors: string[];
  tokens: Map<string, string>;
  avatars: Map<string, AvatarData>;
  // Interval handle for a running property auction's countdown, if any.
  auctionTimer?: ReturnType<typeof setInterval>;
}

const rooms = new Map<string, Room>();

const freshColors = (): string[] => [
  'purple',
  'black',
  'white',
  'orange',
  'red',
  'blue',
  'green',
  'yellow',
];

const freshState = (): GameState => ({
  boardState: {
    gameStarted: false,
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
    transactions: [],
  },
  players: {},
  turnInfo: {},
  loaded: true,
});

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Generate a unique 6-character uppercase room code for auto-created lobbies.
export const generateRoomCode = (): string => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
};

// Normalise a raw room code to a safe, shareable id; blank falls back to LOBBY.
export const normalizeRoomId = (raw: unknown): string => {
  const value = (typeof raw === 'string' ? raw : '')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .trim()
    .slice(0, 20)
    .toUpperCase();
  return value || 'LOBBY';
};

export const getOrCreateRoom = (id: string, packName?: string): Room => {
  let room = rooms.get(id);
  if (!room) {
    const pack = resolvePack(packName);
    room = {
      id,
      state: freshState(),
      pack,
      decks: createDecks(pack),
      colors: freshColors(),
      tokens: new Map(),
      avatars: new Map(),
    };
    rooms.set(id, room);
  }
  return room;
};

export const getRoom = (id: string | undefined): Room | undefined => (
  id ? rooms.get(id) : undefined
);

export const getRooms = (): Room[] => [...rooms.values()];

export const deleteRoom = (id: string): void => {
  const room = rooms.get(id);
  if (!room) return;
  room.avatars.clear();
  rooms.delete(id);
};

// Reset a room back to the Lobby for a new match while preserving players,
// their names, colours, avatars, and reconnect tokens.
export const resetRoomForLobby = (room: Room): void => {
  if (room.auctionTimer) {
    clearInterval(room.auctionTimer);
    room.auctionTimer = undefined;
  }

  const prevPlayers = room.state.players;
  const prevFinished = room.state.boardState.finishedPlayers;
  const orderedIds = [
    ...room.state.boardState.players,
    ...Object.keys(prevPlayers).filter((id) => !room.state.boardState.players.includes(id)),
    ...Object.keys(prevFinished).filter((id) => !prevPlayers[id]),
  ];

  const nextState = freshState();
  const usedColors = new Set<string>();

  orderedIds.forEach((id) => {
    const active = prevPlayers[id];
    const finished = prevFinished[id];
    const source = active ?? finished;
    if (!source) return;
    usedColors.add(source.color);
    nextState.players[id] = {
      name: source.name,
      currentTile: 0,
      color: source.color,
      accountBalance: 1500,
      isJail: false,
      jailRounds: 0,
      getOutOfJailCards: 0,
      ...(source.avatar ? { avatar: source.avatar } : {}),
      ...(active?.disconnectedAt !== undefined ? { disconnectedAt: active.disconnectedAt } : {}),
    };
  });

  nextState.boardState.players = Object.keys(nextState.players);
  room.state = nextState;
  room.decks = createDecks(room.pack);
  room.colors = freshColors().filter((c) => !usedColors.has(c));
};

export const parseAvatarDataUrl = (raw: unknown): AvatarData | null => {
  if (typeof raw !== 'string') return null;
  const match = DATA_URL_RE.exec(raw);
  if (!match) return null;
  const [, mime, base64] = match;
  if (!ALLOWED_AVATAR_MIMES.has(mime)) return null;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) return null;
  return { buffer, mime };
};

export const saveRoomAvatar = (room: Room, avatar: AvatarData): string => {
  const avatarId = randomUUID();
  room.avatars.set(avatarId, avatar);
  return `/avatars/${room.id}/${avatarId}`;
};

export const deleteRoomAvatar = (room: Room, avatarUrl: string | undefined): void => {
  if (!avatarUrl) return;
  const prefix = `/avatars/${room.id}/`;
  if (!avatarUrl.startsWith(prefix)) return;
  room.avatars.delete(avatarUrl.slice(prefix.length));
};

export const getRoomAvatar = (roomId: string, avatarId: string): AvatarData | undefined => (
  getRoom(roomId)?.avatars.get(avatarId)
);
