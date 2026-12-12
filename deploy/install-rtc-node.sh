#!/usr/bin/env bash
# A LiveKit media server of its own (ADR 0480): the role rtc of install.sh, on a machine without the
# portal. The admin console then names it as an RTC target (Operations → Live → RTC targets, its ADR
# 0010); the portal only talks to the targets the console has (ADR 0477). Run by install.sh with its
# answers in the environment; run again (git pull, then the installer) to update: LiveKit's version moves
# with this checkout (deploy/install-livekit.sh), the settings made here stay.
#
#   RTC_HOST              this server's DNS name; browsers and the API reach it at https:// and wss://
#   API_HOST              the portal API's address: LiveKit reports joins and leaves there (the attendance webhook)
#   CERT_EMAIL            for Let's Encrypt
#   RTC_NODE_IP           this server's public address (default: RTC_HOST's when it is this machine's, else STUN)
# A media cluster (several servers, one room on one of them, LiveKit spreading new rooms by load):
#   RTC_REDIS_ADDRESS     the cluster's own Redis, host:port, never the platform's Redis
#   RTC_REDIS_PASSWORD_FILE   a file with its password (read once, kept only in LiveKit's settings)
#   RTC_REDIS_TLS         yes (the default) or no
#   RTC_REDIS_CA_FILE     the CA of its certificate, when not a public one
#   RTC_KEYS_FILE         a copy of the first server's /etc/academy/livekit-keys: every server of a
#                         cluster has the same key and secret (a token from the API holds on all of them)
#
# Files: /etc/academy/livekit.yaml (LiveKit's settings, root and the group livekit), /etc/academy/livekit-keys
# (the key and secret for the console, root only). Nothing here prints the secret.
set -euo pipefail
# A failure inside $( … ) stops that one too (a refused value never becomes an empty setting).
shopt -s inherit_errexit

here=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
CONF=${RTC_CONF:-/etc/academy/livekit.yaml}
KEYS=${RTC_KEYS:-/etc/academy/livekit-keys}
REDIS_CA_DEST=${RTC_REDIS_CA_DEST:-/etc/academy/rtc-redis-ca.crt}
ROLES_FILE=${ACADEMY_ROLES_FILE:-/etc/academy/roles.env}
CHANGED=""

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

host_re='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
ip_re='^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
keys_re='^[A-Za-z0-9_-]{1,200}: [A-Za-z0-9]{32,200}$'

# The answers, checked before anything changes.
check_answers() {
  [[ ${RTC_HOST:-} =~ $host_re ]] || fail "RTC_HOST is this server's DNS name (e.g. rtc.academy.example.com), not \"${RTC_HOST:-}\""
  [[ ${API_HOST:-} =~ $host_re ]] || fail "API_HOST is the portal API's DNS name (e.g. api.academy.example.com), not \"${API_HOST:-}\""
  [ -z "${RTC_NODE_IP:-}" ] || [[ $RTC_NODE_IP =~ $ip_re ]] || fail "RTC_NODE_IP is an IPv4 address, not \"$RTC_NODE_IP\""
  [ -n "${RTC_REDIS_ADDRESS:-}" ] || return 0
  [[ $RTC_REDIS_ADDRESS =~ ^[A-Za-z0-9.-]{1,253}:[0-9]{1,5}$ ]] || fail "RTC_REDIS_ADDRESS is host:port, not \"$RTC_REDIS_ADDRESS\""
  case ${RTC_REDIS_TLS:-yes} in yes | no) ;; *) fail "RTC_REDIS_TLS is yes or no" ;; esac
  [ -z "${RTC_REDIS_CA_FILE:-}" ] || [ -f "$RTC_REDIS_CA_FILE" ] || fail "no CA file $RTC_REDIS_CA_FILE (RTC_REDIS_CA_FILE)"
  [ -n "${RTC_REDIS_PASSWORD_FILE:-}" ] && [ -f "$RTC_REDIS_PASSWORD_FILE" ] || fail "a media cluster's Redis needs its password in a file (RTC_REDIS_PASSWORD_FILE)"
  not_the_platforms_redis
}

# A cluster gets a Redis of its own: the platform's holds sign-ins and sessions, and a media server that
# could reach it would hold far more than it needs. The database server's Redis port of roles.env (the
# default 6380) on one of its addresses is refused; another port there (RTC_REDIS_PORT) is fine.
not_the_platforms_redis() {
  local host=${RTC_REDIS_ADDRESS%:*} port=${RTC_REDIS_ADDRESS##*:} db_addrs="" platform_port=6380 a
  if [ -f "$ROLES_FILE" ]; then
    db_addrs=$(sed -n 's/^DB_ADDRS=//p' "$ROLES_FILE" | tail -1 | tr -d "\"'")
    platform_port=$(sed -n 's/^REDIS_TLS_PORT=//p' "$ROLES_FILE" | tail -1 | tr -d "\"'")
    platform_port=${platform_port:-6380}
  fi
  [ "$port" != 6379 ] || fail "RTC_REDIS_ADDRESS: 6379 is Redis's plain port; a media cluster's Redis takes TLS on a port of its own"
  [ "$port" = "$platform_port" ] || return 0
  # The host itself and the addresses its name has, against the database server's.
  for a in "$host" $( { getent ahostsv4 "$host" 2>/dev/null || true; } | awk '{print $1}' | sort -u); do
    case " $db_addrs " in *" $a "*) fail "RTC_REDIS_ADDRESS is the platform's Redis ($host:$port): give the media cluster a Redis of its own (docs/rtc-servers.md)" ;; esac
  done
}

# The key and secret: kept from an earlier run, taken from the first server of a cluster, or made here.
rtc_keys() {
  local line
  if [ -n "${RTC_KEYS_FILE:-}" ]; then
    line=$(tr -d '\r' < "$RTC_KEYS_FILE" | grep -E "$keys_re" | head -1 || true)
    [ -n "$line" ] || fail "$RTC_KEYS_FILE holds no key and secret (\"<key>: <secret>\", the first server's /etc/academy/livekit-keys)"
    if [ -f "$KEYS" ] && [ "$(grep -E "$keys_re" "$KEYS" | head -1)" != "$line" ]; then
      fail "$KEYS holds other keys than $RTC_KEYS_FILE: a server joins a cluster once, when it is new"
    fi
  elif [ -f "$KEYS" ]; then
    line=$(grep -E "$keys_re" "$KEYS" | head -1 || true)
    [ -n "$line" ] || fail "$KEYS holds no key and secret"
  elif [ -f "$CONF" ]; then
    # Settings an older deploy made (LiveKit beside the portal, moved here by hand): their key stays.
    line=$(awk '/^keys:/ {on=1; next} on && /^  [A-Za-z0-9_-]+: / {sub(/^  /, ""); print; exit} on && !/^ / {exit}' "$CONF")
    [[ $line =~ $keys_re ]] || fail "$CONF has no key of LiveKit's that this script can read"
  else
    line="API$(openssl rand -hex 6): $(openssl rand -hex 32)"
  fi
  [ -f "$KEYS" ] && [ "$(cat "$KEYS")" = "$line" ] || {
    (umask 077 && printf '%s\n' "$line" > "$KEYS.new") && mv -f "$KEYS.new" "$KEYS"
    chmod 600 "$KEYS"
  }
  RTC_KEY=${line%%: *} RTC_SECRET=${line#*: }
}

# A block of settings between two markers, written anew on every run; an empty block takes it away.
managed_block() { # $1 name, $2 the block's lines (may be empty)
  local begin="# BEGIN Academy $1" end="# END Academy $1" before after
  before=$(cat "$CONF.new")
  # (Command substitution drops the trailing empty lines: the block goes after one empty line.)
  after=$(awk -v b="$begin" -v e="$end" '$0 == b {skip=1; next} skip && $0 == e {skip=0; next} !skip {print}' "$CONF.new")
  if [ -n "$2" ]; then after=$(printf '%s\n\n%s\n%s\n%s' "$after" "$begin" "$2" "$end"); fi
  [ "$before" = "$after" ] || printf '%s\n' "$after" > "$CONF.new"
}

# This server's public address: given, or RTC_HOST's when it points at this machine (LiveKit then needs
# no STUN at its start), or found through STUN (use_external_ip) as LiveKit's default.
node_address() {
  local ip=${RTC_NODE_IP:-} mine
  if [ -z "$ip" ]; then
    mine=" $(hostname -I 2>/dev/null || true) ${PUBLIC_IP:-} "
    # A name without an address yet is no failure: STUN then.
    ip=$( { getent ahostsv4 "$RTC_HOST" 2>/dev/null || true; } | awk 'NR == 1 {print $1}')
    case "$mine" in *" $ip "*) ;; *) ip="" ;; esac
  fi
  if [ -n "$ip" ]; then
    sed -i -E "s#^  (use_external_ip: true|node_ip: .*)\$#  node_ip: $ip#" "$CONF.new"
    say "media server: public address $ip"
  else
    sed -i -E "s#^  node_ip: .*\$#  use_external_ip: true#" "$CONF.new"
    say "media server: public address found through STUN at LiveKit's start (set RTC_NODE_IP to name it)"
  fi
}

yaml_string() { # a value in double quotes, refused when it holds what YAML would read otherwise
  local bad='["\\[:cntrl:]]'
  [[ ! $1 =~ $bad ]] || fail "$2 holds a quote, a backslash or a control character"
  printf '"%s"' "$1"
}

rtc_config() {
  local webhook cluster key url
  install -d -m 755 "$(dirname "$CONF")"
  id livekit >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin livekit
  # Each value checked first: a failure in an assignment stops the script, inside an argument it wouldn't.
  key=$(yaml_string "$RTC_KEY" key)
  url=$(yaml_string "https://$API_HOST/v1/livekit/webhook" API_HOST)
  webhook=$(printf 'webhook:\n  api_key: %s\n  urls:\n    - %s' "$key" "$url")
  cluster=$(cluster_block)
  if [ -f "$CONF" ]; then
    cp -p "$CONF" "$CONF.new"
    # The keys are those of livekit-keys (a cluster's, taken over above).
    awk -v k="  $RTC_KEY: $RTC_SECRET" '/^keys:/ {print; print k; on=1; next} on && /^  / {next} {on=0; print}' "$CONF" > "$CONF.new"
  else
    (umask 027 && sed -e "s|<api-key>: <api-secret>|$RTC_KEY: $RTC_SECRET|" -e "s|rtc\.academy\.example\.com|$RTC_HOST|g" "$here/livekit.yaml" > "$CONF.new")
  fi
  grep -q "^  $RTC_KEY: $RTC_SECRET$" "$CONF.new" || { rm -f "$CONF.new"; fail "the key didn't go into $CONF"; }
  sed -i -E "s|^  domain: .*$|  domain: $RTC_HOST|" "$CONF.new"
  node_address
  # Joins and leaves to the API (ADR 0032), signed with this server's key; the same markers as
  # deploy/configure-livekit-webhook.mjs, which keeps LiveKit beside the portal.
  managed_block "attendance webhook" "$webhook"
  managed_block "media cluster" "$cluster"
  if [ -f "$CONF" ] && cmp -s "$CONF" "$CONF.new"; then rm -f "$CONF.new"; say "settings: $CONF unchanged"; return 0; fi
  chgrp livekit "$CONF.new" 2>/dev/null || true
  chmod 640 "$CONF.new"
  mv -f "$CONF.new" "$CONF"
  CHANGED=1
  say "settings: $CONF"
}

# A cluster's Redis: LiveKit keeps its rooms and nodes there and spreads new rooms by load.
cluster_block() {
  [ -n "${RTC_REDIS_ADDRESS:-}" ] || return 0
  local password address
  password=$(tr -d '\r\n' < "$RTC_REDIS_PASSWORD_FILE")
  [ -n "$password" ] || fail "$RTC_REDIS_PASSWORD_FILE is empty"
  address=$(yaml_string "$RTC_REDIS_ADDRESS" RTC_REDIS_ADDRESS)
  password=$(yaml_string "$password" "the Redis password")
  printf 'redis:\n  address: %s\n  password: %s\n' "$address" "$password"
  [ "${RTC_REDIS_TLS:-yes}" = yes ] || return 0
  printf '  tls:\n    enabled: true\n    insecure: false\n'
  if [ -n "${RTC_REDIS_CA_FILE:-}" ]; then
    install -m 640 "$RTC_REDIS_CA_FILE" "$REDIS_CA_DEST"
    chgrp livekit "$REDIS_CA_DEST" 2>/dev/null || true
    printf '    ca_cert_file: %s\n' "$REDIS_CA_DEST"
  fi
}

# HTTPS for signalling and the server API: nginx in front of 127.0.0.1:7880, certbot's certificate.
rtc_site() {
  local file link="" checked
  if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
    file=/etc/nginx/sites-available/$RTC_HOST link=/etc/nginx/sites-enabled/$RTC_HOST
  else
    file=/etc/nginx/conf.d/$RTC_HOST.conf
  fi
  if [ ! -f "$file" ]; then
    sed "s/rtc\.academy\.example\.com/$RTC_HOST/g" "$here/nginx-rtc.conf" > "$file"
    [ -z "$link" ] || ln -sf "../sites-available/$RTC_HOST" "$link"
    if ! checked=$(nginx -t 2>&1) || ! systemctl reload nginx; then
      rm -f "$file" ${link:+"$link"}
      printf '%s\n' "$checked" | grep -E 'emerg|error|failed' | sed 's/^/   /' | head -5 >&2
      fail "nginx rejected the site for $RTC_HOST (above)"
    fi
    say "nginx serves $RTC_HOST ($file)"
  fi
  if [ ! -d "/etc/letsencrypt/live/$RTC_HOST" ]; then
    certbot --nginx -d "$RTC_HOST" --non-interactive --redirect --keep-until-expiring ${CERT_EMAIL:+--agree-tos -m "$CERT_EMAIL"} ||
      fail "certbot could not get a certificate for $RTC_HOST (does its DNS name point here, is port 80 open?): see /var/log/letsencrypt"
  fi
}

answers_here() {
  local i
  for i in $(seq 1 10); do
    curl -fsS -o /dev/null --max-time 10 --resolve "$RTC_HOST:443:127.0.0.1" "https://$RTC_HOST/" 2>/dev/null && return 0
    sleep 3
  done
  return 1
}

main() {
  [ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
  check_answers
  log "Media server $RTC_HOST (ADR 0480)"
  rtc_keys
  rtc_config
  local running=""
  ! systemctl is-active -q livekit || running=1
  bash "$here/install-livekit.sh"
  # New settings reach a LiveKit that ran before only by a restart, which ends the rooms on this server
  # (a new one has just started with them).
  if [ -n "$CHANGED" ] && [ -n "$running" ]; then
    systemctl restart livekit
    say "LiveKit restarted for its new settings"
  fi
  rtc_site
  answers_here || fail "https://$RTC_HOST doesn't answer: journalctl -u livekit, and nginx's error log"
  ok "https://$RTC_HOST answers"
  curl -fsS -o /dev/null --max-time 10 "https://$API_HOST/healthz" ||
    warn "https://$API_HOST/healthz doesn't answer from here: LiveKit's reports of joins and leaves won't arrive until it does"
}

[ "${BASH_SOURCE[0]}" != "$0" ] || main "$@"
