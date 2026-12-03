import type { BotDifficulty, Player } from '@monopoly/shared';

export interface BotConfig {
  difficulty: BotDifficulty;

  // Economy & buying
  minCashReserve: number;
  useDynamicDangerReserve: boolean;
  buyProbabilityOnLowCash: number;

  // Income Tax
  taxMistakeChance: number;

  // Jail
  stayInJailLateGame: boolean;
  earlyGameJailPayThreshold: number;

  // Building & mortgaging
  targetHousesPerStreet: number;
  prioritizeHighRoiGroups: boolean;
  buildChancePerTurn: number;

  // Auctions
  auctionBaseMultiplier: number;
  auctionMonopolyBonus: number;
  auctionBlockOpponent: boolean;
  auctionBidIncrementMin: number;

  // Trading (human <-> bot and bot <-> bot)
  tradeAcceptanceThreshold: number;
  tradeProtectOpponentMonopoly: boolean;
  proposeTradeChance: number;
  allowBotToBotTrades: boolean;
  allowEmergencyLiquidationTrade: boolean;

  // Human-like pacing (ms)
  thinkDelayMinMs: number;
  thinkDelayMaxMs: number;
  cardReadDelayMs: number;
}

export const BOT_CONFIGS: Record<BotDifficulty, BotConfig> = {
  easy: {
    difficulty: 'easy',
    minCashReserve: 80,
    useDynamicDangerReserve: false,
    buyProbabilityOnLowCash: 0.45,
    taxMistakeChance: 0.35,
    stayInJailLateGame: false,
    earlyGameJailPayThreshold: 50,
    targetHousesPerStreet: 2,
    prioritizeHighRoiGroups: false,
    buildChancePerTurn: 0.25,
    auctionBaseMultiplier: 0.7,
    auctionMonopolyBonus: 1.05,
    auctionBlockOpponent: false,
    auctionBidIncrementMin: 10,
    tradeAcceptanceThreshold: 0.75,
    tradeProtectOpponentMonopoly: false,
    proposeTradeChance: 0.1,
    allowBotToBotTrades: true,
    allowEmergencyLiquidationTrade: false,
    thinkDelayMinMs: 700,
    thinkDelayMaxMs: 1600,
    cardReadDelayMs: 2000,
  },
  medium: {
    difficulty: 'medium',
    minCashReserve: 180,
    useDynamicDangerReserve: false,
    buyProbabilityOnLowCash: 0.25,
    taxMistakeChance: 0.05,
    stayInJailLateGame: false,
    earlyGameJailPayThreshold: 200,
    targetHousesPerStreet: 4,
    prioritizeHighRoiGroups: false,
    buildChancePerTurn: 0.85,
    auctionBaseMultiplier: 1.1,
    auctionMonopolyBonus: 1.4,
    auctionBlockOpponent: false,
    auctionBidIncrementMin: 15,
    tradeAcceptanceThreshold: 1.05,
    tradeProtectOpponentMonopoly: true,
    proposeTradeChance: 0.45,
    allowBotToBotTrades: true,
    allowEmergencyLiquidationTrade: false,
    thinkDelayMinMs: 600,
    thinkDelayMaxMs: 1500,
    cardReadDelayMs: 2000,
  },
  hard: {
    difficulty: 'hard',
    minCashReserve: 250,
    useDynamicDangerReserve: true,
    buyProbabilityOnLowCash: 0.1,
    taxMistakeChance: 0,
    stayInJailLateGame: true,
    earlyGameJailPayThreshold: 250,
    targetHousesPerStreet: 3,
    prioritizeHighRoiGroups: true,
    buildChancePerTurn: 1.0,
    auctionBaseMultiplier: 1.35,
    auctionMonopolyBonus: 1.8,
    auctionBlockOpponent: true,
    auctionBidIncrementMin: 20,
    tradeAcceptanceThreshold: 1.2,
    tradeProtectOpponentMonopoly: true,
    proposeTradeChance: 0.9,
    allowBotToBotTrades: true,
    allowEmergencyLiquidationTrade: true,
    thinkDelayMinMs: 600,
    thinkDelayMaxMs: 1400,
    cardReadDelayMs: 2000,
  },
};

export const getBotConfig = (player: Player | undefined): BotConfig => (
  BOT_CONFIGS[player?.botDifficulty ?? 'medium']
);

export const isBotControlled = (player: Player | undefined): boolean => (
  Boolean(player && (player.isBot || (player.disconnectedAt !== undefined && player.botTakeover)))
);
