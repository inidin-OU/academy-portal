# The portal's side of maintenance windows (ADR 0284), sourced by deploy/update.sh and
# deploy/app-update.sh: the deploy gate. The backup and the restore of a locked window are the console's
# (ADR 0458; the console's deploy/maintenance.sh, installed as
# /usr/local/sbin/academy-maintenance): update.sh's "maintenance-backup|maintenance-restore <id>" only
# hands the request on to it. What stays with the portal: the lock and its guard in the API, the mails
# to everyone with an account, and this gate.

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

# The database as the API's own role: globals m_url, m_db, m_container.
maintenance_db() {
  m_url=$(sed -n 's/^DATABASE_URL=//p' "$env_file" | head -1)
  [ -n "$m_url" ] || fail "no DATABASE_URL in $env_file"
  m_db=${m_url##*/}
  m_db=${m_db%%\?*}
  local port
  port=$(printf '%s' "$m_url" | sed -n 's|.*@[^/]*:\([0-9][0-9]*\)/.*|\1|p')
  m_container=$(postgres_container "${port:-5432}")
}
m_sql() { db_query "$m_container" "$m_db" "$m_url" "$1"; }

# The deploy gate (ADR 0284): with it on (the console, Operations → Maintenance) a portal deploy runs
# only while a maintenance window is locked, or when a commit since the running one says "Hotfix:"
# (the merged pull request's title). Otherwise the commit is noted as waiting and nothing changes.
# Off, or before the portal has the setting, every deploy runs as before. Returns 1 when it waits.
deploy_allowed() {
  local previous=$1 target=$2 gate locked subject
  [ -n "$env_file" ] && grep -q '^DATABASE_URL=' "$env_file" || return 0
  maintenance_db
  gate=$(m_sql "select case when coalesce((select deploy_gate from platform_operator limit 1), false) then 'on' else 'off' end" 2>/dev/null) || gate=off
  [ "$gate" = on ] || return 0
  locked=$(m_sql "select case when exists (select 1 from maintenance_windows where ended_at is null and cancelled_at is null
    and least(locked_at, case when announced_at is not null then starts_at end) <= now()) then 'yes' else 'no' end" 2>/dev/null) || locked=no
  if [ "$locked" = yes ]; then
    echo "deploy gate: a maintenance window is locked, so this deploy runs"
    return 0
  fi
  if $git log --format=%B "$previous..$target" 2>/dev/null | grep -qE "^Hotfix: |'Hotfix: "; then
    echo "deploy gate: a hotfix, so this deploy runs outside a maintenance window"
    return 0
  fi
  subject=$($git log -1 --format=%s "$target" | tr -d "'" | cut -c1-500)
  m_sql "insert into portal_deploys (commit, subject) select '$target', '$subject' where not exists (select 1 from portal_deploys where commit = '$target')" >/dev/null 2>&1 || true
  log "Deploy gate: $($git log --oneline -1 "$target") waits for the next maintenance window"
  echo "The portal goes on with $($git log --oneline -1 "$previous"). During the next lock: run this script again."
  echo "A pull request titled \"Hotfix: …\" deploys at once."
  return 1
}

# After a deploy: what waited went along with it.
deploy_noted() {
  local target=$1
  [ -n "$env_file" ] && grep -q '^DATABASE_URL=' "$env_file" || return 0
  maintenance_db
  m_sql "update portal_deploys set status = 'deployed', deployed_at = now(), deployed_commit = '$target' where status = 'waiting'" >/dev/null 2>&1 || true
}
