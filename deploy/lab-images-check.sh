#!/usr/bin/env bash
# lab-images-check.sh: why the console's Lab → Images is empty, or why a node builds nothing (ADR 0493).
# Run as root on the portal's server. Changes nothing, unless --import is given: then it runs the
# update's import of the templates (dist/labs/lab-templates-cli.js) from the running release once,
# as deploy/update.sh does after the migrations, and shows its output.
#
#   sudo deploy/lab-images-check.sh [--import]
#
# It reads the API's settings from its systemd unit (as update.sh does) and asks the database with
# the portal's own role: which commit runs, whether its release has the import and the templates,
# whether the console's tables are there and the portal's role may write them, the templates, the
# images with their versions, the lab nodes, and per node and image what it is to build and how its
# last build ended.
set -uo pipefail

import=""
[ "${1:-}" != --import ] || import=1
# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"
head_() { printf '\n== %s\n' "$*"; }
[ "$(id -u)" -eq 0 ] || { say "run as root (sudo $0)"; exit 1; }

unit=${API_UNIT:-Academy-api}
app=${APP_DIR:-/opt/academy/portal}
checkout=$(cd "$(dirname "$0")/.." && pwd)

head_ "Code"
say "checkout:  $checkout at $(git -c safe.directory="$checkout" -C "$checkout" log --oneline -1 2>/dev/null || echo '?')"
for c in bcbf02ef4 8ec1840b3; do
  if git -c safe.directory="$checkout" -C "$checkout" merge-base --is-ancestor "$c" HEAD 2>/dev/null; then
    say "  has $c"
  else
    say "  !! lacks $c (portal #572 bcbf02ef4: import in app-update.sh; #573 8ec1840b3: the import is built): git pull, then deploy/update.sh"
  fi
done
rel=$(readlink -f "$app/current" 2>/dev/null || true)
if [ -z "$rel" ] || [ ! -d "$rel" ]; then
  warn "no release at $app/current: is APP_DIR something else? (APP_DIR=… $0)" 2>&1
  exit 1
fi
say "release:   $rel"
[ -f "$rel/apps/api/dist/labs/lab-templates-cli.js" ] && say "  has dist/labs/lab-templates-cli.js" ||
  say "  !! no dist/labs/lab-templates-cli.js: built before #573, so the update could never import: update the portal"
if [ -d "$rel/infra/lab-images" ]; then
  say "  templates in the release: $(find "$rel/infra/lab-images" -mindepth 2 -maxdepth 2 -name Dockerfile -printf '%h\n' | xargs -rn1 basename | sort | tr '\n' ' ')"
else
  say "  !! no infra/lab-images in the release"
fi

head_ "Settings"
mapfile -t envs < <(systemctl show -p EnvironmentFiles --value "$unit" 2>/dev/null | tr ' ' '\n' | grep -E '^-?/' | sed 's/^-//')
[ "${#envs[@]}" -gt 0 ] || fail "$unit names no EnvironmentFile (API_UNIT=… $0)" 2>&1
args=()
for f in "${envs[@]}"; do
  if [ -r "$f" ]; then args+=(--env-file="$f"); say "reads $f"; else say "(missing: $f)"; fi
done

if [ -n "$import" ]; then
  head_ "Import (as the update runs it)"
  (cd "$rel/apps/api" && node "${args[@]}" dist/labs/lab-templates-cli.js) 2>&1
  say "exit $?"
fi

head_ "Database"
(cd "$rel/apps/api" && RELEASE=$rel node "${args[@]}" "$checkout/deploy/lab-images-check.mjs") 2>&1
