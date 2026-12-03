// Shared game data + state types, used by both the server and the client so the
// two sides always agree on the shape of the game state and its data tables.

export type TileType =
  | 'start'
  | 'normal'
  | 'chest'
  | 'chance'
  | 'expense'
  | 'railroad'
  | 'jail'
  | 'gojail'
  | 'company'
  | 'parking';

// Plain text or a per-locale map (e.g. { uk: "...", en: "..." }) for custom content.
export type LocalizedText = string | Record<string, string>;

export interface Tile {
  // Custom display name (plain string or per-locale map); falls back to nameKey / tileType.
  name?: LocalizedText;
  // Optional short label paired with a badge (e.g. "Metro" + "PRO").
  shortName?: LocalizedText;
  badge?: string;
  // Optional localization key for generic tiles (e.g. "tile.incomeTax").
  nameKey?: string;
  streetName: string;
  tileType: TileType;
  // Logo filename inside `packs/<packName>/logos/` (served by the server if present).
  logo?: string;
  // Built-in icon name (for railroads, utilities, etc.).
  icon?: string;
  color?: string;
  price?: number;
  // Base rent (no houses, not a monopoly).
  rent?: number;
  // Rent with [1, 2, 3, 4 houses, hotel]. Only on buildable street tiles.
  rentTiers?: number[];
  // Cost of one house/hotel on this tile's colour group.
  houseCost?: number;
}

// A Chance / Community Chest card. Every field except `message` is an optional
// effect; the server applies whichever ones are present (see `applyCard`).
export interface GameCard {
  // Optional stable identifier for the card; defaults to the card's text.
  id?: string;
  // Custom card text (plain string or per-locale map; supports {money:N} and {currency}).
  text?: LocalizedText;
  // Identifier or text sent in the log when drawn.
  message: string;
  // Optional task / tag shown on the card.
  task?: string;
  // Collect this amount from the bank.
  reward?: number;
  // Pay this amount to the bank.
  penalty?: number;
  // Move to an absolute tile index (money is handled explicitly via reward).
  moveToTile?: number;
  // Move relative to the current tile (negative = backwards); wraps the board.
  moveBy?: number;
  // Send the player straight to jail (no "pass GO" bonus).
  goToJail?: boolean;
  // Collect this amount from every other player.
  collectFromEachPlayer?: number;
  // Pay this amount to every other player.
  payEachPlayer?: number;
  // Grant a "Get out of jail free" card the player can keep and use later.
  getOutOfJailFree?: boolean;
  // Pay this amount per house / per hotel owned (property repairs card).
  payPerHouse?: number;
  payPerHotel?: number;
}

export interface Player {
  name: string;
  currentTile: number;
  color: string;
  accountBalance: number;
  isJail: boolean;
  jailRounds: number;
  // Number of "Get out of jail free" cards the player is holding.
  getOutOfJailCards: number;
  // When the player went offline (ms timestamp); absent while they're connected.
  disconnectedAt?: number;
  // Relative URL of the player's uploaded avatar image, if any.
  avatar?: string;
}

// A validated card & board pack sent to clients when joining a room.
export interface PackData {
  name: string;
  tiles: Tile[];
  chanceCards: GameCard[];
  chestCards: GameCard[];
}

// Runtime pack with derived colorGroups lookup.
export interface LoadedPack extends PackData {
  colorGroups: Record<string, number[]>;
}

// Sent privately to a client once it has joined a room.
export interface JoinedInfo {
  playerId: string;
  // Secret that lets the player reclaim their seat later; empty for spectators.
  playerToken: string;
  roomId: string;
  // True when joining a room whose game has already started (read-only viewer).
  spectator?: boolean;
  // The card & board pack active in this room.
  pack?: PackData;
}

export interface FinishedPlayer {
  name: string;
  color: string;
  avatar?: string;
}

export interface OwnedProp {
  id: string;
  color: string;
  // Houses built on this street (0-4 houses, 5 = a hotel).
  houses: number;
  // Whether the property is mortgaged (collects no rent while mortgaged).
  mortgaged: boolean;
}

export interface OpenMarketEntry {
  seller: string;
  price: number;
  sellerName: string;
  tileName: string;
}

// A single die's pip value, 1-6 (0 before the first roll). The client renders
// the pips from this number; the old Unicode glyph column is no longer used.
export type Die = number;

export interface DiceValue {
  dice1: Die;
  dice2: Die;
}

export interface CurrentPlayer {
  id: string;
  hasMoved: boolean;
}

export interface TurnInfo {
  canBuyProp?: boolean;
  // Doubles rolled in a row this turn; above zero, the player rolls again.
  doubles?: number;
  // True if the current roll already granted the pass-GO bonus this turn.
  passedStart?: boolean;
}

// A live auction for a property the current player declined to buy. Any active
// player can bid; the highest bidder when it ends buys the tile.
export interface Auction {
  tileID: number;
  tileName: string;
  price: number;
  highestBid: number;
  highestBidder: string | null;
  highestBidderName: string | null;
  // Player ids taking part in the auction (only removed if they disconnect).
  active: string[];
  // Player ids who have declined to bid since the last bid. Cleared whenever a
  // new bid is placed, so a fresh bid re-opens the floor to everyone.
  passed: string[];
  // Seconds remaining before the auction resolves.
  timer: number;
}

// A game-log line: the client turns `key` + `params` into text.
export interface LogEntry {
  time: string;
  key: string;
  params: Record<string, string | number>;
}

export interface BoardState {
  gameStarted: boolean;
  players: string[];
  finishedPlayers: Record<string, FinishedPlayer>;
  currentPlayer: CurrentPlayer;
  logs: LogEntry[];
  diceValue: DiceValue;
  ownedProps: Record<number, OwnedProp>;
  openMarket: Record<number, OpenMarketEntry>;
  // Set once a single player remains; drives the win screen.
  winner: FinishedPlayer | null;
  // The live property auction, or null when none is running.
  auction: Auction | null;
}

export interface GameState {
  boardState: BoardState;
  players: Record<string, Player>;
  turnInfo: TurnInfo;
  loaded: boolean;
}

// ---- Trade / open-market payloads ----

// Sent by the client when listing a property on the open market.
export interface SaleInfo {
  tileID: number;
  playerId: string;
  price: number;
}

// Sent by the client when making a private offer for a property.
export interface OfferInfo {
  tileID: number;
  playerId: string;
  price: number;
}

// Sent by the server to a property owner when someone offers to buy it.
export interface OfferOnProp extends OfferInfo {
  buyerName: string;
  tileName: string;
}

// Sent back to the offering player when the owner accepts/declines.
export interface OfferResult {
  tileID: number;
  price: number;
  ownerName: string;
}

// The offer object the owner acts on (accept/decline).
export interface Offer {
  tileID: number;
  playerId: string;
  price: number;
  tileName: string;
}
