#!/usr/bin/env bash
# Installs (or updates to) the LiveKit version below, after checking the download's checksum.
# Run as root: sudo deploy/install-livekit.sh. deploy/update.sh runs it on every deploy when
# /etc/academy/livekit.yaml exists, so version bumps here reach the server by themselves.
set -euo pipefail

VERSION=1.13.11
declare -A SHA256=(
  [amd64]=1e9ee90ca301e1842b2887fc77cb122759756a9c8aeb4334ee91de3325ec43fb
  [arm64]=2af6ce091d6b3c79d1677f8ff1bbb91a8007f40b2325c059b52d38383c0830b6
)

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
arch=$(dpkg --print-architecture 2>/dev/null || uname -m)
case "$arch" in x86_64) arch=amd64 ;; aarch64) arch=arm64 ;; esac
[ -n "${SHA256[$arch]:-}" ] || { echo "no LiveKit build for $arch" >&2; exit 1; }

installed=$(/usr/local/bin/livekit-server --version 2>/dev/null | awk '{print $NF}' || true)
if [ "$installed" != "$VERSION" ]; then
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  file="livekit_${VERSION}_linux_${arch}.tar.gz"
  curl -fsSL -o "$tmp/$file" "https://github.com/livekit/livekit/releases/download/v${VERSION}/${file}"
  echo "${SHA256[$arch]}  $tmp/$file" | sha256sum -c --quiet -
  tar -xzf "$tmp/$file" -C "$tmp" livekit-server
  install -m 755 "$tmp/livekit-server" /usr/local/bin/livekit-server
  echo "LiveKit ${installed:-not installed} → $VERSION"
fi

id livekit >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin livekit
if [ -f /etc/academy/livekit.yaml ]; then
  chgrp livekit /etc/academy/livekit.yaml && chmod 640 /etc/academy/livekit.yaml
fi
dir=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
if ! cmp -s "$dir/livekit.service" /etc/systemd/system/livekit.service; then
  install -m 644 "$dir/livekit.service" /etc/systemd/system/livekit.service
  systemctl daemon-reload
fi
systemctl enable --quiet livekit
if [ "$installed" != "$VERSION" ] || ! systemctl is-active --quiet livekit; then systemctl restart livekit; fi
systemctl is-active --quiet livekit && echo "LiveKit $VERSION runs"

# The media ports, when a firewall on this server filters (firewalld or ufw): browsers reach LiveKit
# over HTTPS only for signalling; audio, video and screens go over its own ports, and without them
# live sessions connect but carry no media. Read from its settings, LiveKit's defaults otherwise.
conf=/etc/academy/livekit.yaml
yaml() { awk -v k="$1" '$1 == k":" {print $2; exit}' "$conf" 2>/dev/null; }
tcp=$(yaml tcp_port); udp_from=$(yaml port_range_start); udp_to=$(yaml port_range_end); turn=$(yaml udp_port)
tcp=${tcp:-7881} udp_from=${udp_from:-50000} udp_to=${udp_to:-60000} turn=${turn:-3478}
# The built-in TURN server relays over this range (LiveKit's default).
relay_from=30000 relay_to=40000
if command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
  changed=""
  for p in "$tcp/tcp" "$udp_from-$udp_to/udp" "$turn/udp" "$relay_from-$relay_to/udp"; do
    firewall-cmd --quiet --permanent --query-port="$p" || { firewall-cmd --quiet --permanent --add-port="$p" && changed=1; }
  done
  [ -z "$changed" ] || { firewall-cmd --quiet --reload && echo "firewalld: LiveKit's media ports open ($tcp/tcp, $udp_from-$udp_to/udp, $turn/udp, $relay_from-$relay_to/udp)"; }
elif command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q '^Status: active'; then
  ufw allow "$tcp/tcp" >/dev/null && ufw allow "$udp_from:$udp_to/udp" >/dev/null && ufw allow "$turn/udp" >/dev/null && ufw allow "$relay_from:$relay_to/udp" >/dev/null &&
    echo "ufw: LiveKit's media ports open ($tcp/tcp, $udp_from-$udp_to/udp, $turn/udp, $relay_from-$relay_to/udp)"
fi
