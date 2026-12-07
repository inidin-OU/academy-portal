# The portal's images for the Docker installation (install.sh, docs/install.md): the API and the web
# app, both from one build of the repository. Built by `docker compose build` in deploy/docker.
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
# git: the web app's build fetches the video editor (OpenReel) at its pinned commit and patches it.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
# Node 26 ships no corepack: it comes from npm, at the version scripts/release/pins.mjs pins (COREPACK).
RUN npm install -g --no-audit --no-fund corepack@0.36.0 && corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

# The API: ffmpeg for videos, git for the Git area's hooks and lab sessions.
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS api
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg git ca-certificates util-linux && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app /app
WORKDIR /app/apps/api
ENV NODE_ENV=production
# As the image's unprivileged user, like the native API (ADR 0265); a new storage volume takes this owner,
# and so does the erasure log's (ADR 0316).
RUN install -d -o node -g node /var/lib/academy/storage /var/lib/academy/erasure-log
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]

# The web app, as the image's unprivileged user; it writes its cache into .next.
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS web
WORKDIR /app
COPY --from=build --chown=node:node /app /app
WORKDIR /app/apps/web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
