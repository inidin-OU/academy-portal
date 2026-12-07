# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the answers. The CI's test switch, this
# machine's roles and every question of an installation (the hosts, the modules, the console's backups,
# the data folder, the private network, the database, the media and TURN servers, the host probe), asked
# through deploy/answers.sh so a second run shows what was answered before; and the host probe's set-up on a
# node role (host_probe_node), which follows its question.

# ── The answers ─────────────────────────────────────────────────────────

# The CI's end-to-end tests only (infra/ci/installer-e2e.sh on Gitea, infra/ci/public-install-e2e.sh on
# GitHub): INSTALL_CI_TEST=yes in the answers skips what a test machine can't have, the internet's DNS for
# the hosts, Let's Encrypt and a mail server. It needs both, the answer and the CI's own environment
# (ACADEMY_INSTALL_CI_TEST=1, and GITEA_ACTIONS=true or GITHUB_ACTIONS=true, the runner's own mark): one
# without the other stops the installation. It is never kept: taken out of the environment at once (so
# nothing started later inherits it) and written into no file.
CI_TEST=""
ci_test_guard() {
  local answer=${INSTALL_CI_TEST:-} env=${ACADEMY_INSTALL_CI_TEST:-} runner=""
  unset INSTALL_CI_TEST ACADEMY_INSTALL_CI_TEST
  [ -n "$answer" ] || [ -n "$env" ] || return 0
  case "${GITEA_ACTIONS:-}:${GITHUB_ACTIONS:-}" in true:* | *:true) runner=true ;; esac
  if [ "$answer" != yes ] || [ "$env" != 1 ] || [ "$runner" != true ]; then
    fail "INSTALL_CI_TEST is the CI's end-to-end test only: it takes INSTALL_CI_TEST=yes in the answers and ACADEMY_INSTALL_CI_TEST=1 and GITEA_ACTIONS=true or GITHUB_ACTIONS=true in the environment together. Remove it on a real server"
  fi
  CI_TEST=1
  warn "CI TEST: the DNS, Let's Encrypt and mail server checks are skipped (never on a real server)"
}

# answer and maybe are deploy/answers.sh's (sourced above): the same questions in all three installers.

# This machine's role: the portal (the default), a media server (rtc) or a TURN server. The console and the
# website install from their own checkouts; the database server is a provision.
ask_roles() {
  answer ROLES "This machine's role: portal (the portal and its services), rtc (a media server) or turn (a TURN server)" portal
  case $ROLES in
    portal | rtc | turn) ;;
    lab) fail "lab nodes install from their own repository (https://github.com/example-org/academy-lab-node, ADR 0497): clone it on the node and run its install.sh" ;;
    *) fail "the role is portal, rtc or turn: the console, the website and the lab nodes install from their own checkouts, the database server is a provision (docs/install.md)" ;;
  esac
  export ROLES
}

has_role() { case ",$ROLES," in *",$1,"*) return 0 ;; esac; return 1; }

# The private address of this machine the other roles reach it by: the first in 10/8, 172.16/12 or
# 192.168/16, else the first of all.
private_address() {
  local a first=""
  for a in $(hostname -I 2>/dev/null); do
    [ -n "$first" ] || first=$a
    case $a in 10.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].*) echo "$a"; return ;; esac
  done
  echo "$first"
}

# Whether $1 is an IANA time zone a platform may count in: a region name or UTC, no abbreviation, offset or Etc/GMT±n
# (the API's own check, src/time/platform-zone.ts, refuses the same ones at its start).
iana_zone() {
  [ "$1" = UTC ] && return 0
  [[ $1 =~ ^[A-Z][A-Za-z_+-]*(/[A-Za-z0-9_+-]+){1,2}$ ]] && [[ $1 != Etc/* ]]
}

ask_everything() {
  if has_role rtc || has_role turn; then
    INSTALL_MODE=native MODULES=""
    if has_role rtc; then ask_rtc_node; else ask_turn_node; fi
    answer AUTO_UPDATES "Apply the system's security updates automatically every day (yes or no)" yes
    ask_network
    return 0
  fi
  answer INSTALL_MODE "Installation: native or docker" native
  case $INSTALL_MODE in native | docker) ;; *) fail "INSTALL_MODE is native or docker" ;; esac
  # Natively the database server is a provision, reached over the network; Docker brings its own.
  [ "$INSTALL_MODE" != native ] || ask_db
  answer PORTAL_HOST "The portal's address (DNS name of this server), e.g. portal.academy.example.com"
  answer BASE_DOMAIN "The base of the other hosts (api., rtc., content., git., preview.)" "${PORTAL_HOST#portal.}"
  answer API_HOST "The API's address" "api.$BASE_DOMAIN"
  answer AUTO_UPDATES "Apply the system's security updates automatically every day (yes or no)" yes
  answer CERT_EMAIL "Email for Let's Encrypt (expiry notices)"
  answer MAIL_FROM "Sender of the portal's mail, e.g. \"Academy <no-reply@example.com>\""
  # The platform's clock (ADR 0535): the zone of its own processes (maintenance, clean-up runs, its own counters).
  # The API sets it itself; nothing on this server changes. People and organisations count in their own zones.
  answer PLATFORM_TIME_ZONE "The platform's time zone, an IANA name such as Europe/Paris" Europe/Paris
  iana_zone "$PLATFORM_TIME_ZONE" || fail "PLATFORM_TIME_ZONE is an IANA time zone such as Europe/Paris (no abbreviations like CET, no offsets)"
  answer ALLOW_SIGNUP "May anyone create an organisation at /signup (true/false)" true
  # A new platform starts closed: signups only with a beta code (ADR 0401) until
  # you switch the beta mode off in the admin console, so mail and the codes come first.
  answer BETA_MODE "Require a beta code for new signups (yes or no)" no
  case $BETA_MODE in yes | no) ;; *) fail "BETA_MODE is yes or no" ;; esac
  # With Docker the modules stay off for now (docker_install): nothing to ask, nothing to warn about.
  if [ "$INSTALL_MODE" = docker ]; then MODULES=${MODULES:-none}; fi
  answer MODULES "Modules ($ALL_MODULES, or none)" "live relay content docling"
  [ "$MODULES" != none ] || MODULES=""
  # The module mail (the portal's own Postfix) is gone (ADR 0460): answers to tickets are received by the admin console.
  case " $MODULES " in *" mail "*) warn "the module mail is gone (ADR 0460): answers to tickets by email are set in the admin console (Mail → Answers)"; MODULES=$(printf '%s' " $MODULES " | sed 's/ mail / /; s/^ *//; s/ *$//') ;; esac
  local m
  for m in $MODULES; do case " $ALL_MODULES " in *" $m "*) ;; *) fail "unknown module $m (known: $ALL_MODULES)" ;; esac; done
  # The lab on other machines (ADR 0213): nodes in the private network through this server's door
  # with TLS (the default), or nodes elsewhere through a WireGuard tunnel over the internet.
  if has_module lab; then
    answer LAB_NODES "How lab nodes reach this portal server: internal (the private network, TLS) or wireguard (a tunnel over the internet)" internal
    case $LAB_NODES in internal | wireguard) ;; *) fail "LAB_NODES is internal or wireguard" ;; esac
    if [ "$LAB_NODES" = wireguard ]; then
      answer LAB_TUNNEL_HOST "The address lab nodes reach this portal server's tunnel by (its public address or name for nodes over the internet)" "$(private_address)"
    fi
  fi
  if [ "$INSTALL_MODE" = native ]; then
    # The runtime goes to APP_DIR (releases/<commit> and the link current), built in this checkout.
    answer APP_DIR "Where the portal's runtime goes" /opt/academy/portal
    answer CONFIG_DIR "Where its database settings go (root only)" /etc/academy/portal
    answer BACKUP_DIR "Where the database's dumps before a migration go (root only)" /var/backups/academy/portal
    ask_console_backup
    INSTALL_DIR=$APP_DIR/current
    ask_data_dir
    ask_network
  else
    answer INSTALL_DIR "Where the portal goes" /srv/Academy-portal
  fi
  ADMIN_HOST=${ADMIN_HOST:-admin.$BASE_DOMAIN}
}


# The dumps of the admin console's schemas platform and admin before a migration (deploy/app-update.sh) are
# taken as the console's role, with its settings. Where they are on this machine (/etc/academy/admin/admin.env,
# or the older /etc/Academy-admin.env), nothing is asked and nothing written. Otherwise the console runs on
# another server: either it backs its schemas up there ("elsewhere", the default: the portal's update goes on
# without them, BACKUP_SKIP_SCHEMAS), or a root-only copy of its admin.env here names its role (BACKUP_ADMIN_ENV).
# A console installed on this machine later is backed up again by itself: its settings are then here.
ask_console_backup() {
  if [ -n "${BACKUP_ADMIN_ENV:-}" ]; then
    [ -r "$BACKUP_ADMIN_ENV" ] || fail "BACKUP_ADMIN_ENV: $BACKUP_ADMIN_ENV can't be read"
    BACKUP_CONSOLE=$BACKUP_ADMIN_ENV
    return 0
  fi
  if [ -r /etc/academy/admin/admin.env ] || [ -r /etc/Academy-admin.env ]; then BACKUP_CONSOLE=here; return 0; fi
  answer BACKUP_CONSOLE "The admin console's settings aren't on this server. Its schemas platform and admin before an update's migrations: elsewhere (the console runs on another server and backs them up there) or the path of a root-only copy of its admin.env here" elsewhere
  case $BACKUP_CONSOLE in
    elsewhere) ;;
    /*) [ -r "$BACKUP_CONSOLE" ] || fail "BACKUP_CONSOLE: $BACKUP_CONSOLE can't be read (a root-only copy of the console's admin.env)" ;;
    *) fail "BACKUP_CONSOLE is elsewhere or the path of a copy of the console's admin.env" ;;
  esac
}

# What ask_console_backup decided, as deploy/update.sh's settings (nothing where the console's settings are here).
console_backup_settings() {
  case ${BACKUP_CONSOLE:-here} in
    here) ;;
    elsewhere) printf '%s\n' "# The admin console runs on another server and backs up its schemas there (deploy/app-update.sh)." 'BACKUP_SKIP_SCHEMAS="platform admin"' ;;
    *) printf '%s\n' "# The admin console's settings, for the dumps of its schemas before a migration (deploy/app-update.sh)." "BACKUP_ADMIN_ENV=$BACKUP_CONSOLE" ;;
  esac
}

# The data folder (ADR 0447): a disk or partition of its own for what the portal keeps (uploads and
# media, the erasure log, the dumps, docker's data, Docling, ClamAV's signatures), so the system disk
# stays small. Every folder keeps its path; deploy/data-dir.sh binds DATA_DIR<folder> there. The
# default: the one this machine has already (/etc/academy/data-dir.env, the console's and the
# website's installers read it too), else /data when a disk is mounted there, else a bigger disk than
# the system's (data_disk_guess), else none.
ask_data_dir() {
  local given=""
  [ ! -f /etc/academy/data-dir.env ] || given=$(sed -n 's/^DATA_DIR=//p' /etc/academy/data-dir.env | tail -1 | tr -d "\"'")
  [ -n "$given" ] || ! mountpoint -q /data 2>/dev/null || given=/data
  if [ -z "$given" ]; then
    given=$(data_disk_guess)
    [ -z "$given" ] || echo "data folder: the system disk has $(free_gb /) GB free, $given $(free_gb "$given") GB: suggested below"
  fi
  maybe DATA_DIR "The data folder, a disk of its own (e.g. /data; none keeps everything on the system disk)" "$given"
  case ${DATA_DIR:-} in none | -) DATA_DIR="" ;; esac
  DATA_DIR=${DATA_DIR%/}
  export DATA_DIR
}

# GB free on the disk that holds a folder.
free_gb() { df -Pm "$1" 2>/dev/null | awk 'NR == 2 {print int($4 / 1024)}'; }

# A data disk to suggest when /data isn't a mount of its own (a server may have little room on its
# system disk and much more on a data disk, and docker would go to the small one): /data when it is on
# another disk than /, else the mount with the most room that isn't the system's, with at least 50 GB
# and more than the system disk. Nothing when there is none.
data_disk_guess() {
  local root_dev best="" best_gb=0 dev gb mnt
  root_dev=$(df -P / 2>/dev/null | awk 'NR == 2 {print $1}')
  if [ -d /data ] && [ "$(df -P /data 2>/dev/null | awk 'NR == 2 {print $1}')" != "$root_dev" ]; then echo /data; return; fi
  while read -r dev gb mnt; do
    [ "$dev" != "$root_dev" ] || continue
    case $mnt in / | /boot* | /efi | /proc* | /sys* | /dev* | /run* | /snap/*) continue ;; esac
    [ "$gb" -gt "$best_gb" ] || continue
    best=$mnt best_gb=$gb
  done < <(df -Pm -x tmpfs -x devtmpfs -x overlay -x squashfs 2>/dev/null | awk 'NR > 1 {print $1, int($4 / 1024), $6}')
  [ -n "$best" ] && [ "$best_gb" -ge 50 ] && [ "$best_gb" -gt "$(free_gb /)" ] && echo "$best"
  return 0
}

# The data folder on this machine: new folders there, before anything writes into them.
data_folders() {
  [ -n "${DATA_DIR:-}" ] || { echo "data folder: none, everything on the system disk"; return 0; }
  log "Data folder $DATA_DIR (deploy/data-dir.sh)"
  ACADEMY_ROLES=$ROLES bash "$here/deploy/data-dir.sh" apply "$DATA_DIR" ||
    fail "the data folder $DATA_DIR couldn't take every folder (above); fix it and run again"
}

# The private addresses, for /etc/academy/roles.env, from which academy-network makes this machine's
# firewall: who may reach the portal's door (lab nodes) and the lab node's agent (the portal servers).
ask_network() {
  local me
  me=$(private_address)
  answer THIS_ADDR "This machine's private address (the one the other machines reach it by)" "$me"
  if has_role portal; then answer PORTAL_ADDRS "The portal servers' private addresses (spaces between them)" "$THIS_ADDR"
  else answer PORTAL_ADDRS "The portal servers' private addresses (spaces between them)"; fi
  maybe DB_ADDRS "The database server's private address" "${DB_HOST:-}"
  maybe LAB_ADDRS "The lab nodes' private addresses (spaces between them)"
  maybe ADMIN_SSH_FROM "Where SSH may come from (addresses or networks; empty: from anywhere)"
  answer SSH_PORT "SSH's port" 22
  # A node (rtc, turn): the console reads its host probe from there (academy-network opens 9100 to it).
  if ! has_role portal; then
    maybe ADMIN_ADDRS "The admin console's private address (it reads this server's status)" "$PORTAL_ADDRS"
    ask_host_probe
  fi
  local a
  for a in $THIS_ADDR $PORTAL_ADDRS $DB_ADDRS $LAB_ADDRS ${ADMIN_ADDRS:-}; do
    [[ $a =~ ^[0-9a-fA-F.:]{2,45}$ ]] || fail "$a isn't an address (roles.env takes addresses, spaces between them)"
  done
}



# The database server, a provision (PostgreSQL 17 with pgvector, Redis): where it is, how TLS is checked,
# and its admin user for the setup (deploy/db/setup.sh asks its password hidden and keeps it nowhere).
ask_db() {
  # The same questions as --db-setup and the console's installer (deploy/db/ask.sh); DB_SSL_CA_FILE and DB_CA_FILE count alike.
  db_defaults
  db_questions
  [ -z "$DB_CA_FILE" ] || [ -f "$DB_CA_FILE" ] || fail "DB_CA_FILE: no file $DB_CA_FILE"
  answer REDIS_HOST "Redis's address" "$DB_HOST"
  answer REDIS_PORT "Redis's port" 6380
  answer REDIS_TLS "Redis over TLS (yes or no)" yes
  maybe REDIS_USER "Redis's user (empty: the default user)"
  answer REDIS_PASSWORD "Redis's password"
  maybe REDIS_CA_FILE "Redis's CA certificate (empty: the database server's, or the system's)" "${DB_CA_FILE:-}"
  [ -z "$REDIS_CA_FILE" ] || [ -f "$REDIS_CA_FILE" ] || fail "REDIS_CA_FILE: no file $REDIS_CA_FILE"
  shared_keys_ready
}

# The keys the applications share (ADR 0481): the admin console, installed first (ADR 0449), makes
# CONSOLE_KMS_KEY (what it seals for the portal, ADR 0442) and MAIL_SETTINGS_KEY (the platform's mail
# secrets, its ADR 0003), each in its own root-only file under /etc/academy/keys (deploy/keys.sh). The
# portal never makes them and keeps no copy: its unit reads the files (units below).
shared_keys_ready() {
  # shellcheck disable=SC2086
  keys_ready $KEYS_SHARED ||
    fail "no CONSOLE_KMS_KEY and MAIL_SETTINGS_KEY in $KEYS_DIR: install or update the admin console first (it makes them); on a server without it, copy $KEYS_DIR from the console's server, root only"
}

has_module() { case " $MODULES " in *" $1 "*) return 0 ;; esac; return 1; }

# The hosts that must point at this server: the portal, the API, and those of the modules chosen.
hosts() {
  printf '%s\n' "$PORTAL_HOST" "$API_HOST"
  ! has_module live || echo "rtc.$BASE_DOMAIN"
  ! has_module content || echo "content.$BASE_DOMAIN"
  ! has_module git || echo "git.$BASE_DOMAIN"
}

# The role turn alone (ADR 0484): a TURN server of the installation's own for the console's TURN targets.
ask_turn_node() {
  answer TURN_HOST "This TURN server's DNS name (pointing here), e.g. turn.academy.example.com"
  answer CERT_EMAIL "Email for Let's Encrypt (expiry notices)"
  maybe TURN_PUBLIC_IP "This server's public address, when it isn't on one of its interfaces (behind NAT)"
}

# The console's host probe on a node (ADR 0484): its certificate copied here (the console's
# /etc/academy/admin/host-probe/client.crt, nothing secret in it), or none for now.
ask_host_probe() {
  maybe HOST_PROBE_CLIENT_CERT "The admin console's probe certificate, copied here (its /etc/academy/admin/host-probe/client.crt; empty: no server status for now)"
  [ -n "$HOST_PROBE_CLIENT_CERT" ] || return 0
  [ -f "$HOST_PROBE_CLIENT_CERT" ] && grep -q "BEGIN CERTIFICATE" "$HOST_PROBE_CLIENT_CERT" ||
    fail "HOST_PROBE_CLIENT_CERT: $HOST_PROBE_CLIENT_CERT is no certificate (copy the console's /etc/academy/admin/host-probe/client.crt here)"
}

# The probe itself, after roles.env (its address is THIS_ADDR there). Debian's node_exporter: on another
# system the summary says so and docs/host-probe.md of the console says how by hand.
host_probe_node() {
  [ -n "${HOST_PROBE_CLIENT_CERT:-}" ] || return 0
  log "The console's host probe (its server status)"
  if ! command -v apt-get >/dev/null; then
    warn "the host probe's script knows Debian and Ubuntu only: set node_exporter up by hand (the console's docs/host-probe.md)"
    return 0
  fi
  bash "$here/deploy/host-probe/install.sh" --client-cert "$HOST_PROBE_CLIENT_CERT" --listen "$THIS_ADDR" ||
    warn "the host probe could not be set up (above): run it again, sudo bash deploy/host-probe/install.sh --client-cert <file>"
}

# The role rtc alone (ADR 0480): a media server of its own for the console's RTC targets.
ask_rtc_node() {
  answer RTC_HOST "This media server's DNS name (pointing here), e.g. rtc.academy.example.com or rtc-par-1.academy.example.com"
  answer API_HOST "The portal API's address (LiveKit reports joins and leaves there), e.g. api.academy.example.com"
  answer CERT_EMAIL "Email for Let's Encrypt (expiry notices)"
  maybe RTC_NODE_IP "This server's public address (empty: from its DNS name, else found through STUN)"
  maybe RTC_REDIS_ADDRESS "A media cluster's own Redis as host:port (TLS; never the platform's Redis)"
  [ -n "$RTC_REDIS_ADDRESS" ] || return 0
  answer RTC_REDIS_TLS "Does that Redis take TLS (yes or no)" yes
  maybe RTC_REDIS_CA_FILE "The CA file of its certificate (empty: a public one)"
  maybe RTC_KEYS_FILE "A copy of the cluster's first server's /etc/academy/livekit-keys (empty on the first)"
  rtc_redis_password
}

# The cluster Redis's password: from a file the answers name, else asked for hidden; kept only in
# LiveKit's settings (deploy/install-rtc-node.sh reads it from a file of root's alone).
rtc_redis_password() {
  if [ -n "${RTC_REDIS_PASSWORD_FILE:-}" ]; then
    [ -f "$RTC_REDIS_PASSWORD_FILE" ] || fail "no file $RTC_REDIS_PASSWORD_FILE (RTC_REDIS_PASSWORD_FILE)"
    export RTC_REDIS_PASSWORD_FILE
    return 0
  fi
  [ -t 0 ] || fail "RTC_REDIS_PASSWORD_FILE is needed: a file with the media cluster's Redis password"
  local pw
  read -r -s -p "The media cluster's Redis password: " pw
  echo
  [ -n "$pw" ] || fail "no password for the media cluster's Redis"
  RTC_REDIS_PASSWORD_FILE=$(mktemp)
  printf '%s\n' "$pw" > "$RTC_REDIS_PASSWORD_FILE"
  export RTC_REDIS_PASSWORD_FILE
}
