#!/usr/bin/env bash
# Installs only Academy's domain reconciler. Existing default sites stay intact.
set -euo pipefail
env_file=${1:?API settings file required}
repo=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
node_bin=$(command -v node)
# The keys shared with the console, in their own files after the API's settings (deploy/keys.sh, ADR 0481).
# shellcheck source=deploy/keys.sh
. "$repo/deploy/keys.sh"
if command -v caddy >/dev/null && [ -f /etc/caddy/Caddyfile ]; then
  mkdir -p /etc/caddy/academy-portals
  if ! grep -qxF 'import /etc/caddy/academy-portals/*.caddy' /etc/caddy/Caddyfile; then
    cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-academy-portals
    printf '\nimport /etc/caddy/academy-portals/*.caddy\n' >> /etc/caddy/Caddyfile
    if ! caddy validate --config /etc/caddy/Caddyfile; then
      cp /etc/caddy/Caddyfile.before-academy-portals /etc/caddy/Caddyfile
      exit 1
    fi
    systemctl reload caddy
  fi
elif command -v nginx >/dev/null; then
  if ! command -v certbot >/dev/null; then
    if command -v apt-get >/dev/null; then apt-get update -qq && apt-get install -y certbot;
    elif command -v dnf >/dev/null; then dnf install -y certbot;
    else echo 'Install certbot for portal HTTPS first'; exit 1; fi
  fi
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy /var/lib/academy/portal-acme
  printf '#!/bin/sh\nnginx -t && systemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/academy-portals
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/academy-portals
  # Use the package's renewal timer when present; otherwise provide one explicitly.
  if systemctl cat certbot.timer >/dev/null 2>&1; then
    systemctl enable --now --quiet certbot.timer
  elif systemctl cat certbot-renew.timer >/dev/null 2>&1; then
    systemctl enable --now --quiet certbot-renew.timer
  else
    certbot_bin=$(command -v certbot)
    cat > /etc/systemd/system/academy-portal-renew.service <<EOF
[Unit]
Description=Academy: renew HTTPS certificates with Certbot
[Service]
Type=oneshot
ExecStart=$certbot_bin renew --quiet
EOF
    cat > /etc/systemd/system/academy-portal-renew.timer <<'EOF'
[Unit]
Description=Academy: HTTPS certificate renewal
[Timer]
OnCalendar=*-*-* 00,12:00:00
RandomizedDelaySec=1h
Persistent=true
[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    systemctl enable --now --quiet academy-portal-renew.timer
  fi
else
  echo 'Portal domains require Caddy or nginx'
  exit 1
fi
cat > /etc/systemd/system/academy-portals.service <<EOF
[Unit]
Description=Academy: verify and serve organisation portal domains
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/bin/flock -n /run/academy-portals.lock $node_bin --env-file="$env_file" --env-file="$(key_file CONSOLE_KMS_KEY)" --env-file="$(key_file MAIL_SETTINGS_KEY)" "$repo/apps/api/dist/modules/organisation/portal-cli.js"
TimeoutStartSec=15min
EOF
cat > /etc/systemd/system/academy-portals.timer <<'EOF'
[Unit]
Description=Academy: check portal DNS, HTTPS and expiry
[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
AccuracySec=10s
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now --quiet academy-portals.timer
echo 'portal domains: academy-portals timer installed (DNS and HTTPS checked every two minutes)'

