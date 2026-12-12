# The portal's update from its checkout into APP_DIR (ADR 0444), sourced by
# deploy/update.sh when its settings name APP_DIR (install.sh writes it):
#
#   sudo deploy/update.sh [commit]   HEAD (or the commit, which must be on origin/main) built here while the
#                                    running version serves (never pulled: git pull --ff-only first), the runtime to
#                                    $APP_DIR/releases/<commit>, pg_dump of every schema the database has
#                                    (public, platform, admin, site) over the network (when migrations
#                                    are pending), migrate, switch current,
#                                    restart, health check; on a failure back: the database from its
#                                    dump, current to the release before
#   sudo deploy/update.sh rollback   current back to the release before (the database stays as it is)
#
# systemd and nginx point at $APP_DIR/current only. Two releases before the current one stay; the last
# five sets of dumps stay in $BACKUP_DIR (root only). The database's password reaches pg_dump,
# pg_restore and psql in their environment only, never on a command line.
#
# A set is one dump per schema the database has, each taken as the role that owns the schema (a role
# dumps only what it can read, and the portal's can't read the console's or the website's schemas):
#   <time>-<commit>.dump            public:   the portal's own role (DATABASE_URL of this installation)
#   <time>-<commit>.platform.dump   platform: the console's role (BACKUP_ADMIN_ENV, else its settings in
#   <time>-<commit>.admin.dump      admin:    /etc/academy/admin/admin.env or /etc/Academy-admin.env)
#   <time>-<commit>.site.dump       site:     the website's role (BACKUP_SITE_ENV, else its settings in
#                                             /etc/academy/site/site.env or /etc/Academy-site.env)
# Each is sealed like the stored files (ADR 0448). No update migrates over a schema it hasn't backed
# up: when a schema exists but its role's settings aren't on this server, the update stops and says
# which. BACKUP_SKIP_SCHEMAS (in /etc/academy-portal-deploy.env, with BACKUP_DIR and the others) is the operator's explicit
# way to go on without one, where its owner runs on another server and backs it up there: "site" for the website,
# "platform admin" for the admin console (install.sh writes that when the console's settings aren't on this server).
# Where a skipped schema's owner has its settings on this server after all (the console installed here later), the
# schema is backed up like the others, and only a failed dump of it lets the update go on without it.

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

# The loud notice for a dump kept unsealed (ADR 0623), shared with deploy/update/deploy.sh.
# shellcheck source=deploy/dump-notice.sh
command -v unsealed_dump_notice >/dev/null 2>&1 || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/dump-notice.sh"

app_dir() { printf '%s' "${APP_DIR:-/opt/academy/portal}"; }
app_backups() { printf '%s' "${BACKUP_DIR:-/var/backups/academy/portal}"; }

# The commit current points at (empty before the first release).
app_running() {
  local link
  link=$(readlink "$(app_dir)/current" 2>/dev/null || true)
  [ -n "$link" ] || return 0
  basename "$link"
}

# Runs "$@" with the API's database in libpq's environment: host, port, user, password, database,
# sslmode from DATABASE_URL, the server's CA from DATABASE_SSL_CA_FILE.
app_db() {
  local url ca
  url=$(setting DATABASE_URL)
  ca=$(setting DATABASE_SSL_CA_FILE)
  [ -n "$url" ] || { err "no DATABASE_URL in $env_file" 2>&1; return 1; }
  (
    # shellcheck disable=SC2016
    eval "$(URL="$url" node -e '
      const u = new URL(process.env.URL);
      const q = (s) => "'"'"'" + String(s).replace(/'"'"'/g, "'"'"'\\'"'"''"'"'") + "'"'"'";
      const v = { PGHOST: u.hostname.replace(/^\[|\]$/g, ""), PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username),
        PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)), PGSSLMODE: u.searchParams.get("sslmode") || "prefer" };
      for (const [k, s] of Object.entries(v)) console.log(`export ${k}=${q(s)}`);')"
    [ -z "$ca" ] || export PGSSLROOTCERT=$ca
    export PGAPPNAME=academy-portal-update PGCONNECT_TIMEOUT=10
    "$@"
  )
}

# PostgreSQL and Redis past this machine only with a checked certificate (ADR 0615): the new API refuses to
# start otherwise. The build's own check (src/db/connection-tls-cli.ts) sets a database URL beside the server's
# CA to sslmode=verify-full and names any other, before anything changes. The relay node's settings the same
# way: the relay checks its database URL at its start too.
app_connection_tls() {
  local relay=${ACADEMY_RELAY_CONF:-/etc/academy/relay.env}
  api_node "$dir/apps/api/dist/db/connection-tls-cli.js" "$env_file" || return 1
  [ ! -f "$relay" ] || api_node "$dir/apps/api/dist/db/connection-tls-cli.js" "$relay"
}

# How many of a release's migrations the database hasn't applied yet. Asked in two steps: PostgreSQL
# resolves every table a query names before it runs, so a case around schema_migrations still fails on
# a new database (as deploy/update.sh's migration check says).
app_pending() {
  local release=$1 known applied="" names n=0 f
  known=$(app_db psql -X -qtA -v ON_ERROR_STOP=1 -c "select to_regclass('public.schema_migrations') is not null") || return 1
  if [ "$known" = t ]; then
    applied=$(app_db psql -X -qtA -v ON_ERROR_STOP=1 -c "select coalesce(string_agg(name, ' '), '') from public.schema_migrations") || return 1
  fi
  names=" $applied "
  for f in "$release"/apps/api/migrations/*.sql; do
    [ -f "$f" ] || continue
    case $names in *" $(basename "$f") "*) ;; *) n=$((n + 1)) ;; esac
  done
  echo "$n"
}

# The schemas of the four the database has (the portal's own role sees every schema's name).
app_schemas() {
  app_db psql -X -qtA -v ON_ERROR_STOP=1 -c "select nspname from pg_namespace where nspname in ('public', 'platform', 'admin', 'site') order by case nspname when 'public' then 0 when 'platform' then 1 when 'admin' then 2 else 3 end"
}

# The settings file of the role that owns a schema: the portal's own for public, the console's for
# platform and admin, the website's for site. Empty when none of the usual places has one.
app_schema_env() {
  local f etc=${BACKUP_ETC_DIR:-/etc}
  case $1 in
    public) printf '%s' "$env_file"; return 0 ;;
    platform | admin) for f in "${BACKUP_ADMIN_ENV:-}" "$etc"/academy/admin/admin.env "$etc"/Academy-admin.env; do [ -n "$f" ] && [ -r "$f" ] && { printf '%s' "$f"; return 0; }; done ;;
    site) for f in "${BACKUP_SITE_ENV:-}" "$etc"/academy/site/site.env "$etc"/Academy-site.env; do [ -n "$f" ] && [ -r "$f" ] && { printf '%s' "$f"; return 0; }; done ;;
  esac
  return 0
}

# The dump of one schema, as the role that owns it, into $2. Prints nothing; fails when it can't.
app_dump_schema() {
  local schema=$1 out=$2 settings
  settings=$(app_schema_env "$schema")
  [ -n "$settings" ] || return 1
  # The libpq environment of that role's settings only for this one command.
  (env_file=$settings; umask 077; app_db pg_dump -Fc -n "$schema" -f "$out") && [ -s "$out" ]
}

# pg_dump of every schema the database has (public, platform, admin, site) before the migrations, each
# as its owner's role and sealed; a set is whole or not at all (a failed one is removed and nothing
# migrates). The last five sets stay. Prints the file of the schema public, the others lie beside it
# as <that file without .dump>.<schema>.dump.
app_dump() {
  local commit=$1 backups out stem schema file schemas skip=" ${BACKUP_SKIP_SCHEMAS:-} " optional
  backups=$(app_backups)
  install -d -m 700 "$backups" || return 1
  stem=$backups/$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:12}
  out=$stem.dump
  schemas=$(app_schemas) || { err "the database can't be asked which schemas it has: not migrating"; return 1; }
  case "
$schemas
" in *"
public
"*) ;; *) err "the database has no schema public: not migrating"; return 1 ;; esac
  for schema in $schemas; do
    optional=""
    if [ "$schema" != public ]; then
      case $skip in *" $schema "*) optional=1 ;; esac
      if [ -n "$optional" ] && [ -z "$(app_schema_env "$schema")" ]; then
        warn "BACKUP_SKIP_SCHEMAS: the schema $schema is NOT backed up"
        continue
      fi
    fi
    if [ "$schema" = public ]; then file=$out; else file=$stem.$schema.dump; fi
    log "Backup of the schema $schema ($file)" >&2
    if ! app_dump_schema "$schema" "$file"; then
      if [ -n "$optional" ]; then
        rm -f "$file"
        warn "BACKUP_SKIP_SCHEMAS: the backup of the schema $schema failed: going on without it"
        continue
      fi
      rm -f "$out" "$stem".platform.dump "$stem".admin.dump "$stem".site.dump
      if [ -z "$(app_schema_env "$schema")" ]; then
        warn "the schema $schema is in the database, but its owner's settings aren't on this server (BACKUP_$([ "$schema" = site ] && echo SITE || echo ADMIN)_ENV names them; BACKUP_SKIP_SCHEMAS=\"$([ "$schema" = site ] && echo site || echo platform admin)\" in /etc/academy-portal-deploy.env goes on without it, where its owner runs on another server and backs it up there): not migrating"
      else
        warn "the backup of the schema $schema failed: not migrating"
      fi
      return 1
    fi
    echo "backup: $(du -h "$file" | cut -f1)" >&2
    if ! app_seal_dump "$file" "$(app_dir)/releases/$commit"; then
      rm -f "$out" "$stem".platform.dump "$stem".admin.dump "$stem".site.dump
      warn "not migrating: no backup is kept unsealed (ADR 0623). Fix the seal (the line above says why), then run the update again"
      return 1
    fi
  done
  app_prune_dumps
  printf '%s' "$out"
}

# The dumps of the schema public, newest first (each one stands for its set).
app_dumps() {
  # shellcheck disable=SC2012
  ls -1t "$(app_backups)"/*.dump 2>/dev/null | grep -Ev '\.(platform|admin|site)\.dump$' || true
}

# Only the last five sets stay: a dump of public and the other schemas' dumps beside it.
app_prune_dumps() {
  local f
  app_dumps | tail -n +6 | while read -r f; do
    rm -f "$f" "${f%.dump}".platform.dump "${f%.dump}".admin.dump "${f%.dump}".site.dump
  done
}

# The dump sealed like the stored files (ADR 0448): the platform's file key, which the KMS opens,
# through the release's CLI. Only where no seal key is set up yet (exit 3: encryption off, or the update
# that brings the file keys) does it stay as it is, root only, and the update says so loudly: the way back
# must not be lost. Any other failure (the CLI missing, the KMS, the disk) removes the dump and every
# partial file and returns 1, so the update stops before the migration (owner's decision of 11.12., ADR 0623).
app_seal_dump() {
  local out=$1 release=$2 rc=0
  if [ ! -f "$release/apps/api/dist/storage/dump-seal-cli.js" ]; then
    rm -f "$out"
    warn "the backup can't be sealed: $release has no dump-seal-cli.js"
    return 1
  fi
  mv -f "$out" "$out.plain" || { rm -f "$out"; err "the backup can't be sealed: $out can't be moved aside"; return 1; }
  (umask 077; cd "$release/apps/api" && api_node dist/storage/dump-seal-cli.js seal "$(dirname "$out")" "$(basename "$out")" "$out.plain" >/dev/null) 9>&- || rc=$?
  if [ "$rc" = 0 ] && [ -s "$out" ] && [ ! -e "$out.plain" ]; then echo "backup sealed (ADR 0448)" >&2; return 0; fi
  if [ "$rc" = 3 ]; then
    mv -f "$out.plain" "$out"
    unsealed_dump_notice "$out" >&2
    return 0
  fi
  rm -f "$out" "$out.plain"
  warn "the backup couldn't be sealed (dump-seal-cli.js exit $rc): it is removed, nothing unsealed is kept"
  return 1
}

# Whether a file is sealed (ADR 0448: it starts with AEF1).
app_sealed() { [ "$(head -c 4 "$1" 2>/dev/null)" = AEF1 ]; }

# Says which dumps of the other schemas lie beside the dump of public, and how one goes back by hand.
app_other_dumps() {
  local f found=""
  for f in "${1%.dump}".platform.dump "${1%.dump}".admin.dump "${1%.dump}".site.dump; do
    [ -f "$f" ] && found="$found $f"
  done
  [ -z "$found" ] || echo "the other schemas weren't touched; their dumps of that moment:$found (by hand, as the database's admin, since a schema's own role may not make a schema: pg_restore --clean --if-exists --single-transaction -d <database> <dump>; a sealed one opened first with dump-seal-cli.js open)"
  return 0
}

# The restore, as the portal's role. That role owns what is in the schema public, not the schema itself (the database's admin
# does), so `pg_restore --clean` stopped at DROP SCHEMA public ("must be owner of schema public").
# Instead, in one transaction: everything in public the role owns is dropped (also what a migration of the failed update made,
# so the next update can make it again), then the dump's objects are made again, without the entries of the schema itself.
# Nor other roles' default privileges in public (the console's academy_admin has some there): the role may not change them
# ("permission denied to change default privileges"), and as nothing here drops them they stay as they are.
# $1 the dump, $2 the drop statement below.
# shellcheck disable=SC2016
APP_RESTORE_SH='set -o pipefail
l=$(mktemp) s=$(mktemp)
trap '"'"'rm -f "$l" "$s"'"'"' EXIT
pg_restore -l "$1" | grep -v -E "^[0-9]+; [0-9]+ [0-9]+ (SCHEMA|COMMENT|ACL) - (SCHEMA )?public " |
  awk -v u="$PGUSER" '"'"'!($4 == "DEFAULT" && $5 == "ACL" && $NF != u)'"'"' > "$l" || exit 1
pg_restore -L "$l" -f "$s" "$1" || exit 1
psql -X -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -d "$PGDATABASE" -c "$2" -f "$s"'
APP_DROP_OWN_SQL="do \$\$ declare r record; begin
  for r in select format('drop %s if exists public.%I cascade', case c.relkind when 'v' then 'view' when 'm' then 'materialized view'
      when 'S' then 'sequence' when 'f' then 'foreign table' else 'table' end, c.relname) as q
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f') and c.relowner = current_user::regrole
      and not exists (select from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i', 'e'))
  loop execute r.q; end loop;
  for r in select format('drop routine if exists %s cascade', p.oid::regprocedure) as q
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proowner = current_user::regrole
      and not exists (select from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop execute r.q; end loop;
  for r in select format('drop type if exists public.%I cascade', t.typname) as q
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype in ('e', 'd', 'r', 'c') and t.typowner = current_user::regrole
      and (t.typtype <> 'c' or (select relkind from pg_class where oid = t.typrelid) = 'c')
      and not exists (select from pg_depend d where d.objid = t.oid and d.deptype = 'e')
  loop execute r.q; end loop;
end \$\$"

# The schema public as the dump has it, in one transaction (a failed restore changes nothing). A sealed
# dump is opened beside it first (root only) with the release being installed, else the running one,
# and that copy goes afterwards.
app_restore() {
  local dump=$1 from release=${new:-$(app_dir)/current} rc=0
  from=$dump
  if app_sealed "$dump"; then
    from=$dump.plain
    (umask 077; cd "$release/apps/api" && api_node dist/storage/dump-seal-cli.js open "$(dirname "$dump")" "$(basename "$dump")" "$from" >/dev/null) 9>&- ||
      { rm -f "$from"; err "the sealed backup $dump couldn't be opened: by hand, from a release: node --env-file=$env_file --env-file=$(key_file CONSOLE_KMS_KEY) --env-file=$(key_file MAIL_SETTINGS_KEY) apps/api/dist/storage/dump-seal-cli.js open $(dirname "$dump") $(basename "$dump") <file>, then pg_restore" 2>&1; return 1; }
  fi
  log "The database back to its state before this update ($dump)"
  # shellcheck disable=SC2016
  if app_db bash -c "$APP_RESTORE_SH" restore "$from" "$APP_DROP_OWN_SQL"; then
    echo "the schema public is as before the update"
    # The portal's migrations change only public, so the others stay as they are: the console is
    # running, and a restore would take back what it wrote since. Their dumps wait beside this one.
    app_other_dumps "$dump"
  else
    warn "the schema public could not be put back (nothing changed): by hand, as the portal's role, the steps of APP_RESTORE_SH in deploy/app-update.sh with $dump (a sealed one opened first with dump-seal-cli.js open)" 2>&1
    rc=1
  fi
  [ "$from" = "$dump" ] || rm -f "$from"
  return $rc
}

# current to a release (releases/<commit>), in one step.
app_switch() {
  local app commit=$1
  app=$(app_dir)
  ln -sfn "releases/$commit" "$app/current.new" && mv -Tf "$app/current.new" "$app/current"
}

# Two releases before the current one stay, the others go (and the history keeps the last ten).
app_prune() {
  local app keep commit d
  app=$(app_dir)
  [ -f "$app/history" ] || return 0
  tail -10 "$app/history" > "$app/history.new" && mv -f "$app/history.new" "$app/history"
  keep=" $(tail -3 "$app/history" | tr '\n' ' ') $(app_running) "
  for d in "$app"/releases/*; do
    [ -d "$d" ] || continue
    commit=$(basename "$d")
    case $keep in *" $commit "*) ;; *) rm -rf "$d" && echo "removed the release $commit" ;; esac
  done
}

# Deliver, back up, migrate, switch, restart, check; back on a failure. $1 the commit, $2 the one before.
app_install() {
  local target=$1 previous=$2 app new dump="" pending
  app=$(app_dir)
  new=$app/releases/$target
  log "Delivering the runtime to $new"
  install -d -m 755 "$app" "$app/releases"
  node scripts/deliver.mjs --to "$new" 9>&- || return 1
  pending=$(app_pending "$new") || { err "the database can't be asked which migrations it has" 2>&1; return 1; }
  if [ "$pending" != 0 ]; then
    dump=$(app_dump "$target") || return 1
  fi
  log "Migrating the database ($pending pending)"
  if ! (cd "$new/apps/api" && api_node dist/db/migrate-cli.js); then
    [ -z "$dump" ] || app_restore "$dump" || true
    return 1
  fi
  # The lab images' templates (the release's infra/lab-images/, delivered with it) into the console's
  # tables, as update.sh's deploy does for a checkout (ADR 0493): the only time they are read. A key
  # never seen gets its first image once. Without it nothing breaks; the console then shows no images.
  (cd "$new/apps/api" && api_node dist/labs/lab-templates-cli.js) ||
    warn "lab templates or catalogue: not written (above); the console shows no lab images until this update runs again after the console's" 2>&1
  # The relay's and the monitor's rights on what the migrations made, as the portal's own role.
  app_db psql -X -q -v ON_ERROR_STOP=1 -f "$new/deploy/db/grants.sql" >/dev/null || warn "deploy/db/grants.sql didn't apply: the relay and the fleet agent may lack rights" 2>&1
  erasure_log_dir
  log "Switching to $target"
  app_switch "$target" || { [ -z "$dump" ] || app_restore "$dump" || true; return 1; }
  # shellcheck disable=SC2086
  if systemctl restart $services 9>&- && healthy "${api_url:-}" "${web_url:-}"; then
    printf '%s\n' "$target" >> "$app/history"
    app_prune
    return 0
  fi
  log "Not healthy: going back${previous:+ to $previous}"
  [ -z "$dump" ] || app_restore "$dump" || true
  if [ -n "$previous" ] && [ -d "$app/releases/$previous" ]; then
    app_switch "$previous"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- || true
    healthy "${api_url:-}" "${web_url:-}" || warn "$previous doesn't answer either: journalctl -u ${services// / -u }" 2>&1
  else
    # shellcheck disable=SC2086
    systemctl stop $services 9>&- || true
  fi
  return 1
}

# The update from this checkout (deploy/update.sh's main hands over here). $1 a commit or empty, $2 "bundle".
app_main() {
  local wanted=$1 bundle=$2 previous target app
  app=$(app_dir)
  cd "$dir"
  [ -d .git ] || fail "$dir is no git checkout: deploy/update.sh runs from the portal's checkout"
  services=${ACADEMY_SERVICES:-$(find_services "$app/current")}
  [ -n "$services" ] || fail "no services named (ACADEMY_SERVICES in the deploy settings)"
  api_service=$(api_unit "$services")
  env_file=${ACADEMY_ENV_FILE:-$(api_env_file "$services")}
  [ -n "$env_file" ] && [ -f "$env_file" ] || fail "no API settings file (ACADEMY_ENV_FILE)"
  pnpm=$(find_pnpm) || fail "pnpm not found (corepack enable, or npm install -g pnpm@10.34.9)"
  log "Portal from $dir into $app"
  echo "services: $services"
  echo "settings: $env_file"
  if [ -n "$($git status --porcelain --untracked-files=no)" ]; then
    $git status --short
    fail "local changes in $dir; commit or discard them first"
  fi
  # HEAD or the commit given, compared with origin/main; never pulled or fetched (deploy_target in deploy/update.sh).
  deploy_target "$wanted" "$bundle"
  # The keys before anything is built: an update that would stop at them stops here (shared_keys).
  shared_keys
  previous=$(app_running)
  log "Running: ${previous:-nothing yet}"
  log "Target:  $($git log --oneline -1 "$target")"
  # New folders onto the data folder before anything writes into them (ADR 0447); a folder that
  # still holds data on the system disk is named, it moves only with deploy/data-dir.sh move.
  bash "$dir/deploy/data-dir.sh" apply || warn "the data folder couldn't take every folder (above; sudo deploy/data-dir.sh status)" 2>&1
  if [ "$previous" = "$target" ] && [ -z "${ACADEMY_FORCE:-}" ]; then
    echo "already running; checking it is healthy"
    echo "nothing new to build: ${target:0:12} is what this checkout has; a newer version comes with sudo git -C $dir pull --ff-only first"
    healthy "${api_url:-}" "${web_url:-}" || fail "$target runs but isn't healthy: ACADEMY_FORCE=1 delivers it again"
    release_companions "$app/current"
    return 0
  fi
  # Portal updates only in a maintenance window, once the console switched that on (ADR 0284).
  if [ -n "$previous" ] && [ -f "$dir/deploy/maintenance.sh" ]; then
    # shellcheck source=deploy/maintenance.sh
    . "$dir/deploy/maintenance.sh"
    deploy_allowed "$previous" "$target" || return 0
  fi
  [ -z "${ACADEMY_FORCE:-}" ] || rm -rf "${app:?}/releases/$target.new"
  log "Building $($git log --oneline -1 "$target") (what runs keeps serving)"
  # A commit other than HEAD is built where it is, and the checkout goes back to its branch afterwards (also
  # when the update stops): no detached HEAD is left behind, and the branch never moves.
  if [ "$target" != "$($git rev-parse HEAD)" ]; then
    app_back=$($git symbolic-ref -q --short HEAD || $git rev-parse HEAD) app_back_dir=$dir
    ui_on_exit app_checkout_back
    $git checkout --quiet --detach "$target" || fail "checkout of $target failed"
  fi
  $pnpm install --frozen-lockfile 9>&- || fail "pnpm install failed: ${previous:-nothing} keeps running"
  local docs_url
  docs_url=$(setting DOCS_SITE_URL)
  DOCS_SITE_URL=$docs_url DOCS_API_URL=${api_url:-} $pnpm build 9>&- || fail "the build failed: ${previous:-nothing} keeps running"
  app_connection_tls || fail "the database or Redis settings (above) would stop the new API: ${previous:-nothing} keeps running"
  if app_install "$target" "$previous"; then
    app_checkout_back
    log "Running $($git log --oneline -1 "$target") from $app/current"
    release_companions "$app/current"
    # What this release and its companions installed here, for the console (its ADR 0012). Only reported.
    (cd "$app/current/apps/api" && api_node dist/inventory-cli.js) ||
      warn "what is installed here could not be recorded (above); the update itself went through" 2>&1
    return 0
  fi
  app_checkout_back
  fail "the update to $target failed${previous:+; $previous runs again}"
}

# The checkout back on the branch (or commit) it was on before a commit other than HEAD was built: once the
# runtime is delivered, or when the update stops before (ui_on_exit).
app_back="" app_back_dir=""
app_checkout_back() {
  [ -n "$app_back" ] || return 0
  git -c safe.directory="$app_back_dir" -C "$app_back_dir" checkout --quiet "$app_back" 9>&- ||
    warn "the checkout could not go back to $app_back: git -C $app_back_dir checkout $app_back" 2>&1
  app_back=""
}

# current back to the release before (the history's next to last that is still there).
app_rollback() {
  local app current previous c
  app=$(app_dir)
  services=${ACADEMY_SERVICES:-$(find_services "$app/current")}
  [ -n "$services" ] || fail "no services named (ACADEMY_SERVICES in the deploy settings)"
  current=$(app_running)
  [ -n "$current" ] || fail "nothing runs from $app/current"
  previous=""
  while read -r c; do
    [ "$c" != "$current" ] && [ -d "$app/releases/$c" ] && previous=$c
  done < <(sed '$d' "$app/history" 2>/dev/null)
  [ -n "$previous" ] || fail "no release before $current is left in $app/releases"
  log "Back from $current to $previous"
  # The admin console's own key (ADR 0442): a release from then on moved its secrets to
  # CONSOLE_KMS_KEY with its migrations; an older one knows only the master key, so they go back first.
  local cli=apps/api/dist/crypto/console-keys-cli.js
  if [ -f "$app/releases/$current/$cli" ] && [ ! -f "$app/releases/$previous/$cli" ]; then
    env_file=${ACADEMY_ENV_FILE:-$(api_env_file "$services")}
    (cd "$app/releases/$current" && api_node "$cli" back) ||
      fail "the console's secrets could not be moved back to the master key: not going back (node --env-file=$env_file --env-file=$(key_file CONSOLE_KMS_KEY) $app/releases/$current/$cli back)"
  fi
  # The organisations' data keys (ADR 0618): a release from then on may have wrapped them by OVHcloud's KMS
  # (TENANT_KEY_SOURCE=okms); an older one opens only the master key's, so they go back first.
  local tk=apps/api/dist/crypto/tenant-keys-cli.js
  if [ -f "$app/releases/$current/$tk" ] && [ ! -f "$app/releases/$previous/$tk" ]; then
    env_file=${ACADEMY_ENV_FILE:-$(api_env_file "$services")}
    (cd "$app/releases/$current" && api_node "$tk" back) ||
      fail "the organisations' data keys could not be wrapped back by the master key: not going back (node --env-file=$env_file $app/releases/$current/$tk back)"
  fi
  app_switch "$previous" || fail "current could not be switched"
  printf '%s\n' "$previous" >> "$app/history"
  # shellcheck disable=SC2086
  systemctl restart $services 9>&- || true
  healthy "${api_url:-}" "${web_url:-}" || fail "$previous doesn't answer (journalctl -u ${services// / -u })"
  local dump
  # shellcheck disable=SC2012
  dump=$(app_dumps | head -1 || true)
  echo "the database stays as it is${dump:+; its state before the last update: $dump}"
}
