# The Confluence connector as a container. Build from the repository root:
#   docker build -f connectors/confluence/Dockerfile -t academy-connector-confluence .
# Run it at your organisation, or let the portal run it (docs/connectors.md).
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS build
WORKDIR /repo
# Node 26 ships no corepack: it comes from npm, at the version scripts/release/pack.mjs pins (COREPACK).
RUN npm install -g --no-audit --no-fund corepack@0.36.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/connector-protocol/package.json packages/connector-protocol/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY connectors/confluence/package.json connectors/confluence/
RUN pnpm install --frozen-lockfile --filter "@academy/connector-confluence..."
COPY packages/connector-protocol packages/connector-protocol
COPY packages/connector-sdk packages/connector-sdk
COPY connectors/confluence connectors/confluence
RUN pnpm --filter @academy/connector-confluence build

FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
WORKDIR /app
COPY --from=build /repo/connectors/confluence/dist/main.js ./main.js
USER node
CMD ["node", "main.js"]
