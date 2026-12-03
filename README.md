# Monopoly

Real-time multiplayer Monopoly for a team, played in the browser over a shared room
code. The interface is in Ukrainian and access is protected by a team password.

Everything that happens is written to the in-game log / chat — keep an eye on it!

![The game board](./docs/screenshot.png)

Based on [terragady/monopoly-websockets](https://github.com/terragady/monopoly-websockets)
by Marcin Michalik (MIT, see [LICENSE](./LICENSE)).

## What this version adds

- **Team password** — checked when connecting, with a limit on failed attempts per IP.
- **Reconnecting** — a dropped player keeps their seat; after 5 minutes offline their
  turns are skipped until they return.
- **Localized interface** — UI texts live in [`locales/`](./locales) (Ukrainian and English included).
- **Custom card packs** — add folders to [`packs/`](./packs) with custom boards, cards and logos, validated automatically on startup.
- **New design** — dark theme, local fonts, works on laptops, tablets and phones.
- **Doubles rules** — roll again after a double, go to jail on the third in a row.
- **Stricter server** — trades, market listings and game start are validated.

## Tech stack

- **Monorepo:** pnpm workspaces — `apps/server`, `apps/client`, `packages/shared`.
- **Server:** Express + Socket.IO (TypeScript, run directly with `tsx`). Game state
  lives in memory, one independent game per room.
- **Client:** React 19 + Vite (TypeScript).
- **Shared:** board data, card decks, and the end-to-end typed Socket.IO event
  contracts imported by both sides via `@monopoly/shared`.

Front-end ⇄ back-end communication is over WebSockets. State changes are applied on
the server and pushed to every client in the room, so all players see the same board.

## Getting started

Requires **Node 24 (LTS)** and **pnpm** (via `corepack enable`).

```bash
git clone <your-repo-url>
cd monopoly-websockets
pnpm install
TEAM_PASSWORD=dev pnpm dev
```

`pnpm dev` runs both apps in parallel:

- server on `http://localhost:8080`
- client on `http://localhost:5173` (Vite proxies `/socket.io` to the server)

Open `http://localhost:5173`, enter the team password (`dev` here), a name and a **room
code** (leave it blank to join the default `LOBBY` room), and share the code with the
others. Open a private window / another browser to add another player (tabs of one
browser share a seat).

### Useful scripts

```bash
pnpm dev         # run server + client together
pnpm build       # build the client bundle
pnpm start       # start the server (serves the built client in production)
pnpm typecheck   # tsc --noEmit across all packages
pnpm lint        # eslint across the repo
pnpm test        # game logic tests
```

## Environment variables

| Variable      | Where   | Default                     | Notes                                              |
| ------------- | ------- | --------------------------- | -------------------------------------------------- |
| `TEAM_PASSWORD` | server | – (required)               | Shared login password; the server won't start without it. |
| `PORT`        | server  | `8080`                      | Port the server listens on.                        |
| `NODE_ENV`    | server  | –                           | Set to `production` to serve the built client.     |
| `CORS_ORIGIN` | server  | Vite origin (dev)           | Allowed origin; in prod it reflects same-origin.   |
| `CLIENT_DIST` | server  | `apps/client/dist`          | Override the static client directory if needed.    |

## Deployment

The Node server serves the built client from the same origin (no separate CORS
config needed), so the whole app ships as a **single service**.

### Render (Blueprint)

A [`render.yaml`](./render.yaml) blueprint is included (single free web service).
In the Render dashboard: **New → Blueprint**, point it at this repo, and deploy.
It runs:

```bash
# build
corepack enable && pnpm install --frozen-lockfile && pnpm --filter @monopoly/client build
# start
pnpm --filter @monopoly/server start
```

Render asks for `TEAM_PASSWORD` when the Blueprint is created. Health check path is
`/healthz`. Expect a one-time cold start on the free plan.

### Docker / Cloud Run

A multi-stage [`Dockerfile`](./Dockerfile) builds the client and runs the server.

```bash
docker build -t monopoly .
docker run -p 8080:8080 -e NODE_ENV=production -e TEAM_PASSWORD='choose-a-long-one' monopoly
# → http://localhost:8080
```

Deploy the same image to Cloud Run (keep it cheap with a single instance):

```bash
gcloud run deploy monopoly \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --set-env-vars=TEAM_PASSWORD='choose-a-long-one' \
  --max-instances=1
```

> Cloud Run bills per request/CPU; `--max-instances=1` plus a budget alert keeps a
> hobby deploy from surprising you.

### Own server behind nginx (HTTPS)

Always put HTTPS in front: the team password is sent as-is when connecting.

Keep the password in a file outside the repo, e.g. `/etc/monopoly.env`, readable only by
the user running the game (`chmod 600`):

```bash
NODE_ENV=production
TEAM_PASSWORD='choose-a-long-one'
```

Build the client and start the server:

```bash
pnpm install --frozen-lockfile && pnpm build
set -a; . /etc/monopoly.env; set +a
pnpm start
```

nginx site (get the certificate first, e.g. with
`certbot certonly --webroot` or `--standalone`, and replace `monopoly.example.com`):

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

server {
    listen 80;
    server_name monopoly.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name monopoly.example.com;

    ssl_certificate     /etc/letsencrypt/live/monopoly.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/monopoly.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;

        # WebSocket upgrade
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_set_header Host $host;
        # Required: failed logins are counted per IP taken from this header.
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Close port 8080 to the outside (e.g. `ufw deny 8080`; with Docker publish it as
`-p 127.0.0.1:8080:8080`, because Docker bypasses ufw). Anyone reaching it directly would
skip HTTPS and could fake `X-Forwarded-For` to dodge the login limit.

Five wrong passwords from one IP lock that IP out for up to 10 minutes. `/healthz` needs
no password. Don't run with `DEBUG=*` or `DEBUG=socket.io*`: Socket.IO's debug output
includes the login payload.

## Gameplay FAQ

**I closed the tab or lost the connection. Is my seat gone?** No. Open the page in the
same browser, enter the password and join the same room: you get your seat back. Games
live in memory, though, so a server restart ends them all.

**How do I chat with other players?** There's a chat in the log panel — use it.

**Can spectators join?** Yes. Anyone who joins a room after its game has started
joins as a spectator (and can still chat).

**How do I trade?**
- *Private sale:* click another player's property and submit an offer. The owner has
  20 seconds to accept or decline, and you're notified of their decision.
- *Open market:* click your own property, choose **Продати**, and set a price. Any player
  in the room can then buy it; you can also pull it back off the market.

**What happens when I go bankrupt?** You're out, and your properties return to the open
market — but you can keep spectating and chatting.

**How do I win?** Be the last player who isn't bankrupt.

## Roadmap

- [x] pnpm monorepo + Vite + full TypeScript conversion
- [x] Server-authoritative state pushed to all clients
- [x] Server-side validation (reject out-of-turn / unaffordable / not-owner actions)
- [x] Isolated game rooms (share a room code to play together)
- [x] Chat input sanitisation (no HTML injection)
- [x] Separate, expanded Chance / Community Chest decks
- [x] Animated 3D dice, tile-by-tile token movement, card flips and modal prompts
- [x] Building houses / hotels and the rent tiers they unlock
- [x] Colour-group monopoly rent bonus (owning a full set)
- [x] Mortgaging properties for cash
- [x] Auctions when a player declines to buy an unowned tile
- [x] "Get out of jail free" card and paying 50 ₴ to leave jail
- [x] Property trading (private offers and an open market)
- [x] A dedicated win screen
- [x] Doubles rules: roll again after a double, and go to jail on three doubles in a row
- [x] Reconnect to your seat after a dropped connection

Ideas for later:

- [ ] Persist games so they survive a server restart (state is in-memory only)
