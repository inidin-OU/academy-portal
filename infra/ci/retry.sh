#!/usr/bin/env bash
# Runs a command again after a network hiccup (CI only). Behind the runners' proxy address stand
# several proxies in round robin: a failed DNS lookup or connect is usually gone on the next try, so many
# short tries beat a few long pauses. RETRY_TRIES (8) tries, RETRY_PAUSE (3) seconds between them.
# Prints only the command's first word, never its arguments (a header or token could be among them).
set -uo pipefail
tries=${RETRY_TRIES:-8} pause=${RETRY_PAUSE:-3} n=1
[ $# -gt 0 ] || { echo "usage: retry.sh <command> [args]" >&2; exit 2; }
while :; do
  "$@" && exit 0
  code=$?
  [ "$n" -lt "$tries" ] || { echo "retry: $1 failed $n times (exit $code)" >&2; exit "$code"; }
  echo "retry: $1 failed (exit $code), try $((n + 1)) of $tries in ${pause}s" >&2
  sleep "$pause"
  n=$((n + 1))
done
