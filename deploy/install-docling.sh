#!/usr/bin/env bash
# Installs (or updates to) the docling-serve version below in its own Python environment and runs it
# on 127.0.0.1:5001: the API sends it the files connectors deliver for knowledge sources and gets
# Markdown back (ADR 0016). Files are never stored. It runs inside a systemd sandbox (docling-sandbox.conf,
# ADR 0393) that a self-test PDF checks after every change.
#
# Run as root: sudo deploy/install-docling.sh [api settings file]. deploy/update.sh runs it on every
# deploy, so version bumps here reach the server by themselves. It needs about 4 GB of memory and
# 6 GB of disk (PyTorch for CPU and the models). With a line "#DOCLING_URL=" in the API settings it
# is switched off and left alone.
set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"


VERSION=1.38.2
env_file=${1:-/etc/Academy-api.env}
dir=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
# Every package at one version with its hashes: deploy/docling-requirements.txt, made
# from deploy/docling-requirements.in (docling-serve $VERSION, docling-slim's security floor).
lock=$dir/docling-requirements.txt
# /opt/docling points at the environment of the lock in use (/opt/docling-envs/<its hash>); a new lock
# gets an environment of its own beside it, and the link moves once that one is complete. The
# environments have one folder, so DATA_DIR can take it (deploy/data-dir.sh, ADR 0447); one from
# before, /opt/docling-<hash>, is made anew there once and then goes.
venv=/opt/docling
envs=/opt/docling-envs
home=/var/lib/docling
url=http://127.0.0.1:5001
# The models, each at a pinned commit with every file's hash (deploy/docling-models.lock); the service
# reads only this folder and runs offline (docling.service: DOCLING_SERVE_ARTIFACTS_PATH, HF_HUB_OFFLINE).
models_lock=$dir/docling-models.lock
models_dir=$home/models

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
mem_kb=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
if [ "${mem_kb:-0}" -lt 3800000 ]; then
  echo "Docling not installed: it needs about 4 GB of memory (this server has $((mem_kb / 1024)) MB)" >&2
  exit 1
fi

# The lock is for Python 3.11 or newer; RHEL 9 has 3.9 as python3, with 3.11 and 3.12 beside it.
new_enough() { "$1" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' 2>/dev/null; }
python=""
for p in python3.12 python3.11 python3; do
  command -v "$p" >/dev/null && new_enough "$p" && { python=$(command -v "$p"); break; }
done
if [ -z "$python" ] && command -v dnf >/dev/null; then
  dnf install -y -q python3.12 python3.12-pip >/dev/null 2>&1 && python=$(command -v python3.12 || true)
fi
[ -n "$python" ] || { echo "Docling not installed: it needs Python 3.11 or newer, and none is here" >&2; exit 1; }
if ! "$python" -c 'import ensurepip, venv' 2>/dev/null; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv >/dev/null
fi
id docling >/dev/null 2>&1 || useradd --system --home-dir "$home" --create-home --shell /usr/sbin/nologin docling
# Its home made before the user (DATA_DIR's folder, deploy/data-dir.sh): useradd leaves it root's.
[ "$(stat -c %U "$home")" = docling ] || { chown docling:docling "$home"; chmod 750 "$home"; }

# Fetches and checks the models with the given environment's Python (deploy/docling-models.py), as docling.
models() {
  install -d -m 750 -o docling -g docling "$models_dir"
  runuser -u docling -- env HOME="$home" HF_HUB_DISABLE_TELEMETRY=1 "$1" -I "$dir/docling-models.py" "$models_lock" "$models_dir"
}

installed=$("$venv/bin/pip" show docling-serve 2>/dev/null | awk '/^Version:/ {print $2}' || true)
want=$(sha256sum "$lock" | cut -c1-16)
target=$envs/$want
install -d -m 755 "$envs"
# Installed from this lock, with a Python new enough: nothing to do.
if [ "$(readlink -f "$venv" 2>/dev/null)" != "$target" ] || ! new_enough "$target/bin/python"; then
  rm -rf "$target"
  "$python" -m venv "$target"
  # Only the files in the lock, by their hashes, as wheels (no build script runs, even as root); pip
  # itself stays the one the system's Python brings. Two indexes are safe here: a file is taken
  # only when its hash is in the lock, wherever it comes from. PyTorch for CPU only: the CUDA build
  # is several GB larger and of no use without a GPU.
  if ! "$target/bin/pip" install --quiet --disable-pip-version-check --require-hashes --no-deps --only-binary :all: \
    --index-url https://pypi.org/simple --extra-index-url https://download.pytorch.org/whl/cpu -r "$lock"; then
    rm -rf "$target"
    warn "Docling $VERSION could not be installed from $lock: ${installed:+$installed stays}"
    [ -n "$installed" ] || exit 1
  elif ! models "$target/bin/python"; then
    # The new environment's models aren't the pinned ones: it never goes into use.
    rm -rf "$target"
    warn "Docling $VERSION: its models don't match $models_lock: ${installed:+$installed stays}"
    [ -n "$installed" ] || exit 1
  else
    old=$(readlink -f "$venv" 2>/dev/null || true)
    # An older installation's /opt/docling is a folder of its own: it makes way for the link.
    if [ -d "$venv" ] && [ ! -L "$venv" ]; then mv "$venv" "$venv.before-lock"; old=$venv.before-lock; fi
    ln -sfn "$target" "$venv.new" && mv -T "$venv.new" "$venv"
    echo "Docling ${installed:-not installed} → $VERSION (lock $want)"
    installed=""
    fresh=1
    # The environment it replaces goes once the new one runs (below).
    retired=$old
  fi
fi
# The models on every run with the environment in use (the new one checked them above already): a file
# that changed since, or a new models lock, is fetched again from its pinned commit and checked.
if [ -z "${fresh:-}" ] && [ -x "$venv/bin/python" ] && ! models "$venv/bin/python"; then
  warn "Docling's models don't match $models_lock: the installation stops (journal above)"
  exit 1
fi

# The API key between the API and Docling, made once.
if [ ! -f /etc/docling.env ]; then
  umask 077
  printf 'DOCLING_SERVE_API_KEY=%s\n' "$(head -c 32 /dev/urandom | base64 | tr -d '/+=')" > /etc/docling.env
  chgrp docling /etc/docling.env && chmod 640 /etc/docling.env
fi
key=$(sed -n 's/^DOCLING_SERVE_API_KEY=//p' /etc/docling.env)

changed=""
if ! cmp -s "$dir/docling.service" /etc/systemd/system/docling.service; then
  install -m 644 "$dir/docling.service" /etc/systemd/system/docling.service
  systemctl daemon-reload
  changed=1
fi
# The sandbox (ADR 0393) as a drop-in, so it can be taken away on its own when Docling can't read under it.
dropin_dir=/etc/systemd/system/docling.service.d
dropin=$dropin_dir/sandbox.conf
if ! cmp -s "$dir/docling-sandbox.conf" "$dropin"; then
  install -d -m 755 "$dropin_dir"
  install -m 644 "$dir/docling-sandbox.conf" "$dropin"
  systemctl daemon-reload
  changed=1
fi
systemctl enable --quiet docling

# Waits for Docling to answer, then reads the self-test PDF through it: the models, the parser and the
# sandbox together. Prints nothing on success, the reason otherwise.
self_test() {
  local i out
  for i in $(seq 1 90); do
    # Any answer will do: it listens once its models are loaded.
    curl -sS -o /dev/null -m 5 "$url/health" 2>/dev/null && break
    [ "$i" -eq 90 ] && { echo "it doesn't answer on $url"; return 1; }
    sleep 2
  done
  out=$(curl -sS -m 300 -H "x-api-key: $key" -F "files=@$dir/docling-selftest.pdf;type=application/pdf" -F to_formats=md \
    -F image_export_mode=placeholder "$url/v1/convert/file" 2>&1) || { echo "reading the self-test PDF failed: ${out:0:300}"; return 1; }
  case "$out" in
    *"sandbox self-test"*) return 0 ;;
    *) echo "the self-test PDF came back without its text: ${out:0:300}"; return 1 ;;
  esac
}

if [ "$installed" != "$VERSION" ] || [ -n "$changed" ] || ! systemctl is-active --quiet docling; then
  systemctl restart docling
  if ! why=$(self_test); then
    if [ -f "$dropin" ]; then
      # Reading matters more than the sandbox's extra walls: run as before, and say so where it is seen.
      warn "Docling could not read under its sandbox ($why): it runs WITHOUT the sandbox until this is fixed (journalctl -u docling)" 2>&1
      rm -f "$dropin"
      systemctl daemon-reload
      systemctl restart docling
      why=$(self_test) && echo "Docling reads again without the sandbox" || warn "Docling fails its self-test even without the sandbox: $why" 2>&1
    else
      warn "Docling fails its self-test: $why" 2>&1
    fi
  else
    [ -f "$dropin" ] && echo "Docling reads its self-test PDF inside its sandbox"
  fi
fi
systemctl is-active --quiet docling && echo "Docling $VERSION runs"

# The reader for large files (ADR 0474): the same environment and models on 127.0.0.1:5003 with
# 12 GB of memory, where the server has 20 GB or more; Office files and PDFs above the platform's
# size for large files go there. On a smaller server it isn't installed (and goes if it was), and
# large files go to the one reader with a longer deadline.
large_url=""
if [ "${mem_kb:-0}" -ge 20000000 ]; then
  if ! cmp -s "$dir/docling-large.service" /etc/systemd/system/docling-large.service; then
    install -m 644 "$dir/docling-large.service" /etc/systemd/system/docling-large.service
    systemctl daemon-reload
  fi
  # The same sandbox as the reader's, while the reader has it.
  large_dropin=/etc/systemd/system/docling-large.service.d/sandbox.conf
  if [ -f "$dropin" ] && ! cmp -s "$dropin" "$large_dropin"; then
    install -d -m 755 "$(dirname "$large_dropin")"
    install -m 644 "$dropin" "$large_dropin"
    systemctl daemon-reload
  elif [ ! -f "$dropin" ] && [ -f "$large_dropin" ]; then
    rm -f "$large_dropin"
    systemctl daemon-reload
  fi
  systemctl enable --quiet docling-large
  # Restarted with the reader: a new environment, new units, or not running.
  if [ "$installed" != "$VERSION" ] || [ -n "$changed" ] || ! systemctl is-active --quiet docling-large; then
    systemctl restart docling-large
  fi
  systemctl is-active --quiet docling-large && { large_url=http://127.0.0.1:5003; echo "Docling for large files runs"; }
elif [ -f /etc/systemd/system/docling-large.service ]; then
  systemctl disable --now --quiet docling-large || true
  rm -rf /etc/systemd/system/docling-large.service /etc/systemd/system/docling-large.service.d
  systemctl daemon-reload
fi
# The environment of the lock before, once this one runs.
if [ -n "${retired:-}" ] && [ "$retired" != "$(readlink -f "$venv")" ] && systemctl is-active --quiet docling; then
  case $retired in "$envs"/* | "$venv"-* | "$venv.before-lock") rm -rf "$retired" ;; esac
fi

# Tell the API where Docling is (only lines it doesn't have yet or that changed).
if [ -f "$env_file" ]; then
  set_line() {
    if grep -q "^$1=" "$env_file"; then
      grep -qx "$1=$2" "$env_file" || sed -i "s|^$1=.*|$1=$2|" "$env_file"
    else
      printf '%s=%s\n' "$1" "$2" >> "$env_file"
    fi
  }
  set_line DOCLING_URL "$url"
  set_line DOCLING_API_KEY "$key"
  if [ -n "$large_url" ]; then set_line DOCLING_LARGE_URL "$large_url"; else sed -i '/^DOCLING_LARGE_URL=/d' "$env_file"; fi
fi
