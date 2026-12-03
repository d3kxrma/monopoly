# Monopoly Online

Real-time multiplayer Monopoly for teams and friends, played in the browser via shareable
room links or room codes. The interface supports **Ukrainian** and **English** (live switcher),
custom board/card packs, Web Audio sound effects, and team-password protection.

Everything that happens is recorded in the in-game log / chat and per-player transaction history.

![The game board](./docs/screenshot.png)

Based on [terragady/monopoly-websockets](https://github.com/terragady/monopoly-websockets)
by Marcin Michalik (MIT, see [LICENSE](./LICENSE)).

## Features

- **Join & Create tabs + shareable room links** — join an existing room by code or `?room=<CODE>` invite link, or create a new room (auto-generated code optional) with your chosen card pack; copy invite link directly from the lobby.
- **Classic Monopoly rules & server-authoritative engine:**
  - Server-side dice rolls, doubles rules (roll again, 3rd double goes to Jail), and opening-roll turn order.
  - **Pre-auction preparation phase (120s)** with opt-in participation so players can mortgage or sell houses to raise cash before live bidding, plus **quick-bid buttons (`+10`, `+20`, `+50`)**.
  - **Click-to-draw Chance & Community Chest** decks shuffled once at game start and drawn sequentially; inspect all possible cards in the active pack via the **Deck Viewer** without revealing the live shuffle order.
  - **Multi-asset classic trading** (properties, cash, Get Out of Jail Free cards) with 10% mortgage-transfer decisions.
  - **Debt resolution & classic bankruptcy** — players can mortgage properties, sell houses, or trade to settle debts before declaring bankruptcy (bankruptcy to Bank queues properties for auction; bankruptcy to a player transfers assets).
  - **Monopoly completion notifications** (log highlight + board-centered toast) across purchases, auctions, trades, and bankruptcy inheritance.
  - **Per-player transaction history & profile modal** (click any player in the roster) plus **color-coded last transaction delta** (`+` / `-`) next to each player's nickname.
  - **Bankrupt player markers** — eliminated players' tokens remain pale/grey shifted inward near their last tile.
  - **Restart Lobby** button for the host after a match ends, and **automatic cleanup** of finished empty rooms.
- **Rich UX & polish:**
  - Dark theme, animated 3D dice, tile-by-tile token movement, board-centered notifications that never overlap tiles, distinct house & hotel icons on tiles, visual jailed-token ring, detailed property/utility/special tile cards (including 2× monopoly rent, house cost, and mortgage value), `Escape`-key modal dismissal, and post-animation log buffering (live chat stays instant).
  - **Persistent avatars** (cropped WebP/JPEG saved in `localStorage`) and **Web Audio sound effects** with persistent volume slider and mute toggle.
  - **Bilingual custom card packs** — drop folders into [`packs/`](./packs) (`default` and `work` included, both supporting Ukrainian & English card text) with custom boards, cards, and logos validated on startup.
  - **Localized interface** — [`locales/uk.json`](./locales/uk.json) and [`locales/en.json`](./locales/en.json).
  - **Team password & reconnection** — IP rate-limited login; dropped players keep their seat (auto-skip after 1 min, auto-disqualify after 5 min, abandoned unfinished rooms cleaned after 60 min). Spectator mode supported both before and after game start.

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

Open `http://localhost:5173`, switch to the **Create** tab, enter the team password (`dev` here), your name, an optional room code (or leave it blank to auto-generate one), and pick a card pack. Inside the lobby, click **Copy Room Link** to share a direct `?room=<CODE>` invite link with friends (opening the link lands on the **Join** tab with the room code pre-filled). Open a private window / another browser to test with multiple players (tabs in the same browser share a seat via `localStorage`).

### Useful scripts

```bash
pnpm dev         # run server + client together
pnpm build       # build the client bundle
pnpm start       # start the server (serves the built client in production)
pnpm typecheck   # tsc --noEmit across all packages
pnpm lint        # eslint across the repo
pnpm test        # run client + server Vitest suites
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

**How do I invite friends?** Click **Copy Room Link** in the lobby to share a `?room=<CODE>`
URL. Opening it automatically selects the **Join** tab with the room code pre-filled.

**Can spectators join?** Yes. Seated players can switch to spectator mode in the lobby,
and anyone joining a room after the game has started (or when 8/8 seats are full) joins
as a spectator and can watch and chat.

**How do I trade?** Click the **Trade** button in the sidebar (or click any property card)
to propose a multi-asset trade combining unbuilt properties, cash, and Get Out of Jail Free
cards. If you receive a mortgaged property, you'll choose whether to lift the mortgage
immediately (principal + 10%) or pay the 10% Bank fee and keep it mortgaged.

**How do auctions work?** When a player declines to buy an unowned property, a 120-second
non-blocking preparation phase begins so everyone can mortgage properties, sell houses,
or trade before clicking **Join Auction** or **Decline**. Once everyone responds (or the
timer ends), live 30-second bidding starts among joined players with `+10`, `+20`, `+50`
quick-bid buttons and manual bid input.

**What happens when I can't pay a debt?** Instead of instant bankruptcy, a Debt Resolution
panel opens so you can sell houses, mortgage properties, or trade to raise the shortfall.
If you declare bankruptcy to the Bank, your properties are queued for Bank auctions; if
you go bankrupt to another player, your remaining cash, properties, and jail cards transfer
to that creditor. Your token stays pale/grey near your last tile, and you can keep watching.

**Can we play another match in the same room?** Yes — when the game ends, the host can
click **Restart Lobby** on the victory screen to reset balances, board, and decks while
keeping everyone's names, avatars, and seats.

## Roadmap

- [x] pnpm monorepo + Vite + full TypeScript conversion
- [x] Server-authoritative state pushed to all clients
- [x] Server-side validation (reject out-of-turn / unaffordable / not-owner actions)
- [x] Join/Create landing tabs, auto-generated room codes & shareable `?room=` links
- [x] Chat input sanitisation (no HTML injection) & spectator mode
- [x] Shuffled-once sequential Chance / Community Chest decks, click-to-draw prompt & Deck Viewer modal
- [x] Animated 3D dice, tile-by-tile token movement, distinct house/hotel icons & board-centered notifications
- [x] Building houses / hotels (even-building rule) and monopoly rent bonuses
- [x] Mortgaging properties for cash & 10% mortgage-transfer decisions
- [x] Pre-auction 120s preparation & opt-in phase + `+10`/`+20`/`+50` quick-bid buttons
- [x] Multi-asset classic trading (properties, cash, Get Out of Jail Free cards)
- [x] Debt resolution panel, classic bankruptcy (Bank auctions / creditor inheritance) & pale bankrupt tokens near last tile
- [x] Monopoly completion notifications (log + toast)
- [x] Per-player transaction history, profile modal & color-coded last transaction delta badge
- [x] Persistent uploaded avatars (`localStorage`) & Web Audio sound effects with volume/mute controls
- [x] Restart Lobby flow & automatic cleanup of finished empty rooms
- [x] Custom card & board packs (`packs/default`, `packs/work`) + Ukrainian/English localization
- [x] Client & server Vitest suites

Ideas for later:

- [ ] Persist games so they survive a server restart (state is in-memory only)
