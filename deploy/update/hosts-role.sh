# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): nginx's sites for the web app and the API
# (web_sites), the old host names after a move (legacy_sites), SQL as the database's superuser, and the
# portal's database role, which is never a superuser (database_role).

# nginx in front of the web app (PUBLIC_WEB_URL's host, to ACADEMY_WEB_URL) and the API
# (PUBLIC_API_URL's host, to ACADEMY_API_URL), with certificates from certbot (ADR 0263): what a new
# installation (install.sh) needs. A host nginx already serves is left as it is.
web_sites() {
  local dir=$1 kind host port template placeholder conf
  [ -n "$env_file" ] && [ -f "$env_file" ] && command -v nginx >/dev/null || return 0
  for kind in web api; do
    if [ "$kind" = web ]; then
      host=$(host_of "$(setting PUBLIC_WEB_URL)") port=${web_url##*:} template=nginx-portal.conf placeholder='portal\.academy\.example\.com'
    else
      host=$(host_of "$(setting PUBLIC_API_URL)") port=${api_url##*:} template=nginx-api.conf placeholder='api\.academy\.example\.com'
    fi
    port=${port%%/*}
    case "$host" in "" | localhost | 127.0.0.1) continue ;; esac
    # Served already (by hand, or by an earlier run): left alone.
    grep -rqsE "server_name[^;]*[[:space:]]${host//./\.}([[:space:];]|$)" /etc/nginx/ && continue
    log "nginx for $host"
    conf=$(mktemp)
    sed "s#127.0.0.1:[0-9]*#127.0.0.1:$port#" "$dir/deploy/$template" > "$conf"
    nginx_site "$dir" "$host" "$conf" "$placeholder"
    rm -f "$conf"
  done
}

# After a move to new host names (ADR 0501): each old name in ACADEMY_LEGACY_HOSTS ("old=new ...", in the
# deploy settings) keeps answering for good, because certificates, emails, QR codes and Content
# Credentials carry the old links. The API's old name gets the API's own site under that name
# (nginx-api.conf): company sign-ins, webhooks, SCIM, LTI, tokens and the learning app go on working
# without following a redirect. Every other old name sends each request on to its new name with the same
# path and query (nginx-legacy.conf, 301); on the passkeys' old relying party (PASSKEY_LEGACY_RP_ID in the
# API's settings) /.well-known/webauthn comes from the web app instead. certbot gets each old name its
# certificate as it does for the new ones; a name without a DNS entry waits for the next deploy, and one
# nginx serves already (by hand, or this server's own site) is left alone. Without the setting nothing changes.
legacy_sites() {
  local dir=$1 pair old new api_host rp conf port others name='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
  [ -n "${ACADEMY_LEGACY_HOSTS:-}" ] || return 0
  [ -n "$env_file" ] && [ -f "$env_file" ] && command -v nginx >/dev/null || return 0
  api_host=$(host_of "$(setting PUBLIC_API_URL)")
  rp=$(setting PASSKEY_LEGACY_RP_ID)
  log "Old host names (ACADEMY_LEGACY_HOSTS)"
  for pair in $ACADEMY_LEGACY_HOSTS; do
    old=${pair%%=*} new=${pair#*=}
    if ! [[ $old =~ $name && $new =~ $name ]] || [ "$old" = "$new" ]; then
      warn "ACADEMY_LEGACY_HOSTS: \"$pair\" is not old=new with two different host names; left out" 2>&1
      continue
    fi
    # Served already by another file (by hand, or this server's own site for that name): left alone.
    others=$(grep -rlsE "server_name[^;]*[[:space:]]${old//./\.}([[:space:];]|$)" /etc/nginx/ | grep -vE "/${old//./\.}(\.conf)?$" || true)
    if [ -n "$others" ]; then
      echo "$old: nginx serves it already ($others); left as it is"
      continue
    fi
    if ! getent hosts "$old" >/dev/null 2>&1; then
      echo "$old: no DNS entry yet; set up on a later deploy"
      continue
    fi
    conf=$(mktemp)
    if [ "$new" = "$api_host" ]; then
      port=${api_url##*:}
      sed "s#127.0.0.1:[0-9]*#127.0.0.1:${port%%/*}#" "$dir/deploy/nginx-api.conf" > "$conf"
      nginx_site "$dir" "$old" "$conf" 'api\.academy\.example\.com'
    else
      port=${web_url##*:}
      legacy_site "$dir/deploy/nginx-legacy.conf" "$new" "${port%%/*}" "$([ "$old" != "$rp" ] || echo webauthn)" > "$conf"
      nginx_site "$dir" "$old" "$conf" 'old\.academy\.example\.com'
    fi
    rm -f "$conf"
  done
}

# One old name's site from nginx-legacy.conf: on to $2; with "webauthn" as $4, the web app (port $3)
# answers /.well-known/webauthn there, else that part goes. The old name stays the placeholder.
legacy_site() {
  local template=$1 new=$2 port=$3 webauthn=${4:-}
  if [ "$webauthn" = webauthn ]; then
    sed -e '/# webauthn:begin/d; /# webauthn:end/d' -e "s#new\.academy\.example\.com#$new#g; s#127\.0\.0\.1:[0-9]*#127.0.0.1:$port#" "$template"
  else
    sed -e '/# webauthn:begin/,/# webauthn:end/d' -e "s#new\.academy\.example\.com#$new#g" "$template"
  fi
}

# The old names in ACADEMY_LEGACY_HOSTS that moved to the host $1 (each with a space in front).
legacy_names() {
  local pair
  for pair in ${ACADEMY_LEGACY_HOSTS:-}; do
    [ "${pair#*=}" != "$1" ] || printf ' %s' "${pair%%=*}"
  done
  return 0
}

# SQL on stdin as the database's superuser: in its Docker container, else as the postgres user. Only
# for roles, grants, extensions and the catalog, never for the portal's data,
# and with only pg_catalog on the search path, so no name of the portal's comes first.
superuser_psql() {
  local container=$1 db=$2 sql="" a prev=""
  shift 2
  # What the superuser runs goes into the log (to stderr, so answers stay clean): the statements'
  # first words, passwords masked.
  for a in "$@"; do [ "$prev" = -c ] && sql=$a; prev=$a; done
  local stdin=""
  [ -n "$sql" ] || { sql=$(cat); stdin=1; }
  printf '%s\n' "$sql" | sed -nE "s/^[[:space:]]*(select [^;]{0,90}).*/superuser: \1/Ip; t; s/password '[^']*'/password ***/I; s/^[[:space:]]*(execute format\(')?((alter|grant|revoke|create|reassign|drop) [^;']{0,70}).*/superuser: \2/Ip" >&2
  # The SQL goes on stdin as it came (a password never on a command line).
  { [ -z "$stdin" ] || printf '%s\n' "$sql"; } | if [ -n "$container" ]; then
    docker exec -i -e PGOPTIONS="-c search_path=pg_catalog" "$container" sh -c 'd=$1; shift; psql -v ON_ERROR_STOP=1 -qtA -U "${POSTGRES_USER:-postgres}" -d "$d" "$@"' sh "$db" "$@" 9>&-
  else
    PGOPTIONS="-c search_path=pg_catalog" runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtA -d "$db" "$@" 9>&-
  fi
}

# The portal's database role is no superuser (ADR 0263): a superuser could read the admin console's
# schema. Checked on every deploy where the database runs on this server; an ordinary role that is a
# superuser loses the attribute and keeps BYPASSRLS (the core tables FORCE row-level security; the
# API's own connection works across organisations). The database's bootstrap superuser (a Docker
# container's POSTGRES_USER) can't lose it: that older set-up is no longer moved here;
# the database's setup gives the portal its own role (deploy/db/setup.sh, deploy/db/database-role.sql).
# Extensions are made by the superuser before migrating (vector_store; btree_gist is trusted).
database_role() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  local url user db port container super bootstrap admin_schema
  url=$(setting DATABASE_URL)
  case "$url" in
    *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*) ;;
    *) echo "database role: the database isn't on this server; give the API a role without superuser rights there (docs/install.md)"; return 0 ;;
  esac
  user=$(printf '%s' "$url" | sed -n 's|^postgres[a-z]*://\([^:@/]*\).*|\1|p')
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  container=$(postgres_container "${port:-5432}")
  if [ -z "$container" ] && ! { id postgres >/dev/null 2>&1 && command -v psql >/dev/null; }; then
    echo "database role: no superuser access to PostgreSQL here (neither a container nor the postgres user); not checked"
    return 0
  fi
  super=$(superuser_psql "$container" "$db" -c "select rolsuper from pg_roles where rolname = '$user'") || { warn "database role: PostgreSQL could not be asked" 2>&1; return 0; }
  if [ "$super" = t ]; then
    log "The portal's database role"
    bootstrap=$(superuser_psql "$container" "$db" -c "select oid = 10 from pg_roles where rolname = '$user'")
    if [ "$bootstrap" = t ]; then
      warn "database role: $user is the database's own superuser; give the API a role of its own (sudo ./install.sh --db-setup, deploy/db/setup.sh) and name it in DATABASE_URL" 2>&1
      return 0
    fi
    printf '%s\n' "alter role \"$user\" nosuperuser bypassrls;" "grant academy_app to \"$user\" with admin option;" | superuser_psql "$container" "$db" -1 ||
      { warn "database role: $user could not lose its superuser rights" 2>&1; return 0; }
    echo "database role: $user is no superuser any more"
  fi
  # What the role may do, on every deploy: no superuser, row-level security bypassed, no way into the console's schema.
  admin_schema=$(superuser_psql "$container" "$db" -c "select case when to_regnamespace('admin') is null then 'none' when has_schema_privilege('$user', 'admin', 'usage') then 'yes' else 'no' end")
  superuser_psql "$container" "$db" -c "select rolsuper, rolbypassrls from pg_roles where rolname = '$user'" | {
    IFS='|' read -r super bypass
    echo "database role: $user (superuser: ${super:-?}, bypasses row-level security: ${bypass:-?}, schema admin: $admin_schema)"
    [ "$super" != t ] && [ "$admin_schema" != yes ] || warn "the portal's database role $user can read the admin console's schema" 2>&1
  }
  # The superuser owns the database and its schema public, never the portal's role: an owner could
  # make schemas, one named like another role first in the default search path,
  # or set database-wide settings for every role. The role keeps connect, temporary and create on public.
  superuser_psql "$container" "$db" -1 >/dev/null <<SQL || warn "database owner: the database could not be given to the superuser" 2>&1
do \$\$ begin
  if (select datdba from pg_database where datname = current_database()) = (select oid from pg_roles where rolname = '$user') then
    execute format('alter database %I owner to %I', current_database(), current_user);
  end if;
  if (select nspowner from pg_namespace where nspname = 'public') = (select oid from pg_roles where rolname = '$user') then
    alter schema public owner to pg_database_owner;
  end if;
end \$\$;
grant connect, temporary on database "$db" to "$user";
revoke create on database "$db" from "$user";
grant usage, create on schema public to "$user";
SQL
  superuser_psql "$container" "$db" -c "select pg_get_userbyid(d.datdba), pg_get_userbyid(n.nspowner), has_database_privilege('$user', current_database(), 'create') from pg_database d, pg_namespace n where d.datname = current_database() and n.nspname = 'public'" | {
    IFS='|' read -r owner public create
    echo "database owner: $owner (schema public: $public; $user may create schemas: ${create:-?})"
    [ "$owner" != "$user" ] && [ "$create" != t ] || warn "the portal's database role $user still owns the database or may create schemas in it" 2>&1
  }
  # The admin console's rights on the portal's tables are the console's own: its deploy/database-role.sql,
  # which its install.sh --db-setup makes from its code, takes every unnamed right away and gives no
  # default privileges (a table the console doesn't name stays closed to it, also one made later). So
  # this deploy grants the console's roles nothing; default privileges an earlier deploy set for them
  # (for academy_admin_core, or academy_admin before it) are taken back here.
  superuser_psql "$container" "$db" -1 >/dev/null <<SQL || warn "the admin console's old default privileges could not be taken back" 2>&1
do \$\$
declare r text;
begin
  foreach r in array array['academy_admin_core', 'academy_admin'] loop
    if not exists (select from pg_roles where rolname = r) then continue; end if;
    execute format('alter default privileges for role %I in schema public revoke all on tables from %I', '$user', r);
    execute format('alter default privileges for role %I in schema public revoke all on sequences from %I', '$user', r);
  end loop;
end \$\$;
SQL
  superuser_psql "$container" "$db" -c "select coalesce(string_agg(distinct grantee::regrole::text, ', '), 'none') from pg_default_acl a, aclexplode(a.defaclacl) x where a.defaclrole = '$user'::regrole and a.defaclnamespace = 'public'::regnamespace and a.defaclobjtype = 'r'" |
    sed 's/^/new tables also for: /'
}
