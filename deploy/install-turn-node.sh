#!/usr/bin/env bash
# Our own TURN server (ADR 0484): coturn, the role turn of install.sh, on a machine of its own. Live rooms
# without the media server (peer to peer) relay their audio and video through it; browsers never see each
# other's address and ask no outside server (the portal's ADR 0336). The admin console names it as a TURN
# target (Operations → Live → RTC targets) with the secret made here; the API hands each person
# short-lived credentials signed with it. Run by install.sh with its answers in the environment; run again
# to repair or update (the secret stays).
#
#   TURN_HOST        this server's DNS name (its certificate, turns:), e.g. turn.academy.example.com
#   CERT_EMAIL       for Let's Encrypt
#   TURN_PUBLIC_IP   this server's public address, when it isn't on an interface (behind NAT)
#
# Files: /etc/academy/turnserver.conf (coturn's settings, root and coturn's group), /etc/academy/turn-secret
# (the static-auth-secret for the console, root only), /etc/academy/turn-certs/ (the certificate, copied
# there by certbot's deploy hook). Nothing here prints the secret.
set -euo pipefail
# A failure inside $( … ) stops that one too.
shopt -s inherit_errexit

CONF=${TURN_CONF:-/etc/academy/turnserver.conf}
SECRET=${TURN_SECRET_FILE:-/etc/academy/turn-secret}
CERTS=${TURN_CERTS:-/etc/academy/turn-certs}
HOOK=${TURN_HOOK:-/etc/letsencrypt/renewal-hooks/deploy/academy-coturn.sh}
SYSTEMD_DIR=${SYSTEMD_DIR:-/etc/systemd/system}
RELAY_MIN=${TURN_RELAY_MIN:-49152}
RELAY_MAX=${TURN_RELAY_MAX:-65535}
CHANGED=""

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

host_re='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
ip_re='^[0-9]{1,3}(\.[0-9]{1,3}){3}$'

check_answers() {
  [[ ${TURN_HOST:-} =~ $host_re ]] || fail "TURN_HOST is this server's DNS name (e.g. turn.academy.example.com), not \"${TURN_HOST:-}\""
  [ -z "${TURN_PUBLIC_IP:-}" ] || [[ $TURN_PUBLIC_IP =~ $ip_re ]] || fail "TURN_PUBLIC_IP is an IPv4 address, not \"$TURN_PUBLIC_IP\""
  [[ $RELAY_MIN =~ ^[0-9]+$ && $RELAY_MAX =~ ^[0-9]+$ ]] && [ "$RELAY_MIN" -ge 1024 ] && [ "$RELAY_MAX" -le 65535 ] && [ "$RELAY_MIN" -lt "$RELAY_MAX" ] ||
    fail "the relay ports are a range from 1024 to 65535 (TURN_RELAY_MIN, TURN_RELAY_MAX)"
}

# The group coturn runs as: Debian's turnserver, EPEL's coturn.
coturn_group() {
  local g
  for g in turnserver coturn; do getent group "$g" >/dev/null 2>&1 && { echo "$g"; return 0; }; done
  echo root
}

# The static-auth-secret: kept from an earlier run, else made here. The console's TURN target takes it.
turn_secret() {
  if [ ! -s "$SECRET" ]; then
    (umask 077 && openssl rand -hex 32 > "$SECRET.new") && mv -f "$SECRET.new" "$SECRET"
    chmod 600 "$SECRET"
    say "secret: made, in $SECRET"
  fi
  TURN_SECRET=$(tr -d '\r\n' < "$SECRET")
  [[ $TURN_SECRET =~ ^[A-Za-z0-9]{32,200}$ ]] || fail "$SECRET holds no secret of letters and digits (32 or more)"
}

# Where a relay may never go: the private network and every other address that isn't the internet
# (loopback, link-local, carrier-grade NAT, multicast, the reserved ranges). Without this list, anyone
# with a credential could reach the portal's, the database's and the lab's ports through the relay.
DENIED_PEERS=(
  0.0.0.0-0.255.255.255 10.0.0.0-10.255.255.255 100.64.0.0-100.127.255.255 127.0.0.0-127.255.255.255
  169.254.0.0-169.254.255.255 172.16.0.0-172.31.255.255 192.0.0.0-192.0.0.255 192.0.2.0-192.0.2.255
  192.88.99.0-192.88.99.255 192.168.0.0-192.168.255.255 198.18.0.0-198.19.255.255 198.51.100.0-198.51.100.255
  203.0.113.0-203.0.113.255 224.0.0.0-255.255.255.255
  ::1 64:ff9b::-64:ff9b::ffff:ffff ::ffff:0.0.0.0-::ffff:255.255.255.255 100::-100::ffff:ffff:ffff:ffff
  2001::-2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff 2002::-2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff
  fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
  ff00::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
)

conf() {
  local p
  cat <<EOF
# Written by deploy/install-turn-node.sh (ADR 0484); it writes it again on its next run.
listening-port=3478
tls-listening-port=5349
min-port=$RELAY_MIN
max-port=$RELAY_MAX
realm=$TURN_HOST
server-name=$TURN_HOST
# Short-lived credentials only, signed by the API with this secret (TURN REST, use-auth-secret).
use-auth-secret
static-auth-secret=$TURN_SECRET
fingerprint
cert=$CERTS/fullchain.pem
pkey=$CERTS/privkey.pem
no-tlsv1
no-tlsv1_1
# Browsers relay UDP; no TCP relays, no multicast, no console of coturn's own.
no-tcp-relay
no-multicast-peers
no-cli
# A credential holds for one person, a handful of relays, never the whole server.
user-quota=12
total-quota=2400
stale-nonce=600
no-stdout-log
syslog
EOF
  [ -z "${TURN_PUBLIC_IP:-}" ] || printf 'external-ip=%s\n' "$TURN_PUBLIC_IP"
  for p in "${DENIED_PEERS[@]}"; do printf 'denied-peer-ip=%s\n' "$p"; done
}

turn_config() {
  install -d -m 755 "$(dirname "$CONF")"
  conf > "$CONF.new"
  if [ -f "$CONF" ] && cmp -s "$CONF" "$CONF.new"; then rm -f "$CONF.new"; say "settings: $CONF unchanged"; return 0; fi
  chgrp "$(coturn_group)" "$CONF.new" 2>/dev/null || true
  chmod 640 "$CONF.new"
  mv -f "$CONF.new" "$CONF"
  CHANGED=1
  say "settings: $CONF"
}

# coturn reads these settings, not the package's: a drop-in in front of its unit.
turn_unit() {
  local bin dropin="$SYSTEMD_DIR/coturn.service.d/10-academy.conf" new
  bin=$(command -v turnserver || echo /usr/bin/turnserver)
  new=$(printf '# Written by deploy/install-turn-node.sh (ADR 0484).\n[Service]\nExecStart=\nExecStart=%s -c %s --pidfile=\nRestart=always\nRestartSec=3\nLimitNOFILE=65536\n' "$bin" "$CONF")
  if [ ! -f "$dropin" ] || [ "$(cat "$dropin")" != "$new" ]; then
    install -d -m 755 "$(dirname "$dropin")"
    printf '%s\n' "$new" > "$dropin"
    CHANGED=1
  fi
  # Debian's older packages start coturn only with this switch.
  [ ! -f /etc/default/coturn ] || sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
}

# The certificate for turns: (TLS on 5349): certbot's standalone server on port 80, its deploy hook copies
# it for coturn's group and restarts coturn at every renewal.
turn_certificate() {
  local group
  group=$(coturn_group)
  install -d -m 750 "$CERTS"
  chgrp "$group" "$CERTS" 2>/dev/null || true
  install -d -m 755 "$(dirname "$HOOK")"
  cat > "$HOOK" <<EOF
#!/usr/bin/env bash
# Written by deploy/install-turn-node.sh (ADR 0484): the renewed certificate for coturn.
set -euo pipefail
case " \${RENEWED_DOMAINS:-$TURN_HOST} " in *" $TURN_HOST "*) ;; *) exit 0 ;; esac
install -m 640 -g $group "/etc/letsencrypt/live/$TURN_HOST/fullchain.pem" "$CERTS/fullchain.pem"
install -m 640 -g $group "/etc/letsencrypt/live/$TURN_HOST/privkey.pem" "$CERTS/privkey.pem"
systemctl restart coturn || true
EOF
  chmod 755 "$HOOK"
  if [ ! -d "/etc/letsencrypt/live/$TURN_HOST" ]; then
    certbot certonly --standalone -d "$TURN_HOST" --non-interactive --keep-until-expiring ${CERT_EMAIL:+--agree-tos -m "$CERT_EMAIL"} ||
      fail "certbot could not get a certificate for $TURN_HOST (does its DNS name point here, is port 80 open?): see /var/log/letsencrypt"
  fi
  RENEWED_DOMAINS=$TURN_HOST bash "$HOOK"
}

answers_here() {
  local i
  for i in $(seq 1 10); do
    systemctl is-active -q coturn && timeout 5 bash -c 'exec 3<>/dev/tcp/127.0.0.1/3478' 2>/dev/null &&
      timeout 8 openssl s_client -connect 127.0.0.1:5349 -servername "$TURN_HOST" </dev/null 2>/dev/null | grep -q "BEGIN CERTIFICATE" && return 0
    sleep 3
  done
  return 1
}

main() {
  [ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
  check_answers
  log "TURN server $TURN_HOST (ADR 0484)"
  command -v turnserver >/dev/null || fail "coturn isn't installed (install.sh installs it)"
  turn_secret
  turn_config
  turn_unit
  systemctl daemon-reload
  turn_certificate
  systemctl enable -q coturn
  if [ -n "$CHANGED" ] || ! systemctl is-active -q coturn; then systemctl restart coturn; fi
  answers_here || fail "coturn doesn't answer on 3478 and 5349: journalctl -u coturn"
  ok "coturn answers on 3478 (TURN) and 5349 (TURN over TLS)"
}

[ "${BASH_SOURCE[0]}" != "$0" ] || main "$@"
