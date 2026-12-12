#!/usr/bin/env bash
# certbot's manual hook for the preview's wildcard certificate (ADR 0186). The DNS zone has no API
# (Microsoft 365), so a person adds the TXT record: this shows it in the workflow's log and waits
# until public DNS has it, at most 30 minutes. Called by certbot with CERTBOT_DOMAIN and
# CERTBOT_VALIDATION.
#
# certbot keeps a hook's output until the hook ends, so its lines would come only after the wait.
# preview_certificate in deploy/update.sh therefore names a file in PREVIEW_CERT_LOG and streams it
# into the job's log while certbot runs: everything this hook says goes there at once.
#
# Public DNS is asked over HTTPS first (Cloudflare's and Google's resolvers, port 443): a server may
# not reach outside resolvers on port 53. Then dig through the server's own resolver and 1.1.1.1.
# certbot carries on when this hook fails; so on giving up it leaves "$PREVIEW_CERT_LOG.failed",
# and preview_certificate stops certbot and fails the workflow.

# Status lines and the run's verdict: deploy/ui.sh (ADR 0626). Installed elsewhere without it, the plain lines.
# shellcheck source=deploy/ui.sh
if declare -F ui_end >/dev/null; then :; elif [ -r "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh" ]; then . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"; else
  log() { printf '\n== %s\n' "$*"; }; say() { printf '%s\n' "$*"; }; ok() { printf 'OK  %s\n' "$*"; }
  warn() { printf '!! %s\n' "$*" >&2; }; err() { warn "$@"; }; fail() { printf '\n!! %s\n' "$*" >&2; exit 1; }; die() { fail "$@"; }
  ui_on_exit() { trap "$1" EXIT; }; ui_end() { :; }
fi

set -u
[ -z "${PREVIEW_CERT_LOG:-}" ] || exec >>"$PREVIEW_CERT_LOG" 2>&1
name="_acme-challenge.$CERTBOT_DOMAIN"
command -v dig >/dev/null || dnf install -y -q bind-utils >/dev/null 2>&1 || apt-get install -y -qq dnsutils >/dev/null 2>&1 || true

# The TXT values each way sees, one per line, without quotes.
over_https() { curl -fsS --max-time 10 -H 'accept: application/dns-json' "$1?name=$name&type=TXT" 2>/dev/null | grep -o '"data": *"[^"]*\(\\"[^"]*\)*"' | sed -e 's/^"data": *"//' -e 's/"$//' -e 's/\\"//g'; }
with_dig() { command -v dig >/dev/null && dig +short +time=5 +tries=1 TXT "$name" ${1:+"@$1"} 2>/dev/null | tr -d '"'; }
seen() {
  case "$1" in
    cloudflare) over_https https://cloudflare-dns.com/dns-query ;;
    google) over_https https://dns.google/resolve ;;
    local) with_dig "" ;;
    1.1.1.1) with_dig 1.1.1.1 ;;
  esac
}
WAYS="cloudflare google local 1.1.1.1"

printf '\n== Add this DNS record, then wait here (up to 30 minutes):\n'
printf '   Type:  TXT\n   Name:  %s\n   Value: %s\n\n' "$name" "$CERTBOT_VALIDATION"
for round in $(seq 1 180); do
  for way in $WAYS; do
    if seen "$way" | grep -qxF "$CERTBOT_VALIDATION"; then
      echo "the record is visible ($way); Let's Encrypt checks it now"
      # Its other resolvers may see it a little later.
      sleep 30
      exit 0
    fi
  done
  # Once a minute, what each way sees: an old value, nothing, or no answer at all.
  if [ $((round % 6)) -eq 1 ]; then
    for way in $WAYS; do printf '   %s: %s\n' "$way" "$(seen "$way" | tr '\n' ' ' | sed 's/ $//' | grep . || echo '(nothing)')"; done
  fi
  sleep 10
done
warn "the record did not appear within 30 minutes; run the workflow again once it is there" 2>&1
[ -z "${PREVIEW_CERT_LOG:-}" ] || : >"$PREVIEW_CERT_LOG.failed"
exit 1
