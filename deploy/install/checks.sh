# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the checks before anything is installed
# (the system, memory, disk, ports, DNS, the database server, outgoing connections), and those of the
# roles turn and rtc. A failed check stops the installation before it changes the machine.

# ── Checks before ───────────────────────────────────────────────────────

os_family() {
  # shellcheck disable=SC1091
  . /etc/os-release
  case "$ID:${VERSION_ID%%.*}" in
    almalinux:9 | rocky:9 | rhel:9 | almalinux:10 | rocky:10 | rhel:10) echo rhel ;;
    debian:12 | debian:13) echo debian ;;
    ubuntu:24) echo ubuntu ;;
    *) echo "unsupported:$PRETTY_NAME" ;;
  esac
}

# Debian 13, the one system of the node roles rtc and turn ($1: another os-release file, for the tests).
debian13() {
  # shellcheck disable=SC1090
  (. "${1:-/etc/os-release}" && [ "$ID:${VERSION_ID%%.*}" = debian:13 ])
}

port_used() {
  if command -v ss >/dev/null; then ss -Hltn "( sport = :$1 )" 2>/dev/null | grep -q .; else (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; fi
}

reachable() { timeout 8 bash -c "exec 3<>/dev/tcp/$1/$2" 2>/dev/null; }

checks() {
  log "Checking this machine (roles: $ROLES)"
  local family mem disk failed="" host addresses mine p smtp_host smtp_port where
  family=$(os_family)
  if [ "$INSTALL_MODE" = native ]; then
    case $family in unsupported:*) fail "native installation on ${family#unsupported:}: supported are AlmaLinux/Rocky/RHEL 9 and 10, Debian 12 and 13 and Ubuntu 24.04 (or use INSTALL_MODE=docker)" ;; esac
    # Media and TURN servers run on Debian 13 only (the owner, 01.12.2026; ADR 0484): the only system they
    # were tested on, and the console's host probe knows Debian's packages. Anything else stops here.
    if { has_role rtc || has_role turn; } && ! debian13; then
      fail "a media or TURN server runs on Debian 13 only, not on $(. /etc/os-release && echo "$PRETTY_NAME"): install it on a Debian 13 machine"
    fi
    # Post-quantum TLS at the edge (ADR 0610): with an OpenSSL older than 3.5 nginx goes without the hybrid.
    openssl_pq_check install
    echo "system: $family"
  else
    command -v docker >/dev/null && docker compose version >/dev/null 2>&1 || fail "docker with the compose plugin is needed for INSTALL_MODE=docker"
    echo "system: $(docker compose version | head -1)"
  fi
  # The limits come from the machine (deploy/sizing.sh); here only whether it is big enough at all.
  mem=$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)
  if has_role portal; then
    if [ "$mem" -lt 3500 ]; then failed=1; warn "memory: ${mem} MB; a portal server needs at least 4 GB (8 GB with the code lab or the document reader)"
    elif [ "$mem" -lt 7500 ] && { has_module lab || has_module docling; }; then warn "memory: ${mem} MB; the code lab and the document reader want 8 GB"
    else echo "memory: ${mem} MB"; fi
  elif [ "$mem" -lt 1800 ]; then failed=1; warn "memory: ${mem} MB; at least 2 GB are needed"
  else echo "memory: ${mem} MB"; fi
  where=/var/lib
  ! has_role portal || where=$(dirname "$INSTALL_DIR")
  mkdir -p "$where"
  disk=$(df -Pm "$where" | awk 'NR == 2 {print int($4 / 1024)}')
  if [ -n "${DATA_DIR:-}" ]; then
    # The data goes to DATA_DIR; the system disk keeps the system, the checkout and the runtime.
    if [ ! -d "$DATA_DIR" ]; then failed=1; warn "data folder: $DATA_DIR doesn't exist; mount the data disk there first"
    else
      local data_disk
      data_disk=$(df -Pm "$DATA_DIR" | awk 'NR == 2 {print int($4 / 1024)}')
      if [ "$data_disk" -lt 20 ]; then failed=1; warn "data folder: ${data_disk} GB free in $DATA_DIR; at least 20 GB are needed (more for videos)"; else echo "data folder: ${data_disk} GB free in $DATA_DIR"; fi
    fi
    if [ "$disk" -lt 10 ]; then failed=1; warn "disk: ${disk} GB free in $where; at least 10 GB are needed beside the data folder"; else echo "disk: ${disk} GB free in $where"; fi
  elif [ "$disk" -lt 20 ]; then failed=1; warn "disk: ${disk} GB free in $where; at least 20 GB are needed (more for videos and the database)"; else echo "disk: ${disk} GB free"; fi
  if ! has_role portal; then
    ! has_role rtc || rtc_checks || failed=1
    ! has_role turn || turn_checks || failed=1
    [ -z "$failed" ] || fail "the machine isn't ready (above); fix it and run again (--check checks only)"
    return 0
  fi
  # The database server (a provision): the portal must reach PostgreSQL and Redis there.
  if [ "$INSTALL_MODE" = native ]; then
    if reachable "$DB_HOST" "$DB_PORT"; then echo "database: $DB_HOST:$DB_PORT answers"; else failed=1; warn "database: $DB_HOST:$DB_PORT can't be reached (its firewall must let this machine in)"; fi
    if reachable "$REDIS_HOST" "$REDIS_PORT"; then echo "redis: $REDIS_HOST:$REDIS_PORT answers"; else failed=1; warn "redis: $REDIS_HOST:$REDIS_PORT can't be reached"; fi
  fi
  for p in 80 443; do
    if port_used "$p"; then
      # nginx already running here is fine for a native installation: sites are added to it.
      if [ "$INSTALL_MODE" = native ] && ss -Hltnp "( sport = :$p )" 2>/dev/null | grep -q nginx; then echo "port $p: nginx (sites are added to it)"
      else failed=1; warn "port $p is in use: $(ss -Hltnp "( sport = :$p )" 2>/dev/null | head -1)"; fi
    else echo "port $p: free"; fi
  done
  mine=" $(hostname -I 2>/dev/null) "
  [ -z "${PUBLIC_IP:-}" ] || mine="$mine$PUBLIC_IP "
  # The CI's end-to-end test has no public DNS, no Let's Encrypt and no mail server (ci_test_guard).
  if [ -n "$CI_TEST" ]; then echo "CI TEST: DNS, outgoing and mail server checks skipped"
  else
  while read -r host; do
    addresses=$(getent ahosts "$host" | awk '{print $1}' | sort -u | paste -sd ' ')
    if [ -z "$addresses" ]; then failed=1; warn "DNS: $host has no address; point it at this server"
    elif ! (for a in $addresses; do case "$mine" in *" $a "*) exit 0 ;; esac; done; exit 1); then
      # Behind NAT the public address isn't on an interface: PUBLIC_IP in the answers names it.
      warn "DNS: $host points at $addresses, not at an address of this server ($mine); certificates need it (set PUBLIC_IP when the server is behind NAT)"
    else echo "DNS: $host → $addresses"; fi
  done < <(hosts)
  for p in registry.npmjs.org:443 acme-v02.api.letsencrypt.org:443; do
    if reachable "${p%:*}" "${p#*:}"; then echo "outgoing: ${p%:*} answers"; else failed=1; warn "outgoing: ${p%:*} on port ${p#*:} can't be reached"; fi
  done
  fi
  # Installed already: updates come from the checkout.
  [ ! -e "$ENV_FILE" ] || fail "$ENV_FILE exists: the portal is installed already. Updates: sudo git -C $here pull --ff-only && sudo $here/deploy/update.sh"
  if [ -e "$here/$DOCKER_ENV" ]; then
    # An installation that stopped after its settings (and maybe its empty database) were made, before
    # it finished: it holds no data yet, so it is started over.
    [ -e "$here/deploy/docker/.installed" ] ||
      fail "an earlier installation with Docker stopped before it finished. Start it over: sudo docker compose --project-directory $here/deploy/docker down -v && sudo rm $here/$DOCKER_ENV $here/deploy/docker/api.env, then sudo ./install.sh again"
    fail "$here/$DOCKER_ENV exists: installed with Docker already. Updates: sudo ./install.sh --update"
  fi
  # Built in this checkout: it must be one, at a commit (deploy/update.sh delivers that commit).
  if [ "$INSTALL_MODE" = native ] && ! git -c safe.directory="$here" -C "$here" rev-parse --verify -q HEAD >/dev/null; then
    failed=1; warn "checkout: $here is no git checkout with a commit (git clone the portal's repository, then run its install.sh)"
  fi
  [ -z "$failed" ] || fail "the server isn't ready (above); fix it and run again (--check checks only)"
}


# The role turn alone: its name points here, coturn's ports and port 80 (certbot's) are free, Let's
# Encrypt is reachable. Never beside LiveKit: both take UDP 3478.
turn_checks() {
  local failed="" p addresses mine
  [ ! -f /etc/academy/livekit.yaml ] || { failed=1; warn "LiveKit is set up here (/etc/academy/livekit.yaml): its TURN takes 3478 too; a TURN server goes on a machine of its own"; }
  if port_used 80 && ! ss -Hltnp "( sport = :80 )" 2>/dev/null | grep -q certbot; then failed=1; warn "port 80 is in use (certbot needs it for the certificate): $(ss -Hltnp "( sport = :80 )" 2>/dev/null | head -1)"; fi
  for p in 3478 5349; do
    if port_used "$p" && ! ss -Hltnp "( sport = :$p )" 2>/dev/null | grep -q turnserver; then failed=1; warn "port $p is in use (coturn needs it): $(ss -Hltnp "( sport = :$p )" 2>/dev/null | head -1)"; fi
  done
  if [ -n "$CI_TEST" ]; then
    echo "CI TEST: DNS and outgoing checks skipped"
  else
    mine=" $(hostname -I 2>/dev/null) ${TURN_PUBLIC_IP:-} ${PUBLIC_IP:-} "
    addresses=$(getent ahosts "$TURN_HOST" | awk '{print $1}' | sort -u | paste -sd ' ')
    if [ -z "$addresses" ]; then failed=1; warn "DNS: $TURN_HOST has no address; point it at this server"
    elif ! (for a in $addresses; do case "$mine" in *" $a "*) exit 0 ;; esac; done; exit 1); then
      warn "DNS: $TURN_HOST points at $addresses, not at an address of this server ($mine); its certificate needs it (TURN_PUBLIC_IP behind NAT)"
    else echo "DNS: $TURN_HOST → $addresses"; fi
    if reachable acme-v02.api.letsencrypt.org 443; then echo "outgoing: acme-v02.api.letsencrypt.org answers"; else failed=1; warn "outgoing: acme-v02.api.letsencrypt.org on port 443 can't be reached"; fi
  fi
  [ ! -f /etc/academy/turnserver.conf ] || echo "TURN server: set up already; running again repairs it"
  [ -z "$failed" ]
}

# The role rtc alone: its name points here, LiveKit's ports are free (or LiveKit's), the download and
# Let's Encrypt are reachable. The API is only asked: it may come later (the webhook waits for it).
rtc_checks() {
  local failed="" p addresses mine
  for p in 80 443; do
    if port_used "$p" && ! ss -Hltnp "( sport = :$p )" 2>/dev/null | grep -q nginx; then failed=1; warn "port $p is in use: $(ss -Hltnp "( sport = :$p )" 2>/dev/null | head -1)"; fi
  done
  for p in 7880 7881; do
    if port_used "$p" && ! ss -Hltnp "( sport = :$p )" 2>/dev/null | grep -q livekit; then failed=1; warn "port $p is in use (LiveKit needs it): $(ss -Hltnp "( sport = :$p )" 2>/dev/null | head -1)"; fi
  done
  if [ -n "$CI_TEST" ]; then
    echo "CI TEST: DNS and outgoing checks skipped"
  else
    mine=" $(hostname -I 2>/dev/null) ${PUBLIC_IP:-} "
    addresses=$(getent ahosts "$RTC_HOST" | awk '{print $1}' | sort -u | paste -sd ' ')
    if [ -z "$addresses" ]; then failed=1; warn "DNS: $RTC_HOST has no address; point it at this server"
    elif ! (for a in $addresses; do case "$mine" in *" $a "*) exit 0 ;; esac; done; exit 1); then
      warn "DNS: $RTC_HOST points at $addresses, not at an address of this server ($mine); its certificate needs it (PUBLIC_IP behind NAT)"
    else echo "DNS: $RTC_HOST → $addresses"; fi
    for p in github.com:443 acme-v02.api.letsencrypt.org:443; do
      if reachable "${p%:*}" "${p#*:}"; then echo "outgoing: ${p%:*} answers"; else failed=1; warn "outgoing: ${p%:*} on port ${p#*:} can't be reached"; fi
    done
    if curl -fsS -o /dev/null --max-time 10 "https://$API_HOST/healthz"; then echo "api: https://$API_HOST answers"
    else warn "api: https://$API_HOST/healthz doesn't answer yet: LiveKit's reports of joins and leaves wait for it"; fi
  fi
  [ ! -f /etc/academy/livekit.yaml ] || echo "media server: set up already; running again updates it"
  [ -z "$failed" ]
}
