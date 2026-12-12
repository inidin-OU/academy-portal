# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): the LiveKit media server beside the portal
# (media_server, setup_media_server), its firewall role, the API's answers for it, and its site.

# Keeps the LiveKit media server (live sessions) at the version the repository asks for. The
# first time (no /etc/academy/livekit.yaml, no LIVEKIT_URL in the API's settings) it sets it up:
# a key and secret made here (they never leave the server), its settings and the API's. Then it
# makes sure the rtc site is served (Caddy or nginx with certbot); while it isn't, the API's
# LIVEKIT_URL is switched off so live sessions keep working peer to peer. Its failure doesn't
# undo the deploy.
media_server() {
  local dir=$1 conf=/etc/academy/livekit.yaml restart="" domain
  # The host of the installed settings; a new one is rtc.<base host> (ACADEMY_RTC_HOST to choose another).
  domain=$(awk '/^ *domain:/ {print $2; exit}' "$conf" 2>/dev/null || true)
  [ -n "$domain" ] || [ -z "$env_file" ] || domain=${ACADEMY_RTC_HOST:-rtc.$(base_host)}
  if [ -z "$env_file" ] || [ ! -f "$env_file" ]; then
    [ -f "$conf" ] || echo "media server not set up: no API settings file to add it to (docs/deploy.md, Live sessions)"
    [ -f "$conf" ] || return 0
  fi
  if [ ! -f "$conf" ]; then
    if grep -q '^#\?LIVEKIT_URL=' "$env_file"; then
      echo "media server not set up: LIVEKIT_URL is in $env_file but $conf is missing (docs/deploy.md, Live sessions)"
      return 0
    fi
    log "Setting up the media server"
    setup_media_server "$dir" "$conf" "$domain" || { warn "the media server could not be set up; nothing was changed" 2>&1; return 0; }
    restart=1
  fi
  log "Media server"
  local webhook_status=0
  if [ -f "$conf" ] && [ -n "$env_file" ] && [ -f "$env_file" ]; then
    node "$dir/deploy/configure-livekit-webhook.mjs" "$conf" "$env_file" "$api_url" || webhook_status=$?
    if [ "$webhook_status" -eq 10 ]; then
      # On a new installation the unit comes only with install-livekit.sh below, which starts it.
      if systemctl cat livekit >/dev/null 2>&1; then
        systemctl restart livekit 9>&- || warn "LiveKit restart failed after attendance webhook setup" 2>&1
      fi
    elif [ "$webhook_status" -ne 0 ]; then
      warn "Attendance webhook setup failed; browser observations remain available" 2>&1
    fi
  fi
  "$dir/deploy/install-livekit.sh" 9>&- || warn "LiveKit could not be installed or started: live sessions have no audio or video until it runs (journalctl -u livekit)" 2>&1
  rtc_firewall_role

  if [ -n "$env_file" ] && grep -q '^#\?LIVEKIT_URL=' "$env_file"; then
    rtc_site "$dir" "$domain"
    if rtc_answers "$domain"; then
      # Switched off earlier because the site wasn't there: on again.
      if grep -q '^#LIVEKIT_URL=.* # off: ' "$env_file"; then
        sed -i 's/^#\(LIVEKIT_URL=[^ ]*\) # off: .*$/\1/' "$env_file"
        ok "https://$domain answers: LIVEKIT_URL is on again"
        restart=1
      else
        ok "https://$domain answers"
      fi
    elif grep -q '^LIVEKIT_URL=' "$env_file"; then
      sed -i "s|^\(LIVEKIT_URL=[^ ]*\)$|#\1 # off: https://$domain doesn't answer yet (deploy/update.sh switches it on once it does)|" "$env_file"
      warn "https://$domain doesn't answer: LIVEKIT_URL is off, live sessions run peer to peer until it does" 2>&1
      restart=1
    else
      warn "https://$domain still doesn't answer: live sessions run peer to peer" 2>&1
    fi
  fi

  if [ -n "$restart" ]; then
    log "Restarting $services (for the media server's settings)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after changing the media server's settings (journalctl -u ${services// / -u })" 2>&1
  fi
}

# LiveKit's settings with a fresh key and secret, and the same pair in the API's settings.
# Writes the settings files only once everything is ready.
# LiveKit here makes this machine a media server for the firewall too (ADR 0480): academy-network (version
# 3) opens LiveKit's media ports on a machine whose roles.env names the role rtc. Without it, a portal on a
# machine of its own (the database elsewhere) would let in only 80 and 443: live sessions would connect
# and carry no audio or video. Added once, said once; the rules take it at the next academy-network apply.
rtc_firewall_role() {
  local file=${ACADEMY_ROLES_FILE:-/etc/academy/roles.env} tool=${ACADEMY_NETWORK_TOOL:-/usr/local/sbin/academy-network} roles have
  [ -f "$file" ] || return 0
  roles=$(sed -n 's/^ACADEMY_ROLES=//p' "$file" | tail -1 | tr -d "\"'" | tr ',' ' ')
  case " $roles " in *" rtc "*) return 0 ;; esac
  # An older firewall tool refuses a role it doesn't know: the role waits for the console's update.
  have=$( [ -x "$tool" ] && "$tool" version 2>/dev/null || echo 0)
  [[ $have =~ ^[0-9]+$ ]] || have=0
  if [ "$have" -lt 3 ]; then
    warn "network: LiveKit runs here, but academy-network $have doesn't know its ports yet: update the admin console first (its deploy/update.sh), then this deploy again" 2>&1
    return 0
  fi
  sed -i "s/^ACADEMY_ROLES=.*/ACADEMY_ROLES=\"${roles:+$roles }rtc\"/" "$file"
  echo "network: $file names the role rtc (LiveKit runs here): sudo academy-network check, then apply, then confirm from a new SSH session"
}

setup_media_server() {
  local dir=$1 conf=$2 domain=$3 key secret ip
  [ -n "$domain" ] || return 1
  key="API$(openssl rand -hex 6)"
  secret=$(openssl rand -hex 32)
  install -d -m 755 /etc/academy
  (umask 077 && sed -e "s|<api-key>: <api-secret>|$key: $secret|" -e "s|rtc\.academy\.example\.com|$domain|g" "$dir/deploy/livekit.yaml" > "$conf.new") || return 1
  grep -q "^  $key: $secret$" "$conf.new" || { rm -f "$conf.new"; return 1; }
  # The public address from the media host's DNS name, which must point here (install.sh --check
  # makes sure): LiveKit then needs no STUN at start. Some servers can't validate an address found
  # through STUN in time ("could not resolve external IP"), and LiveKit stops; STUN stays the
  # fallback when the name has no IPv4 address yet.
  ip=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR == 1 {print $1}')
  if [ -n "$ip" ]; then
    sed -i "s|^  use_external_ip: true$|  node_ip: $ip|" "$conf.new"
    echo "media server: public address $ip (from $domain)"
  fi
  cp -p "$env_file" "$env_file.before-livekit"
  printf '\n# LiveKit media server (live sessions), set up by deploy/update.sh\nLIVEKIT_URL=wss://%s\nLIVEKIT_API_URL=http://127.0.0.1:7880\nLIVEKIT_API_KEY=%s\nLIVEKIT_API_SECRET=%s\n' \
    "$domain" "$key" "$secret" >> "$env_file"
  mv "$conf.new" "$conf"
  echo "settings: $conf, and LIVEKIT_* in $env_file (before: $env_file.before-livekit)"
}

# Whether LiveKit answers through the site with a valid certificate (asked on this machine).
# Asked for up to 30 s: right after install-livekit.sh restarted it (a new version), LiveKit takes a
# few seconds before it answers, and one miss would switch LIVEKIT_URL off until the next deploy.
rtc_answers() {
  local i
  for i in $(seq 1 10); do
    curl -fsS -o /dev/null --max-time 10 --resolve "$1:443:127.0.0.1" "https://$1/" 2>/dev/null && return 0
    sleep 3
  done
  return 1
}

# Serves the media server's site through whichever web server is in front: Caddy (its block from
# deploy/Caddyfile) or nginx (deploy/nginx-rtc.conf, HTTPS from certbot). Leaves things as they
# were if the web server rejects the change.
rtc_site() {
  local dir=$1 domain=$2
  if command -v caddy >/dev/null && [ -f /etc/caddy/Caddyfile ]; then
    caddy_site "$dir" "$domain"
  elif command -v nginx >/dev/null; then
    nginx_site "$dir" "$domain"
  else
    warn "neither Caddy nor nginx found: serve https://$domain (to 127.0.0.1:7880) by hand" 2>&1
  fi
}
