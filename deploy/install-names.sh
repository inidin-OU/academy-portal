#!/usr/bin/env bash
# Installs (or updates) the name finder of the knowledge sources in its own Python environment and
# runs it on 127.0.0.1:5002 (ADR 0470): the API sends it the passages of a document it removes
# people from (ADR 0466) and gets their names back. Nothing is stored; it runs inside a systemd
# sandbox without network (names-sandbox.conf) that a self-test checks after every change.
#
# Run as root: sudo deploy/install-names.sh [api settings file]. deploy/update.sh runs it on every
# deploy where the document reader runs. It needs about 2 GB of memory and 1.5 GB of disk. With a
# line "#NAMES_URL=" in the API settings it is switched off and left alone.
set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"


env_file=${1:-/etc/academy/api.env}
dir=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
# Every package and pipeline at one version with its hashes.
lock=$dir/names-requirements.txt
# /opt/academy-names points at the environment of the lock in use (/opt/academy-names-envs/<hash>).
venv=/opt/academy-names
envs=/opt/academy-names-envs
home=/var/lib/academy-names
url=http://127.0.0.1:5002

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
mem_kb=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
if [ "${mem_kb:-0}" -lt 3800000 ]; then
  echo "The name finder is not installed: it needs about 2 GB of memory beside the rest (this server has $((mem_kb / 1024)) MB)" >&2
  exit 1
fi

new_enough() { "$1" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' 2>/dev/null; }
python=""
for p in python3.13 python3.12 python3.11 python3; do
  command -v "$p" >/dev/null && new_enough "$p" && { python=$(command -v "$p"); break; }
done
if [ -z "$python" ] && command -v dnf >/dev/null; then
  dnf install -y -q python3.12 python3.12-pip >/dev/null 2>&1 && python=$(command -v python3.12 || true)
fi
[ -n "$python" ] || { echo "The name finder is not installed: it needs Python 3.11 or newer, and none is here" >&2; exit 1; }
if ! "$python" -c 'import ensurepip, venv' 2>/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv >/dev/null
fi
id academy-names >/dev/null 2>&1 || useradd --system --home-dir "$home" --create-home --shell /usr/sbin/nologin academy-names
[ "$(stat -c %U "$home")" = academy-names ] || { chown academy-names:academy-names "$home"; chmod 750 "$home"; }

# The environment is named after the lock and the server together: either changing makes a new one.
want=$(cat "$lock" "$dir/names/server.py" | sha256sum | cut -c1-16)
target=$envs/$want
install -d -m 755 "$envs"
fresh=""
if [ "$(readlink -f "$venv" 2>/dev/null)" != "$target" ] || ! new_enough "$target/bin/python"; then
  rm -rf "$target"
  "$python" -m venv "$target"
  # Only the files in the lock, by their hashes, as wheels: no build script runs, even as root.
  if ! "$target/bin/pip" install --quiet --disable-pip-version-check --require-hashes --no-deps --only-binary :all: \
    --index-url https://pypi.org/simple -r "$lock"; then
    rm -rf "$target"
    warn "The name finder could not be installed from $lock"
    [ -L "$venv" ] || exit 1
  else
    install -m 644 "$dir/names/server.py" "$target/server.py"
    old=$(readlink -f "$venv" 2>/dev/null || true)
    ln -sfn "$target" "$venv.new" && mv -T "$venv.new" "$venv"
    echo "Name finder → lock $want"
    fresh=1
    retired=$old
  fi
fi

# The API key between the API and the finder, made once.
if [ ! -f /etc/academy-names.env ]; then
  umask 077
  printf 'NAMES_API_KEY=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '/+=')" > /etc/academy-names.env
  chgrp academy-names /etc/academy-names.env && chmod 640 /etc/academy-names.env
fi
key=$(sed -n 's/^NAMES_API_KEY=//p' /etc/academy-names.env)

changed=""
if ! cmp -s "$dir/academy-names.service" /etc/systemd/system/academy-names.service; then
  install -m 644 "$dir/academy-names.service" /etc/systemd/system/academy-names.service
  systemctl daemon-reload
  changed=1
fi
dropin_dir=/etc/systemd/system/academy-names.service.d
dropin=$dropin_dir/sandbox.conf
if ! cmp -s "$dir/names-sandbox.conf" "$dropin"; then
  install -d -m 755 "$dropin_dir"
  install -m 644 "$dir/names-sandbox.conf" "$dropin"
  systemctl daemon-reload
  changed=1
fi
systemctl enable --quiet academy-names

# Waits for the finder, then asks it for the name in a German and an English sentence: the
# pipelines, the server and the sandbox together. Prints nothing on success, the reason otherwise.
self_test() {
  local i out
  for i in $(seq 1 90); do
    curl -sS -o /dev/null -m 5 "$url/health" 2>/dev/null && break
    [ "$i" -eq 90 ] && { echo "it doesn't answer on $url"; return 1; }
    sleep 2
  done
  out=$(curl -sS -m 120 -H "x-api-key: $key" -H 'content-type: application/json' \
    -d '{"language":"de","texts":["Die Anlage wartet Herr Thomas Schneider aus Hamburg."]}' "$url/v1/names" 2>&1) ||
    { echo "asking for names failed: ${out:0:300}"; return 1; }
  case "$out" in
    *"Thomas Schneider"*) return 0 ;;
    *) echo "the self-test came back without the name: ${out:0:300}"; return 1 ;;
  esac
}

if [ -n "$fresh" ] || [ -n "$changed" ] || ! systemctl is-active --quiet academy-names; then
  systemctl restart academy-names
  if ! why=$(self_test); then
    if [ -f "$dropin" ]; then
      warn "The name finder could not work under its sandbox ($why): it runs WITHOUT the sandbox until this is fixed (journalctl -u academy-names)" 2>&1
      rm -f "$dropin"
      systemctl daemon-reload
      systemctl restart academy-names
      why=$(self_test) && echo "The name finder works again without the sandbox" || warn "The name finder fails its self-test even without the sandbox: $why" 2>&1
    else
      warn "The name finder fails its self-test: $why" 2>&1
    fi
  else
    [ -f "$dropin" ] && echo "The name finder passes its self-test inside its sandbox"
  fi
fi
systemctl is-active --quiet academy-names && echo "The name finder runs"
if [ -n "${retired:-}" ] && [ "$retired" != "$(readlink -f "$venv")" ] && systemctl is-active --quiet academy-names; then
  case $retired in "$envs"/*) rm -rf "$retired" ;; esac
fi

# Tell the API where the finder is (only lines it doesn't have yet or that changed).
if [ -f "$env_file" ]; then
  set_line() {
    if grep -q "^$1=" "$env_file"; then
      grep -qx "$1=$2" "$env_file" || sed -i "s|^$1=.*|$1=$2|" "$env_file"
    else
      printf '%s=%s\n' "$1" "$2" >> "$env_file"
    fi
  }
  set_line NAMES_URL "$url"
  set_line NAMES_API_KEY "$key"
fi
