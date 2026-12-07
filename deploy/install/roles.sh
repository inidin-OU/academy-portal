# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the node roles on machines of their own
# (turn: coturn; rtc: a LiveKit media server), and the portal's units with the settings deploy/update.sh
# reads (/etc/academy-portal-deploy.env).

# ── The node roles on their own machines ────────────────────────────────

# The role turn alone: coturn and certbot (no web server, no Node), its limits, then deploy/install-turn-node.sh.
turn_node() {
  local family
  family=$(os_family)
  log "System packages ($family)"
  # Debian 13 only (checks stop on any other system).
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl openssl nftables coturn certbot >/dev/null
  auto_updates
  bash "$here/deploy/provision.sh" || warn "coturn's limits could not be set (deploy/provision.sh)"
  TURN_HOST=$TURN_HOST CERT_EMAIL=$CERT_EMAIL TURN_PUBLIC_IP=${TURN_PUBLIC_IP:-} \
    bash "$here/deploy/install-turn-node.sh" || fail "the TURN server could not be set up (above); fix it and run the installer again"
}

# The role rtc alone: the packages a media server needs (no Node, no database clients), its limits, then
# deploy/install-rtc-node.sh with the answers.
rtc_node() {
  local family
  family=$(os_family)
  log "System packages ($family)"
  # Debian 13 only (checks stop on any other system).
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl openssl tar nftables nginx certbot python3-certbot-nginx >/dev/null
  systemctl enable --now nginx >/dev/null
  bash "$here/deploy/nginx-catch-all.sh"
  auto_updates
  bash "$here/deploy/provision.sh" || warn "LiveKit's limits could not be set (deploy/provision.sh)"
  RTC_HOST=$RTC_HOST API_HOST=$API_HOST CERT_EMAIL=$CERT_EMAIL RTC_NODE_IP=${RTC_NODE_IP:-} \
    RTC_REDIS_ADDRESS=${RTC_REDIS_ADDRESS:-} RTC_REDIS_TLS=${RTC_REDIS_TLS:-yes} RTC_REDIS_CA_FILE=${RTC_REDIS_CA_FILE:-} \
    RTC_REDIS_PASSWORD_FILE=${RTC_REDIS_PASSWORD_FILE:-} RTC_KEYS_FILE=${RTC_KEYS_FILE:-} \
    bash "$here/deploy/install-rtc-node.sh" || fail "the media server could not be set up (above); fix it and run the installer again"
}

# The API and the web app, each as its own user without rights (ADR 0265), both on 127.0.0.1 behind
# nginx, started from the release in use (INSTALL_DIR, /opt/academy/portal/current); the services
# beside them find them by their working directory. Code runs on the lab nodes (ADR 0497) and git
# through the Git gate, which the services beside them set up.
units() {
  log "Services"
  id academy-portal >/dev/null 2>&1 || useradd --system --home-dir "$INSTALL_DIR" --shell /usr/sbin/nologin academy-portal
  id academy-api >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /var/lib/academy --shell /usr/sbin/nologin academy-api
  chown -R academy-api:academy-api /var/lib/academy/storage
  [ ! -d /var/lib/academy/erasure-log ] || chown -R academy-api:academy-api /var/lib/academy/erasure-log
  chown root:academy-api "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  local node
  node=$(command -v node)
  cat > /etc/systemd/system/Academy-api.service <<EOF
[Unit]
Description=Academy portal API
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=$INSTALL_DIR/apps/api
EnvironmentFile=$ENV_FILE
# The keys shared with the console, from their own files after the settings (deploy/keys.sh, ADR 0481).
EnvironmentFile=$(key_file CONSOLE_KMS_KEY)
EnvironmentFile=$(key_file MAIL_SETTINGS_KEY)
ExecStart=$node dist/main.js
Restart=always
RestartSec=3
# The API closes open connections 15 s after SIGTERM and ends after 25 s at the latest (P6).
KillSignal=SIGTERM
TimeoutStopSec=30
User=academy-api
Group=academy-api
NoNewPrivileges=yes
ProtectSystem=full
ProtectHome=yes
CapabilityBoundingSet=
AmbientCapabilities=

[Install]
WantedBy=multi-user.target
EOF
  cat > /etc/systemd/system/academy-portal.service <<EOF
[Unit]
Description=Academy portal web app
After=network-online.target Academy-api.service
Wants=network-online.target

[Service]
WorkingDirectory=$INSTALL_DIR/apps/web
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
Environment=ACADEMY_INTERNAL_API_URL=http://127.0.0.1:4000
ExecStart=$node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3001
Restart=always
RestartSec=3
# next start ends on SIGTERM with 143: a stop, not a failure.
KillSignal=SIGTERM
TimeoutStopSec=30
SuccessExitStatus=143
User=academy-portal

[Install]
WantedBy=multi-user.target
EOF
  (
    umask 077
    cat > "$DEPLOY_CONFIG" <<EOF
# deploy/update.sh's settings for this installation (install.sh, $(date -u +%F)).
ACADEMY_SERVICES="Academy-api.service academy-portal.service"
ACADEMY_API_URL=http://127.0.0.1:4000
ACADEMY_WEB_URL=http://127.0.0.1:3001
ACADEMY_DOMAIN=$BASE_DOMAIN
ACADEMY_PATH=$(dirname "$node")
ACADEMY_CERT_EMAIL=$CERT_EMAIL
ACADEMY_ENV_FILE=$ENV_FILE
# The update from the checkout into APP_DIR (deploy/app-update.sh).
APP_DIR=$APP_DIR
CONFIG_DIR=$CONFIG_DIR
BACKUP_DIR=$BACKUP_DIR
EOF
    console_backup_settings >> "$DEPLOY_CONFIG"
    # The lab nodes on other machines (their own repository, ADR 0497) join through this server's door on its
    # private address (the default), or through the tunnel (ADR 0213, 0428).
    if has_module lab; then
      if [ "${LAB_NODES:-internal}" = wireguard ]; then
        printf 'ACADEMY_LAB_TUNNEL=on\nACADEMY_LAB_TUNNEL_HOST=%s\n' "$LAB_TUNNEL_HOST" >> "$DEPLOY_CONFIG"
      else
        printf 'ACADEMY_LAB_NODES=internal\nACADEMY_LAB_DOOR_ADDR=%s\n' "${THIS_ADDR:-$(private_address)}" >> "$DEPLOY_CONFIG"
      fi
    fi
  )
  systemctl daemon-reload
  systemctl enable -q Academy-api.service academy-portal.service
}
