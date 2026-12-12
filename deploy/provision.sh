#!/usr/bin/env bash
# This file exists in both repositories, byte for byte (the console's deploy/ and the portal's deploy/): the console's copy is the
# source for the console's hosts, the portal's for lab nodes, which have no console. installer-e2e.sh of the portal fails when they differ.
# The portal's units within this machine's memory (deploy/sizing.sh wrote /etc/academy/sizing.env from
# its size): academy.slice with a ceiling for all of them, each unit's own MemoryHigh, MemoryMax and
# Node heap, systemd-oomd stopping a unit of the slice first under pressure, and sshd kept out of its
# way. install.sh runs it; run it again after a change of the sizing. Idempotent.
#
#   sudo deploy/provision.sh
set -euo pipefail
SIZING_FILE=${SIZING_FILE:-/etc/academy/sizing.env}
SYSTEMD_DIR=${SYSTEMD_DIR:-/etc/systemd/system}
# The portal's units and which sizing.env prefix sets each one's limits. A prefix ending in "?" is
# optional: without a value of its own the unit is left as it is (LiveKit beside the portal keeps no
# limit; on an rtc machine of its own it gets one, ADR 0480; coturn on a turn machine, ADR 0484).
UNIT_SIZING=${UNIT_SIZING:-"Academy-api.service=API academy-portal.service=WEB academy-connectors.service=CONNECTORS academy-relay.service=RELAY livekit.service=LIVEKIT_RTC? coturn.service=TURN?"}

# Status lines and the run's verdict: deploy/ui.sh (ADR 0626). Installed elsewhere without it, the plain lines.
# shellcheck source=deploy/ui.sh
if declare -F ui_end >/dev/null; then :; elif [ -r "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh" ]; then . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"; else
  log() { printf '\n== %s\n' "$*"; }; say() { printf '%s\n' "$*"; }; ok() { printf 'OK  %s\n' "$*"; }
  warn() { printf '!! %s\n' "$*" >&2; }; err() { warn "$@"; }; fail() { printf '\n!! %s\n' "$*" >&2; exit 1; }; die() { fail "$@"; }
  ui_on_exit() { trap "$1" EXIT; }; ui_end() { :; }
fi
memory_value() { [ -z "$2" ] || [[ $2 =~ ^([0-9]+[KMGT]?|[0-9]{1,2}%|infinity)$ ]] || die "$SIZING_FILE: $1=$2 isn't a memory size (like 1536M, 2G or 40%)"; }
CHANGED=""
write_if_changed() {
  local f=$1 new
  new=$(cat)
  if [ -f "$f" ] && [ "$(cat "$f")" = "$new" ]; then return 0; fi
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$new" > "$f.new" && mv -f "$f.new" "$f"
  say "wrote $f"
  CHANGED=yes
}

[ -f "$SIZING_FILE" ] || die "no $SIZING_FILE: install.sh writes it from this machine's size (deploy/sizing.sh)"
# shellcheck disable=SC1090
. "$SIZING_FILE"
head="# Written by deploy/provision.sh from $SIZING_FILE; it writes it again on its next run."
memory_value ACADEMY_SLICE_MEMORY_HIGH "${ACADEMY_SLICE_MEMORY_HIGH:-}"
memory_value ACADEMY_SLICE_MEMORY_MAX "${ACADEMY_SLICE_MEMORY_MAX:-}"
write_if_changed "$SYSTEMD_DIR/academy.slice" <<EOF
$head
[Unit]
Description=Academy services
Before=slices.target

[Slice]
MemoryAccounting=yes
${ACADEMY_SLICE_MEMORY_HIGH:+MemoryHigh=$ACADEMY_SLICE_MEMORY_HIGH}
${ACADEMY_SLICE_MEMORY_MAX:+MemoryMax=$ACADEMY_SLICE_MEMORY_MAX}
ManagedOOMMemoryPressure=kill
ManagedOOMMemoryPressureLimit=${ACADEMY_SLICE_PRESSURE_LIMIT:-80%}
EOF

for pair in $UNIT_SIZING; do
  unit=${pair%%=*} prefix=${pair#*=} optional=""
  [[ $prefix != *\? ]] || { prefix=${prefix%\?}; optional=1; }
  [[ $prefix =~ ^[A-Z][A-Z0-9_]*$ ]] || die "UNIT_SIZING prefix \"$prefix\" for $unit"
  v=${prefix}_MEMORY_HIGH; high=${!v:-}
  v=${prefix}_MEMORY_MAX; max=${!v:-}
  v=${prefix}_NODE_HEAP; heap=${!v:-}
  memory_value "${prefix}_MEMORY_HIGH" "$high"
  memory_value "${prefix}_MEMORY_MAX" "$max"
  [ -z "$heap" ] || [[ $heap =~ ^[0-9]{2,6}$ ]] || die "$SIZING_FILE: ${prefix}_NODE_HEAP=$heap isn't a number of MB"
  [ -z "$optional" ] || [ -n "$high$max$heap" ] || continue
  write_if_changed "$SYSTEMD_DIR/$unit.d/50-academy-sizing.conf" <<EOF
$head
[Service]
Slice=academy.slice
${high:+MemoryHigh=$high}
${max:+MemoryMax=$max}
${heap:+Environment=NODE_OPTIONS=--max-old-space-size=$heap}
EOF
done

for unit in ssh.service sshd.service; do
  systemctl cat "$unit" >/dev/null 2>&1 || continue
  write_if_changed "$SYSTEMD_DIR/$unit.d/50-academy-sizing.conf" <<EOF
$head
[Service]
OOMScoreAdjust=-1000
MemoryMin=${SSHD_MEMORY_MIN:-64M}
ManagedOOMPreference=omit
EOF
done

systemctl daemon-reload
if systemctl cat systemd-oomd.service >/dev/null 2>&1; then
  systemctl enable --now systemd-oomd.service >/dev/null 2>&1 || warn "systemd-oomd didn't start (journalctl -u systemd-oomd)" 2>&1
else
  warn "systemd-oomd isn't installed: the kernel alone stops a process that runs out of memory" 2>&1
fi
[ -z "$CHANGED" ] || say "the limits take effect when the units restart (the next update does it)"
