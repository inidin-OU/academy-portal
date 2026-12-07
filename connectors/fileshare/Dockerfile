# The file share connector as a container. Build from the repository root:
#   docker build -f connectors/fileshare/Dockerfile -t academy-connector-fileshare .
# Run it where it reaches the share, with the share mounted read-only at /data
# (docker-compose.example.yml, docs/connectors.md).
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS build
WORKDIR /repo
# Node 26 ships no corepack: it comes from npm, at the version scripts/release/pack.mjs pins (COREPACK).
RUN npm install -g --no-audit --no-fund corepack@0.36.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/connector-protocol/package.json packages/connector-protocol/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY connectors/fileshare/package.json connectors/fileshare/
RUN pnpm install --frozen-lockfile --filter "@academy/connector-fileshare..."
COPY packages/connector-protocol packages/connector-protocol
COPY packages/connector-sdk packages/connector-sdk
COPY connectors/fileshare connectors/fileshare
RUN pnpm --filter @academy/connector-fileshare build

FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
WORKDIR /app
COPY --from=build /repo/connectors/fileshare/dist/main.js ./main.js
ENV CONNECTOR_ROOT=/data
USER node
CMD ["node", "main.js"]
