import type { Socket } from 'socket.io-client';
import type {
  BotDifficulty,
  GameState,
  TradeProposalInput,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@monopoly/shared';

// The client listens for ServerToClient events and emits ClientToServer ones.
export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface SocketFunctions {
  newPlayer: (
    name: string,
    roomId: string,
    playerToken: string,
    avatar?: string,
    packName?: string,
    mode?: 'join' | 'create',
  ) => void;
  rollDice: () => void;
  buyProperty: () => void;
  chooseIncomeTax: (choice: 'flat' | 'percent') => void;
  drawCard: () => void;
  applyCard: () => void;
  sendChat: (message: string) => void;
  proposeTrade: (proposal: TradeProposalInput) => void;
  acceptTrade: (tradeId: string) => void;
  declineTrade: (tradeId: string) => void;
  cancelTrade: (tradeId: string) => void;
  resolveMortgagedTransfer: (tileID: number, liftNow: boolean) => void;
  payDebt: () => void;
  declareBankruptcy: () => void;
  startGame: () => void;
  restartLobby: () => void;
  kickPlayer: (targetId: string) => void;
  addBot: (difficulty?: BotDifficulty) => void;
  setBotDifficulty: (targetId: string, difficulty: BotDifficulty) => void;
  toggleOfflineBot: (targetId: string, enabled: boolean, difficulty?: BotDifficulty) => void;
  becomeSpectator: () => void;
  leaveRoom: () => void;
  buildHouse: (tileID: number) => void;
  sellHouse: (tileID: number) => void;
  mortgageProperty: (tileID: number) => void;
  unmortgageProperty: (tileID: number) => void;
  payBail: () => void;
  useJailCard: () => void;
  declineProperty: () => void;
  joinAuction: () => void;
  declineAuction: () => void;
  placeBid: (amount: number) => void;
  passBid: () => void;
}

export interface StateContextValue {
  state: GameState;
  socketFunctions: SocketFunctions;
  playerId: string | false;
  socket: AppSocket;
  onLeaveRoom: () => void;
}

export interface TradeDraftTarget {
  targetPlayerId?: string;
  requestTileID?: number;
  offerTileID?: number;
}

export interface SellPromptContextValue {
  tradeDraft: TradeDraftTarget | null;
  openTrade: (draft?: TradeDraftTarget) => void;
  closeTrade: () => void;
}
