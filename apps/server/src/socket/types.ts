import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData,
} from '@monopoly/shared';

// The fully-typed Socket.IO server and per-connection socket, shared by every
// handler module so they all speak the same event contracts.
export type AppServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

// Tell the player why their action was refused (they alone get it).
export const reject = (socket: AppSocket, reason: string | undefined): void => {
  if (reason) socket.emit('rejected', reason);
};
