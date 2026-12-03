import type { BotDifficulty, GameState, Player } from '@monopoly/shared';

export const MAX_LOBBY_PLAYERS = 8;

export const BOT_DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'medium', 'hard'];

// Return the room host: prefers explicit `boardState.hostId` when that player is
// an active online human, then the first active online human, then the first
// active human in `playerIds`. Bots are never considered host.
export const getLobbyHostId = (
  playerIds: string[],
  players: Record<string, Player>,
  explicitHostId?: string,
): string | undefined => {
  const explicitHost = explicitHostId ? players[explicitHostId] : undefined;
  if (explicitHost && !explicitHost.isBot && explicitHost.disconnectedAt === undefined) {
    return explicitHostId;
  }
  const onlineHuman = playerIds.find((id) => {
    const p = players[id];
    return Boolean(p && !p.isBot && p.disconnectedAt === undefined);
  });
  if (onlineHuman) return onlineHuman;
  if (explicitHost && !explicitHost.isBot) return explicitHostId;
  return playerIds.find((id) => {
    const p = players[id];
    return Boolean(p && !p.isBot);
  });
};

export const getHostIdFromState = (state: GameState): string | undefined => (
  getLobbyHostId(state.boardState.players, state.players, state.boardState.hostId)
);

export const canShowAddBotButton = (isHost: boolean, playerCount: number): boolean => (
  isHost && playerCount < MAX_LOBBY_PLAYERS
);
