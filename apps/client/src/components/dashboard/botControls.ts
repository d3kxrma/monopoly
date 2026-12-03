import type { Player } from '@monopoly/shared';

export const canShowOfflineBotToggle = (
  isHost: boolean,
  target: Pick<Player, 'isBot' | 'disconnectedAt'>,
  hasWinner: boolean,
  gameStarted = true,
): boolean => (
  isHost && gameStarted && !hasWinner && !target.isBot && target.disconnectedAt !== undefined
);

export const isOfflineBotToggleActive = (
  target: Pick<Player, 'botTakeover'>,
): boolean => Boolean(target.botTakeover);

export const shouldShowBotBadge = (
  target: Pick<Player, 'isBot' | 'botTakeover'>,
): boolean => Boolean(target.isBot || target.botTakeover);
