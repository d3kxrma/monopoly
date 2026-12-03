import type { GameState, LogEntry, Transaction } from '@monopoly/shared';

const MAX_TRANSACTIONS = 200;
let txCounter = 0;

// Current time (HH:MM:SS) for log lines.
export const date = (): string => new Date(Date.now()).toLocaleTimeString('en-GB', { hour12: false });

// Sanitise a player name: strip markup-significant characters, trim, cap length.
export const sanitizeName = (value: unknown): string => (typeof value === 'string' ? value : '')
  .replace(/[<>&"']/g, '')
  .trim()
  .slice(0, 20);

// Append a message to a room's game log. `key` names a text in the client's
// src/i18n/uk.ts; `params` fill its placeholders.
export const sendToLog = (state: GameState, key: string, params: LogEntry['params'] = {}): void => {
  state.boardState.logs = [...state.boardState.logs, { time: date(), key, params }];
};

// Record a signed monetary transaction for `playerId` after their balance has
// been updated. Keeps the most recent MAX_TRANSACTIONS entries.
export const recordTransaction = (
  state: GameState,
  playerId: string,
  amount: number,
  reason: string,
  extra: { counterparty?: string; tileID?: number } = {},
): void => {
  if (amount === 0) return;
  const player = state.players[playerId];
  if (!player) return;
  txCounter += 1;
  const entry: Transaction = {
    id: `${Date.now()}-${txCounter}`,
    time: date(),
    playerId,
    amount,
    balanceAfter: player.accountBalance,
    reason,
    ...(extra.counterparty ? { counterparty: extra.counterparty } : {}),
    ...(typeof extra.tileID === 'number' ? { tileID: extra.tileID } : {}),
  };
  const prev = state.boardState.transactions ?? [];
  const next = [...prev, entry];
  state.boardState.transactions = next.length > MAX_TRANSACTIONS
    ? next.slice(next.length - MAX_TRANSACTIONS)
    : next;
};
