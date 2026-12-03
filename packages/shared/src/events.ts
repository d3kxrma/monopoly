// End-to-end typed Socket.IO event contracts. The server types its `Server` with
// these and the client types its `Socket`, so every emit/listener is checked
// against the same definitions.

import type {
  BotDifficulty,
  GameState,
  JoinedInfo,
  TradeProposalInput,
  TradeResult,
} from './types';

export interface ServerToClientEvents {
  joined: (info: JoinedInfo) => void;
  // Sent when a player cannot join a room (e.g. duplicate nickname): the key
  // of the reason (client: src/i18n/uk.ts).
  'join error': (reason: string) => void;
  update: (state: GameState) => void;
  'trade declined': (info: TradeResult) => void;
  'trade accepted': (info: TradeResult) => void;
  // Sent only to a player whose action was refused: the key of the reason
  // (client: src/i18n/uk.ts). Older clients just ignore it.
  rejected: (reason: string) => void;
}

export interface ClientToServerEvents {
  'new player': (
    name: string,
    roomId: string,
    playerToken: string,
    avatar?: string,
    packName?: string,
    mode?: 'join' | 'create',
  ) => void;
  'start game': (payload?: string) => void;
  'restart lobby': () => void;
  // Lobby controls (before game start): host can kick a player; any seated player can switch to spectator.
  'kick player': (targetId: string) => void;
  // Add a bot in the lobby (host only, before game start).
  'add bot': (difficulty?: BotDifficulty) => void;
  // Change an already-added bot's difficulty in the lobby (host only, before game start).
  'set bot difficulty': (targetId: string, difficulty: BotDifficulty) => void;
  // Enable or disable temporary bot takeover for an offline player (host only, during active game).
  'toggle offline bot': (targetId: string, enabled: boolean, difficulty?: BotDifficulty) => void;
  'become spectator': () => void;
  'leave room': () => void;
  'send chat': (message: string) => void;
  // The server rolls the dice, moves the player, and resolves the tile it lands
  // on — clients no longer generate dice or drive movement (anti-cheat).
  'roll dice': () => void;
  'buy property': (payload?: boolean) => void;
  // Income Tax choice (flat $200 vs 10% of total worth).
  'choose income tax': (choice: 'flat' | 'percent') => void;
  // Draw a pending Chance / Community Chest card (reveals text first), then apply its effect on acceptance.
  'draw card': () => void;
  'apply card': () => void;
  // Player-to-player multi-asset trading (properties, cash, Get Out of Jail Free cards).
  'propose trade': (proposal: TradeProposalInput) => void;
  'accept trade': (tradeId: string) => void;
  'decline trade': (tradeId: string) => void;
  'cancel trade': (tradeId: string) => void;
  // Mortgaged property transfer decision (lift now vs pay 10% fee and keep mortgaged).
  'resolve mortgaged transfer': (tileID: number, liftNow: boolean) => void;
  // Debt settlement (pay once funds are raised, or declare bankruptcy).
  'pay debt': () => void;
  'declare bankruptcy': () => void;
  // Building / mortgaging (property owner only).
  'build house': (tileID: number) => void;
  'sell house': (tileID: number) => void;
  'mortgage property': (tileID: number) => void;
  'unmortgage property': (tileID: number) => void;
  // Jail actions (current player only, while jailed).
  'pay bail': () => void;
  'use jail card': () => void;
  // The current player declined to buy the tile they landed on — auction it.
  'decline property': () => void;
  // Auction participation (opt-in during preparation, then bid/pass during live bidding).
  'join auction': () => void;
  'decline auction': () => void;
  'place bid': (amount: number) => void;
  'pass bid': () => void;
}

// Inter-server events (unused here) + per-socket data placeholder.
export type InterServerEvents = Record<string, never>;

export interface SocketData {
  roomId?: string;
  // The seat this socket plays: its own id, or the original one after a reconnect.
  playerId: string;
  // Sanitised display name (also kept for spectators so their chat messages show a name).
  playerName?: string;
}
