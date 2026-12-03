import type { GameState, LogEntry } from '@monopoly/shared';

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
