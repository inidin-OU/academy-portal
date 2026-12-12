# shellcheck shell=bash
# Part of install.sh, sourced by it (never run on its own): the Docker variant's one move from PostgreSQL 17 to 18
# (ADR 0622, after ADR 0615). PostgreSQL 18 images keep their data under /var/lib/postgresql/18/docker, and a
# major version can't open the data of another, so compose.yml mounts a new volume (pgdata18) at /var/lib/postgresql.
# An installation from before has its data in the volume pgdata (PostgreSQL 17). docker_update calls this first:
#
#   - nothing to do on a new installation (no pgdata) or once pgdata18 holds the data;
#   - else every service stops (no writes during the copy), PostgreSQL 17 starts once more on pgdata in a container
#     of its own, PostgreSQL 18 starts on the new volume, and pg_dumpall's output goes straight into psql there:
#     no dump reaches the disk;
#   - the copy is checked (every table's row count in every schema the same on both sides), then the old container
#     goes. pgdata itself is left as it was: the way back, until the owner removes it (the message says how);
#   - a failure removes the new volume again, so the next --update starts over, and stops the update: pgdata is
#     unchanged, and the previous commit (git checkout <commit>; install.sh --update --older) runs on it as before.

# The images by digest (versions.json): the one that wrote pgdata, and the one compose.yml runs now.
PG17_IMAGE=pgvector/pgvector:0.8.7-pg17-trixie@sha256:89947206f52eac3a9df9b663df7e76987cbdc623be6576b3a524953d568700d7
PG18_DATA_VOLUME=pgdata18

# Every table's row count in every schema of the database academy, one "schema.table count" per line, sorted:
# the same on both sides once the copy is whole. $@ the command that reaches psql (docker exec -i <container>).
pg_table_counts() {
  "$@" psql -X -qtA -v ON_ERROR_STOP=1 -U postgres -d academy -c "
    select string_agg(format('select %L || '' '' || count(*) from %I.%I', n.nspname || '.' || c.relname, n.nspname, c.relname), ' union all ')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%'" |
    { read -r q; [ -z "$q" ] || "$@" psql -X -qtA -v ON_ERROR_STOP=1 -U postgres -d academy -c "$q"; } | sort
}

# Waits until PostgreSQL answers in a container (at most two minutes).
pg_wait() {
  local container=$1 i
  for i in $(seq 1 60); do
    docker exec "$container" pg_isready -q -U postgres -d academy 2> /dev/null && return 0
    sleep 2
  done
  return 1
}

# The move, when it is due; returns 1 (the update stops) when it fails. $@ the compose command of docker_update.
docker_pg18_move() {
  # The project's name is compose.yml's own (name: academy-portal): its volumes are academy-portal_<name>.
  local old=academy-portal_pgdata new=academy-portal_$PG18_DATA_VOLUME tmp=academy-portal-pg17-move before after
  docker volume inspect "$old" > /dev/null 2>&1 || return 0
  docker volume inspect "$new" > /dev/null 2>&1 && return 0
  log "PostgreSQL 17 → 18 (ADR 0622): copying the database into the new volume $new; $old stays as it is"
  "$@" stop || { warn "the services didn't stop: the database isn't moved"; return 1; }
  docker rm -f "$tmp" > /dev/null 2>&1 || true
  docker run -d --name "$tmp" --network none -v "$old:/var/lib/postgresql/data" -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
    "$PG17_IMAGE" > /dev/null && pg_wait "$tmp" ||
    { docker rm -f "$tmp" > /dev/null 2>&1; warn "PostgreSQL 17 didn't start on $old: nothing was changed"; return 1; }
  if "$@" up -d --wait postgres &&
    docker exec "$tmp" pg_dumpall -U postgres --clean --if-exists |
    "$@" exec -T postgres psql -X -q -U postgres -d postgres > /dev/null 2> "$here/deploy/docker/pg18-move.log" &&
    before=$(pg_table_counts docker exec -i "$tmp") && after=$(pg_table_counts "$@" exec -T postgres) &&
    [ -n "$before" ] && [ "$before" = "$after" ]; then
    docker rm -f "$tmp" > /dev/null
    log "PostgreSQL 18 holds the database ($(printf '%s\n' "$after" | wc -l) tables, every row count as before)"
    echo "The old volume $old is no longer used. Once the portal runs as before, remove it: docker volume rm $old"
    return 0
  fi
  docker rm -f "$tmp" > /dev/null 2>&1 || true
  "$@" stop postgres > /dev/null 2>&1 || true
  "$@" rm -f postgres > /dev/null 2>&1 || true
  docker volume rm "$new" > /dev/null 2>&1 || true
  warn "the copy into PostgreSQL 18 failed or differs (psql's messages: deploy/docker/pg18-move.log); the new volume is removed, $old is unchanged."
  warn "To run on as before: git checkout <the previous commit>, then install.sh --update --older."
  return 1
}
