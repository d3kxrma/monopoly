import { createHash, timingSafeEqual } from 'crypto';
import type { AppServer, AppSocket } from './types';

// An IP with this many wrong passwords is locked out until its window ends.
const MAX_FAILURES = 5;
const WINDOW_MINUTES = 10;

interface Failures {
  count: number;
  expiresAt: number;
}

// Behind the reverse proxy every socket comes from the proxy's own address, so
// use the last X-Forwarded-For entry: the one our proxy added, which clients
// can't spoof (same single-hop trust as 'trust proxy' in createServer).
const clientIp = (socket: AppSocket): string => {
  const { headers, address } = socket.handshake;
  const forwarded = headers['x-forwarded-for'];
  if (process.env.NODE_ENV !== 'production' || typeof forwarded !== 'string') return address;
  return forwarded.slice(forwarded.lastIndexOf(',') + 1).trim();
};

// timingSafeEqual needs equal lengths, so compare fixed-size digests.
const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

// Reject every connection whose handshake lacks the team password. Error messages
// are text keys for the client (src/i18n/uk.ts).
export function registerAuth(io: AppServer, teamPassword: string): void {
  const expected = sha256(teamPassword);
  const failures = new Map<string, Failures>();

  io.use((socket, next) => {
    failures.forEach((entry, key) => {
      if (entry.expiresAt <= Date.now()) failures.delete(key);
    });

    const ip = clientIp(socket);
    const entry = failures.get(ip);
    // Locked out: even the right password is refused, so guessing is pointless.
    if (entry && entry.count >= MAX_FAILURES) {
      next(new Error('error.tooManyAttempts'));
      return;
    }

    const { password } = socket.handshake.auth;
    if (typeof password === 'string' && timingSafeEqual(sha256(password), expected)) {
      failures.delete(ip);
      next();
      return;
    }

    if (entry) entry.count += 1;
    else failures.set(ip, { count: 1, expiresAt: Date.now() + WINDOW_MINUTES * 60 * 1000 });
    next(new Error('error.wrongPassword'));
  });
}
