# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): the services beside the API: the connector
# host, the live relay node and its port, the portal's domains, the mail server, the document reader
# (Docling), the name finder, the malware scanner (ClamAV), Content Credentials (C2PA), the model files'
# report, key management (OpenBao), and the old local lab's removal.

# Sets up the connector host once (ADR 0016): the service that runs the knowledge-source connectors
# organisations let the portal run (SharePoint, S3). A secret made here goes into the API's settings
# and /etc/academy/connectors.env; the unit runs from this checkout, so later deploys restart it with
# the other services. "#CONNECTOR_HOST_SECRET=" in the API's settings switches it off.
connector_host() {
  local dir=$1 services=$2 unit=/etc/systemd/system/academy-connectors.service secret api_url
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#CONNECTOR_HOST_SECRET=' "$env_file" && return 0
  [ -f "$unit" ] && grep -q '^CONNECTOR_HOST_SECRET=' "$env_file" && return 0
  log "Setting up the connector host"
  secret=$(head -c 48 /dev/urandom | base64 | tr -d '/+=' | head -c 48)
  api_url=$(sed -n 's/^PORT=//p' "$env_file" | head -1)
  sed -i '/^CONNECTOR_HOST_SECRET=/d' "$env_file"
  printf 'CONNECTOR_HOST_SECRET=%s\n' "$secret" >> "$env_file"
  install -d -m 755 /etc/academy
  (umask 077; printf 'CONNECTOR_HOST_SECRET=%s\nPORTAL_URL=http://127.0.0.1:%s\n' "$secret" "${api_url:-4000}" > /etc/academy/connectors.env)
  # The unit runs from this checkout, with the node this deploy uses.
  sed -e "s#/opt/academy#$dir#g" -e "s#^ExecStart=/usr/bin/node #ExecStart=$(command -v node) #" "$dir/deploy/academy-connectors.service" > "$unit"
  systemctl daemon-reload
  systemctl enable --quiet academy-connectors
  # shellcheck disable=SC2086
  systemctl restart $services 9>&- || warn "restarting $services failed" 2>&1
  systemctl restart academy-connectors 9>&- || warn "the connector host could not be started (journalctl -u academy-connectors)" 2>&1
}

# The live relay node on this server (ADR 0334, docs/relay-nodes.md): browsers connect to it for a live
# conversation or real-time recognition, never to the AI provider. Set up once: the database role
# academy_relay (its node row and its sessions, nothing else), a node key, /etc/academy/relay.env, the
# unit and the site relay.<base host> (ACADEMY_RELAY_HOST to choose another). Its rights are set on
# every deploy. "#RELAY_NODE=" in the API's settings leaves it out. Its failure doesn't undo the
# deploy: live modes then aren't offered and the conversation goes turn by turn.
# With the database on a machine of its own (ADR 0428), the role and its rights come from
# deploy/db/setup.sh (install.sh, over the network), and install.sh writes /etc/academy/relay.env
# from that machine's client.env. Then this sets up only the unit, the site and the check, and never
# asks for a superuser; without that file the node waits for it, as the message says.
relay_node() {
  local dir=$1 conf=${ACADEMY_RELAY_CONF:-/etc/academy/relay.env} unit=${ACADEMY_RELAY_UNIT:-/etc/systemd/system/academy-relay.service} url db port container password key host region rport f remote=""
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#RELAY_NODE=' "$env_file" && return 0
  [ -f "$dir/apps/relay/dist/main.js" ] || { warn "relay node: apps/relay wasn't built; not set up" 2>&1; return 0; }
  url=$(setting DATABASE_URL)
  case "$url" in
    *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*) ;;
    *)
      # The database elsewhere: only with its settings file, whose database is elsewhere too.
      case "$(sed -n 's/^RELAY_DATABASE_URL=//p' "$conf" 2>/dev/null | tail -1)" in
        "" | *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*)
          echo "relay node: the database isn't on this server; its role comes from deploy/db/setup.sh (install.sh), which also gives install.sh its address for $conf (docs/relay-nodes.md)"
          return 0 ;;
        *) remote=yes ;;
      esac ;;
  esac
  if [ -z "$remote" ]; then
    db=${url##*/}
    db=${db%%\?*}
    port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
    container=$(postgres_container "${port:-5432}")
    if [ -z "$container" ] && ! { id postgres >/dev/null 2>&1 && command -v psql >/dev/null; }; then
      echo "relay node: no superuser access to PostgreSQL here; not set up (docs/relay-nodes.md)"
      return 0
    fi
  fi
  log "Live relay node"
  if [ ! -f "$conf" ]; then
    host=${ACADEMY_RELAY_HOST:-relay.$(base_host)}
    password=$(openssl rand -hex 24)
    key=$(node "$dir/apps/relay/dist/main.js" keygen 9>&-) || { warn "relay node: no node key could be made; not set up" 2>&1; return 0; }
    region=$(setting REGION)
    printf '%s\n' "do \$\$ begin if exists (select from pg_roles where rolname = 'academy_relay') then alter role academy_relay login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '$password'; else create role academy_relay login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '$password'; end if; end \$\$;" |
      superuser_psql "$container" "$db" -1 >/dev/null || { warn "relay node: the role academy_relay could not be made; not set up" 2>&1; return 0; }
    install -d -m 755 /etc/academy
    (umask 077; printf 'RELAY_NODE_NAME=main\nRELAY_REGION=%s\nRELAY_PUBLIC_URL=wss://%s\n%s\nRELAY_DATABASE_URL=postgres://academy_relay:%s@127.0.0.1:%s/%s\nRELAY_HOST=127.0.0.1\nRELAY_PORT=4180\nRELAY_CAPACITY=50\n' \
      "$(printf '%s' "${region:-eu}" | tr 'A-Z_' 'a-z-')" "$host" "$key" "$password" "${port:-5432}" "$db" > "$conf")
    echo "relay node: settings in $conf (wss://$host)"
  fi
  # A key from before the post-quantum keys (ADR 0610) gets no new sessions: a hybrid one replaces it, once. Only
  # sessions sealed to the old key in the last minutes are lost; the restart below ends the running ones anyway.
  if grep -q '^RELAY_NODE_KEY=' "$conf" && ! grep -q '^RELAY_NODE_KEY=v2.' "$conf"; then
    if key=$(node "$dir/apps/relay/dist/main.js" keygen 9>&-) && [[ $key == RELAY_NODE_KEY=v2.* ]]; then
      (umask 077; awk -v key="$key" '/^RELAY_NODE_KEY=/ { print key; next } { print }' "$conf" > "$conf.new") && mv "$conf.new" "$conf"
      echo "relay node: its key is now the post-quantum hybrid (X25519 + ML-KEM-768, $conf)"
    else
      warn "relay node: no post-quantum key could be made; it gets no new sessions until RELAY_NODE_KEY is one (node dist/main.js keygen)" 2>&1
    fi
  fi
  # Its rights, on every deploy (tables made by later migrations included): its two tables only. With
  # the database elsewhere they come from deploy/db/grants.sql after the migrations, as the portal's role.
  if [ -n "$remote" ]; then
    echo "relay node: the database is on another machine; its role comes from deploy/db/setup.sh, its rights from deploy/db/grants.sql"
  else
  superuser_psql "$container" "$db" -1 >/dev/null <<SQL || warn "relay node: its database rights could not be set (did the migrations run?)" 2>&1
grant connect on database "$db" to academy_relay;
grant usage on schema public to academy_relay;
-- Its nodes' table is the console's once its --db-setup moved it (the console's ADR 0010): there the node reports
-- through the console's academy_platform_relay; before, the portal's table in public.
do \$\$ begin
  if to_regclass('public.relay_nodes') is not null then
    grant select, insert on public.relay_nodes to academy_relay;
    grant update (region, public_url, capacity, public_key, version, active_sessions, last_seen_at) on public.relay_nodes to academy_relay;
  end if;
  if exists (select from pg_roles where rolname = 'academy_platform_relay') then
    grant academy_platform_relay to academy_relay;
  end if;
end \$\$;
grant select on public.relay_sessions to academy_relay;
grant update (ticket_hash, credential, connected_at, ended_at, seconds, frames_in, frames_out, end_reason) on public.relay_sessions to academy_relay;
-- Its post-quantum key, written once (ADR 0610).
grant select, insert on public.relay_node_kem_keys to academy_relay;
-- Its handshakes' key exchange, for the console's post-quantum overview (ADR 0628).
grant select, insert, update, delete on public.tls_handshakes to academy_relay;
SQL
  fi
  # The unit runs from this checkout, with the node this deploy uses.
  sed -e "s#/opt/academy#$dir#g" -e "s#^ExecStart=/usr/bin/node #ExecStart=$(command -v node) #" "$dir/deploy/academy-relay.service" > "$unit.new"
  if cmp -s "$unit.new" "$unit"; then rm -f "$unit.new"; else mv "$unit.new" "$unit" && systemctl daemon-reload; fi
  systemctl enable --quiet academy-relay
  rport=$(relay_port "$conf") || return 0
  systemctl restart academy-relay 9>&- || warn "the relay node could not be started (journalctl -u academy-relay)" 2>&1
  # Its site where nginx is in front (with Caddy: the block in deploy/Caddyfile), forwarding to its port.
  host=$(sed -n 's#^RELAY_PUBLIC_URL=wss://##p' "$conf" | head -1)
  if [ -n "$host" ] && command -v nginx >/dev/null; then
    nginx_site "$dir" "$host" "$dir/deploy/nginx-relay.conf" 'relay\.academy\.example\.com'
    for f in "/etc/nginx/sites-available/$host" "/etc/nginx/conf.d/$host.conf"; do
      if [ -f "$f" ]; then relay_site_port "$f" "$rport"; fi
    done
  fi
  relay_status "$rport" "$host"
}

# How the node runs, for the deploy log: whether it is up, which process listens on its port and
# whether it answers /health there, where the relay's nginx site sends /v1/session, and every nginx
# file that names the host (a second one would take its requests).
relay_status() {
  local port=$1 host=$2 i health holder f
  for i in 1 2 3 4 5; do
    health=$(curl -fsS -m 2 "http://127.0.0.1:$port/health" 2>/dev/null) && break
    health="no answer"
    sleep 1
  done
  # The process and its systemd unit (the admin console's API is node too).
  holder=$(ss -Hltnp "( sport = :$port )" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)",pid=\([0-9]*\).*/\2 \1/p' | head -1)
  if [ -n "$holder" ]; then holder="${holder#* } (pid ${holder%% *}, $(ps -o unit= -p "${holder%% *}" 2>/dev/null | tr -d ' ' || true))"; fi
  echo "relay node: $(systemctl is-active academy-relay 2>/dev/null), port $port held by ${holder:-nobody}, /health: $health"
  [ -n "$host" ] || return 0
  for f in "/etc/nginx/sites-available/$host" "/etc/nginx/conf.d/$host.conf"; do
    if [ -f "$f" ]; then echo "relay site: $f sends /v1/session to $(grep -oE 'proxy_pass http://[^;]+' "$f" | sed 's/^proxy_pass //' | sort -u | tr '
' ' ')"; fi
  done
  grep -rlE "server_name[^;#]*[[:space:]]${host//./[.]}([[:space:]]|;)" /etc/nginx 2>/dev/null | sed 's/^/relay site: nginx file naming the host: /'
  return 0
}

# The relay node's port (RELAY_PORT in its settings), printed. The node is stopped first, so it holds
# none; when something else listens there, the setting moves to the first free port from 4180. The
# admin console's API takes 4100, the relay's first default, on a server they share: the node
# couldn't listen and nginx would hand browsers to the console. Fails when no port is free.
relay_port() {
  local conf=$1 port p
  port=$(sed -n 's/^RELAY_PORT=//p' "$conf" | tail -1)
  systemctl stop academy-relay 9>&- 2>/dev/null || true
  if [ -n "$port" ] && port_free "$port"; then printf '%s\n' "$port"; return 0; fi
  for p in $(seq 4180 4199); do
    if port_free "$p"; then
      sed -i '/^RELAY_PORT=/d' "$conf"
      printf 'RELAY_PORT=%s\n' "$p" >> "$conf"
      echo "relay node: port ${port:-(none)} is taken by another service; it listens on $p now" >&2
      printf '%s\n' "$p"
      return 0
    fi
  done
  warn "relay node: port ${port:-(none)} is taken and 4180–4199 too; not started (set RELAY_PORT in $conf)"
  return 1
}

# The relay's nginx site forwards to the node's port. nginx_site writes it once from the template and
# certbot adds HTTPS to it, so a port that moved is changed in place; if nginx rejects that, the file
# before goes back.
relay_site_port() {
  local file=$1 port=$2 before
  grep -qE 'proxy_pass http://127\.0\.0\.1:[0-9]+;' "$file" || return 0
  if ! grep -E 'proxy_pass http://127\.0\.0\.1:[0-9]+;' "$file" | grep -vq "127\.0\.0\.1:$port;"; then return 0; fi
  before=$(mktemp)
  cp -p "$file" "$before"
  sed -i -E "s#proxy_pass http://127\.0\.0\.1:[0-9]+;#proxy_pass http://127.0.0.1:$port;#" "$file"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx 9>&-; then
    echo "relay site: $file forwards to port $port"
  else
    cp -p "$before" "$file"
    warn "relay site: nginx rejected port $port in $file; it stays as it was" 2>&1
  fi
  rm -f "$before"
}

# The portals' own domains (ADR 0236).
portal_domains() {
  local dir=$1
  [ -n "$env_file" ] || return 0
  bash "$dir/deploy/install-portals.sh" "$env_file" 9>&-
}

# The platform's own mail server is gone (ADR 0460): answers to tickets are received by the admin
# console (its ADR 0006). An installed Postfix is left as it is; its job academy-mail-relay.timer ran
# code that is gone, so it is stopped and disabled. Said once (a marker in /var/lib/academy).
mail_server() {
  local marker=/var/lib/academy/mail-server-gone
  if systemctl list-unit-files academy-mail-relay.timer 2>/dev/null | grep -q academy-mail-relay; then
    systemctl disable --now academy-mail-relay.timer 9>&- 2>/dev/null || true
    rm -f /etc/systemd/system/academy-mail-relay.timer /etc/systemd/system/academy-mail-relay.service
    systemctl daemon-reload 9>&- || true
  fi
  [ -e "$marker" ] && return 0
  if command -v postfix >/dev/null 2>&1 || [ -d /etc/postfix ]; then
    log "Mail server"
    echo "note: Postfix on this host is no longer the platform's (ADR 0460): answers to tickets are received by the admin console (Mail → Answers)."
    echo "note: it was left as it is: stop or remove it yourself (sudo systemctl disable --now postfix), or keep it as the console's local mail server (its docs/answers-by-email.md)."
  fi
  install -d -m 755 /var/lib/academy && : > "$marker"
}

# Keeps the Docling document reader (knowledge sources, ADR 0016) at the version the repository
# asks for, and the API's DOCLING_URL and DOCLING_API_KEY pointing at it; restarts the API when
# those change. "#DOCLING_URL=" in the API's settings switches it off. Its failure doesn't undo the
# deploy: knowledge sources then take only text connectors send as Markdown.
document_reader() {
  local dir=$1 services=$2 before
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#DOCLING_URL=' "$env_file" && return 0
  log "Document reader"
  before=$(grep -E '^DOCLING_(URL|API_KEY|LARGE_URL)=' "$env_file" || true)
  "$dir/deploy/install-docling.sh" "$env_file" 9>&- || { warn "Docling could not be installed or started: knowledge sources take only Markdown until it runs (journalctl -u docling)" 2>&1; return 0; }
  if [ "$before" != "$(grep -E '^DOCLING_(URL|API_KEY|LARGE_URL)=' "$env_file" || true)" ]; then
    log "Restarting $services (document reader settings)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- || warn "restarting $services failed" 2>&1
  fi
}

# Keeps the name finder of the knowledge sources (ADR 0470) installed where the document reader
# runs, and the API's NAMES_URL and NAMES_API_KEY pointing at it; restarts the API when those
# change. "#NAMES_URL=" (or "#DOCLING_URL=") in the API's settings switches it off. Its failure
# doesn't undo the deploy: people are then searched for by the organisation's model alone.
name_finder() {
  local dir=$1 services=$2 before
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#NAMES_URL=' "$env_file" && return 0
  grep -q '^#DOCLING_URL=' "$env_file" && return 0
  log "Name finder"
  before=$(grep -E '^NAMES_(URL|API_KEY)=' "$env_file" || true)
  "$dir/deploy/install-names.sh" "$env_file" 9>&- || { warn "The name finder could not be installed or started: the organisations' models search for people alone until it runs (journalctl -u academy-names)" 2>&1; return 0; }
  if [ "$before" != "$(grep -E '^NAMES_(URL|API_KEY)=' "$env_file" || true)" ]; then
    log "Restarting $services (name finder settings)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- || warn "restarting $services failed" 2>&1
  fi
}

# The malware scanner for files of knowledge sources (ADR 0394): ClamAV's clamd on a local socket,
# its signatures kept current by freshclam. Once it passes its EICAR self-test the API gets
# CLAMD_SOCKET and reads no file unscanned. "#CLAMD_SOCKET=" in the API's settings switches it off.
# Its failure doesn't undo the deploy.
malware_scanner() {
  local dir=$1 services=$2 before
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#CLAMD_SOCKET=' "$env_file" && return 0
  log "Malware scanner"
  before=$(grep -E '^CLAMD_SOCKET=' "$env_file" || true)
  "$dir/deploy/install-clamav.sh" "$env_file" 9>&- || {
    if [ -n "$before" ]; then warn "ClamAV could not be set up: files of knowledge sources wait until it scans again (journalctl -u clamd@scan, on Debian -u clamav-daemon)" 2>&1;
    else warn "ClamAV could not be set up: files of knowledge sources are read without a malware scan until it runs" 2>&1; fi
    return 0
  }
  if [ "$before" != "$(grep -E '^CLAMD_SOCKET=' "$env_file" || true)" ]; then
    log "Restarting $services (malware scanner)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- || warn "restarting $services failed" 2>&1
  fi
}

# Content Credentials (C2PA) on AI-made pictures and videos (ADR 0290): the checked native library,
# and a test certificate while no real one is set (deploy/install-c2pa.sh). Its failure leaves them
# off; AI media keep the IPTC label in their XMP. With a line "#C2PA_LIBRARY_PATH=" it is switched off.
content_credentials() {
  local dir=$1 services=$2 before
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#C2PA_LIBRARY_PATH=' "$env_file" && return 0
  log "Content Credentials"
  before=$(grep -E '^C2PA_[A-Z_]+=' "$env_file" || true)
  "$dir/deploy/install-c2pa.sh" "$env_file" "$dir" 9>&- || warn "Content Credentials could not be set up: AI media carry only the IPTC label" 2>&1
  if [ "$before" != "$(grep -E '^C2PA_[A-Z_]+=' "$env_file" || true)" ]; then
    log "Restarting $services (Content Credentials settings)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after changing the Content Credentials settings (journalctl -u ${services// / -u })" 2>&1
  fi
}

# What the AI media of the last 14 days came with and left with, per kind and provider (ADR 0310):
# the log the API keeps, summed up. No person, organisation or file is in it. Only read.
content_credentials_log() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  local url db port container
  url=$(setting DATABASE_URL)
  case "$url" in
    *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*) ;;
    *) return 0 ;;
  esac
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  container=$(postgres_container "${port:-5432}")
  [ -n "$container" ] || { id postgres >/dev/null 2>&1 && command -v psql >/dev/null; } || return 0
  log "Content Credentials: what AI media came with (14 days)"
  superuser_psql "$container" "$db" -c "select format('%s | %s | %s | came: %s%s%s | left: %s | %s file(s), last %s%s', kind, generator, coalesce(media_type, '?'), coalesce(came_state, 'not read'), coalesce(' by ' || came_signer, ''), case when came_ai then ', says AI' when came_ai is false and came_state <> 'none' then ', does not say AI' else '' end, outcome, count(*), to_char(max(at) at time zone 'UTC', 'DD.MM. HH24:MI') || ' UTC', coalesce(' | ' || max(reason), '')) from public.content_credentials_log where at > now() - interval '14 days' group by kind, generator, media_type, came_state, came_signer, came_ai, outcome order by max(at) desc limit 60" 2>/dev/null \
    | grep . || echo "no AI media went through the marking in the last 14 days (or the log isn't there yet)"
}

# The learning app's model files (ADR 0378, 0405): the app's catalog lists a model only once the API
# fetched and checked its file. Shows each row's state, how far its fetch got, its error, and the free
# space beside STORAGE_DIR (a fetch needs the file plus 5 GiB), so a missing model can be explained.
model_files_report() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  local url db port container storage
  url=$(setting DATABASE_URL)
  case "$url" in
    *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*) ;;
    *) return 0 ;;
  esac
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  container=$(postgres_container "${port:-5432}")
  [ -n "$container" ] || { id postgres >/dev/null 2>&1 && command -v psql >/dev/null; } || return 0
  log "Learning app models: what the catalog can list"
  superuser_psql "$container" "$db" -c "select format('%s | %s | %s | %s | %s of %s MB%s%s', id, format, case when listed then 'listed' else 'not listed' end, state, fetched_bytes / 1048576, size_bytes / 1048576, coalesce(' | since ' || to_char(fetch_started_at at time zone 'UTC', 'DD.MM. HH24:MI') || ' UTC', ''), coalesce(' | ' || error, '')) from public.companion_models order by id" 2>/dev/null \
    | grep . || echo "no learning app models (or the table isn't there yet)"
  storage=$(setting STORAGE_DIR)
  [ -n "$storage" ] && [ -d "$storage" ] && echo "free beside STORAGE_DIR: $(df -h --output=avail "$storage" | tail -1 | tr -d ' ')"
  return 0
}

# The platform's own key management system (ADR 0300): OpenBao in a container, while deploy/kms.conf
# says KMS=openbao (deploy/install-openbao.sh). Nothing uses it until its second step; its failure
# changes nothing for the apps.
key_management() {
  local dir=$1 KMS=off
  [ -f "$dir/deploy/kms.conf" ] && [ -x "$dir/deploy/install-openbao.sh" ] || return 0
  # shellcheck disable=SC1091
  . "$dir/deploy/kms.conf"
  [ "$KMS" = openbao ] || return 0
  log "Key management"
  "$dir/deploy/install-openbao.sh" 9>&- || warn "the KMS could not be set up: nothing uses it yet, the apps are as they were" 2>&1
}

# This server runs no lab code (ADR 0497): lab nodes install from their own repository
# (Academy-lab-node). A main server with its own node "local" of before (ADR 0182): its agent, whose
# unit ran from this checkout, stops and goes, and its settings go aside. The node "local" stays in Admin
# console → Lab nodes until it is removed there. A lab node installed on this machine from its own
# repository (its unit runs from /opt/academy-lab) is left alone. The API's sandbox settings of before go.
lab_local_gone() {
  local unit=/etc/systemd/system/academy-lab-agent.service agent_env=/etc/academy/lab-agent.env
  local old='^#?LAB_(EXECUTION|RUNTIME|ISOLATION|OCI_RUNTIME|IMAGE_PREFIX|CONTAINER_LABELS|LANGUAGES|AGENT_FILE)='
  if [ -f "$unit" ] && ! grep -q '/opt/academy-lab/' "$unit"; then
    log "The lab agent of before"
    systemctl disable --now academy-lab-agent 9>&- >/dev/null 2>&1 || true
    rm -f "$unit"
    systemctl daemon-reload
    [ ! -f "$agent_env" ] || mv -f "$agent_env" "$agent_env.before-lab-node-repo"
    echo "lab agent: this server's own node is gone (ADR 0497); remove the node local under Admin console → Lab nodes"
  fi
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  if grep -qE "$old" "$env_file"; then
    sed -i -E "/$old/d" "$env_file"
    echo "lab: the sandbox settings of before are gone from $env_file (the API runs no code, ADR 0497)"
  fi
  return 0
}
