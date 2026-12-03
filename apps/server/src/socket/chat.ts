import { sendToLog } from '../game';
import { getRoom } from '../rooms';
import type { AppServer, AppSocket } from './types';

export function registerChatHandlers(io: AppServer, socket: AppSocket): void {
  // Chat message.
  socket.on('send chat', (message) => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    const { state } = room;
    const { playerId } = socket.data;
    const sender = state.players[playerId] ?? state.boardState.finishedPlayers[playerId];
    const isSpectator = !sender;
    // Plain text, rendered as text by the client. Spectators keep the name they joined with.
    sendToLog(state, 'log.chat', {
      playerId,
      name: sender?.name ?? socket.data.playerName ?? '',
      color: sender?.color ?? 'grey',
      ...(isSpectator ? { spectator: 1 } : {}),
      message: typeof message === 'string' ? message : '',
    });
    io.to(room.id).emit('update', state);
  });
}
