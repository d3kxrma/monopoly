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
  // Optional percentage-of-net-worth tax alternative (e.g. 10 for Income Tax).
  taxPercent?: number;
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
  // Move to the next tile of this type ahead on the board (passing GO awards $200).
  moveToNearest?: 'railroad' | 'company';
  // Override rent multiplier when landing via this card (e.g. 2 for double railroad rent, 10 for utility roll).
  rentMultiplier?: number;
  // Pay this amount per house / per hotel owned (property repairs card).
  payPerHouse?: number;
  payPerHotel?: number;
}

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export interface Player {
  name: string;
  currentTile: number;
  color: string;
  accountBalance: number;
  isJail: boolean;
  jailRounds: number;
  // Number of "Get out of jail free" cards the player is holding.
  getOutOfJailCards: number;
  // Originating decks for each held "Get out of jail free" card, so they return to the right deck.
  getOutOfJailCardDecks?: ('chance' | 'chest')[];
  // When the player went offline (ms timestamp); absent while they're connected.
  disconnectedAt?: number;
  // Relative URL of the player's uploaded avatar image, if any.
  avatar?: string;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
  // True when the host enabled a bot to temporarily play for an offline player (cleared on reconnect or host toggle).
  botTakeover?: boolean;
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
  lastTile?: number;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
}

export interface OwnedProp {
  id: string;
  color: string;
  // Houses built on this street (0-4 houses, 5 = a hotel).
  houses: number;
  // Whether the property is mortgaged (collects no rent while mortgaged).
  mortgaged: boolean;
}

export interface PendingDebt {
  debtorId: string;
  // Player id of the creditor, or 'bank'.
  creditorId: string;
  amount: number;
  reason: string;
}

export interface PendingMortgageDecision {
  playerId: string;
  tileID: number;
  mortgageValue: number;
  interest: number;
  unmortgageTotal: number;
}

export interface TradeSide {
  properties: number[];
  cash: number;
  jailCards: number;
}

export interface TradeProposalInput {
  toPlayerId: string;
  offer: TradeSide;
  request: TradeSide;
}

export interface TradeProposal {
  id: string;
  fromPlayerId: string;
  fromPlayerName: string;
  toPlayerId: string;
  toPlayerName: string;
  offer: TradeSide;
  request: TradeSide;
  expiresAt: number;
}

export interface TradeResult {
  tradeId: string;
  otherPlayerName: string;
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
  // True when the current player landed on Income Tax and must choose flat vs 10%.
  pendingTaxChoice?: boolean;
  // Set when the active player landed on Chance/Community Chest and must click to draw.
  pendingCardDraw?: {
    playerId: string;
    deckType: 'chance' | 'chest';
  };
  // Set after a card has been drawn so players can read its text before the active player applies its effect.
  pendingCardApply?: {
    playerId: string;
    deckType: 'chance' | 'chest';
    card: GameCard;
  };
}

// A live auction for a property the current player declined to buy. Any active
// player can bid; the highest bidder when it ends buys the tile.
export interface Auction {
  tileID: number;
  tileName: string;
  price: number;
  // Pre-auction invitation/preparation phase (120s) before live bidding (30s).
  phase: 'preparing' | 'bidding';
  // Players who opted in during 'preparing'.
  joined: string[];
  // Players who declined the invitation during 'preparing'.
  declinedInvite: string[];
  highestBid: number;
  highestBidder: string | null;
  highestBidderName: string | null;
  // Player ids taking part in the auction (all players during 'preparing', only joined during 'bidding').
  active: string[];
  // Player ids who have declined to bid since the last bid. Cleared whenever a
  // new bid is placed, so a fresh bid re-opens the floor to everyone.
  passed: string[];
  // Seconds remaining before the current phase resolves.
  timer: number;
}

// A game-log line: the client turns `key` + `params` into text.
export interface LogEntry {
  time: string;
  key: string;
  params: Record<string, string | number>;
}

export interface Transaction {
  id: string;
  time: string;
  playerId: string;
  amount: number; // positive = income, negative = expense
  balanceAfter: number;
  reason: string; // i18n key (e.g. 'tx.rent', 'tx.passGo', 'tx.buyProperty', ...)
  counterparty?: string;
  tileID?: number;
}

export interface BoardState {
  gameStarted: boolean;
  // Epoch ms timestamps when the current match started and ended.
  gameStartedAt?: number;
  gameEndedAt?: number;
  // Explicit room host player id (preserved across starting-order turn rotation).
  hostId?: string;
  players: string[];
  finishedPlayers: Record<string, FinishedPlayer>;
  currentPlayer: CurrentPlayer;
  logs: LogEntry[];
  diceValue: DiceValue;
  ownedProps: Record<number, OwnedProp>;
  // Set once a single player remains; drives the win screen.
  winner: FinishedPlayer | null;
  // The live property auction, or null when none is running.
  auction: Auction | null;
  // Queued property tile indices waiting to be auctioned by the Bank (e.g. after Bank bankruptcy).
  auctionQueue?: number[];
  // Active debts that must be paid or settled via bankruptcy before the turn can continue.
  pendingDebts?: PendingDebt[];
  // Mortgaged properties newly acquired that require a lift-now vs 10%-fee decision.
  pendingMortgageDecisions?: PendingMortgageDecision[];
  // Active player-to-player trade proposals awaiting a response.
  pendingTrades?: TradeProposal[];
  // Recent money transactions across players (capped).
  transactions?: Transaction[];
}

export interface GameState {
  boardState: BoardState;
  players: Record<string, Player>;
  turnInfo: TurnInfo;
  loaded: boolean;
}

// ---- Trade payloads are defined above (TradeSide, TradeProposal, TradeProposalInput, TradeResult) ----
