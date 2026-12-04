import express from 'express';
import { createServer as createHttpServer, type Server as HttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import rateLimit from 'express-rate-limit';
import { getRoomAvatar } from './rooms';
import { getAvailableMusicStyles, getMusicTrackPath } from './music';
import { getAvailablePackNames, getPackLogoPath } from './packs';
import type { AppServer } from './socket/types';

const { env } = process;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

// Build the Express app, HTTP server, and typed Socket.IO server. In production
// the client is served same-origin (with a SPA fallback), so cross-origin
// requests are disallowed by default; set CORS_ORIGIN to allow another origin.
export function createServer(): { server: HttpServer; io: AppServer } {
  const app = express();
  const server = createHttpServer(app);

  // In production the app runs behind a single reverse proxy (e.g. Render),
  // which sets the 'X-Forwarded-For' header. Trust exactly one hop so
  // express-rate-limit can identify clients by their real IP. Trusting a
  // specific number of hops (rather than `true`) prevents clients from
  // spoofing the header to bypass the limiter.
  if (env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  const corsOrigin = env.CORS_ORIGIN
    || (env.NODE_ENV === 'production' ? false : 'http://localhost:5173');

  const io: AppServer = new Server(server, {
    cors: { origin: corsOrigin },
  });

  app.get('/healthz', (_req, res) => res.status(200).send('ok'));

  // List validated card packs discovered in the `packs/` directory.
  app.get('/api/packs', (_req, res) => {
    if (typeof corsOrigin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    }
    res.json({ packs: getAvailablePackNames() });
  });

  // Serve logos bundled inside `packs/<packName>/logos/<fileName>`.
  app.get('/api/packs/:packName/logos/:fileName', (req, res) => {
    const logoPath = getPackLogoPath(req.params.packName, req.params.fileName);
    if (!logoPath) {
      res.status(404).end();
      return;
    }
    if (typeof corsOrigin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(logoPath);
  });

  // List music styles discovered in the `music/` directory.
  app.get('/api/music', (_req, res) => {
    if (typeof corsOrigin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    }
    res.json({ styles: getAvailableMusicStyles() });
  });

  // Serve audio tracks bundled inside `music/<styleName>/<fileName>`.
  app.get('/api/music/:styleName/:fileName', (req, res) => {
    const trackPath = getMusicTrackPath(req.params.styleName, req.params.fileName);
    if (!trackPath) {
      res.status(404).end();
      return;
    }
    if (typeof corsOrigin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(trackPath);
  });

  // Serve room-scoped player avatars; returns 404 once the room is deleted.
  app.get('/avatars/:roomId/:avatarId', (req, res) => {
    const avatar = getRoomAvatar(req.params.roomId, req.params.avatarId);
    if (!avatar) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', avatar.mime);
    res.setHeader('Cache-Control', 'public, max-age=3600, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(avatar.buffer);
  });

  if (env.NODE_ENV === 'production') {
    const clientDist = env.CLIENT_DIST
      || path.join(currentDir, '..', '..', 'client', 'dist');
    // Cap requests to the static file server so a single client can't hammer the
    // filesystem. Scoped to the asset/SPA routes only, so it never throttles the
    // Socket.IO transport (which has its own connection handling).
    const staticLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 1000,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
    });
    app.use(staticLimiter, express.static(clientDist));
    // SPA fallback: serve index.html for any other GET. Express 5 (path-to-regexp
    // v8) no longer accepts the bare '*' string route, so match with a RegExp.
    app.get(/.*/, staticLimiter, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { server, io };
}
