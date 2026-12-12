#!/usr/bin/env bash
# Installs the ClamAV scanner (clamd, with freshclam keeping its signatures current) for the files
# knowledge sources send (ADR 0394). The API streams every file to clamd's local socket before the
# document reader sees it; nothing leaves the server. Once clamd has found the EICAR test string,
# the API's settings get CLAMD_SOCKET, and from then on a file waits whenever the scanner doesn't
# answer (it is never read unscanned).
#
# Run as root: sudo deploy/install-clamav.sh [api settings file]. deploy/update.sh runs it on every
# deploy. It needs about 1.5 GB of memory for the signatures; on a server with less than 6 GB it is
# skipped and says so. With a line "#CLAMD_SOCKET=" in the API settings it is switched off.
#
# AlmaLinux, Rocky and RHEL: clamd@scan from EPEL, socket /run/clamd.scan/clamd.sock.
# Debian and Ubuntu: clamav-daemon from the distribution, socket /run/clamav/clamd.ctl. There
# systemd holds the socket (clamav-daemon.socket, open to every user by default): a drop-in gives it
# to the scanner's group only. The package keeps clamd.conf with debconf, which reads the file's
# values back before it writes it again; the next deploy puts back whatever an upgrade changed.
set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"


env_file=${1:-/etc/Academy-api.env}
dir=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
mem_kb=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
if [ "${mem_kb:-0}" -lt 5800000 ]; then
  echo "ClamAV not installed: its signatures need about 1.5 GB of memory beside the rest (this server has $((mem_kb / 1024)) MB)" >&2
  exit 1
fi

if command -v dnf >/dev/null; then
  family=rhel
  conf=/etc/clamd.d/scan.conf
  socket=/run/clamd.scan/clamd.sock
  unit=clamd@scan
  socket_unit=""
  clamd_user=clamscan
elif command -v apt-get >/dev/null; then
  family=debian
  conf=/etc/clamav/clamd.conf
  socket=/run/clamav/clamd.ctl
  unit=clamav-daemon
  socket_unit=clamav-daemon.socket
  clamd_user=clamav
else
  echo "ClamAV not installed: this installer knows dnf and apt only" >&2
  exit 1
fi

# The API's user reaches the socket through the scanner's group, nobody else. The group comes first:
# on Debian the package's own first start already makes the socket.
getent group virusgroup >/dev/null || groupadd -r virusgroup

if [ "$family" = rhel ]; then
  # ClamAV comes from EPEL on AlmaLinux, Rocky and RHEL (deploy/epel.sh: on RHEL from the Fedora project).
  if ! rpm -q clamd clamav-update >/dev/null 2>&1; then
    # shellcheck source=deploy/epel.sh
    . "$dir/epel.sh"
    epel
    timeout 900 dnf install -y -q clamav clamd clamav-update >/dev/null
    ok "ClamAV installed: $(rpm -q --qf '%{VERSION}' clamd)"
  fi
else
  # clamdscan is a package of its own since Debian 13; sigtool comes with clamav.
  if ! dpkg -s clamav clamav-daemon clamav-freshclam clamdscan >/dev/null 2>&1; then
    # debconf's first clamd.conf already as below: the scanner's group, no TCP.
    debconf-set-selections <<EOF
clamav-daemon clamav-daemon/debconf boolean true
clamav-daemon clamav-daemon/TcpOrLocal select UNIX
clamav-daemon clamav-daemon/LocalSocket string $socket
clamav-daemon clamav-daemon/LocalSocketGroup string virusgroup
clamav-daemon clamav-daemon/LocalSocketMode string 660
clamav-daemon clamav-daemon/StreamMaxLength string 100
EOF
    export DEBIAN_FRONTEND=noninteractive
    timeout 600 apt-get update -qq >/dev/null
    timeout 900 apt-get install -y -qq clamav clamav-daemon clamav-freshclam clamdscan >/dev/null
    ok "ClamAV installed: $(dpkg-query -W -f '${Version}' clamav-daemon)"
  fi
fi
# The signatures' folder made before the package, on DATA_DIR (deploy/data-dir.sh, ADR 0447), is
# root's: freshclam's user gets it, as the package would have given it.
db_user=clamav
[ "$family" = debian ] || db_user=clamupdate
if [ "$(stat -c %U /var/lib/clamav 2>/dev/null)" = root ] && id -u "$db_user" >/dev/null 2>&1; then
  chown "$db_user:$db_user" /var/lib/clamav
  [ "$family" != debian ] || systemctl restart clamav-freshclam.service 2>/dev/null || true
fi
id -nG "$clamd_user" 2>/dev/null | grep -qw virusgroup || usermod -aG virusgroup "$clamd_user"
if id -u academy-api >/dev/null 2>&1; then id -nG academy-api | grep -qw virusgroup || usermod -aG virusgroup academy-api; fi

# The scanner's settings: a local socket only, limits above the largest file the portal takes, and a
# file past them reported instead of passed as clean.
set_conf() { # $1 key, $2 value: one line "key value", the example and commented lines replaced
  if grep -qE "^#?\s*$1(\s|$)" "$conf"; then
    sed -i -E "s|^#?\s*$1(\s.*)?$|$1 $2|" "$conf"
  else
    printf '%s %s\n' "$1" "$2" >> "$conf"
  fi
}
before=$(sha256sum "$conf" | cut -d' ' -f1)
sed -i -E 's/^Example$/#Example/' "$conf"
set_conf LocalSocket "$socket"
set_conf LocalSocketMode 660
set_conf LocalSocketGroup virusgroup
set_conf StreamMaxLength 100M
set_conf MaxFileSize 100M
set_conf MaxScanSize 400M
set_conf AlertExceedsMax yes
# One set of signatures in memory: a reload doesn't load a second one beside it.
set_conf ConcurrentDatabaseReload no
sed -i -E 's/^#?\s*TCPSocket\s.*$/#TCPSocket 3310/' "$conf"
changed=""
[ "$before" = "$(sha256sum "$conf" | cut -d' ' -f1)" ] || changed=1

# Debian: systemd makes the socket and hands it to clamd. The drop-in makes it the one in the
# settings, for the scanner's group only (the package's socket unit leaves it open to every user).
if [ -n "$socket_unit" ]; then
  socket_dropin=/etc/systemd/system/$socket_unit.d/academy.conf
  want=$(printf '[Socket]\nListenStream=\nListenStream=%s\nSocketUser=%s\nSocketGroup=virusgroup\nSocketMode=0660' "$socket" "$clamd_user")
  if [ "$(cat "$socket_dropin" 2>/dev/null)" != "$want" ]; then
    install -d -m 755 "$(dirname "$socket_dropin")"
    printf '%s\n' "$want" > "$socket_dropin"
    chmod 644 "$socket_dropin"
    systemctl daemon-reload
    changed=1
  fi
fi

# Signatures: once now when there are none, then by freshclam's own service.
[ ! -f /etc/freshclam.conf ] || sed -i -E 's/^Example$/#Example/' /etc/freshclam.conf
have_signatures() { ls /var/lib/clamav/main.c[lv]d /var/lib/clamav/daily.c[lv]d >/dev/null 2>&1; }
if ! have_signatures; then
  if [ "$family" = debian ] && systemctl is-active --quiet clamav-freshclam.service; then
    # The package's freshclam service fetches them right after the installation; a second freshclam
    # beside it would only find its lock.
    for _ in $(seq 1 180); do have_signatures && break; sleep 5; done
    have_signatures || { echo "ClamAV's signatures could not be fetched (journalctl -u clamav-freshclam)" >&2; exit 1; }
  else
    timeout 900 freshclam --quiet || { echo "ClamAV's signatures could not be fetched" >&2; exit 1; }
  fi
fi
systemctl enable --quiet --now clamav-freshclam.service 2>/dev/null || systemctl enable --quiet --now clamav-freshclam.timer 2>/dev/null || true

# clamd in a sandbox of its own: it reads only the streams it is sent, needs no network and no host.
dropin_dir=/etc/systemd/system/$unit.service.d
if ! cmp -s "$dir/clamd-sandbox.conf" "$dropin_dir/sandbox.conf"; then
  install -d -m 755 "$dropin_dir"
  install -m 644 "$dir/clamd-sandbox.conf" "$dropin_dir/sandbox.conf"
  systemctl daemon-reload
  changed=1
fi
restart_clamd() {
  if [ -n "$socket_unit" ]; then
    # The socket anew too, so a changed drop-in takes effect.
    systemctl stop "$unit" "$socket_unit"
    systemctl start "$socket_unit" "$unit"
  else
    systemctl restart "$unit"
  fi
}
[ -z "$socket_unit" ] || systemctl enable --quiet "$socket_unit"
systemctl enable --quiet "$unit"
if [ -n "$changed" ] || ! systemctl is-active --quiet "$unit"; then restart_clamd; fi

# Self-test: the EICAR test string must be found through the socket, as the API's user where it exists.
# Put together here, so scanners on developers' machines leave this script alone.
eicar='X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR'
eicar="$eicar-STANDARD-ANTIVIRUS-TEST-FILE!\$H+H*"
self_test() {
  local out as=()
  id -u academy-api >/dev/null 2>&1 && as=(runuser -u academy-api --)
  for _ in $(seq 1 90); do
    out=$(printf '%s' "$eicar" | "${as[@]}" clamdscan -c "$conf" --no-summary --stream - 2>&1 || true)
    case "$out" in *FOUND*) return 0 ;; esac
    sleep 2
  done
  echo "${out:0:300}"
  return 1
}
if ! why=$(self_test); then
  if [ -f "$dropin_dir/sandbox.conf" ]; then
    warn "ClamAV doesn't scan under its sandbox ($why): it runs WITHOUT the sandbox until this is fixed (journalctl -u $unit)" 2>&1
    rm -f "$dropin_dir/sandbox.conf"
    systemctl daemon-reload
    restart_clamd
    why=$(self_test) || { echo "ClamAV doesn't find the EICAR test string: $why" >&2; exit 1; }
  else
    echo "ClamAV doesn't find the EICAR test string: $why" >&2
    exit 1
  fi
fi
# Only the scanner's group may talk to clamd: a socket open to every user isn't handed to the API.
mode=$(stat -c '%a' "$socket" 2>/dev/null || echo 0)
if [ $((mode % 10)) -ne 0 ]; then
  echo "ClamAV's socket $socket is open to every user ($(stat -c '%a %U:%G' "$socket")): not handed to the API" >&2
  exit 1
fi
echo "ClamAV finds the EICAR test string (signatures of $(sigtool --info /var/lib/clamav/daily.c[lv]d 2>/dev/null | sed -n 's/^Build time: //p' | head -1))"

# Tell the API where the scanner is: from now on no file is read unscanned.
if [ -f "$env_file" ]; then
  if grep -q '^CLAMD_SOCKET=' "$env_file"; then
    grep -qx "CLAMD_SOCKET=$socket" "$env_file" || sed -i "s|^CLAMD_SOCKET=.*|CLAMD_SOCKET=$socket|" "$env_file"
  else
    printf 'CLAMD_SOCKET=%s\n' "$socket" >> "$env_file"
  fi
fi
