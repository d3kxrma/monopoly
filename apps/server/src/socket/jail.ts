import { getRoom } from '../rooms';
import { executePayBail, executeUseJailCard } from '../actions/jail';
import { reject, type AppServer, type AppSocket } from './types';

export function registerJailHandlers(io: AppServer, socket: AppSocket): void {
  // Pay the $50 bail to leave jail (current player, on their turn, before rolling).
  socket.on('pay bail', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executePayBail(io, room, socket.data.playerId));
  });

  // Use a Get Out Of Jail Free card (current player, on their turn, before rolling).
  socket.on('use jail card', () => {
    const room = getRoom(socket.data.roomId);
    if (!room) return;
    reject(socket, executeUseJailCard(io, room, socket.data.playerId));
  });
}
