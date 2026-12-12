#!/usr/bin/env bash
# The portal's database part (ADR 0444: the database server is a provision, no file of this
# repository lies there). From the portal's server, over the network, with the database server's
# admin access, once and again whenever it is run (idempotent):
#   - in the database DB_NAME, which the admin console's install made (with its schema platform), the
#     extensions btree_gist and vector if they are missing;
#   - the roles: academy_portal (deploy/db/database-role.sql: owns the core schema, no superuser),
#     academy_app (requests per organisation) and academy_relay (the live relay), each with its own
#     password (no academy_monitor any more: the admin console reads the ops_* views with its core role);
#   - their addresses in $CONFIG_DIR/database.env (root, 0600), which install.sh puts into the
#     settings. The passwords stay in $CONFIG_DIR/db-roles.env (root, 0600) for the next run.
# Grants on tables and views come after the migrations, as academy_portal (deploy/db/grants.sql, by
# deploy/update.sh): no admin access is needed for them, or kept.
#
# The admin access is never kept: no file, no log line, no argument. Its password is asked for
# hidden, or (unattended) read from DB_ADMIN_PASSWORD_FILE, a root file you delete afterwards. It
# reaches psql in the environment only (PGPASSWORD), never on a command line.
#
#   sudo DB_HOST=192.0.2.20 deploy/db/setup.sh        (install.sh --db-setup runs it with the answers)
#   DB_PORT (5432) DB_NAME (academy) DB_SSLMODE (verify-full, with DB_CA_FILE; on this machine also require or disable)
#   DB_ADMIN_USER (postgres) DB_ADMIN_PASSWORD_FILE  CONFIG_DIR (/etc/academy/portal)
set -euo pipefail
umask 077

here=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../ui.sh"

DB_HOST=${DB_HOST:-}
DB_PORT=${DB_PORT:-5432}
DB_NAME=${DB_NAME:-academy}
DB_SSLMODE=${DB_SSLMODE:-verify-full}
# DB_SSL_CA_FILE is the console's and the website's name for it: one answers file serves all three.
DB_CA_FILE=${DB_CA_FILE:-${DB_SSL_CA_FILE:-}}
DB_ADMIN_USER=${DB_ADMIN_USER:-postgres}
CONFIG_DIR=${CONFIG_DIR:-/etc/academy/portal}

[ "$(id -u)" -eq 0 ] || [ "${ACADEMY_DB_SETUP_NOT_ROOT:-}" = test ] || die "run as root (sudo)"
command -v psql >/dev/null || die "psql is needed here (apt-get install postgresql-client, or dnf install postgresql)"
[ -n "$DB_HOST" ] || die "DB_HOST is missing: the database server's address"
[[ $DB_HOST =~ ^[A-Za-z0-9.:-]{1,253}$ ]] || die "DB_HOST \"$DB_HOST\" isn't an address"
[[ $DB_PORT =~ ^[0-9]{1,5}$ ]] || die "DB_PORT isn't a port"
[[ $DB_NAME =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "DB_NAME \"$DB_NAME\" isn't a database name"
[[ $DB_ADMIN_USER =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]] || die "DB_ADMIN_USER isn't a role name"
case $DB_SSLMODE in disable | allow | prefer | require | verify-ca | verify-full) ;; *) die "DB_SSLMODE \"$DB_SSLMODE\" isn't one of libpq's" ;; esac
[ -z "$DB_CA_FILE" ] || [ -f "$DB_CA_FILE" ] || die "DB_CA_FILE: no file $DB_CA_FILE"
# Past this machine only with the certificate checked (ADR 0615): the API refuses any other sslmode there.
case $DB_HOST in
  localhost | 127.* | ::1) ;;
  *) [ "$DB_SSLMODE" = verify-full ] || die "DB_SSLMODE=$DB_SSLMODE: the database server $DB_HOST is another machine, so only verify-full (TLS with its certificate checked; DB_CA_FILE, its CA)" ;;
esac
# An admin password in the answers or the environment would sit in a file or a process listing.
[ -z "${DB_ADMIN_PASSWORD:-}" ] || die "DB_ADMIN_PASSWORD isn't taken: it is asked for hidden, or read from DB_ADMIN_PASSWORD_FILE (a root file, delete it afterwards)"

admin_password=""
if [ -n "${DB_ADMIN_PASSWORD_FILE:-}" ]; then
  [ -f "$DB_ADMIN_PASSWORD_FILE" ] || die "DB_ADMIN_PASSWORD_FILE: no file $DB_ADMIN_PASSWORD_FILE"
  admin_password=$(head -1 "$DB_ADMIN_PASSWORD_FILE" | tr -d '\r\n')
elif [ -t 0 ]; then
  read -r -s -p "The admin user's password (hidden, kept nowhere): " admin_password
  echo
else
  die "no admin password: run this in a terminal (asked for hidden), or give DB_ADMIN_PASSWORD_FILE"
fi
[ -n "$admin_password" ] || die "the admin password is empty"

# psql as the admin, over the network; the password in its environment only. SQL on standard input.
admin_psql() { # $1 database
  PGPASSWORD=$admin_password PGHOST=$DB_HOST PGPORT=$DB_PORT PGUSER=$DB_ADMIN_USER PGSSLMODE=$DB_SSLMODE \
    PGSSLROOTCERT=${DB_CA_FILE:-} PGCONNECT_TIMEOUT=10 PGAPPNAME=academy-portal-db-setup \
    psql -X -v ON_ERROR_STOP=1 -qtA -d "$1" "${@:2}"
}

say "== Database setup on $DB_HOST:$DB_PORT (database $DB_NAME, as $DB_ADMIN_USER)"
echo "select 1" | admin_psql postgres >/dev/null || die "the database server doesn't let $DB_ADMIN_USER in (address, port, password, TLS: DB_SSLMODE=$DB_SSLMODE)"
# The admin console is installed first (ADR 0449): it makes the database, its extensions, its schema
# `platform` with the operator's tables and the roles the portal reads them with.
[ "$(echo "select count(*) from pg_database where datname = '$DB_NAME'" | admin_psql postgres)" = 1 ] ||
  die "the database $DB_NAME isn't on $DB_HOST: install the admin console first (its install.sh makes the database), then the portal"
console=$(echo "select (select count(*) from pg_namespace where nspname = 'platform') || ':' || (select count(*) from pg_roles where rolname in ('academy_platform_reader', 'academy_platform_writer'))" | admin_psql "$DB_NAME")
[ "$console" = "1:2" ] ||
  die "the admin console's schema platform and its roles aren't in $DB_NAME: install (or update) the admin console first, with its install.sh --db-setup, then the portal"
say "database $DB_NAME: there, with the admin console's schema platform"

# academy-move import-db puts a whole schema back in one transaction (hundreds of tables, their
# constraints and views): PostgreSQL's 64 locks per transaction aren't enough (installer e2e 9750).
# It is the provision's setting (it takes a restart of the server); here it is checked.
locks=$(echo "show max_locks_per_transaction" | admin_psql postgres 2>/dev/null || true)
if [[ $locks =~ ^[0-9]+$ ]] && [ "$locks" -lt 1024 ]; then
  warn "max_locks_per_transaction is $locks on $DB_HOST: a data move (academy-move import-db) needs 1024 (alter system set max_locks_per_transaction = 1024, then restart PostgreSQL there)" 2>&1
fi

# The roles' passwords: made once, kept for the next run (letters and digits, they go into SQL).
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"
roles=$CONFIG_DIR/db-roles.env
[ -f "$roles" ] || : > "$roles"
chmod 600 "$roles"
# The settings that name these roles' addresses: the API's (install.sh's ENV_FILE) and the relay's.
# An installation made before db-roles.env kept a role's password only there.
API_ENV_FILE=${API_ENV_FILE:-/etc/Academy-api.env}
RELAY_ENV_FILE=${RELAY_ENV_FILE:-/etc/academy/relay.env}
url_password() { # $1 settings file, $2 key, $3 role: the password of that address, if it is the role's
  [ -f "$1" ] || return 0
  sed -n "s#^$2=postgres://$3:\([^@]*\)@.*#\1#p" "$1" | tail -1
}
taken=""
password_for() { # $1 role, $2 its settings file, $3 the key there, $4 the variable: its password, made the first time
  local pw
  pw=$(sed -n "s/^$1=//p" "$roles" | tail -1)
  if [ -z "$pw" ]; then
    # A running portal keeps the password it has: a new one here would lock it out of its database
    # (a --db-setup would give academy_portal a password the API's settings never get).
    pw=$(url_password "$2" "$3" "$1")
    if [[ $pw =~ ^[A-Za-z0-9]{24,64}$ ]]; then taken="$taken $1"
    else pw=$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32 || true); fi
    printf '%s=%s\n' "$1" "$pw" >> "$roles"
  fi
  [[ $pw =~ ^[A-Za-z0-9]{24,64}$ ]] || die "$roles: the password of $1 must be 24 to 64 letters and digits"
  printf -v "$4" '%s' "$pw"
}
p_portal="" p_relay=""
password_for academy_portal "$API_ENV_FILE" DATABASE_URL p_portal
password_for academy_relay "$RELAY_ENV_FILE" RELAY_DATABASE_URL p_relay
[ -z "$taken" ] || say "kept the passwords the settings already had:$taken"

apply() { # $1 file, then key=value pairs for its {{placeholders}}
  local file=$1 sql kv
  shift
  sql=$(cat "$file")
  for kv in "$@"; do sql=${sql//"{{${kv%%=*}}}"/${kv#*=}}; done
  ! grep -q '{{[a-z_]*}}' <<< "$sql" || die "$file has a placeholder this script doesn't fill"
  # On standard input, in one transaction: no file and no argument holds a password.
  printf '%s\n' "$sql" | admin_psql "$DB_NAME" -1 >/dev/null || die "$(basename "$file") didn't apply (its transaction was rolled back)"
  sql=""
  say "applied: ${file#"$here"/}"
}
apply "$here/deploy/db/database-role.sql" "role=academy_portal" "password=$p_portal" "database=$DB_NAME" "old="
apply "$here/deploy/db/relay-role.sql" "role=academy_relay" "password=$p_relay" "database=$DB_NAME"

# The portal's addresses for the settings (install.sh takes them from here).
url() { printf 'postgres://%s:%s@%s:%s/%s?sslmode=%s' "$1" "$2" "$DB_HOST" "$DB_PORT" "$DB_NAME" "$DB_SSLMODE"; }
{
  printf '# The portal'"'"'s database addresses, written by deploy/db/setup.sh (%s). Root only.\n' "$(date -u +%F)"
  printf 'DATABASE_URL=%s\n' "$(url academy_portal "$p_portal")"
  printf 'RELAY_DATABASE_URL=%s\n' "$(url academy_relay "$p_relay")"
} > "$CONFIG_DIR/database.env.new"
chmod 600 "$CONFIG_DIR/database.env.new"
mv -f "$CONFIG_DIR/database.env.new" "$CONFIG_DIR/database.env"

# The same passwords in the settings that name these roles, now that the database has them: only the
# password part of an address that is the role's changes (its host and TLS stay as they are). The
# service that reads it starts again.
sync_password() { # $1 settings file, $2 key, $3 role, $4 password, $5 its unit
  local now
  now=$(url_password "$1" "$2" "$3")
  [ -n "$now" ] && [ "$now" != "$4" ] || return 0
  KEY=$2 ROLE=$3 PW=$4 awk 'BEGIN { p = ENVIRON["KEY"] "=postgres://" ENVIRON["ROLE"] ":" }
    index($0, p) == 1 { rest = substr($0, length(p) + 1); at = index(rest, "@"); if (at > 0) { print p ENVIRON["PW"] substr(rest, at); next } }
    { print }' "$1" > "$1.new"
  cat "$1.new" > "$1" && rm -f "$1.new"
  say "$1: $2 has the password the database has now"
  if [ "${ACADEMY_DB_SETUP_NOT_ROOT:-}" != test ] && command -v systemctl >/dev/null; then
    systemctl try-restart "$5" || warn "$5 didn't start again: systemctl status $5" 2>&1
  fi
}
sync_password "$API_ENV_FILE" DATABASE_URL academy_portal "$p_portal" Academy-api.service
sync_password "$RELAY_ENV_FILE" RELAY_DATABASE_URL academy_relay "$p_relay" academy-relay.service
admin_password="" p_portal="" p_relay=""
say "roles: academy_portal, academy_app, academy_relay; their addresses in $CONFIG_DIR/database.env (root only)"
[ -z "${DB_ADMIN_PASSWORD_FILE:-}" ] || warn "delete $DB_ADMIN_PASSWORD_FILE now: the admin password isn't needed any more" 2>&1
