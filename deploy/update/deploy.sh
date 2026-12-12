# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): the deploy of one commit. The code from a bundle,
# the build, the migration and the restart (deploy), which commit (deploy_target), the keys the applications share,
# the operator's settings and tables the admin console has yet to take over (named, never moved here), the backup
# before migrating, the erasure log's and the API's work folders, the database helpers, and pgvector before the
# migrations.

# Takes the code from the git bundle on stdin (from a machine that can reach the repository): the bundle's branch
# becomes origin/<branch>, but only as a fast-forward, so history that arrived once is never
# replaced. Which commit to deploy is then checked against it like a fetched branch.
receive_bundle() {
  local branch=$1 file old new
  file=$(mktemp /tmp/academy-XXXXXX.bundle)
  # At most 1 GiB; the whole history is a few dozen MB.
  head -c 1073741824 > "$file"
  if ! $git bundle verify "$file" >/dev/null 2>&1; then
    rm -f "$file"
    fail "stdin is not a git bundle this repository can use"
  fi
  if ! $git fetch --quiet "$file" "+refs/heads/$branch:refs/academy/incoming" 9>&-; then
    rm -f "$file"
    fail "the bundle has no branch $branch"
  fi
  rm -f "$file"
  new=$($git rev-parse refs/academy/incoming)
  $git update-ref -d refs/academy/incoming
  old=$($git rev-parse -q --verify "refs/remotes/origin/$branch" || true)
  if [ -n "$old" ] && ! $git merge-base --is-ancestor "$old" "$new"; then
    fail "the bundle's $branch ($new) doesn't contain the $branch received before ($old); history is never replaced"
  fi
  $git update-ref "refs/remotes/origin/$branch" "$new"
  echo "code received as a bundle: $branch at $($git log --oneline -1 "$new")"
}

# Builds and starts one commit. Returns non-zero when anything fails.
deploy() {
  local commit=$1
  # The services run from this checkout itself (an installation without APP_DIR): it is on the commit that runs,
  # its local branch with it, so `git log` on the server shows what runs and a later git pull goes forward from
  # there. Without a commit given that is HEAD, and nothing moves (deploy_target).
  $git checkout --quiet -B "$branch" "$commit" || return 1
  # Nothing started from here keeps the deploy lock (fd 9).
  log "Installing dependencies"
  $pnpm install --frozen-lockfile 9>&- || return 1
  log "Building (the running version keeps serving meanwhile)"
  # The docs site's own address (docs_site writes it once the site answers), for its sitemap and links;
  # and the running API, where its build reads the product's name and logo (apps/docs/scripts/brand.mjs).
  local docs_url=""
  [ -z "$env_file" ] || docs_url=$(setting DOCS_SITE_URL)
  DOCS_SITE_URL=$docs_url DOCS_API_URL=${api_url:-} $pnpm build 9>&- || return 1
  web_owner
  log "Migrating the database"
  if [ -n "$env_file" ]; then
    backup_before_migrate || return 1
    vector_store
    operator_settings_left
    (cd apps/api && api_node dist/db/migrate-cli.js) || return 1
    # The lab images' templates from this checkout into the console's tables (ADR 0493); the only time the
    # system reads them from here. Without them nothing breaks: the images there stay as they are.
    (cd apps/api && api_node dist/labs/lab-templates-cli.js) || warn "lab templates or catalogue: not written (above); the console shows no lab images until this update runs again after the console's" 2>&1
    platform_waiting
    erasure_log_dir
  elif [ -n "$web_only" ]; then
    echo "web app only: no database here"
  else
    echo "no settings file: migrations run when the API starts"
  fi
  log "Restarting $services"
  # shellcheck disable=SC2086
  systemctl restart $services 9>&- || return 1
  healthy "$api_url" "$web_url"
}

# Which commit this update deploys, in $target (ADR 0481; the same in the console's, the
# portal's and the website's update.sh): the administrator pulls by hand, this never pulls and never moves the
# branch, and never fetches (the owner, 28.11.2026): it doesn't reach the Git server, so it never asks for Git
# credentials. It compares with origin/<branch> as the administrator's git pull left it in the checkout (a bundle
# on stdin counts as what origin has, receive_bundle). Without a commit: HEAD, which must be that origin/<branch>
# itself; a commit given must be on it. A checkout without origin/<branch> is deployed as it is.
deploy_target() {
  local wanted=$1 bundle=${2:-} behind
  [ -z "$bundle" ] || receive_bundle "$branch"
  if ! $git rev-parse -q --verify "refs/remotes/origin/$branch" > /dev/null; then
    [ -z "$wanted" ] || fail "no origin/$branch in $dir: a commit is deployed only from origin/$branch (git pull first)"
    warn "no origin/$branch in this checkout to compare with: deploying the checkout as it is" 2>&1
    target=$($git rev-parse HEAD)
  elif [ -n "$wanted" ]; then
    target=$($git rev-parse -q --verify "$wanted^{commit}") || fail "unknown commit: $wanted (git pull first)"
    # Only commits that are on the deployed branch (what CI checked and people merged).
    $git merge-base --is-ancestor "$target" "origin/$branch" || fail "$wanted isn't on origin/$branch"
  else
    target=$($git rev-parse HEAD)
    $git merge-base --is-ancestor "$target" "origin/$branch" || fail "HEAD isn't on origin/$branch"
    behind=$($git rev-list --count "HEAD..origin/$branch")
    [ "$behind" = 0 ] || fail "this checkout is $behind commits behind origin/$branch: git pull first"
  fi
  echo "Deploying $($git log -1 --format='%h %s' "$target")"
}

# The keys the applications on this machine share (deploy/keys.sh, ADR 0481): one root-only file each under
# $KEYS_DIR, which the admin console makes. The portal never makes one (a CONSOLE_KMS_KEY of its own would leave
# everything the console sealed unreadable) and keeps no copy in its settings (a lost copy of MAIL_SETTINGS_KEY
# there once stopped every mail). An installation from before keeps its keys: the copies in the API's
# settings and in an older console's admin.env are taken over once into the files. A copy that differs from its
# file stops the update: one of them opens what is sealed, the other doesn't, and this never guesses which. Then
# the API's unit reads the files after its settings (EnvironmentFile=), and the copies go.
ADMIN_ENV_FILE=${ACADEMY_ADMIN_ENV:-/etc/academy/admin/admin.env}
shared_keys() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  local differ=""
  log "The shared keys ($KEYS_DIR)"
  # The console's copies first (an older console kept its keys in its settings): it is the keys' source, so
  # a different copy in the API's settings is named below, never taken in its place.
  # shellcheck disable=SC2086
  [ ! -r "$ADMIN_ENV_FILE" ] || keys_take_over "$ADMIN_ENV_FILE" $KEYS_SHARED || differ=1
  # shellcheck disable=SC2086
  keys_take_over "$env_file" $KEYS_SHARED || differ=1
  [ -z "$differ" ] ||
    fail "a copy of a shared key differs from its file in $KEYS_DIR (above): find out which one opens what is sealed (the admin console's key tool), keep that one in its file and remove the other line, then run this again"
  # shellcheck disable=SC2086
  keys_ready $KEYS_SHARED ||
    fail "no CONSOLE_KMS_KEY and MAIL_SETTINGS_KEY in $KEYS_DIR: update the admin console first (it makes them); on a server without it, copy $KEYS_DIR from the console's server, root only"
  api_unit_keys
  keys_drop_copies "$env_file"
  identity_pepper_once
  # SMTP_URL and M365_* in the API's settings are no longer read (the console's Mail sends, ADR 0455).
  if grep -qE '^(SMTP_URL|M365_[A-Z_]+)=.' "$env_file"; then
    echo "note: SMTP_URL and M365_* in $env_file are no longer read (the console's Mail sends, ADR 0455): remove those lines"
  fi
}

# IDENTITY_PEPPER is a key of its own and required in production (ADR 0619). An API from before without one derived
# it from JWT_SECRET (sha256 of "identity:" and the secret, as hex): that value is written into its settings once, so
# the email hashes of the sign-in directory still match. Never a new value: every stored hash would stop matching.
identity_pepper_once() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -qE '^IDENTITY_PEPPER=.' "$env_file" && return 0
  local root
  # As systemd reads it: the last line, without the line end and one pair of quotes around the value.
  root=$(sed -n 's/^JWT_SECRET=//p' "$env_file" | tail -1 | tr -d '\r' | sed -E 's/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/')
  if [ -z "$root" ]; then
    warn "$env_file has neither IDENTITY_PEPPER nor JWT_SECRET: the API won't start in production without IDENTITY_PEPPER (ADR 0619)" 2>&1
    return 0
  fi
  [ -z "$(tail -c1 "$env_file")" ] || echo >> "$env_file"
  printf 'IDENTITY_PEPPER=%s\n' "$(printf 'identity:%s' "$root" | sha256sum | cut -d' ' -f1)" >> "$env_file"
  echo "IDENTITY_PEPPER written into $env_file once: the value the API derived from JWT_SECRET so far (ADR 0619)"
}

# The API's unit reads the key files after its settings: one EnvironmentFile= line each, added to a unit from
# before (then systemd is reloaded; the API reads them at its next start).
api_unit_keys() {
  [ -n "${api_service:-}" ] || return 0
  local unit name line at changed=""
  unit=$(systemctl show -p FragmentPath --value "$api_service" 2> /dev/null || true)
  if [ -z "$unit" ] || [ ! -f "$unit" ]; then
    warn "$api_service: no unit file found: give it EnvironmentFile=$(key_file CONSOLE_KMS_KEY) and EnvironmentFile=$(key_file MAIL_SETTINGS_KEY) by hand" 2>&1
    return 0
  fi
  for name in $KEYS_SHARED; do
    line="EnvironmentFile=$(key_file "$name")"
    grep -qxF "$line" "$unit" && continue
    at=$(grep -n '^EnvironmentFile=' "$unit" | tail -1 | cut -d: -f1 || true)
    [ -n "$at" ] || at=$(grep -n '^\[Service\]' "$unit" | head -1 | cut -d: -f1 || true)
    [ -n "$at" ] || fail "$unit has no [Service] section: give it $line by hand"
    awk -v n="$at" -v l="$line" '{ print } NR == n { print l }' "$unit" > "$unit.new" && mv -f "$unit.new" "$unit"
    changed=1
  done
  [ -n "$changed" ] || return 0
  systemctl daemon-reload
  echo "$api_service: reads the shared keys from $KEYS_DIR (EnvironmentFile=)"
}

# node with the API's settings and the shared keys' files, as the API's unit has them: every node run of an update
# (the migrations with the console's rekey, the dumps' seal, the lab's registration …).
api_node() {
  local args=(--env-file="$env_file") name file
  for name in $KEYS_SHARED; do
    file=$(key_file "$name")
    [ ! -r "$file" ] || args+=(--env-file="$file")
  done
  node "${args[@]}" "$@"
}

# The operator's settings that were this file's are the admin console's: this
# version no longer reads them. The console takes them over once with its `install.sh --portal-settings`
# (into empty places only): named here, so nothing is lost by an update that came first. CONTACT_EMAIL
# is not named: the website's deploy still reads it from this file.
operator_settings_left() {
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  local left
  left=$(grep -oE '^(SECURITY_CONTACT|SOURCE_CODE_URL|PUBLIC_CATALOG_ORG|KIT_VERIFY_MONTHLY_EUR|KIT_SCOUT_MONTHLY_EUR|AI_DAILY_TOKEN_BUDGET|AI_USER_RPM|KNOWLEDGE_DEFAULT_MAX_[A-Z_]+|LAB_EXTERNAL_LEARNERS|LAB_DAILY_RUNS_PER_USER|LAB_MAX_ACTIVE_PER_USER|ASR_[A-Z_]+|OAUTH_(GOOGLE|MICROSOFT|GITHUB)_[A-Z_]+|STRIPE_(SECRET_KEY|WEBHOOK_SECRET|AUTOMATIC_TAX|INVOICES))=.' "$env_file" | cut -d= -f1 | sort -u | tr '
' ' ')
  [ -n "$left" ] || return 0
  warn "$env_file still sets ${left% }: this version no longer reads them. On the admin console's server run" 2>&1
  echo "   sudo ./install.sh --portal-settings (it takes them over once and says what), check them in the console, then remove those lines here"
}

# The operator's tables are the admin console's (ADR 0449). On an installation made before that they are
# still in the portal's schema after this version's migration (0491): the console's database setup
# moves them, which this says. Read from the catalog as the portal's role.
platform_waiting() {
  local url db port left
  url=$(sed -n 's/^DATABASE_URL=//p' "$env_file" | head -1)
  [ -n "$url" ] || return 0
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  left=$(db_query "$(postgres_container "${port:-5432}")" "$db" "$url" "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('platform_settings', 'platform_jobs', 'lab_nodes', 'beta_codes', 'maintenance_windows')" 2>/dev/null) || return 0
  [ "${left:-0}" = 0 ] || warn "the operator's tables are still in the portal's schema: run sudo ./install.sh --db-setup in the admin console's checkout now (it moves them into its schema platform, ADR 0449)" 2>&1
}

# Before migrating: a pending migration whose header says "-- backup before: <table> …" deletes data for
# good (ADR 0233). Those of its tables that exist are dumped first (pg_dump, custom format) into
# /var/backups/academy (ACADEMY_BACKUP_DIR), readable by root only, sealed on the way (sealed_dump); without
# the dump the deploy stops before the migration.
backup_before_migrate() {
  local url db port container file name tables state out backups=${ACADEMY_BACKUP_DIR:-/var/backups/academy}
  url=$(sed -n 's/^DATABASE_URL=//p' "$env_file" | head -1)
  [ -n "$url" ] || return 0
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  container=$(postgres_container "${port:-5432}")
  for file in apps/api/migrations/*.sql; do
    tables=$(sed -n '1,40s/^-- backup before: *//p' "$file" | head -1 | tr -d '\r')
    [ -n "$tables" ] || continue
    name=$(basename "$file")
    # Already applied (or a new database without any migration): nothing to keep. Two questions:
    # PostgreSQL resolves every table of a query before it runs, so one query naming
    # schema_migrations fails on a new database even where its case would never reach it.
    state=$(db_query "$container" "$db" "$url" "select case when to_regclass('public.schema_migrations') is null then 'new' else 'known' end") ||
      { err "backup before $name: the database can't be asked whether it is applied" 2>&1; return 1; }
    if [ "$state" = known ]; then
      state=$(db_query "$container" "$db" "$url" "select case when exists (select 1 from schema_migrations where name = '$name') then 'applied' else 'pending' end") ||
        { err "backup before $name: the database can't be asked whether it is applied" 2>&1; return 1; }
    fi
    [ "$state" = "pending" ] || continue
    tables=$(db_query "$container" "$db" "$url" "select coalesce(string_agg(t, ' '), '') from unnest(string_to_array('$tables', ' ')) t where to_regclass('public.' || t) is not null") ||
      { err "backup before $name: the database can't be asked for its tables" 2>&1; return 1; }
    [ -n "$tables" ] || { echo "backup before $name: none of its tables exist, nothing to keep"; continue; }
    install -d -m 700 "$backups" || { err "backup before $name: $backups can't be made: not migrating" 2>&1; return 1; }
    out=$backups/${name%.sql}-$(date -u +%Y%m%dT%H%M%SZ).dump
    log "Backing up $tables before $name"
    # shellcheck disable=SC2086
    if ! sealed_dump "$container" "$db" "$url" "$out" $tables; then
      rm -f "$out"
      warn "backup before $name failed: not migrating" 2>&1
      return 1
    fi
    echo "backup: $out ($(du -h "$out" | cut -f1))"
  done
  # Backups are kept 12 months at most (ADR 0316, the privacy policy): older dumps go.
  [ ! -d "$backups" ] || find "$backups" -maxdepth 1 -type f -name '*.dump' -mtime +365 -print -delete | sed 's/^/removed the dump older than 12 months: /'
}

# The erasure log's copy outside the database (ADR 0316): the API keeps it in ERASURE_LOG_FILE, by
# default erasure-log/erasures.jsonl beside STORAGE_DIR. Its folder belongs to the API's user, who
# alone reads it; /var/lib/academy itself is root's, so the deploy makes the folder.
erasure_log_path() {
  local file storage
  file=$(setting ERASURE_LOG_FILE)
  if [ -z "$file" ]; then
    storage=$(setting STORAGE_DIR)
    [ -n "$storage" ] || return 1
    file=$(dirname "$storage")/erasure-log/erasures.jsonl
  fi
  printf '%s' "$file"
}
erasure_log_dir() {
  local file user group
  [ -n "$api_service" ] && file=$(erasure_log_path) || return 0
  user=$(systemctl show -p User --value "$api_service" 2>/dev/null)
  group=$(systemctl show -p Group --value "$api_service" 2>/dev/null)
  install -d -m 700 ${user:+-o "$user"} ${group:+-g "$group"} "$(dirname "$file")" || warn "the erasure log's folder $(dirname "$file") could not be made" 2>&1
  api_work_dir "$user" "$group"
}

# The API's work folder beside STORAGE_DIR (ADR 0448): videos it cuts and converts, files it signs, and
# a stored file opened for ffmpeg go there, onto the data folder with the rest (ADR 0447), not into the
# system disk's /tmp. Only the API's user reads it. TMPDIR in its settings names it, unless set there.
api_work_dir() {
  local user=$1 group=$2 storage work
  storage=$(setting STORAGE_DIR)
  [ -n "$storage" ] || return 0
  work=$(dirname "$storage")/tmp
  install -d -m 700 ${user:+-o "$user"} ${group:+-g "$group"} "$work" || { warn "the API's work folder $work could not be made" 2>&1; return 0; }
  [ -n "$(setting TMPDIR)" ] || set_setting TMPDIR "$work"
}

# The role in a database address (postgres://<role>:…@…).
url_role() { printf '%s' "$1" | sed -n 's|^postgres[a-z]*://\([^:@/]*\).*|\1|p'; }

# One query's answer (unaligned, no headers), always as the API's own role, never as the superuser: a
# query on the portal's tables runs the portal's triggers, defaults and policies with the rights of
# whoever asks. In the PostgreSQL container over its local socket, else with
# psql and the API's address.
db_query() {
  local container=$1 db=$2 url=$3 query=$4
  if [ -n "$container" ]; then
    docker exec -i "$container" sh -c 'psql -v ON_ERROR_STOP=1 -qtA -U "$1" -d "$2" -c "$3"' sh "$(url_role "$url")" "$db" "$query" 9>&-
  elif command -v psql >/dev/null; then
    psql "$url" -v ON_ERROR_STOP=1 -qtA -c "$query" 9>&-
  else
    return 1
  fi
}

# The tables' dump sealed on its way to the disk (ADR 0448): pg_dump's output goes through a pipe into the
# built checkout's dump-seal-cli.js, which seals it under the platform's file key into $4, so nothing unsealed
# is written. Exit 3 of the CLI (nothing is sealed here: files not encrypted, which production refuses, or the
# one update that brings the file keys) is the only case that writes the dump as it is, root only, and says so
# loudly with what to do (unsealed_dump_notice in deploy/dump-notice.sh, ADR 0623).
# A failed pg_dump or seal leaves no file and returns 1: the deploy stops before the migration.
sealed_dump() {
  local container=$1 db=$2 url=$3 out=$4 rc=0
  shift 4
  (
    set +e
    umask 077
    db_dump "$container" "$db" "$url" "$@" | (cd apps/api && api_node dist/storage/dump-seal-cli.js seal "$(dirname "$out")" "$(basename "$out")" - >/dev/null)
    s=("${PIPESTATUS[@]}")
    [ "${s[1]}" != 3 ] || exit 3
    [ "${s[0]}" = 0 ] && [ "${s[1]}" = 0 ]
  ) 9>&- || rc=$?
  if [ "$rc" = 3 ]; then
    rc=0
    (umask 077; db_dump "$container" "$db" "$url" "$@" > "$out") 9>&- || rc=1
    [ "$rc" != 0 ] || unsealed_dump_notice "$out"
  fi
  [ "$rc" = 0 ] && [ -s "$out" ] || { rm -f "$out"; return 1; }
  [ "$(head -c 4 "$out")" != AEF1 ] || echo "sealed (ADR 0448)"
}

# Tables (schema and rows) to stdout, by pg_dump as the API's own role (it owns them and bypasses
# row-level security), in the PostgreSQL container or here with the API's address. Only sealed_dump calls it.
db_dump() {
  local container=$1 db=$2 url=$3 table
  shift 3
  local args=()
  for table in "$@"; do args+=(-t "public.$table"); done
  if [ -n "$container" ]; then
    docker exec -i "$container" sh -c 'r=$1; d=$2; shift 2; pg_dump -Fc --strict-names -U "$r" -d "$d" "$@"' sh "$(url_role "$url")" "$db" "${args[@]}" 9>&-
  elif command -v pg_dump >/dev/null; then
    pg_dump -Fc --strict-names "${args[@]}" "$url" 9>&-
  else
    warn "pg_dump not found and the database isn't in a container here"
    return 1
  fi
}

# pgvector for knowledge search (ADR 0017), when the database runs on this server: the package from
# apt, the extension created as the database superuser (the API's role may not). Before migrating, so
# the vector tables are made with it. Its failure leaves knowledge search on full text.
vector_store() {
  local url db port container major version
  url=$(sed -n 's/^DATABASE_URL=//p' "$env_file" | head -1)
  # Every outcome is logged, so the deploy log shows whether search by meaning is possible.
  case "$url" in
    *@localhost[:/]* | *@127.0.0.1[:/]* | *@\[::1\][:/]*) ;;
    *) echo "pgvector: the database isn't on this server; whoever runs it installs pgvector (else search is full text)"; return 0 ;;
  esac
  db=${url##*/}
  db=${db%%\?*}
  port=$(printf '%s' "$url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  # PostgreSQL in a Docker container: pgvector comes with the image (e.g. pgvector/pgvector:pg18).
  container=$(postgres_container "${port:-5432}")
  if [ -n "$container" ]; then
    vector_in_container "$container" "$db"
    return 0
  fi
  if ! command -v pg_lsclusters >/dev/null; then
    # PostgreSQL from RHEL's or the PostgreSQL project's packages: the installer brings pgvector
    # (pgvector, pgvector_16); the extension is made as the system user postgres.
    if id postgres >/dev/null 2>&1 && command -v psql >/dev/null; then
      PGOPTIONS="-c search_path=pg_catalog" runuser -u postgres -- psql -q -d "$db" -c 'create extension if not exists vector schema public' >/dev/null 9>&- ||
        { warn "the vector extension could not be created (is pgvector installed?): knowledge search stays full text" 2>&1; return 0; }
      version=$(runuser -u postgres -- psql -tA -d "$db" -c "select extversion from pg_extension where extname = 'vector'" 9>&-)
      ok "pgvector $version ready in $db"
      return 0
    fi
    echo "pgvector: PostgreSQL is neither a package on this server nor a Docker container; search stays full text"
    return 0
  fi
  major=$(pg_lsclusters -h | awk 'NR == 1 {print $1}')
  [ -n "$major" ] && [ -n "$db" ] || { echo "pgvector: PostgreSQL version or database name unknown; search stays full text"; return 0; }
  if ! dpkg -s "postgresql-$major-pgvector" >/dev/null 2>&1; then
    log "Installing pgvector"
    { DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "postgresql-$major-pgvector" ||
      { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "postgresql-$major-pgvector"; }; } >/dev/null 9>&- ||
      { warn "pgvector could not be installed: knowledge search stays full text" 2>&1; return 0; }
  fi
  PGOPTIONS="-c search_path=pg_catalog" runuser -u postgres -- psql -q -d "$db" -c 'create extension if not exists vector schema public' >/dev/null 9>&- ||
    { warn "the vector extension could not be created: knowledge search stays full text" 2>&1; return 0; }
  version=$(runuser -u postgres -- psql -tA -d "$db" -c "select extversion from pg_extension where extname = 'vector'" 9>&-)
  ok "pgvector $version ready in $db (PostgreSQL $major)"
}

# The running container that serves PostgreSQL on this port (or, when none publishes it, the only
# container with a PostgreSQL image, e.g. one on the host's network); nothing without Docker.
postgres_container() {
  local port=$1
  command -v docker >/dev/null || return 0
  docker ps --format '{{.Names}}|{{.Image}}|{{.Ports}}' 9>&- 2>/dev/null | awk -F'|' -v p=":$port->" '
    $2 ~ /postgres|pgvector/ { n++; only = $1; if (index($3, p)) { print $1; found = 1; exit } }
    END { if (!found && n == 1) print only }'
}

# Creates the extension as the container's superuser (POSTGRES_USER), over its local socket.
vector_in_container() {
  local container=$1 db=$2 image version
  image=$(docker inspect -f '{{.Config.Image}}' "$container" 9>&- 2>/dev/null)
  version=$(printf '%s\n' "create extension if not exists vector schema public;" "select extversion from pg_extension where extname = 'vector';" |
    docker exec -i -e PGOPTIONS="-c search_path=pg_catalog" "$container" sh -c 'psql -v ON_ERROR_STOP=1 -qtA -U "${POSTGRES_USER:-postgres}" -d "$1"' sh "$db" 9>&- 2>/dev/null | tail -1)
  if [ -n "$version" ]; then
    ok "pgvector $version ready in $db (container $container, $image)"
  else
    warn "the vector extension could not be created in container $container ($image): use an image with pgvector of the volume's major version, e.g. pgvector/pgvector:pg18; search stays full text" 2>&1
  fi
}
