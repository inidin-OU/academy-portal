# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): the Git area and its gate, the services'
# users (web_owner, api_account, api_user), the health check after a restart, and how the installation is
# found: its units, the API's unit and settings file, pnpm.

# The Git area (ADR 0188): git http-backend in one container of its own under gVisor, without network
# and with a read-only root; it sees only the repositories (/srv/academy-git). It runs as the API's
# user, which owns the repositories, and the API calls git in it through the Git gate, a small root
# service that holds the docker socket for it (ADR 0265). Clients clone from git.<web app's host>,
# which nginx sends to the API's /git routes. Without gVisor Git stays off; "#GIT_SERVER=" in the
# API's settings keeps it off. A new image or user replaces the container, the repositories stay.
git_area() {
  local dir=$1 services=$2 host domain before running image user
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#GIT_SERVER=' "$env_file" && return 0
  command -v docker >/dev/null || return 0
  # The Git area's container runs under gVisor (ADR 0188); this server runs no lab code (ADR 0497).
  if ! docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q '"runsc"'; then
    log "gVisor for the Git area"
    "$dir/deploy/install-gvisor.sh" 9>&- || true
  fi
  if ! docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q '"runsc"'; then
    warn "Git area off: docker has no gVisor runtime (runsc)" 2>&1
    return 0
  fi
  log "Git area"
  before=$(grep -E '^GIT_(SERVER|ROOT|PUBLIC_URL|GATE)=' "$env_file" || true)
  user="$(id -u academy-api):$(id -g academy-api)"
  install -d -m 0750 /srv/academy-git
  # Earlier the repositories were the container's user 10001's.
  [ "$(stat -c %u:%g /srv/academy-git)" = "$user" ] || chown -R "$user" /srv/academy-git
  if ! docker build -q --pull -t academy-git:latest "$dir/infra/git" 9>&- >/dev/null; then
    warn "the Git image could not be built; Git stays as it was" 2>&1
    return 0
  fi
  running=$(docker inspect -f '{{.Image}}' academy-git 2>/dev/null || true)
  image=$(docker image inspect -f '{{.Id}}' academy-git:latest)
  if [ "$running" != "$image" ] || [ "$(docker inspect -f '{{.State.Running}}' academy-git 2>/dev/null)" != true ] ||
    [ "$(docker inspect -f '{{.Config.User}}' academy-git 2>/dev/null)" != "$user" ]; then
    docker rm -f academy-git >/dev/null 2>&1 || true
    if ! docker run -d --name academy-git --restart unless-stopped --runtime=runsc --network none --read-only \
      --tmpfs /tmp:size=64m --cap-drop ALL --security-opt no-new-privileges --memory 1g --pids-limit 256 \
      --user "$user" -v /srv/academy-git:/repos academy-git:latest 9>&- >/dev/null; then
      warn "the Git container did not start; Git is off" 2>&1
      sed -i '/^GIT_SERVER=/d' "$env_file"
      return 0
    fi
  fi
  docker exec academy-git git --version >/dev/null 2>&1 || { warn "git does not answer in its container; Git is off" 2>&1; sed -i '/^GIT_SERVER=/d' "$env_file"; return 0; }
  git_gate "$dir" || { sed -i '/^GIT_SERVER=/d; /^GIT_GATE=/d' "$env_file"; return 0; }
  sed -i '/^GIT_SERVER=/d; /^GIT_ROOT=/d; /^GIT_GATE=/d' "$env_file"
  printf 'GIT_SERVER=container\nGIT_ROOT=/srv/academy-git\nGIT_GATE=/run/academy-git/gate.sock\n' >> "$env_file"
  # The clone address: git.<web app's host> once it has a DNS entry and HTTPS (else the API's /git).
  host=$(base_host)
  domain="git.$host"
  if [ -n "$host" ] && command -v nginx >/dev/null && getent hosts "$domain" >/dev/null 2>&1; then
    nginx_site "$dir" "$domain" "$dir/deploy/nginx-git.conf" 'git\.academy\.example\.com'
    if [ -d "/etc/letsencrypt/live/$domain" ]; then
      sed -i '/^GIT_PUBLIC_URL=/d' "$env_file"
      printf 'GIT_PUBLIC_URL=https://%s\n' "$domain" >> "$env_file"
    fi
  else
    echo "clone address: $domain has no DNS entry yet; clients clone from the API's /git meanwhile"
  fi
  if [ "$before" != "$(grep -E '^GIT_(SERVER|ROOT|PUBLIC_URL|GATE)=' "$env_file" || true)" ]; then
    log "Restarting $services (Git area)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || warn "the apps didn't come back after switching Git on" 2>&1
  fi
  host=$(sed -n 's/^GIT_PUBLIC_URL=//p' "$env_file" | tail -1)
  echo "Git: ${host:-<API>/git}/<owner>/<name>.git"
}

# The web app writes its cache into apps/web/.next, which the build (as root) made anew: it belongs
# to the user the web app's unit runs as.
web_owner() {
  local unit user
  for unit in $services; do
    [[ $(systemctl show -p WorkingDirectory --value "$unit" 2>/dev/null) == */apps/web ]] || continue
    user=$(systemctl show -p User --value "$unit" 2>/dev/null)
    [ -n "$user" ] && [ "$user" != root ] && [ -d apps/web/.next ] && chown -R "$user" apps/web/.next
  done
  return 0
}

# The API's own system user (ADR 0265). It has no rights beyond its files: no docker, no sudo, no
# capabilities. Made first, so the Git area can give its container this user.
api_account() {
  [ -n "$api_service" ] || return 0
  id -u academy-api >/dev/null 2>&1 && return 0
  useradd --system --user-group --no-create-home --home-dir /var/lib/academy --shell "$(command -v nologin || echo /bin/false)" academy-api
  echo "API user: made academy-api"
}

# The Git gate (ADR 0265): git in the container academy-git for the API, as a small root service on
# /run/academy-git/gate.sock (group academy-api). Fails when it doesn't come up; Git then stays off.
git_gate() {
  local dir=$1 unit=/etc/systemd/system/academy-git-gate.service i
  sed -e "s#/opt/academy#$dir#g" -e "s#^ExecStart=/usr/bin/node #ExecStart=$(command -v node) #" "$dir/deploy/academy-git-gate.service" > "$unit.new"
  if cmp -s "$unit.new" "$unit"; then
    rm -f "$unit.new"
  else
    mv "$unit.new" "$unit"
    systemctl daemon-reload
    systemctl enable --quiet academy-git-gate
  fi
  systemctl restart academy-git-gate 9>&- || { err "the Git gate did not start (journalctl -u academy-git-gate); Git is off" 2>&1; return 1; }
  for i in $(seq 1 10); do
    [ -S /run/academy-git/gate.sock ] && { echo "Git gate: /run/academy-git/gate.sock"; return 0; }
    sleep 1
  done
  warn "the Git gate has no socket (journalctl -u academy-git-gate); Git is off" 2>&1
  return 1
}

# The API runs as academy-api, not root (ADR 0265): a drop-in for its unit sets the user and keeps
# it from gaining rights. Its files become its own: the storage and, read-only, its settings
# (root:academy-api 0640). Code runs on the lab nodes (ADR 0497) and git through the Git
# gate, so nothing in the API needs root.
# If the API doesn't come back as academy-api, the drop-in goes again and the log says so loudly.
api_user() {
  local dir=$1 services=$2 dropin storage work port changed=""
  [ -n "$api_service" ] && [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  log "API user"
  dropin=/etc/systemd/system/$api_service.d/academy-user.conf
  work=$(systemctl show -p WorkingDirectory --value "$api_service")
  storage=$(setting STORAGE_DIR)
  storage=${storage:-.data/storage}
  [[ $storage == /* ]] || storage="$work/$storage"
  install -d -m 750 "$storage"
  [ "$(stat -c %U "$storage")" = academy-api ] || chown -R academy-api:academy-api "$storage"
  chown root:academy-api "$env_file"
  chmod 640 "$env_file"
  if ! runuser -u academy-api -- test -r "$env_file" -a -w "$storage" -a -x "$work"; then
    warn "academy-api can't read $env_file, write $storage or reach $work: the API stays as it is" 2>&1
    return 0
  fi
  # The superuser's password and the admin console's settings stay out of the API's reach.
  [ ! -f /root/academy-postgres-superuser.txt ] || chmod 600 /root/academy-postgres-superuser.txt
  for f in /etc/Academy-admin.env /etc/academy-admin-deploy.env; do
    [ -f "$f" ] || continue
    # Root reads them (the console's deploy and units); others lose their rights to them.
    [ "$(stat -c %G "$f")" != academy-api ] || chgrp root "$f"
    [ $(( 0$(stat -c %a "$f") & 7 )) -eq 0 ] || { chmod o-rwx "$f"; echo "API user: $f no longer readable by others"; }
    if runuser -u academy-api -- test -r "$f"; then warn "$f can be read by the API's user" 2>&1; fi
  done
  install -d -m 755 "$(dirname "$dropin")"
  printf '%s\n' "# The API's own user (ADR 0265), written by deploy/update.sh." "[Service]" "User=academy-api" "Group=academy-api" \
    "NoNewPrivileges=yes" "ProtectSystem=full" "ProtectHome=yes" "CapabilityBoundingSet=" "AmbientCapabilities=" > "$dropin.new"
  if cmp -s "$dropin.new" "$dropin"; then rm -f "$dropin.new"; else mv "$dropin.new" "$dropin"; changed=1; fi
  if [ -n "$changed" ] || [ "$(systemctl show -p User --value "$api_service")" != academy-api ] ||
    [ "$(ps -o uid= -p "$(systemctl show -p MainPID --value "$api_service")" 2>/dev/null | tr -d ' ')" != "$(id -u academy-api)" ]; then
    systemctl daemon-reload
    log "Restarting $services (as academy-api)"
    # shellcheck disable=SC2086
    if ! { systemctl restart $services 9>&- && healthy "$api_url" "$web_url"; }; then
      rm -f "$dropin"
      systemctl daemon-reload
      # shellcheck disable=SC2086
      systemctl restart $services 9>&- && healthy "$api_url" "$web_url" || true
      warn "the API did not come back as academy-api (journalctl -u $api_service): it runs as root again" 2>&1
    fi
  fi
  echo "API user: $(systemctl show -p User --value "$api_service" | sed 's/^$/root/') (systemctl show -p User $api_service)"
}

# Waits up to a minute for the API and the web app to answer.
healthy() {
  local api=$1 web=$2 i
  log "Health check"
  for i in $(seq 1 30); do
    if { [ -z "$api" ] || curl -fsS -o /dev/null --max-time 5 "$api/readyz"; } && curl -fsS -o /dev/null --max-time 10 "$web/"; then
      echo "${api:+API and }web app answer"
      return 0
    fi
    sleep 2
  done
  echo "no answer from ${api:+$api/readyz or }$web/ after 60 s"
  # shellcheck disable=SC2086
  systemctl --no-pager --lines=20 status $services || true
  return 1
}

# systemd services whose working directory is inside the repository (API and web app).
find_services() {
  local dir=$1 unit wd
  systemctl list-units --type=service --all --no-legend --plain | awk '{print $1}' | while read -r unit; do
    wd=$(systemctl show -p WorkingDirectory --value "$unit" 2>/dev/null || true)
    case "$wd" in "$dir" | "$dir"/*) printf '%s ' "$unit" ;; esac
  done | sed 's/ $//'
}

# The units of a list that exist and run from this checkout.
units_here() {
  local dir=$1 unit wd kept=""
  for unit in $2; do
    wd=$(systemctl show -p WorkingDirectory --value "$unit" 2>/dev/null || true)
    case "$wd" in
      "$dir" | "$dir"/*) kept="$kept $unit" ;;
      *) warn "$unit no longer runs from $dir (${wd:-not installed}): left alone" ;;
    esac
  done
  printf '%s' "${kept# }"
}

# The API's unit (the one running from apps/api), if one runs from here.
api_unit() {
  local unit
  for unit in $1; do
    if [[ $(systemctl show -p WorkingDirectory --value "$unit") == */apps/api ]]; then
      printf '%s' "$unit"
      return
    fi
  done
}

# The API service's settings file (the unit running from apps/api).
api_env_file() {
  local unit
  for unit in $1; do
    if [[ $(systemctl show -p WorkingDirectory --value "$unit") == */apps/api ]]; then
      # The first one: the shared keys' files come after it (EnvironmentFile=, ADR 0481).
      systemctl show -p EnvironmentFiles --value "$unit" | awk '{print $1}' | sed 's/^-//' | grep -v "^$KEYS_DIR/" | head -1
      return
    fi
  done
}

find_pnpm() {
  local candidate node_dir
  node_dir=$(dirname "$(readlink -f "$(command -v node)")")
  for candidate in "$(command -v pnpm || true)" "$node_dir/pnpm" "$(npm prefix -g 2>/dev/null)/bin/pnpm" /usr/local/bin/pnpm /usr/bin/pnpm; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then echo "$candidate"; return 0; fi
  done
  if command -v corepack >/dev/null; then echo "corepack pnpm"; return 0; fi
  return 1
}
