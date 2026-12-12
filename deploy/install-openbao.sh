#!/usr/bin/env bash
# The platform's own key management system: OpenBao in a container (ADR 0300). Run as root:
#   sudo deploy/install-openbao.sh
# deploy/update.sh runs it on every deploy while deploy/kms.conf says KMS=openbao.
#
# This is the first step: the container runs, with its storage, its unseal key and its socket in
# place, and is NOT initialised. Nothing uses it yet; signing goes on as before. The second step
# (initialising it, the signing key, the signer's token, handing the recovery material to the operator)
# comes on its own.
#
# What it sets up:
# - a system user academy-kms; the container runs as it and owns the data;
# - /etc/academy/openbao/config.hcl (integrated storage in /var/lib/academy-openbao, a Unix socket
#   at /run/academy-openbao/bao.sock, no network at all) and /etc/academy/openbao/unseal.key, 32
#   random bytes only root and academy-kms can read, with which OpenBao unseals itself after a
#   restart (the server has no shell access, so nobody could type an unseal key);
# - academy-openbao.service: the image fixed by its digest, no network, read-only, no capabilities.
# On another machine later: the same container with a TCP listener and TLS; the signer's setting
# C2PA_TRANSIT_ADDR then names that machine (ADR 0298).
set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"


user=academy-kms
etc=/etc/academy/openbao
data=/var/lib/academy-openbao
run=/run/academy-openbao
unit=/etc/systemd/system/academy-openbao.service
# OpenBao 2.7.3, the multi-platform image as ghcr.io published it on 2026-11-19.
image=ghcr.io/openbao/openbao:2.7.3@sha256:ba4b133eb9586630024e71a617e66f37f29cc3534cdd46a6233e098ceded8dc9

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
command -v docker >/dev/null || fail "docker is missing: no KMS"
command -v openssl >/dev/null || fail "openssl is missing: no KMS"

id -u "$user" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$user"
uid=$(id -u "$user")
gid=$(id -g "$user")

install -d -m 0750 -o root -g "$user" "$etc"
install -d -m 0700 -o "$user" -g "$user" "$data"

# The unseal key, made once and never again: whoever loses it loses what OpenBao keeps.
if [ ! -s "$etc/unseal.key" ]; then
  if [ -n "$(ls -A "$data" 2>/dev/null)" ]; then
    warn "$data holds data and $etc/unseal.key is missing: not making a new key, it could not open that data"
    exit 1
  fi
  ( umask 077; openssl rand -out "$etc/unseal.key.new" 32 )
  chown root:"$user" "$etc/unseal.key.new"
  chmod 0440 "$etc/unseal.key.new"
  mv "$etc/unseal.key.new" "$etc/unseal.key"
  echo "KMS: made the unseal key $etc/unseal.key (its fingerprint follows; the key itself is never printed)"
fi
[ "$(stat -c %s "$etc/unseal.key")" -eq 32 ] || fail "$etc/unseal.key isn't 32 bytes"
# The key's name in the seal is taken from the key, so the two can't drift apart.
key_id=$(sha256sum "$etc/unseal.key" | cut -c1-16)

cat > "$etc/config.hcl.new" <<EOF
# Written by deploy/install-openbao.sh (ADR 0300); changes here are overwritten.
ui            = false
api_addr      = "http://127.0.0.1:8200"
cluster_addr  = "http://127.0.0.1:8201"

storage "raft" {
  path    = "/openbao/data"
  node_id = "academy"
}

# Reached from the host through this socket only; the container has no network.
listener "unix" {
  address     = "/run/openbao/bao.sock"
  socket_mode = "660"
}

# Integrated storage wants a cluster address; inside a container without network it is its own.
listener "tcp" {
  address         = "127.0.0.1:8200"
  cluster_address = "127.0.0.1:8201"
  tls_disable     = true
}

seal "static" {
  current_key_id = "$key_id"
  current_key    = "file:///openbao/seal/unseal.key"
}
EOF
chown root:"$user" "$etc/config.hcl.new"
chmod 0640 "$etc/config.hcl.new"

cat > "$unit.new" <<EOF
# The platform's key management system (ADR 0300), written by deploy/install-openbao.sh.
[Unit]
Description=Academy: key management (OpenBao)
After=docker.service
Requires=docker.service

[Service]
ExecStartPre=/usr/bin/install -d -m 0750 -o $user -g $user $run
ExecStartPre=-$(command -v docker) rm -f academy-openbao
ExecStart=$(command -v docker) run --rm --name academy-openbao --network none --read-only --cap-drop ALL \\
  --security-opt no-new-privileges --pids-limit 256 --memory 512m --user $uid:$gid \\
  --tmpfs /tmp:rw,noexec,nosuid,size=16m \\
  -e BAO_ADDR=unix:///run/openbao/bao.sock \\
  -v $etc/config.hcl:/openbao/config/config.hcl:ro -v $etc/unseal.key:/openbao/seal/unseal.key:ro \\
  -v $data:/openbao/data -v $run:/run/openbao \\
  --entrypoint bao $image server -config=/openbao/config/config.hcl
ExecStop=$(command -v docker) stop -t 20 academy-openbao
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

timeout 600 docker pull -q "$image" >/dev/null || { err "the KMS image could not be pulled: no KMS"; rm -f "$etc/config.hcl.new" "$unit.new"; exit 1; }

changed=no
cmp -s "$etc/config.hcl.new" "$etc/config.hcl" 2>/dev/null && rm -f "$etc/config.hcl.new" || { mv "$etc/config.hcl.new" "$etc/config.hcl"; changed=yes; }
cmp -s "$unit.new" "$unit" 2>/dev/null && rm -f "$unit.new" || { mv "$unit.new" "$unit"; systemctl daemon-reload; changed=yes; }
systemctl enable academy-openbao.service >/dev/null 2>&1
if [ "$changed" = yes ] || ! systemctl is-active --quiet academy-openbao.service; then
  systemctl restart academy-openbao.service
fi

# It answers on its socket: say how it stands, and nothing secret.
status=""
over=socket
for _ in $(seq 1 30); do
  status=$(docker exec academy-openbao bao status -format=json 2>/dev/null || true)
  [ -n "$status" ] && break
  # Inside the container its own loopback answers too: tells a socket problem from a server problem.
  status=$(docker exec academy-openbao bao status -format=json -address=http://127.0.0.1:8200 2>/dev/null || true)
  [ -n "$status" ] && { over="the container's loopback (NOT the socket)"; break; }
  sleep 1
done
if [ -z "$status" ]; then
  warn "the KMS doesn't answer on its socket (journalctl -u academy-openbao):"
  journalctl -u academy-openbao --no-pager -n 25 2>/dev/null | sed 's/^/   /' >&2 || true
  exit 1
fi
field() { printf '%s' "$status" | tr -d '\n' | sed -n "s/.*\"$1\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
echo "KMS: OpenBao $(field version) runs as $user in academy-openbao (no network; socket $run/bao.sock, $(stat -c '%A %U:%G' "$run/bao.sock" 2>/dev/null || echo 'socket missing'))"
echo "KMS: answered over $over"
echo "KMS: seal $(field type), unseal key $key_id…, initialised: $(field initialized), sealed: $(field sealed), storage $(field storage_type)"
if [ "$(field initialized)" = false ]; then
  echo "KMS: not initialised yet, and nothing uses it: the signing key comes with the second step (ADR 0300)"
fi
