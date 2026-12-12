#!/usr/bin/env bash
# Hosts nginx has no site for are refused (the owner, 23.11.2026). Without this nginx answers them with
# its first site and that site's certificate: a browser then says SSL_ERROR_BAD_CERT_DOMAIN and may see
# another app (academy.<base> before the website was installed). The same script is in the portal's,
# the console's and the website's checkout, the portal's being the original (the copy guard, portal ADR
# 0568); their install.sh runs it once nginx is there. Written once,
# then left alone. Debian's welcome site (sites-enabled/default) goes: it claims port 80's default too.

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"

set -uo pipefail
f=/etc/nginx/conf.d/00-academy-catch-all.conf
command -v nginx >/dev/null || exit 0
[ -f "$f" ] && exit 0
welcome=/etc/nginx/sites-enabled/default
if [ -L "$welcome" ] && [ "$(readlink -f "$welcome")" = /etc/nginx/sites-available/default ]; then rm -f "$welcome"; else welcome=""; fi
v6=""
[ -f /proc/net/if_inet6 ] && v6=1
{
  echo "# Hosts without a site of their own: refused, never another site's certificate (deploy/nginx-catch-all.sh)."
  echo "server {"
  echo "  listen 80 default_server;"
  [ -z "$v6" ] || echo "  listen [::]:80 default_server;"
  echo "  listen 443 ssl default_server;"
  [ -z "$v6" ] || echo "  listen [::]:443 ssl default_server;"
  echo "  server_name _;"
  echo "  ssl_reject_handshake on;"
  # The default server's TLS settings are the ones the handshake starts with, before the name picks a
  # site: TLS 1.3 and the post-quantum hybrid (portal ADR 0610). The http context's academy-pq-tls.conf
  # says the same for a catch-all written before.
  echo "  ssl_protocols TLSv1.3;"
  # An OpenSSL older than 3.5 doesn't know the hybrid, and nginx refuses a group it doesn't know.
  if [[ $(openssl version 2>/dev/null) =~ ^OpenSSL\ (3\.([5-9]|[1-9][0-9])|[4-9]) ]]; then
    echo "  ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;"
  else
    echo "  ssl_ecdh_curve X25519:secp256r1:secp384r1;"
  fi
  echo "  return 444;"
  echo "}"
} > "$f"
if checked=$(nginx -t 2>&1); then
  systemctl reload nginx 2>/dev/null || true
  echo "nginx refuses hosts it has no site for ($f)"
else
  rm -f "$f"
  [ -z "$welcome" ] || ln -s /etc/nginx/sites-available/default "$welcome"
  warn "nginx rejected the catch-all for unknown hosts; left as it was. nginx -t said:"
  printf '%s\n' "$checked" | grep -E 'emerg|error|failed' | sed 's/^/   /' | head -5 >&2
fi
exit 0
