#!/usr/bin/env bash
# The zone shaker (ADR 0535): the platform sets its clock itself (Europe/Paris unless the installation chose
# another), but the code must never rely on it: every calendar boundary names its zone. So the tests on
# scripts/zone-shaker-tests.txt run again with the database sessions in another zone (TEST_DB_TIME_ZONE,
# db/client.ts) and Node in a third (TEST_TZ, test/zone-setup.ts); their results must not change.
#
#   bash scripts/zone-shaker.sh                          every listed test (the nightly run, zone-shaker.yml)
#   bash scripts/zone-shaker.sh --chosen "<API test files>"   only when a pull request's choice holds a listed one
#
# It needs the test database and Redis of the API tests (TEST_DATABASE_URL, TEST_REDIS_URL), as `pnpm test`.
# Locally: TEST_TZ=America/Los_Angeles TEST_DB_TIME_ZONE=Pacific/Auckland with the local test script.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
list=()
while IFS= read -r line; do
  line=${line%%#*}
  line=${line//[[:space:]]/}
  [ -n "$line" ] && list+=("$line")
done < scripts/zone-shaker-tests.txt
[ ${#list[@]} -gt 0 ] || { echo "scripts/zone-shaker-tests.txt lists no test" >&2; exit 1; }

if [ "${1:-}" = --chosen ]; then
  hit=""
  for f in "${list[@]}"; do
    case " ${2:-} " in *" $f "*) hit=1 ;; esac
  done
  if [ -z "$hit" ]; then
    echo "the choice holds none of the zone shaker's tests: they are shaken in the nightly run"
    exit 0
  fi
fi

node_zone=${SHAKE_NODE_ZONE:-America/Los_Angeles}
db_zone=${SHAKE_DB_ZONE:-Pacific/Auckland}
echo "zone shaker: Node in $node_zone, the database sessions in $db_zone; ${#list[@]} test files"
cd apps/api
TEST_TZ=$node_zone TEST_DB_TIME_ZONE=$db_zone pnpm exec vitest run "${list[@]}"
