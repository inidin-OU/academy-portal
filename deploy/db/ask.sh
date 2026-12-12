# shellcheck shell=bash
# This file exists in all three repositories, byte for byte (deploy/db/ of the console, the portal and the website): the
# console's copy is the source. installer-e2e.sh of the portal fails when they differ.
#
# The questions of `install.sh --db-setup`, the same in the console's installer and the portal's
# (--db-setup does the database setup and asks only about the database): where the database server is, how TLS to it is
# checked, which admin user sets the roles up. Nothing about modules, mail, domains, the data folder, nginx or the
# application. The admin's password is not asked here: deploy/db/setup.sh asks for it hidden, or reads it from
# DB_ADMIN_PASSWORD_FILE, and keeps it nowhere.
#
# Sourced by install.sh after deploy/answers.sh (answer, maybe: a question, its answer from the environment or the answers
# file or the terminal, a default) and fail(). The same questions in every installer; the
# defaults are what an installer on this machine was told before (/etc/academy/answers.env), else what the installer
# knows beforehand in DB_DEFAULT_HOST, DB_DEFAULT_PORT, DB_DEFAULT_NAME, DB_DEFAULT_SSLMODE and DB_DEFAULT_CA_FILE (its own
# settings, say).
# Role names aren't asked: each setup has its own (the portal's role is academy_portal unless PORTAL_DB_ROLE says else).
#
#   db_questions     asks, then makes sure psql is here, and exports
#                    DB_HOST DB_PORT DB_NAME DB_SSLMODE DB_SSL_CA_FILE (also as DB_CA_FILE) DB_ADMIN_USER DB_ADMIN_PASSWORD_FILE

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../ui.sh"

db_client() {
  command -v psql > /dev/null && return 0
  if command -v apt-get > /dev/null; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client > /dev/null
  else
    dnf install -y -q postgresql > /dev/null
  fi
}

db_questions() {
  answer DB_HOST "The database server's address" "${DB_DEFAULT_HOST:-}"
  answer DB_PORT "Its port" "${DB_DEFAULT_PORT:-5432}"
  answer DB_NAME "The database's name" "${DB_DEFAULT_NAME:-academy}"
  # Past this machine only verify-full (ADR 0615): the API refuses any other sslmode there.
  local mode=${DB_DEFAULT_SSLMODE:-verify-full}
  case $DB_HOST in localhost | 127.* | ::1) ;; *) mode=verify-full ;; esac
  answer DB_SSLMODE "TLS to it (verify-full; require or disable only for a database on this machine)" "$mode"
  case $DB_SSLMODE in require | verify-full | disable) ;; *) fail "DB_SSLMODE is verify-full, require or disable" ;; esac
  case $DB_HOST in
    localhost | 127.* | ::1) ;;
    *) [ "$DB_SSLMODE" = verify-full ] || fail "DB_SSLMODE=$DB_SSLMODE: the database server $DB_HOST is another machine, so only verify-full (TLS with its certificate checked against its CA)" ;;
  esac
  DB_SSL_CA_FILE=${DB_SSL_CA_FILE:-${DB_CA_FILE:-}}
  if [ "$DB_SSLMODE" = verify-full ]; then
    answer DB_SSL_CA_FILE "The database server's CA certificate (a file on this machine)" "${DB_DEFAULT_CA_FILE:-}"
    [ -r "$DB_SSL_CA_FILE" ] || fail "DB_SSL_CA_FILE: no file $DB_SSL_CA_FILE"
  fi
  DB_CA_FILE=$DB_SSL_CA_FILE
  answer DB_ADMIN_USER "Its admin user (for this setup only, kept nowhere)" postgres
  DB_ADMIN_PASSWORD_FILE=${DB_ADMIN_PASSWORD_FILE:-}
  db_client
  export DB_HOST DB_PORT DB_NAME DB_SSLMODE DB_SSL_CA_FILE DB_CA_FILE DB_ADMIN_USER DB_ADMIN_PASSWORD_FILE
}
