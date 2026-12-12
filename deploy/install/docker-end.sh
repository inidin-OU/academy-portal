# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the installation with Docker Compose and
# its update (--update), this machine's roles file and firewall settings (academy-network), and the
# summary at the end.

# ── Docker ──────────────────────────────────────────────────────────────

docker_install() {
  auto_updates
  # The modules need the host (systemd, gVisor, Postfix): with Docker they stay off for now, and code
  # exercises run on lab nodes (docs/install.md).
  [ -z "$MODULES" ] || warn "modules ($MODULES) aren't part of the Docker installation yet: they stay off"
  MODULES=""
  secrets
  # Docker brings its own database: its role's password, made here.
  DB_PASSWORD=$(openssl rand -hex 24)
  local pg_password
  pg_password=$(openssl rand -hex 24)
  # Other programs' Caddy sites (the admin console's admin.caddy); the Caddyfile imports them.
  mkdir -p "$here/deploy/docker/sites"
  local compose=(docker compose --project-directory "$here/deploy/docker" -f "$here/deploy/docker/compose.yml")
  # The images first, before any settings are written: a failed build leaves nothing behind, and
  # install.sh can simply run again. compose needs its variables for the build, from here.
  log "Building the images"
  PORTAL_HOST=$PORTAL_HOST API_HOST=$API_HOST CERT_EMAIL=$CERT_EMAIL POSTGRES_PASSWORD=$pg_password "${compose[@]}" build --pull ||
    fail "the images couldn't be built (above); fix it and run sudo ./install.sh again"
  log "Settings ($here/$DOCKER_ENV)"
  write_settings "$here/deploy/docker/api.env" "postgres://academy_portal:$DB_PASSWORD@postgres:5432/academy" redis://redis:6379 0.0.0.0 /var/lib/academy/storage
  (
    umask 077
    cat > "$here/$DOCKER_ENV" <<EOF
# Docker Compose settings of this installation (install.sh, $(date -u +%F)).
COMPOSE_PROJECT_NAME=academy-portal
PORTAL_HOST=$PORTAL_HOST
API_HOST=$API_HOST
CERT_EMAIL=$CERT_EMAIL
POSTGRES_PASSWORD=$pg_password
EOF
  )
  log "Database academy, role academy_portal (no superuser, ADR 0263)"
  "${compose[@]}" up -d --wait postgres redis
  sed -e "s/{{role}}/academy_portal/g" -e "s/{{password}}/$DB_PASSWORD/g" -e "s/{{database}}/academy/g" -e "s/{{old}}//g" "$here/deploy/db/database-role.sql" |
    "${compose[@]}" exec -T postgres psql -v ON_ERROR_STOP=1 -q -1 -U postgres -d academy >/dev/null
  log "Migrations"
  "${compose[@]}" run --rm --no-deps api node dist/db/migrate-cli.js
  # Closed before anyone can reach it, as natively (closed_start).
  [ "$BETA_MODE" != yes ] || closed_start docker "${compose[@]}"
  log "Starting"
  "${compose[@]}" up -d --wait
  docker_health
  # Finished: --update takes it from here. Without this file an installation stopped half-way.
  date -u +%FT%TZ > "$here/deploy/docker/.installed"
}

docker_health() {
  local i
  for i in $(seq 1 30); do
    if curl -fsS -o /dev/null --max-time 5 "https://$API_HOST/healthz" && curl -fsS -o /dev/null --max-time 10 "https://$PORTAL_HOST/"; then
      echo "https://$PORTAL_HOST and https://$API_HOST answer"
      return 0
    fi
    sleep 4
  done
  warn "https://$PORTAL_HOST or https://$API_HOST doesn't answer yet (certificates? docker compose logs proxy)"
}

docker_update() {
  local older=${1:-}
  [ -f "$here/$DOCKER_ENV" ] || fail "no Docker installation here ($here/$DOCKER_ENV); a native one updates with deploy/update.sh"
  # shellcheck disable=SC1090
  set -a; . "$here/$DOCKER_ENV"; set +a
  mkdir -p "$here/deploy/docker/sites"
  local compose=(docker compose --project-directory "$here/deploy/docker" -f "$here/deploy/docker/compose.yml")
  # This checkout's HEAD, never pulled or fetched here (ADR 0481): git pull --ff-only first. Compared with
  # origin/main as that pull left it; the Git server isn't reached, so no credentials are asked.
  local behind
  if git -C "$here" rev-parse -q --verify refs/remotes/origin/main > /dev/null; then
    git -C "$here" merge-base --is-ancestor HEAD origin/main || fail "HEAD isn't on origin/main"
    behind=$(git -C "$here" rev-list --count HEAD..origin/main)
    # Back to an earlier commit only on purpose (--older): the database stays as the newer release migrated it.
    if [ "$behind" != 0 ] && [ -z "$older" ]; then
      fail "this checkout is $behind commits behind origin/main: git pull first (to go back to it on purpose: --update --older)"
    fi
    [ "$behind" = 0 ] || warn "going back $behind commits: the database stays as the newer release migrated it"
  else
    warn "no origin/main in this checkout to compare with: deploying the checkout as it is"
  fi
  log "Deploying $(git -C "$here" log -1 --format='%h %s')"
  # An installation from before on PostgreSQL 17: its database copied into PostgreSQL 18 once (ADR 0622).
  docker_pg18_move "${compose[@]}" || fail "the database couldn't be moved to PostgreSQL 18 (above): nothing else was changed"
  # The images' patch releases (postgres, redis, caddy) and the base images' security fixes.
  "${compose[@]}" pull --quiet --ignore-buildable
  "${compose[@]}" build --pull
  log "Migrations"
  "${compose[@]}" run --rm --no-deps api node dist/db/migrate-cli.js
  "${compose[@]}" up -d --wait
  docker_health
  [ -e "$here/deploy/docker/.installed" ] || date -u +%FT%TZ > "$here/deploy/docker/.installed"
}

# ── The release tools ───────────────────────────────────────────────────


roles_env() {
  cat <<EOF
# Written by install.sh: the private addresses; academy-network makes this machine's firewall from it.
# Root only. Spaces between addresses.
ACADEMY_ROLES="$ROLES"
THIS_ADDR=$THIS_ADDR
PORTAL_ADDRS="$PORTAL_ADDRS"
ADMIN_ADDRS="${ADMIN_ADDRS:-}"
WEB_ADDRS="${WEB_ADDRS:-}"
DB_ADDRS="${DB_ADDRS:-}"
LAB_ADDRS="${LAB_ADDRS:-}"
# Only for the server status (ADR 0446): live servers, and any other server as role[,role]@address.
LIVE_ADDRS="${LIVE_ADDRS:-}"
# Media servers (ADR 0480): their ports when not LiveKit's defaults, and a media cluster's own Redis on
# the database server (RTC_REDIS_PORT, open to RTC_ADDRS only).
RTC_ADDRS="${RTC_ADDRS:-}"
RTC_TCP_PORTS="${RTC_TCP_PORTS:-}"
RTC_UDP_PORTS="${RTC_UDP_PORTS:-}"
RTC_REDIS_PORT=${RTC_REDIS_PORT:-}
MONITOR_SERVERS="${MONITOR_SERVERS:-}"
ADMIN_SSH_FROM="${ADMIN_SSH_FROM:-}"
SSH_PORT=${SSH_PORT:-22}
# How lab nodes reach the portal (ADR 0213): internal (the private network, the door with TLS) or wireguard.
LAB_NODES=${LAB_NODES:-internal}
EOF
}

# roles.env and the firewall tool (academy-network: check, then apply, then confirm from a new SSH
# session). The admin console's installer, which runs first (ADR 0449), may have written roles.env
# already: its roles and addresses stay, this machine's roles are added, and what was answered now
# wins. The firewall tool is the console's.
network_settings() {
  local key old r roles
  install -d -m 755 "$(dirname "$ROLES_FILE")"
  for key in ADMIN_ADDRS WEB_ADDRS LIVE_ADDRS MONITOR_SERVERS RTC_ADDRS RTC_TCP_PORTS RTC_UDP_PORTS RTC_REDIS_PORT; do
    [ -z "${!key:-}" ] || continue
    old=$(sed -n "s/^$key=//p" "$ROLES_FILE" 2>/dev/null | tail -1 | tr -d "\"'" || true)
    printf -v "$key" '%s' "$old"
  done
  roles=$(sed -n 's/^ACADEMY_ROLES=//p' "$ROLES_FILE" 2>/dev/null | tail -1 | tr -d "\"'" | tr ',' ' ' || true)
  # LiveKit beside the portal (the module live) is a media server too: academy-network (version 3, the
  # console's) opens its ports. An older one would refuse the role: then it waits for the console's update.
  local extra=""
  if has_role portal && has_module live; then
    if [ "$( [ -x /usr/local/sbin/academy-network ] && /usr/local/sbin/academy-network version 2>/dev/null || echo 0)" -ge 3 ] 2>/dev/null; then extra=rtc
    else warn "LiveKit's ports need academy-network 3 (the admin console's update): then sudo deploy/update.sh names the role rtc"; fi
  fi
  for r in ${ROLES//,/ } $extra; do case " $roles " in *" $r "*) ;; *) roles="${roles:+$roles }$r" ;; esac; done
  ( umask 077; ROLES=$roles roles_env > "$ROLES_FILE.new" )
  mv "$ROLES_FILE.new" "$ROLES_FILE"
  # The firewall tool is the console's, which is installed first (ADR 0449): only its presence is checked here,
  # except on a media server or a TURN server, which have no console (lab_network_tool).
  if has_role rtc || has_role turn; then
    lab_network_tool
  else
    [ -x /usr/local/sbin/academy-network ] || warn "no academy-network in /usr/local/sbin: install the admin console first (it puts the firewall tool there)"
  fi
  echo "network: $ROLES_FILE; the firewall: sudo academy-network check, then apply, then confirm from a new SSH session"
}

# A media or TURN server has no admin console to bring the firewall tool (the console's ADR 0007, as for
# sizing.sh and provision.sh; lab nodes bring their own copy, ADR 0497): this repository's
# deploy/academy-network, byte for byte the console's, goes into
# /usr/local/sbin when the one there has a lower version (or none).
lab_network_tool() {
  local have want dest=${ACADEMY_NETWORK_TOOL:-/usr/local/sbin/academy-network}
  want=$(bash "$here/deploy/academy-network" version 2>/dev/null || echo 0)
  have=$( [ -x "$dest" ] && "$dest" version 2>/dev/null || echo 0)
  [[ $have =~ ^[0-9]+$ ]] || have=0
  [[ $want =~ ^[0-9]+$ ]] || { warn "deploy/academy-network gives no version: the firewall tool isn't installed"; return 0; }
  if [ "$want" -gt "$have" ]; then
    install -m 0755 "$here/deploy/academy-network" "$dest"
    echo "academy-network $want in $(dirname "$dest")"
  fi
}

# ── At the end ──────────────────────────────────────────────────────────

summary() {
  log "Installed (role: $ROLES)"
  [ -z "$CI_TEST" ] || warn "CI TEST installation: DNS, Let's Encrypt and mail server checks were skipped" 2>&1
  echo "Limits:      $SIZING_FILE (deploy/sizing.sh, from ${MEM_TOTAL_MB:-?} MB and ${CPUS:-?} CPUs; deploy/provision.sh)"
  [ -z "${TOO_SMALL:-}" ] || warn "The machine is small for its role: $TOO_SMALL" 2>&1
  if has_role turn; then
    cat <<EOF
TURN server: turns:$TURN_HOST:5349 and turn:$TURN_HOST:3478 (coturn); logs: journalctl -u coturn
Settings:    /etc/academy/turnserver.conf; the secret for the console: sudo cat /etc/academy/turn-secret
Updates:     git pull, then this installer again with the same answers (the secret stays)
Network:     $ROLES_FILE; the firewall: sudo academy-network check, then apply, then confirm from a new SSH session
Status:      $( [ -n "${HOST_PROBE_CLIENT_CERT:-}" ] && echo "the console's host probe on $THIS_ADDR:9100; on the console's server, add $THIS_ADDR to LIVE_ADDRS in /etc/academy/roles.env, then sudo deploy/update.sh there" || echo "no host probe (HOST_PROBE_CLIENT_CERT): run the installer again with it for the console's server status" )

Next, in the admin console (Operations → Live → RTC targets; docs/rtc-servers.md):
- Add a TURN server: turns:$TURN_HOST:5349?transport=tcp,turn:$TURN_HOST:3478?transport=udp
  and the secret above as its static auth secret; state active.
EOF
    return 0
  fi
  if has_role rtc; then
    local key
    key=$(sed -n 's/^\([A-Za-z0-9_-]*\): .*/\1/p' /etc/academy/livekit-keys 2>/dev/null | head -1 || true)
    cat <<EOF
Media server: https://$RTC_HOST (LiveKit $(sed -n 's/^VERSION=//p' "$here/deploy/install-livekit.sh")); logs: journalctl -u livekit
Settings:    /etc/academy/livekit.yaml; key and secret for the console: sudo cat /etc/academy/livekit-keys (key ${key:-?})
Cluster:     ${RTC_REDIS_ADDRESS:-none (a server alone)}$( [ -z "${RTC_REDIS_ADDRESS:-}" ] || echo "; a further server takes a copy of /etc/academy/livekit-keys as RTC_KEYS_FILE" )
Updates:     git pull, then this installer again with the same answers (LiveKit's version moves with the checkout)
Network:     $ROLES_FILE; the firewall: sudo academy-network check, then apply, then confirm from a new SSH session
Status:      $( [ -n "${HOST_PROBE_CLIENT_CERT:-}" ] && echo "the console's host probe on $THIS_ADDR:9100; on the console's server, add $THIS_ADDR to LIVE_ADDRS in /etc/academy/roles.env, then sudo deploy/update.sh there" || echo "no host probe (HOST_PROBE_CLIENT_CERT): run the installer again with it for the console's server status" )

Next, in the admin console (Operations → Live → RTC targets; docs/rtc-servers.md):
- Add a LiveKit target: wss://$RTC_HOST (or the cluster's address behind its load balancer), the API
  address https://$RTC_HOST, the key and the secret above; state active.
- Moving from another media server: set the old target to draining. Its running sessions stay there,
  new ones come here; once it has no rooms left, switch it off.
EOF
    return 0
  fi
  cat <<EOF
Portal:      https://$PORTAL_HOST
API:         https://$API_HOST
Modules:     ${MODULES:-none}
$( [ "$INSTALL_MODE" = native ] && echo "Data:        ${DATA_DIR:-on the system disk (no DATA_DIR)}$( [ -z "${DATA_DIR:-}" ] || echo "; sudo academy-data-dir status" )" )
$( [ "$INSTALL_MODE" = native ] && printf 'Settings:    %s, %s (root only)\nKeys:        %s (shared with the console; root only)\nRuntime:     %s/current (releases/<commit>; built in %s)\nDatabase:    %s:%s/%s (its dumps before a migration in %s)\nUpdates:     sudo git -C %s pull --ff-only && sudo %s/deploy/update.sh   (back: sudo %s/deploy/update.sh rollback)\nLogs:        journalctl -u Academy-api -u academy-portal' "$ENV_FILE" "$CONFIG_DIR" "$KEYS_DIR" "$APP_DIR" "$here" "$DB_HOST" "$DB_PORT" "$DB_NAME" "$BACKUP_DIR" "$here" "$here" "$here" || printf 'Settings:    %s/deploy/docker/api.env and %s (root only)\nUpdates:     sudo git -C %s pull --ff-only && sudo %s/install.sh --update\nLogs:        docker compose -f deploy/docker/compose.yml logs' "$here" "$here/$DOCKER_ENV" "$here" "$here")

Keep a copy of KMS_MASTER_KEY from the settings$( [ "$INSTALL_MODE" = native ] && echo " and of $KEYS_DIR (the console's keys)" || echo " and of CONSOLE_KMS_KEY and MAIL_SETTINGS_KEY there"): encrypted data can't be read without them.
$( [ "$INSTALL_MODE" = native ] && echo "Network:     $ROLES_FILE; the firewall: sudo academy-network check, then apply, then confirm from a new SSH session" )
$( [ "$INSTALL_MODE" = native ] && echo "Next:        in the admin console's checkout sudo ./install.sh --db-setup and --portal-settings, then the website (its install.sh)" || echo "Next:        the admin console beside it, from its own checkout (https://github.com/inidin-OU/academy-admin): sudo ./install.sh --docker" )

Still to do by hand (docs/install.md, "After the installation"):
- The platform's team signs in to the admin console, not here (ADR 0449, 0450).$( [ "$BETA_MODE" = yes ] && printf '
  The portal starts closed: people register with a beta code from the admin console; open the
  signups there (Settings, beta mode off) once mail, codes and the demo are set up.' )
- In the admin console: the operator's data, the legal texts (Termly ids: imprint, privacy, terms, withdrawal), the mail provider, prices.
- Payments: the platform's Stripe account in its settings; the portal registers its webhook itself.
- Sign-in with Google, Microsoft or GitHub: OAuth apps with https://$API_HOST/v1/auth/oauth/<provider>/callback.
EOF
}
