# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): the preview of learners' web projects (its
# domain, base host, site, nginx's group, wildcard or single certificates) and the lab nodes' way in: the tunnel,
# the lab CA, the old registry's removal and the door.

# The preview of lab sessions (ADR 0186): every session's own host under preview.<web app's host>
# goes to the API's preview server (port 4010). Where its certificates come from is
# PREVIEW_CERTIFICATES in the API's settings (ADR 0186 addendum):
# - wildcard-manual (the default): one wildcard certificate, which Let's Encrypt gives only through a
#   TXT record: `deploy/update.sh preview-certificate` runs preview_certificate, which shows the record
#   and waits for it. Renewed by running it again.
# - wildcard-auto: the same wildcard through a certbot DNS plugin (PREVIEW_DNS_AUTHENTICATOR, with the
#   credentials file PREVIEW_DNS_CREDENTIALS the admin put on the server); certbot's timer renews it.
# - single: each project has one host and a certificate of its own over HTTP-01, from the root
#   service academy-preview-certs (the API asks it, it has no rights itself); certbot's timer renews.
# Until a wildcard certificate is there, the site and PREVIEW_DOMAIN stay off. "#PREVIEW_DOMAIN=" in
# the API's settings switches the preview off.
preview_domain() {
  local host
  host=$(base_host)
  [ -n "$host" ] && echo "preview.$host"
}

# The base of the content, Git and preview hosts: ACADEMY_DOMAIN (in the deploy settings), else the
# web app's host (PUBLIC_WEB_URL). After the split the web app is portal.<base>, the others stay.
base_host() {
  if [ -n "${ACADEMY_DOMAIN:-}" ]; then printf '%s' "$ACADEMY_DOMAIN"; return; fi
  sed -n 's/^PUBLIC_WEB_URL=//p' "$env_file" | head -1 | sed -E 's#^https?://##; s#[:/].*$##'
}

# The preview's certificate mode, from the API's settings.
preview_mode() {
  local mode
  mode=$(setting PREVIEW_CERTIFICATES)
  printf '%s' "${mode:-wildcard-manual}"
}

# The preview's nginx site from a template: the domain as a regular expression (single's map) and as it is.
preview_site() {
  local template=$1 domain=$2 escaped
  escaped=$(printf '%s' "$domain" | sed 's/\./\\\\./g')
  sed -e "s#preview\\\\.academy\\\\.example\\\\.com#$escaped#g" -e "s#preview\.academy\.example\.com#$domain#g" "$template"
}

lab_preview() {
  local dir=$1 services=$2 domain cert mode template site=/etc/nginx/sites-available link=/etc/nginx/sites-enabled
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#PREVIEW_DOMAIN=' "$env_file" && return 0
  command -v nginx >/dev/null || return 0
  domain=$(preview_domain) || return 0
  mode=$(preview_mode)
  log "Lab preview ($mode)"
  case "$mode" in
    wildcard-manual | wildcard-auto)
      preview_certs_off
      if [ "$mode" = wildcard-auto ]; then preview_wildcard_auto "$domain" || return 0; fi
      cert=/etc/letsencrypt/live/$domain/fullchain.pem
      if [ ! -f "$cert" ]; then
        warn "no certificate for *.$domain yet: run sudo $dir/deploy/update.sh preview-certificate (it shows the DNS record to add); the preview stays off" 2>&1
        return 0
      fi
      if ! openssl x509 -checkend $((21 * 86400)) -noout -in "$cert" >/dev/null 2>&1; then
        if [ "$mode" = wildcard-manual ]; then warn "the certificate for *.$domain ends within 21 days: run sudo $dir/deploy/update.sh preview-certificate" 2>&1
        else warn "the certificate for *.$domain ends within 21 days and certbot's renewal hasn't replaced it: see /var/log/letsencrypt" 2>&1; fi
      fi
      template=$dir/deploy/nginx-preview.conf
      ;;
    single)
      preview_single "$dir" "$domain" || return 0
      template=$dir/deploy/nginx-preview-single.conf
      ;;
    *)
      warn "PREVIEW_CERTIFICATES=$mode is none of wildcard-manual, wildcard-auto, single: the preview stays as it is" 2>&1
      return 0
      ;;
  esac
  [ -d "$site" ] || { site=/etc/nginx/conf.d; link=""; }
  local conf="${site:?}/${domain:?}.conf"
  preview_site "$template" "$domain" > "$conf.new"
  if ! cmp -s "$conf.new" "$conf"; then
    [ -f "$conf" ] && cp "$conf" "$conf.before"
    mv "$conf.new" "$conf"
    [ -n "$link" ] && ln -sf "$conf" "$link/$domain.conf"
    if nginx -t 2>/dev/null; then
      systemctl reload nginx 9>&- || warn "nginx did not reload" 2>&1
    else
      warn "nginx refused the preview's site; it is taken back. nginx -t said:" 2>&1
      nginx -t 2>&1 | grep -E 'emerg|error|failed' | sed 's/^/   /' | head -5
      if [ -f "$conf.before" ]; then
        mv "$conf.before" "$conf"
      else
        rm -f "$conf"
        [ -z "$link" ] || rm -f "${link:?}/${domain:?}.conf"
      fi
      return 0
    fi
  else
    rm -f "$conf.new"
  fi
  if ! grep -qx "PREVIEW_DOMAIN=$domain" "$env_file"; then
    sed -i '/^PREVIEW_DOMAIN=/d' "$env_file"
    printf 'PREVIEW_DOMAIN=%s\n' "$domain" >> "$env_file"
    log "Restarting $services (lab preview on)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after switching the preview on" 2>&1
  fi
  if [ "$mode" = single ]; then echo "preview: https://p-<16 hex>.$domain, one host and certificate per project"
  else echo "preview: https://<session>.$domain"; fi
}

# Mode wildcard-auto: the wildcard through a certbot DNS plugin. Run on every deploy; certbot leaves a
# valid certificate as it is (--keep-until-expiring) and its timer renews it with the same plugin.
# Nothing secret is in the repository: the settings name the plugin and the credentials file only.
# LETSENCRYPT_DIR is for the tests.
preview_wildcard_auto() {
  local domain=$1 auth creds wait renewal force=""
  auth=$(setting PREVIEW_DNS_AUTHENTICATOR)
  creds=$(setting PREVIEW_DNS_CREDENTIALS)
  wait=$(setting PREVIEW_DNS_PROPAGATION_SECONDS)
  renewal=${LETSENCRYPT_DIR:-/etc/letsencrypt}/renewal/$domain.conf
  if ! [[ $auth =~ ^[a-z0-9-]+$ ]]; then
    warn "PREVIEW_CERTIFICATES=wildcard-auto needs PREVIEW_DNS_AUTHENTICATOR, the certbot DNS plugin (dns-cloudflare, dns-ovh, dns-rfc2136, …)" 2>&1
    return 1
  fi
  if [ -z "$creds" ] || [ ! -f "$creds" ]; then
    warn "the credentials file of $auth (PREVIEW_DNS_CREDENTIALS=${creds:-unset}) is not on this server: the admin puts it there, 0600 root" 2>&1
    return 1
  fi
  if [ $(( 0$(stat -c %a "$creds") & 077 )) -ne 0 ]; then chmod 600 "$creds"; echo "preview: $creds made readable by root only"; fi
  command -v certbot >/dev/null || { err "certbot is missing" 2>&1; return 1; }
  if ! certbot plugins --authenticators 2>/dev/null | grep -qE "^\* $auth\$"; then
    warn "certbot has no plugin $auth: install it (e.g. python3-certbot-$auth or pip install certbot-$auth)" 2>&1
    return 1
  fi
  # A certificate made another way (by hand) is made again once with the plugin, so the timer can renew it.
  if [ -f "$renewal" ] && ! grep -qE "^authenticator = $auth\$" "$renewal"; then force=--force-renewal; fi
  if certbot certonly --authenticator "$auth" "--$auth-credentials" "$creds" ${wait:+"--$auth-propagation-seconds" "$wait"} \
    --cert-name "$domain" -d "*.$domain" --non-interactive --agree-tos --keep-until-expiring $force \
    --deploy-hook "systemctl reload nginx" ${ACADEMY_CERT_EMAIL:+-m "$ACADEMY_CERT_EMAIL"} 9>&- >/dev/null 2>&1; then
    echo "preview: certificate for *.$domain through $auth${force:+ (made again with the plugin)}; certbot's timer renews it"
  else
    warn "certbot could not get *.$domain through $auth: see /var/log/letsencrypt" 2>&1
    return 1
  fi
}

# The group of the user nginx's workers run as, which may read the single certificates' copies.
nginx_group() {
  local user
  user=$(nginx -T 2>/dev/null | sed -n 's/^[[:space:]]*user[[:space:]]\{1,\}\([^[:space:];]*\).*/\1/p' | head -1)
  for user in $user nginx www-data; do
    id -gn "$user" 2>/dev/null && return 0
  done
  return 1
}

# Mode single: the root service academy-preview-certs (deploy/academy-preview-certs.service) with its
# settings, the webroot for HTTP-01 and the folder nginx reads the certificates from.
preview_single() {
  local dir=$1 domain=$2 unit=/etc/systemd/system/academy-preview-certs.service conf=/etc/academy/preview-certs.env group weekly i
  command -v certbot >/dev/null || { err "certbot is missing: single certificates need it" 2>&1; return 1; }
  id -u academy-api >/dev/null 2>&1 || { err "no user academy-api: the API's user comes first (api_user)" 2>&1; return 1; }
  group=$(nginx_group) || { err "nginx's workers' group not found" 2>&1; return 1; }
  weekly=$(setting PREVIEW_CERT_WEEKLY)
  install -d -m 0755 /var/lib/academy-preview /var/lib/academy-preview/webroot /etc/academy
  install -d -m 0750 -o root -g "$group" /var/lib/academy-preview/tls
  printf '%s\n' "# Written by deploy/update.sh (ADR 0186 addendum): the preview certificates' service and its hook." \
    "PREVIEW_DOMAIN=$domain" "PREVIEW_CERT_SOCKET=/run/academy-preview/certs.sock" "PREVIEW_CERT_GROUP=academy-api" \
    "PREVIEW_WEBROOT=/var/lib/academy-preview/webroot" "PREVIEW_TLS_DIR=/var/lib/academy-preview/tls" "PREVIEW_TLS_GROUP=$group" \
    "PREVIEW_CERT_HOOK=$dir/deploy/preview-cert-copy.sh" "PREVIEW_CERT_STATE=/var/lib/academy-preview/state.json" \
    "PREVIEW_CERT_WEEKLY=${weekly:-20}" ${ACADEMY_CERT_EMAIL:+"ACADEMY_CERT_EMAIL=$ACADEMY_CERT_EMAIL"} > "$conf.new"
  chmod 600 "$conf.new"
  if cmp -s "$conf.new" "$conf"; then rm -f "$conf.new"; else mv "$conf.new" "$conf"; fi
  sed -e "s#/opt/academy#$dir#g" -e "s#^ExecStart=/usr/bin/node #ExecStart=$(command -v node) #" "$dir/deploy/academy-preview-certs.service" > "$unit.new"
  if cmp -s "$unit.new" "$unit"; then rm -f "$unit.new"; else mv "$unit.new" "$unit"; systemctl daemon-reload; systemctl enable --quiet academy-preview-certs; fi
  systemctl restart academy-preview-certs 9>&- || { err "the preview certificates' service did not start (journalctl -u academy-preview-certs)" 2>&1; return 1; }
  for i in $(seq 1 10); do
    [ -S /run/academy-preview/certs.sock ] && break
    sleep 1
  done
  [ -S /run/academy-preview/certs.sock ] || { err "the preview certificates' service has no socket (journalctl -u academy-preview-certs)" 2>&1; return 1; }
  # certbot's own timer renews them; without it, nothing would.
  if systemctl list-unit-files 'certbot*.timer' 'snap.certbot.renew.timer' --no-legend 2>/dev/null | grep -q enabled; then
    echo "preview: certificates per project from academy-preview-certs (at most ${weekly:-20} new a week), renewed by certbot's timer"
  else
    warn "no certbot renewal timer is enabled: single certificates would not be renewed (systemctl enable --now certbot-renew.timer)" 2>&1
  fi
}

# Any other mode: the service of single certificates goes (the certificates it made stay with certbot).
preview_certs_off() {
  systemctl cat academy-preview-certs >/dev/null 2>&1 || return 0
  systemctl disable --now --quiet academy-preview-certs 9>&- || true
  rm -f /etc/systemd/system/academy-preview-certs.service
  systemctl daemon-reload
  echo "preview: the service of single certificates is off"
}

# Gets (or renews) the preview's wildcard certificate by hand (mode wildcard-manual); the hook shows the DNS record to add.
preview_certificate() {
  local dir=$1 services=$2 domain mode
  [ -n "$env_file" ] && [ -f "$env_file" ] || fail "no API settings found"
  domain=$(preview_domain) || fail "PUBLIC_WEB_URL is missing in $env_file"
  mode=$(preview_mode)
  [ "$mode" = wildcard-manual ] || fail "PREVIEW_CERTIFICATES=$mode: the preview's certificates come by themselves, not through this workflow"
  command -v certbot >/dev/null || fail "certbot is missing"
  log "Certificate for *.$domain"
  # certbot keeps the hook's output until the hook ends, which would show the TXT record only after
  # the wait: the hook writes into this file, streamed into the job's log while certbot runs.
  local out pid rc=0
  out=$(mktemp /tmp/academy-preview-cert.XXXXXX)
  PREVIEW_CERT_LOG=$out certbot certonly --manual --preferred-challenges dns --manual-auth-hook "$dir/deploy/preview-cert-hook.sh" \
    --non-interactive --agree-tos --keep-until-expiring --cert-name "$domain" -d "*.$domain" 9>&- &
  pid=$!
  tail -n +1 -f --pid="$pid" "$out" 2>/dev/null &
  local tailer=$!
  # certbot carries on when its hook fails: the hook's mark stops it here.
  while kill -0 "$pid" 2>/dev/null; do
    if [ -f "$out.failed" ]; then
      kill "$pid" 2>/dev/null || true
      break
    fi
    sleep 2
  done
  wait "$pid" || rc=$?
  wait "$tailer" 2>/dev/null || true
  [ ! -f "$out.failed" ] || rc=1
  rm -f "${out:?}" "${out:?}.failed"
  [ "$rc" -eq 0 ] || fail "no certificate for *.$domain"
  lab_preview "$dir" "$services"
}

# The tunnel to remote lab nodes (ADR 0213): this server is the hub of a WireGuard star. Off until
# deploy/lab-tunnel.conf says LAB_TUNNEL=on. Then: the hub's key and
# interface, its UDP port in the firewall, nginx for the nodes' API paths on the hub's address only,
# a sync of the joined nodes' peers every 30 s, and the API (which can then hand out joins) is told.
# Nodes build their images themselves (ADR 0493): no registry. Switching it off
# again leaves all of it in place; nodes stay in the tunnel until they are removed.
lab_tunnel() {
  local dir=$1 services=$2 wg=academy-lab
  local network hub port pub before api_port lines site=/etc/nginx/conf.d/academy-lab-tunnel.conf
  local LAB_TUNNEL=off LAB_TUNNEL_HOST="" LAB_TUNNEL_PORT=51820 LAB_TUNNEL_NETWORK=10.77.0.0/24
  [ -n "$env_file" ] && [ -f "$env_file" ] && [ -f "$dir/deploy/lab-tunnel.conf" ] || return 0
  # shellcheck disable=SC1091
  . "$dir/deploy/lab-tunnel.conf"
  # This installation's own choice in its deploy settings wins (install.sh with the lab role on other
  # machines, ADR 0428: the hub on the web server's private address).
  [ -z "${ACADEMY_LAB_TUNNEL:-}" ] || LAB_TUNNEL=$ACADEMY_LAB_TUNNEL
  [ -z "${ACADEMY_LAB_TUNNEL_HOST:-}" ] || LAB_TUNNEL_HOST=$ACADEMY_LAB_TUNNEL_HOST
  [ "$LAB_TUNNEL" = on ] || return 0
  log "Lab tunnel"
  command -v docker >/dev/null || { warn "no docker: no tunnel for lab nodes" 2>&1; return 0; }
  [ -n "$LAB_TUNNEL_HOST" ] || { warn "deploy/lab-tunnel.conf has no LAB_TUNNEL_HOST" 2>&1; return 0; }
  network=$LAB_TUNNEL_NETWORK hub=${LAB_TUNNEL_NETWORK%.0/24}.1 port=$LAB_TUNNEL_PORT
  api_port=$(sed -n 's/^PORT=//p' "$env_file" | head -1)
  command -v wg >/dev/null || dnf install -y -q wireguard-tools 9>&- >/dev/null 2>&1 || apt-get install -y -qq wireguard-tools 9>&- >/dev/null 2>&1 ||
    { warn "wireguard-tools could not be installed: no tunnel" 2>&1; return 0; }

  # The hub's key never leaves this server; nodes get its public half when they join.
  install -d -m 700 /etc/wireguard
  [ -s "/etc/wireguard/$wg.key" ] || (umask 077 && wg genkey > "/etc/wireguard/$wg.key")
  pub=$(wg pubkey < "/etc/wireguard/$wg.key")
  (umask 077 && printf '# The hub of the lab nodes'"'"' tunnel (ADR 0213), written by deploy/update.sh; the peers come from the sync.\n[Interface]\nAddress = %s/24\nListenPort = %s\nPrivateKey = %s\n' \
    "$hub" "$port" "$(cat "/etc/wireguard/$wg.key")" > "/etc/wireguard/$wg.conf")
  # nginx and docker bind the hub's address, also when they start before the tunnel after a reboot.
  printf 'net.ipv4.ip_nonlocal_bind = 1\n' > /etc/sysctl.d/90-academy-lab-tunnel.conf
  sysctl -q -p /etc/sysctl.d/90-academy-lab-tunnel.conf || true
  systemctl enable --quiet "wg-quick@$wg"
  systemctl is-active --quiet "wg-quick@$wg" || systemctl start "wg-quick@$wg" 9>&- || { warn "the tunnel didn't come up (journalctl -u wg-quick@$wg)" 2>&1; return 0; }
  # Only the UDP port is open to the world; in the tunnel nodes reach the API's node paths.
  if command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
    firewall-cmd --quiet --query-port="$port/udp" || firewall-cmd --quiet --permanent --add-port="$port/udp"
    firewall-cmd --quiet --permanent --get-zones | tr ' ' '\n' | grep -qx "$wg" || firewall-cmd --quiet --permanent --new-zone="$wg"
    firewall-cmd --quiet --permanent --zone="$wg" --query-interface="$wg" || firewall-cmd --quiet --permanent --zone="$wg" --add-interface="$wg"
    firewall-cmd --quiet --permanent --zone="$wg" --query-port=4080/tcp || firewall-cmd --quiet --permanent --zone="$wg" --add-port=4080/tcp
    # The registry's port of before (ADR 0488) closes again.
    ! firewall-cmd --quiet --permanent --zone="$wg" --query-port=5000/tcp || firewall-cmd --quiet --permanent --zone="$wg" --remove-port=5000/tcp
    firewall-cmd --quiet --reload || warn "firewalld did not reload" 2>&1
  fi

  lab_registry_gone

  # The nodes' API paths on the hub's address.
  if command -v nginx >/dev/null; then
    (umask 077 && sed -e "s#10\.77\.0\.1:#$hub:#g" -e "s#127\.0\.0\.1:4000#127.0.0.1:${api_port:-4000}#" \
      "$dir/deploy/nginx-lab-tunnel.conf" > "$site.new")
    if ! cmp -s "$site.new" "$site"; then
      [ -f "$site" ] && cp "$site" "$site.before"
      mv "$site.new" "$site"
      if nginx -t 2>/dev/null; then
        systemctl reload nginx 9>&- || warn "nginx did not reload" 2>&1
      else
        warn "nginx refused the lab tunnel's site; it is taken back" 2>&1
        if [ -f "$site.before" ]; then mv "$site.before" "$site"; else rm -f "$site"; fi
        return 0
      fi
    else
      rm -f "$site.new"
    fi
  fi

  # The joined nodes' peers, every 30 s.
  sed -e "s#__ACADEMY_DIR__#$dir#" -e "s#__ACADEMY_ENV_FILE__#$env_file#" -e "s#__ACADEMY_NODE__#$(command -v node)#" -e "s#__ACADEMY_KEYS_DIR__#$KEYS_DIR#" "$dir/deploy/lab-tunnel-sync.sh" > /usr/local/sbin/academy-lab-tunnel-sync
  chmod 755 /usr/local/sbin/academy-lab-tunnel-sync
  cp "$dir/deploy/academy-lab-tunnel-sync.service" "$dir/deploy/academy-lab-tunnel-sync.timer" /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --quiet --now academy-lab-tunnel-sync.timer

  lines='^LAB_(TUNNEL_ENDPOINT|TUNNEL_HUB_KEY|TUNNEL_NETWORK|REGISTRY_WRITE_KEY)='
  before=$(grep -E "$lines" "$env_file" || true)
  sed -i -E "/$lines/d" "$env_file"
  printf 'LAB_TUNNEL_ENDPOINT=%s:%s\nLAB_TUNNEL_HUB_KEY=%s\nLAB_TUNNEL_NETWORK=%s\n' "$LAB_TUNNEL_HOST" "$port" "$pub" "$network" >> "$env_file"
  if [ "$before" != "$(grep -E "$lines" "$env_file")" ]; then
    log "Restarting $services (lab tunnel on)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after switching the lab tunnel on" 2>&1
  fi
  systemctl start academy-lab-tunnel-sync.service 9>&- || warn "the tunnel's peers could not be synced (journalctl -u academy-lab-tunnel-sync)" 2>&1
  echo "lab tunnel: $LAB_TUNNEL_HOST:$port (UDP), hub $hub; nodes join under Admin console → Lab nodes"
}

# The lab CA (ADR 0213, lab nodes in the private network: TLS, as for the database and Redis, no
# tunnel): its key in /etc/academy/lab-ca (root only, never on a node), its
# certificate in /etc/academy/lab-ca.crt for the nodes (they get it when they join). It signs the
# door's certificate for this server's private address (an IP SAN; nodes check it). Made once; the
# door's certificate anew when it no longer fits the address or runs out within 30 days.
LAB_CA_FILE=${ACADEMY_LAB_CA_FILE:-/etc/academy/lab-ca.crt}
LAB_CA_DIR=${ACADEMY_LAB_CA_DIR:-/etc/academy/lab-ca}
lab_ca() {
  local addr=$1 key=$LAB_CA_DIR/ca.key crt=$LAB_CA_DIR/door.crt
  install -d -m 755 "$(dirname "$LAB_CA_FILE")"
  install -d -m 700 "$LAB_CA_DIR"
  if [ ! -s "$key" ] || [ ! -s "$LAB_CA_FILE" ]; then
    (umask 077 && openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -subj "/CN=Academy lab CA ($(hostname))" \
      -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" \
      -keyout "$key" -out "$LAB_CA_FILE" 2>/dev/null) || { err "the lab CA could not be made (openssl)" 2>&1; return 1; }
    chmod 600 "$key"
    chmod 644 "$LAB_CA_FILE"
    rm -f "$crt"
    echo "lab CA: made ($LAB_CA_FILE; its key stays in $LAB_CA_DIR)"
  fi
  if [ -s "$crt" ] && openssl verify -CAfile "$LAB_CA_FILE" "$crt" >/dev/null 2>&1 &&
    openssl x509 -noout -checkip "$addr" -in "$crt" 2>/dev/null | grep -q 'does match' &&
    openssl x509 -noout -checkend $((30 * 86400)) -in "$crt" >/dev/null 2>&1; then
    return 0
  fi
  printf 'subjectAltName=IP:%s\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\nbasicConstraints=critical,CA:FALSE\n' "$addr" > "$LAB_CA_DIR/door.ext"
  (umask 077 && openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=$addr" \
    -keyout "$LAB_CA_DIR/door.key.new" -out "$LAB_CA_DIR/door.csr" 2>/dev/null &&
    openssl x509 -req -in "$LAB_CA_DIR/door.csr" -CA "$LAB_CA_FILE" -CAkey "$key" -set_serial "0x$(openssl rand -hex 16)" -days 825 \
      -extfile "$LAB_CA_DIR/door.ext" -out "$crt.new" 2>/dev/null) ||
    { rm -f "$LAB_CA_DIR/door.csr" "$LAB_CA_DIR/door.ext" "$LAB_CA_DIR/door.key.new" "$crt.new"; err "the lab door's certificate could not be made (openssl)" 2>&1; return 1; }
  rm -f "$LAB_CA_DIR/door.csr" "$LAB_CA_DIR/door.ext"
  chmod 600 "$LAB_CA_DIR/door.key.new"
  mv -f "$LAB_CA_DIR/door.key.new" "$LAB_CA_DIR/door.key"
  mv -f "$crt.new" "$crt"
  echo "lab door: certificate for $addr, signed by $LAB_CA_FILE, until $(openssl x509 -noout -enddate -in "$crt" | sed 's/^notAfter=//')"
}

# What the image registry of before left (ADR 0488; nodes build their images themselves since ADR 0493):
# its container and images (a cache, built again on the nodes), its write key, the read token of
# before, and the file of the old manual join for lab nodes (they pair with the console now, ADR 0492).
# Its images' folder was a data folder (deploy/data-dirs.list before ADR 0493): on a server with DATA_DIR it is a
# bind mount, which rm can't take away ("Device or resource busy"), and under set -e that one failed rm ended the
# whole deploy right after the switch (28.11.2026: the docs site and every companion after the lab door never ran).
# So the folder is emptied where it is a mount (the mount and its line in /etc/fstab stay for the administrator),
# and nothing here ever stops the companions.
lab_registry_gone() {
  local images=${ACADEMY_LAB_REGISTRY_DIR:-/var/lib/academy-registry}
  if command -v docker >/dev/null && docker inspect academy-registry >/dev/null 2>&1; then
    if docker rm -f academy-registry >/dev/null 2>&1; then
      echo "lab registry: removed (nodes build their images themselves)"
    else
      warn "lab registry: the container academy-registry could not be removed (docker rm -f academy-registry)" 2>&1
    fi
  fi
  if [ -d "$images" ]; then
    if mountpoint -q "$images" 2>/dev/null; then
      find "$images" -mindepth 1 -delete 2>/dev/null || warn "lab registry: $images could not be emptied" 2>&1
      echo "lab registry: $images is empty; it is still a mount of the data folder: umount $images and remove its line in /etc/fstab when you like"
    else
      rm -rf "$images" 2>/dev/null || warn "lab registry: $images could not be removed (sudo rm -rf $images)" 2>&1
    fi
  fi
  rm -f /etc/academy/lab-registry-write.key /etc/academy/release/registry-token /etc/academy/lab-join.env 2>/dev/null || true
}

# The door for lab nodes in the private network (ADR 0213, addendum: the nodes sit in the
# installation's private network, no tunnel). With
# ACADEMY_LAB_NODES=internal and ACADEMY_LAB_DOOR_ADDR (this server's private address) in the deploy
# settings: the lab CA and the door's certificate, and nginx on that address and ACADEMY_LAB_DOOR_PORT
# (4443) with TLS as the nodes' only way in (their API paths). academy-network lets in only LAB_ADDRS there.
lab_door() {
  local dir=$1 services=${2:-} addr port api_port site=/etc/nginx/conf.d/academy-lab-door.conf
  [ "${ACADEMY_LAB_NODES:-}" = internal ] || return 0
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  log "Lab door (nodes in the private network)"
  addr=${ACADEMY_LAB_DOOR_ADDR:-} port=${ACADEMY_LAB_DOOR_PORT:-4443}
  [[ $addr =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { warn "ACADEMY_LAB_DOOR_ADDR (this server's private address) is missing or no IPv4 address: no door for lab nodes" 2>&1; return 0; }
  [[ $port =~ ^[0-9]{1,5}$ ]] || { warn "ACADEMY_LAB_DOOR_PORT isn't a port" 2>&1; return 0; }
  command -v nginx >/dev/null || { warn "no nginx: no door for lab nodes" 2>&1; return 0; }
  api_port=$(sed -n 's/^PORT=//p' "$env_file" | head -1)
  lab_ca "$addr" || return 0
  lab_registry_gone
  (umask 077 && sed -e "s#192\.0\.2\.10:4443#$addr:$port#" -e "s#127\.0\.0\.1:4000#127.0.0.1:${api_port:-4000}#" \
    -e "s#/etc/academy/lab-ca/#$LAB_CA_DIR/#g" "$dir/deploy/nginx-lab-door.conf" > "$site.new")
  if ! cmp -s "$site.new" "$site"; then
    [ -f "$site" ] && cp "$site" "$site.before"
    mv "$site.new" "$site"
    if nginx -t 2>/dev/null; then
      systemctl reload nginx 9>&- || warn "nginx did not reload" 2>&1
    else
      warn "nginx refused the lab door's site; it is taken back" 2>&1
      if [ -f "$site.before" ]; then mv "$site.before" "$site"; else rm -f "$site"; fi
      return 0
    fi
  else
    rm -f "$site.new"
  fi
  # A new certificate from lab_ca needs nginx to read it again.
  [ "$LAB_CA_DIR/door.crt" -ot "$site" ] || systemctl reload nginx 9>&- || true
  # The API hands the door and the lab CA to nodes when they join (the console reads them for the
  # pairing, ADR 0492); the registry's write key of before goes.
  local before lines='^LAB_(DOOR_URL|DOOR_CA_FILE|REGISTRY_WRITE_KEY)='
  before=$(grep -E "$lines" "$env_file" || true)
  sed -i -E "/$lines/d" "$env_file"
  printf 'LAB_DOOR_URL=https://%s:%s\nLAB_DOOR_CA_FILE=%s\n' "$addr" "$port" "$LAB_CA_FILE" >> "$env_file"
  if [ "$before" != "$(grep -E "$lines" "$env_file")" ] && [ -n "${services:-}" ]; then
    log "Restarting $services (lab door on)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after opening the lab door" 2>&1
  fi
  echo "lab door: https://$addr:$port (the nodes' API paths), CA $LAB_CA_FILE; a new lab node pairs under Admin console → Lab nodes"
}
