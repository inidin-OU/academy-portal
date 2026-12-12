# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the limits from the machine
# (deploy/sizing.sh), the secrets, and the native installation: the API's settings, the system's
# packages, the Docker engine for the modules, the daily security updates, Node, the closed start and
# the relay's settings, then the first update (deploy/update.sh).

# ── Limits from the machine ─────────────────────────────────────────────

sizing() {
  log "Limits from this machine (deploy/sizing.sh → $SIZING_FILE)"
  # The console and the website usually run beside the portal (their own installers): their share stays
  # free. SIZING_ROLES names other neighbours (portal alone: SIZING_ROLES=portal).
  local roles=$ROLES
  has_role rtc || has_role turn || roles=${SIZING_ROLES:-portal,admin,web}
  # Docker brings its own database on this machine.
  [ "${INSTALL_MODE:-}" != docker ] || roles=portal,admin,db
  "$here/deploy/sizing.sh" --roles "$roles" --modules "${MODULES:-}" --out "$SIZING_FILE"
  grep -E '^(MEM_TOTAL_MB|CPUS|BUDGET_MB|API_MEMORY_MAX|PG_SHARED_BUFFERS|PG_MAX_CONNECTIONS|REDIS_MAXMEMORY|LAB_PARALLEL_RUNS)=' "$SIZING_FILE" | paste -sd ' '
  # shellcheck disable=SC1090
  . "$SIZING_FILE"
}

# ── Secrets ─────────────────────────────────────────────────────────────

secrets() {
  JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
  KMS_MASTER_KEY=$(openssl rand -base64 32 | tr -d '\n')
  # The shared keys (ADR 0442, 0481), never the master key: natively the console's files in
  # /etc/academy/keys, which the API's unit reads (shared_keys_ready). Only Docker, with the console
  # beside it as before, makes them here, for its api.env.
  if [ "$INSTALL_MODE" = docker ]; then
    [ -n "${CONSOLE_KMS_KEY:-}" ] || CONSOLE_KMS_KEY=$(openssl rand -base64 32 | tr -d '\n')
    [ -n "${MAIL_SETTINGS_KEY:-}" ] || MAIL_SETTINGS_KEY=$(openssl rand -base64 32 | tr -d '\n')
  fi
  IDENTITY_PEPPER=$(openssl rand -hex 24)
}


# The API's settings; the modules not chosen are switched off with "#<setting>=" (deploy/update.sh
# then leaves them alone).
write_settings() {
  local file=$1 db_url=$2 redis_url=$3 host=$4 storage=$5
  (
    umask 077
    cat > "$file" <<EOF
# The portal API's settings, written by install.sh on $(date -u +%F). docs/configuration.md lists every
# setting; deploy/api.env.example explains the usual ones. Keep a copy of KMS_MASTER_KEY: encrypted
# data can't be read without it. CONSOLE_KMS_KEY and MAIL_SETTINGS_KEY aren't here: the API's unit
# reads them from their files in $KEYS_DIR (the console makes them, ADR 0481).
NODE_ENV=production
# Sign-in by email links and passwords; "dev" (the code's default) is refused in production.
AUTH_MODE=standard
HOST=$host
PORT=4000
LOG_LEVEL=info
DATABASE_URL=$db_url
REDIS_URL=$redis_url
JWT_SECRET=$JWT_SECRET
KMS_MASTER_KEY=$KMS_MASTER_KEY
IDENTITY_PEPPER=$IDENTITY_PEPPER
PUBLIC_WEB_URL=https://$PORTAL_HOST
PUBLIC_API_URL=https://$API_HOST
CORS_ORIGINS=https://$PORTAL_HOST
# The console the support team's mails link to (ADR 0264).
ADMIN_CONSOLE_URL=https://${ADMIN_HOST:-admin.$BASE_DOMAIN}
MAIL_FROM=$MAIL_FROM
ALLOW_SIGNUP=$ALLOW_SIGNUP
STORAGE_DIR=$storage
# The platform's time zone (ADR 0535): set by the API itself for Node and its database sessions. Changing it
# later is a documented operation (docs/time-zones.md).
PLATFORM_TIME_ZONE=${PLATFORM_TIME_ZONE:-Europe/Paris}
EOF
    # Behind the proxy container; code runs on lab nodes only (ADR 0497). Docker
    # has no key files: its api.env holds the shared keys it made (secrets).
    [ "$INSTALL_MODE" = native ] ||
      printf '%s\n' "TRUST_PROXY=loopback,uniquelocal" "CONSOLE_KMS_KEY=$CONSOLE_KMS_KEY" "MAIL_SETTINGS_KEY=$MAIL_SETTINGS_KEY"
    # Modules: each one deploy/update.sh sets up unless switched off here.
    has_module live || echo "#LIVEKIT_URL="
    has_module relay || echo "#RELAY_NODE="
    has_module content || echo "#SCORM_CONTENT_URL="
    has_module git || echo "#GIT_SERVER="
    has_module preview || echo "#PREVIEW_DOMAIN="
    has_module docling || printf '%s\n' "#DOCLING_URL=" "#NAMES_URL="
    # The database server's CA, for the two clients that talk to it and nothing else (ADR 0428).
    [ -z "${DB_CA_FILE:-}" ] || echo "DATABASE_SSL_CA_FILE=$DB_CA_FILE"
    [ -z "${REDIS_CA_FILE:-}" ] || echo "REDIS_TLS_CA_FILE=$REDIS_CA_FILE"
  ) >> "$file"
  chmod 600 "$file"
}

# ── Native ──────────────────────────────────────────────────────────────

native() {
  local family
  family=$(os_family)
  data_folders
  log "System packages ($family)"
  case $family in
    debian | ubuntu) packages_apt ;;
    rhel) packages_dnf ;;
  esac
  bash "$here/deploy/nginx-catch-all.sh"
  auto_updates
  node_runtime
  { has_module lab || has_module git; } && docker_engine
  secrets
  # The database server's part for the portal: roles, extensions, the database, over the network with
  # the admin access (asked for hidden, kept nowhere). Its addresses come back in $CONFIG_DIR/database.env.
  log "The database on $DB_HOST (deploy/db/setup.sh)"
  export DB_HOST DB_PORT DB_NAME DB_SSLMODE DB_CA_FILE DB_ADMIN_USER CONFIG_DIR
  bash "$here/deploy/db/setup.sh" || fail "the database setup failed (above); run it alone again: sudo ./install.sh --db-setup --answers …"
  local db_url relay_url redis_url scheme=redis tls=()
  db_url=$(sed -n 's/^DATABASE_URL=//p' "$CONFIG_DIR/database.env" | tail -1)
  relay_url=$(sed -n 's/^RELAY_DATABASE_URL=//p' "$CONFIG_DIR/database.env" | tail -1)
  [ -n "$db_url" ] || fail "no DATABASE_URL in $CONFIG_DIR/database.env"
  if [ "$REDIS_TLS" = yes ]; then scheme=rediss tls=(--tls); [ -z "${REDIS_CA_FILE:-}" ] || tls+=(--cacert "$REDIS_CA_FILE"); fi
  redis_url="$scheme://${REDIS_USER:-}:$REDIS_PASSWORD@$REDIS_HOST:$REDIS_PORT"
  [ "$(redis_ping "${tls[@]}" -h "$REDIS_HOST" -p "$REDIS_PORT" ${REDIS_USER:+--user "$REDIS_USER"})" = PONG ] ||
    fail "Redis on $REDIS_HOST:$REDIS_PORT doesn't answer${REDIS_TLS:+ over TLS} (REDIS_PASSWORD, REDIS_CA_FILE?)"
  ok "Redis: $REDIS_HOST:$REDIS_PORT answers"
  install -d -m 755 "$(dirname "$APP_DIR")" "$APP_DIR" "$APP_DIR/releases"
  log "Settings ($ENV_FILE)"
  write_settings "$ENV_FILE" "$db_url" "$redis_url" 127.0.0.1 /var/lib/academy/storage
  install -d -m 755 /var/lib/academy
  install -d -m 750 /var/lib/academy/storage
  # The erasure log's copy outside the database and the files (ADR 0316).
  install -d -m 700 /var/lib/academy/erasure-log
  units
  bash "$here/deploy/provision.sh" || warn "the units' limits could not be set (deploy/provision.sh)"
  network_settings
  log "First update (deploy/update.sh: build here, deliver to $APP_DIR, migrate, start)"
  bash "$here/deploy/update.sh" "$(git -c safe.directory="$here" -C "$here" rev-parse HEAD)" ||
    fail "the first update didn't go through (above). Fix it and run: sudo deploy/update.sh"
  [ "$BETA_MODE" != yes ] || closed_start "$db_url"
  if has_module relay && [ -n "$relay_url" ]; then
    relay_settings "$relay_url"
    # Its companion starts it (deploy/update.sh sees the release runs and sets up what is beside it).
    bash "$here/deploy/update.sh" || warn "the relay's companion didn't run (above): sudo deploy/update.sh"
  fi
}



# Redis's answer to a ping, through whichever client the system packages brought: redis-cli (Debian's
# redis-tools, RHEL 9's redis) or valkey-cli (RHEL 10's valkey, which names it redis-cli only with
# valkey-compat-redis). The password goes in the environment, under the names of both, never on the
# command line.
redis_ping() {
  local cli
  cli=$(command -v redis-cli || command -v valkey-cli) || { echo "neither redis-cli nor valkey-cli is installed"; return 0; }
  REDISCLI_AUTH=$REDIS_PASSWORD VALKEYCLI_AUTH=$REDIS_PASSWORD timeout 10 "$cli" --no-auth-warning "$@" ping 2>&1
}

# The beta mode on (ADR 0401) in a database the migrations just made: people sign up only with a beta
# code from the admin console until a platform administrator switches it off there. Only where no
# account exists yet and the database has no beta mode of its own: a mode set before stays. Natively
# over the network as the portal's role, the password in the environment, never on a command line;
# with Docker in its own database container ("closed_start docker <compose …>"), as its superuser,
# the way the installation sets up the portal's role there, with the operator's tables wherever they
# are (the portal's schema, or the console's once it is installed beside it).
closed_start() {
  local url=$1 rest user password answer
  local sql="insert into platform_settings (key, value) select 'betaMode', 'true'::jsonb where not exists (select 1 from accounts) on conflict (key) do nothing returning key"
  if [ "$url" = docker ]; then
    shift
    answer=$("$@" exec -T postgres psql -X -v ON_ERROR_STOP=1 -qtA -U postgres -d academy -c "set search_path = public, platform" -c "$sql" 2>&1)
  else
    rest=${url#postgres://}
    user=${rest%%:*} rest=${rest#*:}
    password=${rest%%@*}
    answer=$(PGPASSWORD=$password PGUSER=$user PGHOST=$DB_HOST PGPORT=$DB_PORT PGDATABASE=$DB_NAME PGSSLMODE=$DB_SSLMODE PGSSLROOTCERT=${DB_CA_FILE:-} PGCONNECT_TIMEOUT=10 PGAPPNAME=academy-portal-install psql -X -v ON_ERROR_STOP=1 -qtA -c "$sql" 2>&1)
  fi || { warn "the beta mode could not be switched on: switch it on in the admin console before you give out the portal's address"; printf '%s\n' "$answer" | head -3 >&2; return 0; }
  if [ "$answer" = betaMode ]; then echo "beta mode on: signups only with a beta code until you switch it off in the admin console"
  else echo "beta mode: left as the database has it"; fi
}

# The live relay on the portal's machine (ADR 0334: browsers talk only to the installation's servers): its
# database address from deploy/db/setup.sh, a node key of its own (made once by the release's relay),
# the database server's CA. deploy/update.sh's companion then starts it.
RELAY_CONF=/etc/academy/relay.env
relay_settings() {
  local url=$1 key region zone release=$APP_DIR/current
  [ -f "$release/apps/relay/dist/main.js" ] || { warn "relay: the release in $release has no apps/relay: not set up"; return 0; }
  log "Live relay"
  # The node's key stays: the platform knows the relay by it.
  key=$(grep -E '^RELAY_NODE_KEY=.' "$RELAY_CONF" 2>/dev/null | head -1 || true)
  [ -n "$key" ] || key=$(node "$release/apps/relay/dist/main.js" keygen | grep -E '^RELAY_NODE_KEY=.' | head -1) ||
    { warn "relay: no node key could be made: not set up"; return 0; }
  [ -n "$key" ] || { warn "relay: no node key could be made: not set up"; return 0; }
  region=$(sed -n 's/^REGION=//p' "$ENV_FILE" 2>/dev/null | tail -1 || true)
  # The relay counts in the API's platform zone (ADR 0535).
  zone=$(sed -n 's/^PLATFORM_TIME_ZONE=//p' "$ENV_FILE" 2>/dev/null | tail -1 || true)
  install -d -m 755 "$(dirname "$RELAY_CONF")"
  (
    umask 077
    # Each line its own printf: a "\n" inside an argument to %s stays two characters.
    {
      printf 'RELAY_NODE_NAME=main\nRELAY_REGION=%s\nRELAY_PUBLIC_URL=wss://relay.%s\n%s\nRELAY_DATABASE_URL=%s\n' \
        "$(printf '%s' "${region:-eu}" | tr 'A-Z_' 'a-z-')" "$BASE_DOMAIN" "$key" "$url"
      [ -z "${DB_CA_FILE:-}" ] || printf 'RELAY_DATABASE_SSL_CA_FILE=%s\n' "$DB_CA_FILE"
      printf 'RELAY_HOST=127.0.0.1\nRELAY_PORT=4180\nRELAY_CAPACITY=50\n'
      printf 'PLATFORM_TIME_ZONE=%s\n' "${zone:-Europe/Paris}"
    } > "$RELAY_CONF.new"
  )
  mv "$RELAY_CONF.new" "$RELAY_CONF"
  key=""
  echo "relay: settings in $RELAY_CONF (wss://relay.$BASE_DOMAIN)"
}



packages_apt() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git openssl tar xz-utils util-linux nginx certbot python3-certbot-nginx ffmpeg postgresql-common redis-tools >/dev/null
  # Under memory pressure systemd-oomd stops a service in academy.slice first (deploy/provision.sh).
  apt-get install -y -qq systemd-oomd >/dev/null 2>&1 && systemctl enable -q --now systemd-oomd 2>/dev/null || warn "systemd-oomd isn't there: the kernel alone stops a process that runs out of memory"
  # psql and pg_dump of PostgreSQL 18 (the database server's; an older pg_dump can't dump it): from the
  # PostgreSQL project's repository (PGDG) where the distribution has none (Debian 13, 12, Ubuntu 24.04).
  if ! apt-cache show postgresql-client-18 >/dev/null 2>&1; then
    /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  fi
  apt-get install -y -qq postgresql-client-18 >/dev/null
  systemctl enable --now nginx >/dev/null
  # The firewall lets the web in (ufw, when it filters; certbot needs port 80 too).
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null; fi
}


# The major version of a RHEL-like system: 9 or 10.
el_version() { . /etc/os-release; echo "${VERSION_ID%%.*}"; }

packages_dnf() {
  local kv=redis
  # RHEL 10 has Valkey, Redis's open fork, in Redis's place; the API speaks to it as to Redis.
  [ "$(el_version)" -ge 10 ] && kv=valkey
  epel || fail "EPEL could not be installed (above): certbot and ffmpeg-free come from it"
  # EPEL's ffmpeg-free needs CodeReady Builder (crb on AlmaLinux and Rocky), which is off by default.
  dnf install -y -q dnf-plugins-core >/dev/null 2>&1 || true
  dnf config-manager --set-enabled crb >/dev/null 2>&1 ||
    { command -v subscription-manager >/dev/null && subscription-manager repos --enable "codeready-builder-for-rhel-$(el_version)-$(uname -m)-rpms" >/dev/null 2>&1; } || true
  # "$kv" brings the client the installer asks Redis with: redis-cli, or valkey-cli on RHEL 10 (redis_ping).
  dnf install -y -q ca-certificates curl git openssl tar xz util-linux nginx certbot python3-certbot-nginx "$kv" ffmpeg-free >/dev/null ||
    dnf install -y -q ca-certificates curl git openssl tar xz util-linux nginx certbot python3-certbot-nginx "$kv" >/dev/null
  command -v ffmpeg >/dev/null || warn "ffmpeg is missing (videos aren't processed): install it, e.g. from RPM Fusion"
  # psql and pg_dump of PostgreSQL 18 (the database server's) from the PostgreSQL project's repository.
  rpm -q pgdg-redhat-repo >/dev/null 2>&1 ||
    dnf install -y -q "https://download.postgresql.org/pub/repos/yum/reporpms/EL-$(el_version)-$(uname -m)/pgdg-redhat-repo-latest.noarch.rpm" >/dev/null
  dnf -qy module disable postgresql >/dev/null 2>&1 || true
  dnf install -y -q postgresql18 >/dev/null
  for b in psql pg_dump pg_restore; do [ -x "/usr/pgsql-18/bin/$b" ] && ln -sfn "/usr/pgsql-18/bin/$b" "/usr/local/bin/$b"; done
  # nginx may hand requests to the services on 127.0.0.1; the firewall lets the web in.
  # Minimal containers may ship the tools without an active SELinux policy.
  if command -v setsebool >/dev/null && { ! command -v selinuxenabled >/dev/null || selinuxenabled; }; then
    setsebool -P httpd_can_network_connect 1
  fi
  if systemctl is-active -q firewalld; then firewall-cmd -q --permanent --add-service=http --add-service=https && firewall-cmd -q --reload; fi
  systemctl enable --now nginx >/dev/null
}



# Docker for the Git area's container (under gVisor, which deploy/install-gvisor.sh sets up on the first
# deploy) and the lab's tunnel: from Docker's own repository on every system, RHEL, Debian and Ubuntu
# alike. Without it the Git area stays off. Learners' code runs on lab nodes (ADR 0497).
docker_engine() {
  command -v docker >/dev/null && systemctl is-active -q docker && return 0
  log "Docker (Git area)"
  case $(os_family) in
    rhel)
      # RHEL 10 keeps the netfilter modules Docker's network needs (br_netfilter, ip_tables, xt_*)
      # in kernel-modules-extra, which a minimal or cloud installation lacks: the one of the running
      # kernel, so they load without a reboot.
      if [ "$(el_version)" -ge 10 ] && ! modinfo br_netfilter >/dev/null 2>&1; then
        dnf install -y -q "kernel-modules-extra-$(uname -r)" >/dev/null 2>&1 || dnf install -y -q kernel-modules-extra >/dev/null 2>&1 || true
        modinfo br_netfilter >/dev/null 2>&1 || warn "the running kernel has no br_netfilter (kernel-modules-extra): reboot into the newest kernel and run sudo $here/deploy/update.sh from this checkout"
      fi
      dnf install -y -q dnf-plugins-core >/dev/null
      dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo >/dev/null
      dnf install -y -q docker-ce docker-ce-cli containerd.io >/dev/null || { warn "Docker could not be installed: the Git area stays off"; return 0; }
      ;;
    debian | ubuntu)
      # Docker's own repository: the distributions' docker.io and runc lag behind (Debian 12 has
      # runc 1.1.5, with open container breakouts such as CVE-2025-31133).
      (
        . /etc/os-release
        install -d -m 755 /etc/apt/keyrings
        curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc && chmod a+r /etc/apt/keyrings/docker.asc &&
          printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' "$(dpkg --print-architecture)" "$ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/docker.list &&
          DEBIAN_FRONTEND=noninteractive apt-get update -qq &&
          DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-ce docker-ce-cli containerd.io >/dev/null
      ) || { warn "Docker could not be installed: the Git area stays off"; return 0; }
      ;;
  esac
  systemctl enable --now docker >/dev/null 2>&1 || { warn "Docker doesn't start (journalctl -u docker): the Git area stays off"; return 0; }
  echo "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)"
}

# Security updates of the operating system by themselves, every day (AUTO_UPDATES=no leaves them
# to you): dnf-automatic with security updates only on RHEL-like systems, unattended-upgrades from
# the security archive on Debian and Ubuntu. They don't restart services or the server: whatever
# runs keeps its old libraries until its next restart (dnf needs-restarting -r, /var/run/reboot-required).
auto_updates() {
  if [ "${AUTO_UPDATES:-yes}" != yes ]; then echo "automatic security updates: off (AUTO_UPDATES=${AUTO_UPDATES})"; return 0; fi
  log "Automatic security updates"
  if command -v dnf >/dev/null; then
    dnf install -y -q dnf-automatic >/dev/null || { warn "dnf-automatic could not be installed: apply security updates by hand"; return 0; }
    local conf=/etc/dnf/automatic.conf
    if [ -f "$conf" ]; then
      sed -i -E 's/^upgrade_type[[:space:]]*=.*/upgrade_type = security/; s/^apply_updates[[:space:]]*=.*/apply_updates = yes/' "$conf"
    fi
    systemctl enable --now dnf-automatic.timer >/dev/null 2>&1 || systemctl enable --now dnf-automatic-install.timer >/dev/null 2>&1 ||
      { warn "dnf-automatic's timer could not be switched on: apply security updates by hand"; return 0; }
    echo "dnf-automatic: security updates every day, applied"
  elif command -v apt-get >/dev/null; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades >/dev/null || { warn "unattended-upgrades could not be installed: apply security updates by hand"; return 0; }
    printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
    systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
    echo "unattended-upgrades: security updates every day"
  fi
}

# Node from nodejs.org, once, unless the system has Node 26 or newer: the version this repository is
# tested with (versions.json, .nvmrc), from an archive with the SHA-256 pinned in deploy/node-release.env.
# After that Node is the server operation's: a later run leaves it alone and deploy/update.sh never
# touches it (ADR 0565).
node_runtime() {
  local major arch dir file sums
  major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
  # An older installer unpacked Node into /usr/local/lib/nodejs, where SELinux keeps services from
  # running it (below): that one is laid out anew too.
  if [ "$major" -lt 26 ] || [ -d /usr/local/lib/nodejs ]; then
    # The version and its archives' SHA-256 pinned in the repository (deploy/node-release.env).
    # shellcheck source=deploy/node-release.env
    . "$here/deploy/node-release.env"
    log "Node.js $NODE_VERSION"
    case $(uname -m) in x86_64) arch=x64 sums=$NODE_SHA256_X64 ;; aarch64) arch=arm64 sums=$NODE_SHA256_ARM64 ;; *) fail "no Node.js build for $(uname -m)" ;; esac
    dir=$(mktemp -d)
    file=node-v$NODE_VERSION-linux-$arch.tar.xz
    curl -fsSL -o "$dir/$file" "https://nodejs.org/dist/v$NODE_VERSION/$file"
    (cd "$dir" && printf '%s  %s\n' "$sums" "$file" | sha256sum -c --quiet -) || fail "the Node.js download doesn't match the SHA-256 pinned in deploy/node-release.env"
    # Node's own builds since 25 need libatomic.so.1 (ADR 0441): the distribution's package.
    if ! ldconfig -p 2>/dev/null | grep -q 'libatomic\.so\.1'; then
      if command -v apt-get >/dev/null; then DEBIAN_FRONTEND=noninteractive apt-get install -y -qq libatomic1 >/dev/null; else dnf install -y -q libatomic >/dev/null; fi ||
        fail "libatomic, which Node $NODE_VERSION needs, can't be installed"
    fi
    # Into /usr/local itself, as nodejs.org lays it out: node lands in /usr/local/bin with SELinux's
    # label for programs (bin_t). Unpacked anywhere else under /usr/local/lib it is labelled a library
    # (lib_t), and a systemd service may then not make the JIT's executable memory: V8 stops at once
    # ("Check failed: 12 == errno", SIGTRAP). An older installation's /usr/local/lib/nodejs goes.
    rm -f /usr/local/bin/node /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
    rm -rf /usr/local/lib/nodejs /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack
    tar -xJf "$dir/$file" -C /usr/local --strip-components=1 --no-same-owner --exclude='*/CHANGELOG.md' --exclude='*/README.md' --exclude='*/LICENSE'
    ! command -v restorecon >/dev/null || restorecon -R /usr/local/bin /usr/local/lib/node_modules /usr/local/include/node /usr/local/share 2>/dev/null || true
    rm -rf "$dir"
    hash -r
  fi
  # The build runs here (ADR 0444) with pnpm through corepack. Node 26 (and a distribution's Node,
  # RHEL 10's for one) comes without corepack: npm brings it, at 0.36.0 (as the console and the website).
  if ! command -v corepack >/dev/null; then
    log "corepack (through npm)"
    npm install -g --silent --no-fund --no-audit corepack@0.36.0 >/dev/null || fail "corepack can't be installed through npm"
    hash -r
  fi
  # Links an older layout and its corepack left in /usr/local/bin (yarn, pnpm, …) point into the
  # removed /usr/local/lib/nodejs; corepack enable would stop at them.
  for f in /usr/local/bin/*; do
    [ -L "$f" ] || continue
    case $(readlink "$f") in /usr/local/lib/nodejs/* | ../lib/nodejs/*) rm -f "$f" ;; esac
  done
  corepack enable
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  echo "node $(node -v), pnpm through corepack ($(cd "$here" && corepack pnpm -v))"
}
