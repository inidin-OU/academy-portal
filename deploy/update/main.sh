# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): main, the command. Which request (a commit,
# rollback, preview-certificate, verify-compliance, restore-check, companions, maintenance-backup|restore), the
# deploy lock, the hand-over to deploy/app-update.sh where APP_DIR is set, then the update and the way back to the
# commit before when it fails. Also the companions run after every deploy (and a release's), the firewall tool's
# version, the daily security updates, and small helpers (the commit that runs, a free port, the API's settings).

main() {
  [ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
  local config=${ACADEMY_DEPLOY_CONFIG:-/etc/academy-portal-deploy.env}
  # shellcheck disable=SC1090
  [ -f "$config" ] && . "$config"
  # Before the split one file served both; of it only where node lives still applies here.
  if [ ! -f "$config" ] && [ -z "${ACADEMY_PATH:-}" ] && [ -f /etc/academy-deploy.env ]; then
    ACADEMY_PATH=$(sed -n 's/^ACADEMY_PATH=//p' /etc/academy-deploy.env | tail -1 | tr -d "\"'")
  fi
  # SSH and sudo start with a minimal PATH: add the usual places (and ACADEMY_PATH, e.g. a Node install).
  export PATH="${ACADEMY_PATH:+$ACADEMY_PATH:}$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  command -v node >/dev/null || fail "node not found; set ACADEMY_PATH in $config to the folder that contains it"
  # Post-quantum TLS at the edge (ADR 0610): nginx with an OpenSSL older than 3.5 goes on without the hybrid, and says so.
  openssl_pq_check

  local dir branch api_url web_url
  dir=${ACADEMY_DIR:-$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)}
  # A runtime in APP_DIR: the units run from <repo>/current, which points here.
  if [ -z "${ACADEMY_DIR:-}" ] && [ -f "$dir/.release/manifest.json" ] && [ "$(readlink -f "$dir/../../current" 2>/dev/null)" = "$dir" ]; then
    dir=$(cd "$dir/../.." && pwd)/current
  fi
  branch=${ACADEMY_BRANCH:-main}
  api_url=${ACADEMY_API_URL:-http://127.0.0.1:4000}
  web_url=${ACADEMY_WEB_URL:-http://127.0.0.1:3000}

  # Which commit: "<commit>" or "deploy [commit] [bundle]", as an argument or from an SSH forced
  # command (directly, or passed on through sudo as an argument); nothing means the checkout's HEAD.
  local request=${1:-${SSH_ORIGINAL_COMMAND:-}} wanted="" bundle="" certificate="" maintenance="" maintenance_id="" verify_commit="" restore_check="" companions_dir="" rollback=""
  [ -z "${2:-}" ] || [ "$request" != companions ] || request="companions $2"
  if [[ $request =~ ^verify-compliance\ ([0-9a-f]{40})$ ]]; then
    verify_commit=${BASH_REMATCH[1]}
  elif [[ $request == preview-certificate ]]; then
    certificate=1
  elif [[ $request =~ ^maintenance-(backup|restore)\ ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$ ]]; then
    # Backup and restore during a maintenance lock (ADR 0284); the console's tool runs them (ADR 0458).
    maintenance=${BASH_REMATCH[1]}
    maintenance_id=${BASH_REMATCH[2]}
  elif [[ $request =~ ^restore-check( timer)?$ ]]; then
    # The newest backup brought back, compared and deleted again (ADR 0380): the console's academy-restore-check (below).
    restore_check=${BASH_REMATCH[1]:+timer}
    restore_check=${restore_check:-manual}
  elif [ "$request" = rollback ]; then
    rollback=1
  elif [[ $request =~ ^companions\ (/[A-Za-z0-9._/-]+)$ ]]; then
    companions_dir=${BASH_REMATCH[1]}
  elif [[ $request =~ ^deploy( ([0-9a-f]{7,40}))?( bundle)?$ ]]; then
    wanted=${BASH_REMATCH[2]}
    bundle=${BASH_REMATCH[3]}
  elif [[ $request =~ ^[0-9a-f]{7,40}$ ]]; then
    wanted=$request
  elif [ -n "$request" ]; then
    fail "only \"deploy [commit] [bundle]\", \"rollback\", \"preview-certificate\", \"verify-compliance <sha>\", \"restore-check\", \"companions <release folder>\" or \"maintenance-backup|maintenance-restore <id>\" is allowed"
  fi

  # One deploy at a time.
  exec 9>/run/academy-deploy.lock
  flock -n 9 || fail "another deploy is running"

  # The update from this checkout into APP_DIR (deploy/app-update.sh, ADR 0444: build here, deliver
  # the runtime, nothing runs from the checkout). install.sh names APP_DIR.
  if [ -n "${APP_DIR:-}" ] && [ -z "$companions_dir$verify_commit$certificate$restore_check$maintenance" ]; then
    local git="git -c safe.directory=$dir" pnpm="" services="" api_service="" env_file="" web_only=""
    # shellcheck source=deploy/app-update.sh
    . "$dir/deploy/app-update.sh"
    if [ -n "$rollback" ]; then app_rollback; else app_main "$wanted" "$bundle"; fi
    exit $?
  fi
  [ -z "$rollback" ] || fail "rollback is for an installation into APP_DIR (install.sh names it in the deploy settings)"

  # A runtime in APP_DIR: its companions only.
  if [ -n "$companions_dir" ]; then
    release_companions "$companions_dir"
    exit $?
  fi

  cd "$dir"
  local git="git -c safe.directory=$dir" release=""
  [ ! -f "$dir/.release/manifest.json" ] || release=1
  [ -n "$release" ] || [ -d .git ] || fail "$dir is not a git checkout"
  if [ -n "$release" ] && [ -z "$verify_commit$certificate$restore_check$maintenance" ]; then
    fail "$dir is a runtime in APP_DIR: deploy from the checkout (sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh)"
  fi

  local services env_file
  services=${ACADEMY_SERVICES:-$(find_services "$dir")}
  local api_service web_only=""
  [ -n "$services" ] || fail "no systemd service runs from $dir; set ACADEMY_SERVICES in $config (install.sh sets the portal up)"
  # A unit named in the config that no longer runs from here was taken over by another checkout.
  services=$(units_here "$dir" "$services")
  [ -n "$services" ] || fail "none of the services runs from $dir any more"
  api_service=$(api_unit "$services")
  [ -n "$api_service" ] || web_only=1
  env_file=${ACADEMY_ENV_FILE:-$(api_env_file "$services")}
  if [ -n "$web_only" ]; then env_file=""; api_url=""; fi

  # Read-only verification after CI deployed this exact commit. No fetch, build, migration or restart.
  if [ -n "$verify_commit" ]; then
    [ -n "$api_service" ] || fail "no API to verify"
    if [ -n "$release" ]; then
      [ "$(node -e 'process.stdout.write(require(process.argv[1]).commit)' "$dir/.release/manifest.json")" = "$verify_commit" ] || fail "requested commit is not deployed"
    else
      [ "$($git rev-parse HEAD)" = "$verify_commit" ] || fail "requested commit is not deployed"
    fi
    systemctl is-active --quiet "$api_service" || fail "API is not active"
    local verify_pid
    verify_pid=$(systemctl show -p MainPID --value "$api_service")
    node "$dir/apps/api/dist/ops/compliance-status-cli.js" "$verify_pid" || fail "compliance readback failed"
    echo "compliance verified commit: $verify_commit"
    exit 0
  fi

  local pnpm=""
  # A release brings everything built: its commands need no pnpm.
  [ -n "$release" ] || pnpm=$(find_pnpm) || fail "pnpm not found (install it: npm install -g pnpm@10.34.9)"

  if [ -n "$certificate" ]; then
    preview_certificate "$dir" "$services"
    exit $?
  fi
  if [ -n "$restore_check" ]; then
    # The console's (ADR 0007 of the console): its command, put in place by the console's
    # deploy, runs the check and its monthly timer. It takes a while and changes nothing of the Academy:
    # deploys go on meanwhile.
    local check_tool=${ACADEMY_RESTORE_CHECK_TOOL:-/usr/local/sbin/academy-restore-check}
    [ -x "$check_tool" ] || fail "no $check_tool: the console puts it there (its deploy/update.sh): update the console first"
    exec 9>&-
    if [ "$restore_check" = timer ]; then exec "$check_tool" timer; fi
    exec "$check_tool"
  fi
  if [ -n "$maintenance" ]; then
    # The console's (ADR 0458): its tool (the console's deploy/maintenance.sh, put in
    # place by the console's deploy) takes the schemas of the portal, the operator and the console, with
    # the role that owns each. This deploy's lock goes first; the tool takes its own.
    local tool=${ACADEMY_MAINTENANCE_TOOL:-/usr/local/sbin/academy-maintenance}
    [ -x "$tool" ] || fail "no $tool: the console puts it there (its deploy/update.sh): update the console first"
    exec 9>&-
    exec "$tool" "$maintenance" "$maintenance_id"
  fi

  log "Academy in $dir"
  echo "services: $services"
  echo "settings: ${env_file:-none found}"
  [ -z "$web_only" ] || echo "mode:     web app only (no API runs from here)"
  echo "pnpm:     $pnpm ($($pnpm -v))"

  if [ -n "$($git status --porcelain --untracked-files=no)" ]; then
    $git status --short
    fail "local changes in $dir; commit or discard them first"
  fi

  local previous target=""
  previous=$($git rev-parse HEAD)
  deploy_target "$wanted" "$bundle"
  # The keys first: nothing is built for an update that would stop at them.
  shared_keys
  # A commit without the API would leave the running API without its code.
  if [ -z "$web_only" ] && ! $git cat-file -e "$target:apps/api/package.json" 2>/dev/null; then
    fail "$target has no API, but $api_service runs from $dir: let the portal's checkout take the API over first"
  fi

  log "Current: $($git log --oneline -1 "$previous")"
  log "Target:  $($git log --oneline -1 "$target")"

  # Portal deploys only in a maintenance window, once the console switched that on (ADR 0284).
  if [ "$previous" != "$target" ] && [ -z "$web_only" ] && [ -f "$dir/deploy/maintenance.sh" ]; then
    # shellcheck source=deploy/maintenance.sh
    . "$dir/deploy/maintenance.sh"
    deploy_allowed "$previous" "$target" || exit 0
  fi

  if [ "$previous" = "$target" ] && [ -z "${ACADEMY_FORCE:-}" ]; then
    echo "already deployed; checking it is healthy"
    healthy "$api_url" "$web_url" || fail "already on $target but not healthy; run with ACADEMY_FORCE=1 to rebuild"
    # Like the services below, pgvector is checked (and its state logged) on every run.
    if [ -n "$env_file" ]; then vector_store; fi
    [ -n "$web_only" ] || companions
    exit 0
  fi

  if deploy "$target"; then
    log "Deployed $($git log --oneline -1 "$target")"
    ! declare -F deploy_noted >/dev/null || deploy_noted "$target"
    [ -n "$web_only" ] || companions
    exit 0
  fi

  log "Deploy failed: going back to $($git log --oneline -1 "$previous")"
  if deploy "$previous"; then fail "deploy of $target failed; $previous is running again"; fi
  fail "deploy of $target failed and so did going back; look at: journalctl -u ${services// / -u }"
}

# The commit that runs from $dir: a release's manifest says it, a checkout's HEAD.
running_commit() {
  if [ -f "$dir/.release/manifest.json" ]; then
    node -e 'process.stdout.write(require(process.argv[1]).commit)' "$dir/.release/manifest.json"
  else
    git -c safe.directory="$dir" -C "$dir" rev-parse HEAD
  fi
}

# What runs beside the API, checked or set up on every deploy (not in a web-only installation).
companions() {
  api_account
  database_role
  readyz_access "$dir"
  web_sites "$dir"
  media_server "$dir"
  document_reader "$dir" "$services"
  name_finder "$dir" "$services"
  malware_scanner "$dir" "$services"
  content_credentials "$dir" "$services"
  content_credentials_log
  model_files_report
  key_management "$dir"
  lab_local_gone
  lab_tunnel "$dir" "$services"
  lab_door "$dir" "$services"
  lab_preview "$dir" "$services"
  content_host "$dir" "$services"
  docs_site "$dir"
  git_area "$dir" "$services"
  legacy_sites "$dir"
  upload_size
  frame_options
  edge_tls "$dir"
  maintenance_pages "$dir"
  connector_host "$dir" "$services"
  relay_node "$dir"
  network_tool "$dir"
  mail_server
  portal_domains "$dir"
  api_user "$dir" "$services"
  system_updates
  log_retention || warn "the logs' retention could not be set (above)" 2>&1
  log_shipper
}

# The log shipper beside the host probe (ADR 0670), renewed with each deploy where the probe and its update helper are.
log_shipper() {
  local ship
  ship="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../host-probe/log-ship.sh"
  [ ! -f "$ship" ] || bash "$ship" --install || warn "the log shipper could not be renewed (above)" 2>&1
}

# The companions of a runtime in APP_DIR (deploy/app-update.sh switched to it): its folder is read-only,
# root's, without Git, and nothing of the apps is built in it. The services are the units that run from
# it, the API's settings their EnvironmentFile, as for a checkout. The lab's and the Git area's images
# are built here from its infra/ folder, as from a checkout.
# A database on another machine is left to deploy/db/setup.sh and deploy/db/grants.sql (database_role
# and relay_node see that by themselves).
release_companions() {
  dir=$1
  [ -f "$dir/.release/manifest.json" ] || fail "$dir isn't a runtime delivered into APP_DIR (no .release/manifest.json)"
  services=${ACADEMY_SERVICES:-$(find_services "$dir")}
  [ -n "$services" ] || fail "no systemd service runs from $dir (WorkingDirectory in it)"
  api_service=$(api_unit "$services")
  web_only=""
  [ -n "$api_service" ] || web_only=1
  env_file=${ACADEMY_ENV_FILE:-$(api_env_file "$services")}
  if [ -n "$web_only" ]; then env_file=""; api_url=""; fi
  log "Companions of the release in $dir"
  echo "services: $services"
  echo "settings: ${env_file:-none found}"
  if [ -n "$web_only" ]; then
    echo "web app only: no companions"
    return 0
  fi
  companions
}

# The firewall tool is the admin console's (its deploy/academy-network, ADR 0449 and the console's ADR 0007):
# its installer and its update put it in /usr/local/sbin, and nothing here does. (The exceptions are the media
# and TURN servers, which have no console: install.sh --roles rtc|turn puts this repository's
# deploy/academy-network, byte for byte the console's, there; lab nodes bring their own copy, ADR 0497.) What this deploy keeps is the check: the portal's firewall rules (the lab's
# door, the relay) need a tool of at least ACADEMY_NETWORK_MIN, and the console's update brings it. The
# tool is never loaded here (academy-network apply and confirm do that). Version 5: the machine's only
# firewall, with the forward chain the Git area's image build (docker build --pull) needs.
ACADEMY_NETWORK_MIN=7
network_tool() {
  local have
  [ -x /usr/local/sbin/academy-network ] || { echo "academy-network: not installed here (the admin console puts it there)"; return 0; }
  have=$(/usr/local/sbin/academy-network version 2>/dev/null || echo 0)
  [[ $have =~ ^[0-9]+$ ]] || have=0
  [ "$have" -ge "$ACADEMY_NETWORK_MIN" ] || warn "academy-network is version $have, the portal needs $ACADEMY_NETWORK_MIN: update the admin console first (sudo deploy/update.sh there)" 2>&1
  # Version 6 says whether it is the machine's only firewall, else what to do (a second one stops the Git
  # area's image builds); only shown, never loaded here.
  [ "$have" -lt 6 ] || /usr/local/sbin/academy-network status 2>&1 | sed 's/^/firewall: /' || true
  return 0
}

# The system's security updates, applied every day by themselves: dnf-automatic (security updates
# only) on RHEL-like systems, unattended-upgrades (the security archive) on Debian and Ubuntu. Set up
# here on every deploy where they aren't yet, so a server install.sh didn't make gets them
# too; ACADEMY_AUTO_UPDATES=no in the deploy settings leaves them to whoever runs the server. They
# restart nothing themselves; a package's own upgrade may restart its service (nginx, docker).
system_updates() {
  log "System security updates"
  if [ "${ACADEMY_AUTO_UPDATES:-yes}" = no ]; then echo "automatic security updates: left to you (ACADEMY_AUTO_UPDATES=no)"; return 0; fi
  if command -v dnf >/dev/null; then
    rpm -q dnf-automatic >/dev/null 2>&1 || dnf install -y -q dnf-automatic 9>&- >/dev/null 2>&1 || { warn "dnf-automatic could not be installed: apply security updates by hand" 2>&1; return 0; }
    local conf=/etc/dnf/automatic.conf
    if [ -f "$conf" ]; then
      sed -i -E 's/^upgrade_type[[:space:]]*=.*/upgrade_type = security/; s/^apply_updates[[:space:]]*=.*/apply_updates = yes/' "$conf"
    fi
    systemctl is-enabled -q dnf-automatic.timer 2>/dev/null || systemctl enable --now dnf-automatic.timer 9>&- >/dev/null 2>&1 ||
      { warn "dnf-automatic's timer could not be switched on: apply security updates by hand" 2>&1; return 0; }
    echo "dnf-automatic: security updates every day, applied ($(grep -E '^(upgrade_type|apply_updates)' "$conf" 2>/dev/null | tr -d ' ' | paste -sd ' '))"
    echo "next run: $(systemctl show -p NextElapseUSecRealtime --value dnf-automatic.timer 2>/dev/null)"
  elif command -v apt-get >/dev/null; then
    dpkg -s unattended-upgrades >/dev/null 2>&1 || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades 9>&- >/dev/null ||
      { warn "unattended-upgrades could not be installed: apply security updates by hand" 2>&1; return 0; }
    [ -f /etc/apt/apt.conf.d/20auto-upgrades ] ||
      printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
    systemctl enable --now unattended-upgrades 9>&- >/dev/null 2>&1 || true
    echo "unattended-upgrades: security updates every day"
  fi
  # Where Node comes from, for the log. Node is the server operation's (ADR 0565): install.sh lays it
  # out once, a package is updated with the system, and no deploy changes it.
  local node owner
  node=$(readlink -f "$(command -v node)" 2>/dev/null || true)
  # Node from nodejs.org (install.sh's) belongs to no package: rpm and dpkg both fail, and under
  # set -e that must not end the companions (otherwise the companions after it never run, and the
  # deploy says "a companion failed").
  owner=$( { rpm -qf "$node" 2>/dev/null || dpkg -S "$node" 2>/dev/null || true; } | head -1)
  echo "node: $node $(node -v 2>/dev/null) ($( [ -n "$owner" ] && echo "package $owner" || echo "no package"); the server operation keeps it current)"
}

# Whether nothing listens on a TCP port of this server, on any address.
port_free() {
  if command -v ss >/dev/null; then
    ! ss -Hltn "( sport = :$1 )" 2>/dev/null | grep -q .
  else
    ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
  fi
}

# One setting in the API's settings file: replaced, or added at the end.
set_setting() {
  local key=$1 value=$2
  sed -i "/^$key=/d" "$env_file"
  printf '%s=%s\n' "$key" "$value" >> "$env_file"
}
setting() { sed -n "s/^$1=//p" "$env_file" | tail -1; }
host_of() { printf '%s' "$1" | sed -E 's#^https?://##; s#[:/].*$##'; }
