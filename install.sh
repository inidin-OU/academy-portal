#!/usr/bin/env bash
# Installs the Academy portal from this checkout (ADR 0444; read docs/install.md first). The
# database server is a provision (PostgreSQL 18 with pgvector, Redis, an admin user): no file of this
# repository lies there. Each repository installs itself from its own checkout: the
# admin console and the website have installers of their own. The admin console comes first (ADR
# 0449): it makes the database, its schema `platform` with the operator's tables and the keys the
# applications share (CONSOLE_KMS_KEY, MAIL_SETTINGS_KEY, each in its own file under /etc/academy/keys,
# ADR 0481); the portal goes on top and stops without them. Roles of this machine:
#   portal  the portal, the API and their services (nginx, certificates, modules);
#   rtc     a LiveKit media server of its own, alone or one of a cluster (ADR 0480; deploy/install-rtc-node.sh);
#   turn    the installation's own TURN server, coturn, for live rooms without the media server (ADR 0484; deploy/install-turn-node.sh).
#   The node roles (rtc, turn) set up the console's host probe too, given its certificate (HOST_PROBE_CLIENT_CERT).
#   Lab nodes install from their own repository, https://github.com/inidin-OU/academy-lab-node (ADR 0497), not from this one.
#   native  systemd, nginx with certbot and Node 26, on AlmaLinux/Rocky/RHEL 9 and 10, Debian 12 and 13
#           or Ubuntu 24.04: built here, only the runtime delivered to APP_DIR (releases/<commit> and
#           current), the database set up over the network (deploy/db/setup.sh);
#   docker  Docker Compose with the services and their own database as containers, Caddy for the
#           certificates, everything on one machine.
#
#   sudo ./install.sh                          asks every question
#   sudo ./install.sh --roles rtc …            this machine's role (portal, the default, rtc or turn)
#   sudo ./install.sh --answers install.env    unattended (install.env.example describes the answers;
#                                              --answers may be given more than once)
#   sudo ./install.sh --check [--answers …]    only the checks before an installation
#   sudo ./install.sh --db-setup [--answers …] only the portal's database part on the database server: only the
#                                              database's questions (deploy/db/ask.sh), its admin password asked
#                                              for hidden and kept nowhere (deploy/db/setup.sh)
#   sudo ./install.sh --update                 docker: this checkout's HEAD built and restarted (git pull --ff-only first)
#   sudo ./install.sh --update --older         docker: back to an earlier commit of origin/main (git checkout <commit> first)
#
# It checks the machine first (system, memory, disk, ports, DNS, the database server, outgoing
# connections), makes every secret itself and keeps them in files only root reads. Limits come from
# the machine (deploy/sizing.sh, /etc/academy/sizing.env; deploy/provision.sh puts them on the units),
# never fixed sizes. The database's admin access is asked for hidden (or read from
# DB_ADMIN_PASSWORD_FILE) and kept nowhere. Every question goes through deploy/answers.sh: a second
# run (and any installer of the console or the website after it) shows what was answered before
# (/etc/academy/answers.env, no secrets). Then the first update (deploy/update.sh): built in this
# checkout, delivered to $APP_DIR/releases/<commit>, migrated, started, the services beside it set up
# (nginx, certificates, the modules chosen). Updates later:
#   sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh
# An installation that exists is never overwritten.
set -euo pipefail

here=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
# The questions and what this machine's installers were told before (answer, maybe), and the keys the
# applications share (key_file, keys_ready): the console's files, byte for byte (ADR 0481).
# shellcheck source=deploy/answers.sh
. "$here/deploy/answers.sh"
# shellcheck source=deploy/keys.sh
. "$here/deploy/keys.sh"
# The questions of --db-setup and of the full installation, the same in both installers (the console's is the source: deploy/db/ask.sh, byte for
# byte). Loaded when asked: this stub is replaced by the real one, which then runs.
db_questions() {
  # shellcheck source=deploy/db/ask.sh
  . "$here/deploy/db/ask.sh"
  db_questions
}
# EPEL on a RHEL-like system, from the system's repositories or, on RHEL, from the Fedora project
# (deploy/epel.sh, which deploy/install-clamav.sh uses too). Loaded the same way when needed.
epel() {
  # shellcheck source=deploy/epel.sh
  . "$here/deploy/epel.sh"
  epel
}
# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/ui.sh"

ALL_MODULES="live relay content git lab preview docling"
ENV_FILE=/etc/Academy-api.env
DEPLOY_CONFIG=/etc/academy-portal-deploy.env
DOCKER_ENV=deploy/docker/.env
SIZING_FILE=/etc/academy/sizing.env
# Every role's private address for academy-network's firewall.
ROLES_FILE=/etc/academy/roles.env

# --db-setup: only the portal's database part (deploy/db/setup.sh) on the database server, over the
# network with its admin access, which is asked for hidden and kept nowhere. Only the database's
# questions (a database setup does the database setup and nothing else), their
# defaults what this machine knows already (db_defaults). Idempotent.
db_setup_only() {
  db_defaults
  db_questions
  CONFIG_DIR=${CONFIG_DIR:-/etc/academy/portal} bash "$here/deploy/db/setup.sh"
  relay_after_db_setup
}

# A portal installed without the relay's settings (the module added later, or /etc/academy/relay.env lost),
# with the database on its own server: --db-setup writes them from the relay's address the setup just made,
# unless the API's settings leave the relay out ("#RELAY_NODE="). The next update starts it. Without an
# installed portal (its deploy settings), nothing.
relay_after_db_setup() {
  local url
  [ ! -f "$RELAY_CONF" ] && [ -r "$ENV_FILE" ] && [ -r "$DEPLOY_CONFIG" ] || return 0
  ! grep -q '^#RELAY_NODE=' "$ENV_FILE" || return 0
  url=$(sed -n 's/^RELAY_DATABASE_URL=//p' "${CONFIG_DIR:-/etc/academy/portal}/database.env" 2>/dev/null | tail -1 || true)
  APP_DIR=$(sed -n 's/^APP_DIR=//p' "$DEPLOY_CONFIG" | tail -1)
  BASE_DOMAIN=$(sed -n 's/^ACADEMY_DOMAIN=//p' "$DEPLOY_CONFIG" | tail -1)
  [ -n "$url" ] && [ -n "$APP_DIR" ] && [ -n "$BASE_DOMAIN" ] || return 0
  DB_CA_FILE=${DB_CA_FILE:-$(sed -n 's/^DATABASE_SSL_CA_FILE=//p' "$ENV_FILE" | tail -1 | tr -d "\"'")}
  relay_settings "$url"
  echo "Next: sudo deploy/update.sh sets up the relay's unit and site and starts it."
}

# host, port or db of a postgres:// address.
url_part() {
  case $1 in
    host) printf '%s' "$2" | sed -nE 's#^[a-z]+://([^@/]*@)?(\[[^]]*\]|[^:/?]+).*#\2#p' ;;
    port) printf '%s' "$2" | sed -nE 's#^[a-z]+://([^@/]*@)?(\[[^]]*\]|[^:/?]+):([0-9]+).*#\3#p' ;;
    db) printf '%s' "$2" | sed -nE 's#^[a-z]+://[^/]*/([^?]+).*#\1#p' ;;
  esac
}

# The database's defaults from this portal's own settings, where it is installed: its database.env
# (deploy/db/setup.sh wrote it), else the API's DATABASE_URL (host, port, database, sslmode), and the CA
# file the API's client has. An
# answer kept in /etc/academy/answers.env comes before them (deploy/answers.sh).
db_defaults() {
  local url="" f
  for f in "${CONFIG_DIR:-/etc/academy/portal}/database.env" "$ENV_FILE"; do
    [ -r "$f" ] || continue
    url=$(sed -n 's/^DATABASE_URL=//p' "$f" | tail -1 | tr -d "\"'")
    [ -z "$url" ] || break
  done
  [ -n "$url" ] || return 0
  DB_DEFAULT_HOST=${DB_DEFAULT_HOST:-$(url_part host "$url")}
  DB_DEFAULT_PORT=${DB_DEFAULT_PORT:-$(url_part port "$url")}
  DB_DEFAULT_NAME=${DB_DEFAULT_NAME:-$(url_part db "$url")}
  DB_DEFAULT_SSLMODE=${DB_DEFAULT_SSLMODE:-$(printf '%s' "$url" | sed -nE 's/.*[?&]sslmode=([a-z-]+).*/\1/p')}
  if [ -z "${DB_DEFAULT_CA_FILE:-}" ] && [ -r "$ENV_FILE" ]; then
    DB_DEFAULT_CA_FILE=$(sed -n 's/^DATABASE_SSL_CA_FILE=//p' "$ENV_FILE" | tail -1 | tr -d "\"'")
  fi
  return 0
}

main() {
  local answers=() check="" update="" older="" db_setup="" f
  while [ $# -gt 0 ]; do
    case $1 in
      --answers) answers+=("${2:?--answers needs a file}"); shift ;;
      --roles) ROLES=${2:?--roles needs portal, rtc or turn}; shift ;;
      --check) check=1 ;;
      --db-setup) db_setup=1 ;;
      --update) update=1 ;;
      --older) older=1 ;;
      -h | --help) sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
      *) fail "unknown option $1 (--help)" ;;
    esac
    shift
  done
  [ "$(id -u)" -eq 0 ] || fail "run as root (sudo)"
  # sudo on RHEL keeps a PATH without /usr/local/bin, where Node from nodejs.org and npm's global
  # tools (corepack) go; deploy/update.sh adds it the same way.
  export PATH="$PATH:/usr/local/sbin:/usr/local/bin"
  cd "$here"
  if [ -n "$update" ]; then docker_update "$older"; exit 0; fi
  # The command line's roles win over an answers file's.
  local roles_given=${ROLES:-}
  for f in ${answers[@]+"${answers[@]}"}; do
    [ -f "$f" ] || fail "no answers file $f"
    # shellcheck disable=SC1090
    set -a; . "$f"; set +a
  done
  [ -z "$roles_given" ] || ROLES=$roles_given
  if [ -n "$db_setup" ]; then db_setup_only; exit 0; fi
  ci_test_guard
  ask_roles
  ask_everything
  checks
  [ -z "$check" ] || { ok "The checks passed: the machine is ready for the installation"; exit 0; }
  sizing
  if [ "$INSTALL_MODE" = docker ]; then
    docker_install
  elif has_role rtc; then
    rtc_node
    network_settings
  elif has_role turn; then
    turn_node
    network_settings
  else
    native
  fi
  ! has_role rtc && ! has_role turn || host_probe_node
  # Server and access logs 30 days on every role (ADR 0666): a native portal's update sets it again on each deploy.
  log_retention || warn "the logs' retention could not be set (above): sudo bash deploy/host-probe/log-retention.sh"
  summary
}

# The rest of the installer, in deploy/install/ beside this script, in this order (each part says what it
# holds; together they are the installer's functions and the two settings CI_TEST and RELAY_CONF, read before
# main runs):
# shellcheck source=deploy/install/questions.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/questions.sh"
# shellcheck source=deploy/edge-tls.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/edge-tls.sh"
# shellcheck source=deploy/install/checks.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/checks.sh"
# shellcheck source=deploy/install/native.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/native.sh"
# shellcheck source=deploy/install/roles.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/roles.sh"
# shellcheck source=deploy/install/docker-end.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/docker-end.sh"
# shellcheck source=deploy/install/docker-pg18.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/install/docker-pg18.sh"
# shellcheck source=deploy/host-probe/log-retention.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/host-probe/log-retention.sh"

main "$@"
