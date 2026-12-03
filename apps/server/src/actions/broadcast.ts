import { clearBotTimers, type Room } from '../rooms';
import type { AppServer } from '../socket/types';

// Broadcast the latest game state to everyone in the room and update the
// animation wait deadline so bots pause until client animations complete.
export const broadcastRoomUpdate = (
  io: AppServer,
  room: Room,
  animMs?: number,
): void => {
  if (room.state.boardState.winner) {
    clearBotTimers(room);
  }
  if (animMs && animMs > 0) {
    room.botWaitUntil = Math.max(room.botWaitUntil, Date.now() + animMs);
  }
  io.to(room.id).emit('update', room.state);
};
