#!/usr/bin/env bash
# This file exists in both repositories, byte for byte (the console's deploy/ and the portal's deploy/): the console's copy is the
# source for the console's hosts, the portal's for lab nodes, which have no console. installer-e2e.sh of the portal fails when they differ.
# The limits of every service on this machine, worked out from what it has and the roles it carries
# (ADR 0428). No fixed sizes: the same rules for a 4 GB all-in-one server and a 64 GB database.
#
#   deploy/sizing.sh --roles portal,admin,db,lab [--modules "live docling …"] [--out /etc/academy/sizing.env]
#   deploy/sizing.sh --roles all …          all-in-one: portal, admin, db and lab share this machine
#   deploy/sizing.sh --roles rtc            a LiveKit media server of its own (ADR 0480): most of it for LiveKit
#   deploy/sizing.sh --roles turn           a TURN server of its own (coturn, ADR 0484)
# The role web is the marketing site (Academy.service, SITE_*); for now on the portal's machine.
#
# Without --out it prints the file. install.sh writes /etc/academy/sizing.env on every run; what reads
# it: the slices and unit drop-ins of `deploy/provision.sh` (MemoryHigh/MemoryMax/NODE_OPTIONS per unit).
# The db role's PostgreSQL and Redis values are a suggestion for the database server's own set-up: that
# server is a provision (the portal's ADR 0444), and no installer here applies them. The file is KEY=value,
# for bash to source; memory in systemd's units (1536M, 2G), PostgreSQL's in its own (MB, GB), heaps
# in MB as plain numbers.
#
# The rules:
# - At most 85 % of the memory goes to services (the sum of every MemoryMax); at least 10 % (and
#   512 MB) stays free for the system and sshd.
# - Every service of the roles on this machine has a floor, a ceiling and a weight. Each gets its
#   floor first; what is left goes by weight, never past a ceiling. The roles weigh portal 50, admin 4, web 4,
#   db 35, lab 15, rtc 40, turn 20, spread over their services. Floors past the budget: the floors are used and TOO_SMALL says so.
# - MemoryHigh is 85 % of MemoryMax; a Node heap 75 % of its MemoryMax.
# - PostgreSQL: shared_buffers 25 % of its memory, effective_cache_size 65 %, connections for the
#   pools of the services that use it (with room for a second portal server), work_mem from what is left.
# - Redis: maxmemory 5 % of the machine (64 MB to 2 GB) with noeviction: it holds sign-in state, and a
#   full Redis refuses writes instead of dropping sessions.
#
# Keys (other readers rely on them: new ones are added, none renamed):
#   ACADEMY_ROLES MEM_TOTAL_MB CPUS BUDGET_MB SWAP_SIZE TOO_SMALL
#   API_MEMORY_HIGH API_MEMORY_MAX API_NODE_HEAP WEB_MEMORY_HIGH WEB_MEMORY_MAX WEB_NODE_HEAP
#   CONSOLE_MEMORY_HIGH CONSOLE_MEMORY_MAX CONSOLE_NODE_HEAP (the role admin)
#   SITE_MEMORY_HIGH SITE_MEMORY_MAX SITE_NODE_HEAP (the role web)
#   CONNECTORS_MEMORY_HIGH CONNECTORS_MEMORY_MAX CONNECTORS_NODE_HEAP RELAY_MEMORY_HIGH RELAY_MEMORY_MAX RELAY_NODE_HEAP
#   C2PA_MEMORY_MAX GIT_AREA_MEMORY_MAX OPENBAO_MEMORY_MAX DOCLING_MEMORY_MAX CLAMD_MEMORY_MAX
#   LIVEKIT_RTC_MEMORY_HIGH LIVEKIT_RTC_MEMORY_MAX (the role rtc: livekit.service's limits)
#   TURN_MEMORY_HIGH TURN_MEMORY_MAX (the role turn: coturn.service's limits)
#   PG_MEMORY_MAX PG_SHARED_BUFFERS PG_EFFECTIVE_CACHE_SIZE PG_WORK_MEM PG_MAINTENANCE_WORK_MEM PG_MAX_CONNECTIONS
#   PG_MAX_WORKER_PROCESSES PG_MAX_PARALLEL_WORKERS REDIS_MAXMEMORY REDIS_MEMORY_MAX
#   LAB_AGENT_MEMORY_HIGH LAB_AGENT_MEMORY_MAX LAB_AGENT_NODE_HEAP LAB_RUN_MEMORY LAB_PARALLEL_RUNS
set -euo pipefail

# Status lines and the run's verdict: deploy/ui.sh (ADR 0626). Installed elsewhere without it, the plain lines.
# shellcheck source=deploy/ui.sh
if declare -F ui_end >/dev/null; then :; elif [ -r "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh" ]; then . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"; else
  log() { printf '\n== %s\n' "$*"; }; say() { printf '%s\n' "$*"; }; ok() { printf 'OK  %s\n' "$*"; }
  warn() { printf '!! %s\n' "$*" >&2; }; err() { warn "$@"; }; fail() { printf '\n!! %s\n' "$*" >&2; exit 1; }; die() { fail "$@"; }
  ui_on_exit() { trap "$1" EXIT; }; ui_end() { :; }
fi


roles="" modules="" out="" mem_mb="" cpus=""
while [ $# -gt 0 ]; do
  case $1 in
    --roles) roles=${2:?--roles needs portal, admin, web, db, lab, rtc, turn or all}; shift ;;
    --modules) modules=${2-}; shift ;;
    --out) out=${2:?--out needs a file}; shift ;;
    # For tests and for planning a machine that isn't this one.
    --mem-mb) mem_mb=${2:?}; shift ;;
    --cpus) cpus=${2:?}; shift ;;
    -h | --help) sed -n '2,34p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option $1 (--help)" >&2; exit 1 ;;
  esac
  shift
done
[ -n "$roles" ] || { echo "--roles is needed (portal, admin, web, db, lab, rtc, turn, a list of them, or all)" >&2; exit 1; }
[ "$roles" != all ] || roles=portal,admin,db,lab
roles=${roles// /,}
while [[ $roles == *,,* ]]; do roles=${roles//,,/,}; done
roles=${roles#,}
roles=${roles%,}
has_role() { case ",$roles," in *",$1,"*) return 0 ;; esac; return 1; }
has_module() { case " $modules " in *" $1 "*) return 0 ;; esac; return 1; }
for r in ${roles//,/ }; do
  case $r in
    portal | admin | web | db | lab | rtc | turn) ;;
    *) echo "unknown role $r (portal, admin, web, db, lab, rtc, turn)" >&2; exit 1 ;;
  esac
done

mem_mb=${mem_mb:-$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)}
cpus=${cpus:-$(nproc 2>/dev/null || echo 1)}
[ "$cpus" -ge 1 ] || cpus=1
free_mb=$((mem_mb / 10))
[ "$free_mb" -ge 512 ] || free_mb=512
budget=$((mem_mb * 85 / 100))
[ $((mem_mb - budget)) -ge "$free_mb" ] || budget=$((mem_mb - free_mb))
[ "$budget" -gt 0 ] || budget=0

# ── The services of this machine's roles: name, weight within its role, floor, ceiling (MB) ──
names=() declare -A weight floor ceil got
add() { names+=("$1"); weight[$1]=$2; floor[$1]=$3; ceil[$1]=$4; }
# A role's weight spread over its services, so a role with many small services doesn't outweigh one
# with a single large one.
scale() { # $1 role weight, then the role's service names
  local w=$1 n sum=0; shift
  for n in "$@"; do sum=$((sum + weight[$n])); done
  for n in "$@"; do weight[$n]=$((w * 1000 * weight[$n] / sum)); done
}

# Redis: a share of the machine, not of what is left (sessions grow with the users, not the services).
redis=$((mem_mb * 5 / 100))
[ "$redis" -ge 64 ] || redis=64
[ "$redis" -le 2048 ] || redis=2048
# Its process needs more than its data (buffers, the fork for a snapshot).
redis_max=$((redis * 3 / 2 + 64))

if has_role portal; then
  # WEB is the portal's web app (academy-portal.service), not the marketing site.
  portal=(API WEB CONNECTORS RELAY C2PA OPENBAO GIT_AREA)
  add API 20 768 4096; add WEB 8 384 1536
  add CONNECTORS 3 192 768; add RELAY 3 192 768; add C2PA 2 128 512; add OPENBAO 1 128 512; add GIT_AREA 3 256 1024
  # ClamAV holds its signatures in memory (about 1.5 GB); install-clamav.sh skips it below 6 GB.
  if [ "$mem_mb" -ge 5800 ]; then add CLAMD 2 2048 2560; portal+=(CLAMD); fi
  if has_module docling; then add DOCLING 10 2048 6144; portal+=(DOCLING); fi
  # LiveKit beside the portal, unless this machine carries the role rtc (its own share, below).
  if has_module live && ! has_role rtc; then add LIVEKIT 4 256 2048; portal+=(LIVEKIT); fi
  scale 50 "${portal[@]}"
fi
if has_role admin; then
  add CONSOLE 4 256 1024
  scale 4 CONSOLE
fi
if has_role web; then
  add SITE 4 256 1024
  scale 4 SITE
fi
if has_role db; then
  add PG 1 512 1048576
  add REDIS 1 "$redis_max" "$redis_max"
  scale 35 PG REDIS
fi
if has_role rtc; then
  # A LiveKit media server (ADR 0480): its memory grows with the rooms and tracks it forwards; the
  # CPUs and the network are what it runs short of first.
  add LIVEKIT 1 512 1048576
  scale 40 LIVEKIT
fi
if has_role turn; then
  # coturn: a few MB per relayed allocation; the network runs short long before the memory.
  add TURN 1 128 8192
  scale 20 TURN
fi
if has_role lab; then
  # One run: a container with the learner's code (gVisor adds its own memory).
  run=512
  [ "$mem_mb" -lt 16000 ] || run=1024
  add LAB_AGENT 1 256 768
  add LAB_RUNS 9 "$run" $((run * cpus * 2))
  scale 15 LAB_AGENT LAB_RUNS
fi

# ── Floors first, then the rest by weight, never past a ceiling ──
floors=0
for n in "${names[@]}"; do got[$n]=${floor[$n]}; floors=$((floors + floor[$n])); done
too_small=""
if [ "$floors" -gt "$budget" ]; then
  too_small="the services' floors need ${floors} MB, the budget is ${budget} MB"
else
  left=$((budget - floors))
  # A few rounds: what a capped service can't take goes to the others.
  for _ in 1 2 3 4; do
    [ "$left" -gt 0 ] || break
    open_weight=0
    for n in "${names[@]}"; do [ "${got[$n]}" -ge "${ceil[$n]}" ] || open_weight=$((open_weight + weight[$n])); done
    [ "$open_weight" -gt 0 ] || break
    given=0
    for n in "${names[@]}"; do
      [ "${got[$n]}" -lt "${ceil[$n]}" ] || continue
      more=$((left * weight[$n] / open_weight))
      [ $((got[$n] + more)) -le "${ceil[$n]}" ] || more=$((ceil[$n] - got[$n]))
      got[$n]=$((got[$n] + more))
      given=$((given + more))
    done
    left=$((left - given))
    [ "$given" -gt 0 ] || break
  done
fi

unit() { # MB → systemd's unit
  if [ $(($1 % 1024)) -eq 0 ] && [ "$1" -ge 1024 ]; then echo "$(($1 / 1024))G"; else echo "${1}M"; fi
}
pg_unit() { # MB → PostgreSQL's unit
  if [ $(($1 % 1024)) -eq 0 ] && [ "$1" -ge 1024 ]; then echo "$(($1 / 1024))GB"; else echo "${1}MB"; fi
}
high() { echo $(($1 * 85 / 100)); }
heap() { echo $(($1 * 75 / 100)); }

lines=()
emit() { lines+=("$1=$2"); }
emit ACADEMY_ROLES "$roles"
emit MEM_TOTAL_MB "$mem_mb"
emit CPUS "$cpus"
emit BUDGET_MB "$budget"

if has_role portal; then
  for n in API WEB CONNECTORS RELAY; do
    emit "${n}_MEMORY_HIGH" "$(unit "$(high "${got[$n]}")")"
    emit "${n}_MEMORY_MAX" "$(unit "${got[$n]}")"
    emit "${n}_NODE_HEAP" "$(heap "${got[$n]}")"
  done
  for n in C2PA OPENBAO GIT_AREA CLAMD DOCLING LIVEKIT; do
    [ -z "${got[$n]:-}" ] || has_role rtc || emit "${n}_MEMORY_MAX" "$(unit "${got[$n]}")"
  done
fi
# An rtc machine's LiveKit gets its limits on its unit (deploy/provision.sh: livekit.service). Beside the
# portal its share stays a number only: no unit limit that could stop a full room.
if has_role turn; then
  emit TURN_MEMORY_HIGH "$(unit "$(high "${got[TURN]}")")"
  emit TURN_MEMORY_MAX "$(unit "${got[TURN]}")"
fi
if has_role rtc; then
  emit LIVEKIT_RTC_MEMORY_HIGH "$(unit "$(high "${got[LIVEKIT]}")")"
  emit LIVEKIT_RTC_MEMORY_MAX "$(unit "${got[LIVEKIT]}")"
fi
if has_role admin; then
  emit CONSOLE_MEMORY_HIGH "$(unit "$(high "${got[CONSOLE]}")")"
  emit CONSOLE_MEMORY_MAX "$(unit "${got[CONSOLE]}")"
  emit CONSOLE_NODE_HEAP "$(heap "${got[CONSOLE]}")"
fi
if has_role web; then
  emit SITE_MEMORY_HIGH "$(unit "$(high "${got[SITE]}")")"
  emit SITE_MEMORY_MAX "$(unit "${got[SITE]}")"
  emit SITE_NODE_HEAP "$(heap "${got[SITE]}")"
fi

if has_role db; then
  pg=${got[PG]}
  # The connections: per portal server the API's pool (10) and its workers, the console, the site (on
  # its own machine, but on this database) and the relay (4), for two portal servers; then migrations,
  # backups, reports and the superuser.
  conns=$((2 * (10 + 10 + 10 + 4) + 30))
  [ "$conns" -ge 100 ] || conns=100
  shared=$((pg * 25 / 100))
  [ "$shared" -ge 128 ] || shared=128
  [ "$shared" -le 16384 ] || shared=16384
  cache=$((pg * 65 / 100))
  maint=$((pg * 5 / 100))
  [ "$maint" -ge 64 ] || maint=64
  [ "$maint" -le 2048 ] || maint=2048
  # work_mem counts per sort and per connection: what the buffers leave, spread thin.
  work=$(((pg - shared - maint) / 4 / conns))
  [ "$work" -ge 4 ] || work=4
  [ "$work" -le 64 ] || work=64
  workers=$cpus
  [ "$workers" -ge 2 ] || workers=2
  [ "$workers" -le 16 ] || workers=16
  emit PG_MEMORY_MAX "$(unit "$pg")"
  emit PG_SHARED_BUFFERS "$(pg_unit "$shared")"
  emit PG_EFFECTIVE_CACHE_SIZE "$(pg_unit "$cache")"
  emit PG_WORK_MEM "${work}MB"
  emit PG_MAINTENANCE_WORK_MEM "${maint}MB"
  emit PG_MAX_CONNECTIONS "$conns"
  emit PG_MAX_WORKER_PROCESSES "$workers"
  emit PG_MAX_PARALLEL_WORKERS $((workers / 2))
  emit REDIS_MAXMEMORY "${redis}mb"
  emit REDIS_MEMORY_MAX "$(unit "$redis_max")"
fi

if has_role lab; then
  agent=${got[LAB_AGENT]}
  runs=$((got[LAB_RUNS] / run))
  [ "$runs" -ge 1 ] || runs=1
  emit LAB_AGENT_MEMORY_HIGH "$(unit "$(high "$agent")")"
  emit LAB_AGENT_MEMORY_MAX "$(unit "$agent")"
  emit LAB_AGENT_NODE_HEAP "$(heap "$agent")"
  emit LAB_RUN_MEMORY "$(unit "$run")"
  emit LAB_PARALLEL_RUNS "$runs"
fi

# Swap as a cushion against a sudden peak, not as memory: a quarter of the machine, 1 to 4 GB; a
# database alone gets 1 GB, its pages belong in memory.
swap=$((mem_mb / 4 / 1024 * 1024))
[ "$swap" -ge 1024 ] || swap=1024
[ "$swap" -le 4096 ] || swap=4096
[ "$roles" != db ] || swap=1024
emit SWAP_SIZE "$(unit "$swap")"
emit TOO_SMALL "\"$too_small\""

body=$(
  printf '# Limits for this machine (deploy/sizing.sh, %s): %s MB, %s CPUs, roles %s, modules %s.\n' "$(date -u +%F)" "$mem_mb" "$cpus" "$roles" "${modules:-none}"
  printf '# Written anew by install.sh; after changing the machine or its roles, run it again.\n'
  printf '%s\n' "${lines[@]}"
)
if [ -n "$out" ]; then
  install -d -m 755 "$(dirname "$out")"
  (umask 022; printf '%s\n' "$body" > "$out.new") && mv "$out.new" "$out"
else
  printf '%s\n' "$body"
fi
[ -z "$too_small" ] || warn "sizing: this machine is small for its roles: $too_small; the floors are used"
