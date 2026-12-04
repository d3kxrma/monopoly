import { createServer } from './createServer';
import { initMusic } from './music';
import { initPacks } from './packs';
import { registerSocketHandlers } from './socket';
import { registerAuth } from './socket/auth';
import { startOfflineCheck } from './socket/offline';

const { TEAM_PASSWORD } = process.env;
if (!TEAM_PASSWORD) {
  console.error('TEAM_PASSWORD is not set: refusing to start without a team password.');
  process.exit(1);
}

initPacks();
initMusic();

const { server, io } = createServer();

registerAuth(io, TEAM_PASSWORD);
registerSocketHandlers(io);
startOfflineCheck(io);

const PORT = process.env.PORT || 8080;

server.listen(PORT, () => console.log(`Server is running on ${PORT}`));
