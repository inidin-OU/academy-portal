# The people-ldap connector (ADR 0063) as a container. Build from the repository root:
#   docker build -f connectors/people-ldap/Dockerfile -t academy-connector-people-ldap .
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS build
WORKDIR /repo
# Node 26 ships no corepack: it comes from npm, at the version scripts/release/pack.mjs pins (COREPACK).
RUN npm install -g --no-audit --no-fund corepack@0.36.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/connector-protocol/package.json packages/connector-protocol/
COPY packages/connector-sdk/package.json packages/connector-sdk/
COPY connectors/people-ldap/package.json connectors/people-ldap/
RUN pnpm install --frozen-lockfile --filter "@academy/connector-people-ldap..."
COPY packages/connector-protocol packages/connector-protocol
COPY packages/connector-sdk packages/connector-sdk
COPY connectors/people-ldap connectors/people-ldap
RUN pnpm --filter @academy/connector-people-ldap build

FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
WORKDIR /app
COPY --from=build /repo/connectors/people-ldap/dist/main.js ./main.js
USER node
CMD ["node", "main.js"]
