# shellcheck shell=bash
# Sourced by install.sh and deploy/update.sh (never run on its own): post-quantum TLS at the edge
# (ADR 0610). nginx uses the system's OpenSSL, and the hybrid key exchange X25519MLKEM768 needs 3.5
# or newer (Debian 13 has it; Debian 12 and Ubuntu 24.04 have 3.0). An older system keeps working: its
# nginx gets the same files with the classic key exchange, and every run says so. Once the system has
# OpenSSL 3.5, the next update writes the hybrid. Node brings its own OpenSSL 3.5.

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

# True when an OpenSSL version ("3.5.1", "3.0.13") is 3.5 or newer.
openssl_pq_version() {
  local major=${1%%.*} rest minor
  rest=${1#*.}
  minor=${rest%%.*}
  [[ $major =~ ^[0-9]+$ && $minor =~ ^[0-9]+$ ]] || return 1
  [ "$major" -gt 3 ] || { [ "$major" -eq 3 ] && [ "$minor" -ge 5 ]; }
}

# Whether the system's OpenSSL knows the hybrid.
openssl_pq_ready() { openssl_pq_version "$(openssl version 2>/dev/null | awk '{print $2}')"; }

# Warns when nginx is here and the system's OpenSSL is older than 3.5; the run goes on. Without
# nginx (a Docker installation: Caddy brings its own TLS) there is nothing to check. "install": before
# nginx is installed, the OpenSSL already on the system (a missing one is checked by the first update).
openssl_pq_check() {
  local version
  if [ "${1:-}" = install ]; then command -v openssl >/dev/null || return 0; else command -v nginx >/dev/null || return 0; fi
  version=$(openssl version 2>/dev/null | awk '{print $2}')
  openssl_pq_version "$version" ||
    warn "this server has OpenSSL ${version:-(not found)}; post-quantum TLS (X25519MLKEM768, ADR 0610) needs 3.5 or newer. nginx uses TLS 1.3 with the classic key exchange here: traffic recorded today could be opened later with a quantum computer. Debian 13, for example, has OpenSSL 3.5" 2>&1
}

# One of our nginx files ($1) as this server's OpenSSL can read it: unchanged with the hybrid, else
# every ssl_ecdh_curve without it (nginx refuses a group it doesn't know).
nginx_tls_file() {
  if openssl_pq_ready; then cat "$1"; else
    sed -E '/^[[:space:]]*ssl_ecdh_curve[[:space:]]/s/X25519MLKEM768(:X25519)?/X25519/' "$1"
  fi
}

# Installs deploy/nginx-tls.conf into the http context and takes every other ssl_protocols and
# ssl_ecdh_curve out of the files nginx loads that would allow less or stand twice: nginx.conf's
# defaults and certbot's options-ssl-nginx.conf (certbot then keeps the changed file and says so on
# renewal; that is expected). Lines that already say exactly TLS 1.3 or the hybrid groups stay. If
# nginx rejects the result, every file is put back and the deploy goes on with a warning.
edge_tls() {
  local dir=$1 conf=${ACADEMY_PQ_TLS_CONF:-/etc/nginx/conf.d/academy-pq-tls.conf} keep=${ACADEMY_PQ_TLS_KEEP:-/var/lib/academy/nginx-before-pq-tls} files f changed="" groups wanted
  # The groups a line may name here: with the hybrid first, or (an older OpenSSL) without it. The other
  # kind goes, so a system that gets OpenSSL 3.5 later loses its classic lines by itself.
  groups='X25519MLKEM768(:X25519(:secp256r1:secp384r1)?)?' wanted="the post-quantum hybrid"
  openssl_pq_ready || { groups='X25519(:secp256r1:secp384r1)?' wanted="the classic key exchange (OpenSSL older than 3.5)"; }
  local own="^[[:space:]]*(ssl_protocols[[:space:]]+TLSv1[.]3|ssl_ecdh_curve[[:space:]]+$groups)[[:space:]]*;"
  local any='^[[:space:]]*(ssl_protocols|ssl_ecdh_curve)[[:space:]]'
  command -v nginx >/dev/null || return 0
  [ -d "$(dirname "$conf")" ] || return 0
  mkdir -p "$keep"
  # The files nginx loads (nginx -T) with a line of their own that isn't ours: read before ours is in,
  # since nginx -T shows nothing once a directive stands twice in the http context.
  files=$(nginx -T 2>/dev/null | awk -v any="$any" -v own="$own" -v conf="$conf" '
    /^# configuration file / { file = substr($0, 22); sub(/:$/, "", file); next }
    $0 ~ any && $0 !~ own && file != conf && file != "" && !(file in seen) { seen[file] = 1; print file }')
  if ! nginx_tls_file "$dir/deploy/nginx-tls.conf" | cmp -s - "$conf"; then
    [ -f "$conf" ] && cp -p "$conf" "$keep/"
    nginx_tls_file "$dir/deploy/nginx-tls.conf" > "$conf"
    chmod 644 "$conf"
    changed=$conf
  fi
  for f in $files; do
    [ -f "$f" ] || continue
    cp -p "$f" "$keep/$(basename "$f")"
    awk -v any="$any" -v own="$own" '$0 ~ any && $0 !~ own { print "# academy-pq-tls (ADR 0610): " $0; next } { print }' \
      "$keep/$(basename "$f")" > "$f"
    changed="$changed $f"
  done
  [ -n "$changed" ] || return 0
  log "nginx: TLS 1.3 and $wanted for every site"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx; then
    echo "nginx speaks TLS 1.3 with $wanted (changed:$changed; before: $keep/)"
  else
    for f in $changed; do
      if [ "$f" = "$conf" ] && [ ! -f "$keep/$(basename "$conf")" ]; then rm -f "$conf"; else cat "$keep/$(basename "$f")" > "$f"; fi
    done
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    warn "nginx rejected TLS 1.3 with $wanted; the files are as before. Set ssl_protocols TLSv1.3 and the ssl_ecdh_curve of $dir/deploy/nginx-tls.conf by hand (ADR 0610)" 2>&1
  fi
}
