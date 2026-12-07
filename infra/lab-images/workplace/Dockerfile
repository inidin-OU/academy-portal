# The workplace lab (ADR 0549): a small office in the browser (mail, calendar, contacts, files) and an
# assistant whose tool calls are visible. One Node process with SQLite; scenarios are YAML files.
FROM node:26-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc
WORKDIR /opt/workplace
# yaml 2.9.1 (the version in the portal's lockfile) and, for H6, LangGraph.js as the owner approved it on
# 03.12.2026 (ADR 0555): @langchain/langgraph 1.7.5, @langchain/core 1.4.2, @langchain/openai 1.8.4, zod 4.6.6;
# every package of the tree pinned with its checksum in package-lock.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY app ./app
COPY ui ./ui
COPY scenarios ./scenarios
COPY workplace /usr/local/bin/workplace
RUN chmod 0755 /usr/local/bin/workplace && mkdir -p /work && chmod 1777 /work
# LangChain's tracing (LangSmith) off: nothing of a run goes anywhere but the agent log.
ENV LANGCHAIN_TRACING_V2=false LANGSMITH_TRACING=false
