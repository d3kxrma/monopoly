# syntax=docker/dockerfile:1

# ---- Build stage: install workspace deps, build client, stage prod server ----
FROM node:24-alpine AS build
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

# Copy manifests first for better layer caching.
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/client/package.json apps/client/package.json
RUN pnpm install --frozen-lockfile

# Copy the rest of the sources, build the client, and extract prod-only server deps.
COPY . .
RUN pnpm --filter @monopoly/client build \
 && pnpm --filter @monopoly/server --prod deploy --legacy /prod

# ---- Runtime stage: minimal production image (no pnpm/corepack, non-root) ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
ENV CLIENT_DIST=/app/client/dist
ENV PACKS_DIR=/app/packs
WORKDIR /app

COPY --from=build --chown=node:node /prod ./server
# @monopoly/shared resolves ../../../packs/default/*.json from inside server/node_modules/@monopoly/shared/src.
COPY --from=build --chown=node:node /app/packs/default ./server/node_modules/packs/default
COPY --from=build --chown=node:node /app/packs ./packs
COPY --from=build --chown=node:node /app/apps/client/dist ./client/dist

USER node
WORKDIR /app/server

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1 || exit 1

CMD ["./node_modules/.bin/tsx", "src/index.ts"]
