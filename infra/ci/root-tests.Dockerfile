# The two CI steps that need root (.gitea/workflows/ci.yml): the lab sandbox's strict isolation
# (unshare, setpriv, python3) and the regional failover drill (PostgreSQL 17 server binaries under
# /usr/lib/postgresql/17/bin, run as the postgres user). The Gitea runners run jobs as a normal
# user on the host, so these steps run in this container instead, on the job's checkout and
# node_modules (mounted at the same path).
# Node exactly as .nvmrc, by its digest (versions.json).
ARG NODE_IMAGE=node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
FROM ${NODE_IMAGE} AS node

FROM pgvector/pgvector:0.8.7-pg17@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd
# CI only: a runner's downloads may go through a proxy that drops connections now and then; apt tries a
# failed download again soon instead of giving up.
RUN printf '%s\n' 'Acquire::Retries "20";' 'Acquire::Retries::Delay::Maximum "5";' \
    'Acquire::http::Timeout "10";' 'Acquire::https::Timeout "10";' > /etc/apt/apt.conf.d/80-ci-retries
# libatomic1: Node's own builds since 25 need libatomic.so.1 (ADR 0441).
RUN apt-get update -qq \
  && apt-get install -y -qq --no-install-recommends python3 util-linux procps ca-certificates libatomic1 \
  && (command -v setpriv >/dev/null || apt-get install -y -qq --no-install-recommends setpriv) \
  && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENTRYPOINT []
