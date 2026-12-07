# Chromium plus its native libraries; the host runners are AlmaLinux without sudo.
# Node exactly as .nvmrc, by its digest (versions.json).
ARG NODE_IMAGE=node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
FROM ${NODE_IMAGE} AS node
FROM mcr.microsoft.com/playwright:v1.59.1-noble@sha256:b0ab6f3cb99aa7803adbc14d9027ec1785fc6e433b97e134e0f8fe61683b6b53
# Node's own builds since 25 need libatomic.so.1 (ADR 0441): from the Node image, which installs it
# (this build has no proxy, so no apt here).
COPY --from=node /usr/lib/x86_64-linux-gnu/libatomic.so.1* /usr/lib/x86_64-linux-gnu/
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENTRYPOINT []
