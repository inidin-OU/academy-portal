#!/usr/bin/env bash
# The lab CA and the lab door's certificate (ADR 0213 addendum, the nodes in the private network; their lifetimes and
# their rotation: ADR 0617, post-quantum stage 2). The CA's key stays in $LAB_CA_DIR (root only, never on a node); the
# CAs the nodes trust are in $LAB_CA_FILE: the current one, and while it rotates the next one and the one before.
# The nodes fetch that file every hour with their own token through the door (GET /v1/lab-nodes/trust), so a new CA
# reaches them before it signs the door. Nothing here needs a person:
#
#   - the CA lives a year (LAB_CA_DAYS); 120 days before its end the next CA is made and joins the file;
#   - 30 days later (or when the current one has 45 days left) the next one becomes the current one and signs the
#     door anew; the one before stays in the file until it runs out;
#   - the door's certificate lives 90 days and is made anew with 30 left, or when its CA or its address changed;
#   - LAB_CA_KEY_ALG (ml-dsa-65 since post-quantum stage 3, ADR 0624; ec-p256 only as a deliberate way back)
#     differing from the current CA's key starts the same rotation: a change of key type is just another rotation.
#     An install from before moves on its next run: the ML-DSA CA joins the file first, the nodes trust both, and
#     only 30 days later does it sign the door (whose key is always of its CA's type); the P-256 CA stays trusted
#     until it runs out. ML-DSA needs OpenSSL 3.5 and a crypto policy that allows it here (else P-256) and Node 26 on the nodes.
#
#   lab-ca.sh [--reload] <the door's private address>
#
# deploy/update/preview-lab.sh (lab_door) runs it on every deploy; academy-lab-ca.timer runs it every day with
# --reload (nginx reads a new door certificate then). Sourced (the tests): the functions only.
set -euo pipefail

# Status lines and the run's verdict: deploy/ui.sh (ADR 0626). Installed elsewhere without it, the plain lines.
# shellcheck source=deploy/ui.sh
if declare -F ui_end >/dev/null; then :; elif [ -r "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh" ]; then . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"; else
  log() { printf '\n== %s\n' "$*"; }; say() { printf '%s\n' "$*"; }; ok() { printf 'OK  %s\n' "$*"; }
  warn() { printf '!! %s\n' "$*" >&2; }; err() { warn "$@"; }; fail() { printf '\n!! %s\n' "$*" >&2; exit 1; }; die() { fail "$@"; }
  ui_on_exit() { trap "$1" EXIT; }; ui_end() { :; }
fi


LAB_CA_FILE=${ACADEMY_LAB_CA_FILE:-/etc/academy/lab-ca.crt}
LAB_CA_DIR=${ACADEMY_LAB_CA_DIR:-/etc/academy/lab-ca}
# The door's certificate without its key, readable for the host probe's facts (its expiry in the console).
DOOR_PUBLIC=${ACADEMY_LAB_DOOR_CERT:-/etc/academy/lab-door.crt}
CA_DAYS=${LAB_CA_DAYS:-365}
# Whether this server can serve TLS with an ML-DSA-65 key: its openssl makes one (3.5 or newer), and the system's
# crypto policy (AlmaLinux, Rocky, RHEL) allows the signature. Release 9's DEFAULT policy does not: nginx loads such
# a key there and then refuses every handshake.
mldsa_here() {
  local policy=${ACADEMY_CRYPTO_POLICY:-/etc/crypto-policies/back-ends/opensslcnf.config}
  openssl genpkey -algorithm ML-DSA-65 >/dev/null 2>&1 || return 1
  ! grep -q '^SignatureAlgorithms' "$policy" 2>/dev/null || grep -qi '^SignatureAlgorithms.*ml-\?dsa-\?65' "$policy"
}
# Without LAB_CA_KEY_ALG: ML-DSA-65 where the server can serve it, else P-256. A server that can later moves by
# itself, as any change of the key type.
KEY_ALG=${LAB_CA_KEY_ALG:-}
[ -n "$KEY_ALG" ] || { if mldsa_here; then KEY_ALG=ml-dsa-65; else KEY_ALG=ec-p256; fi; }
DOOR_DAYS=90
DAY=86400

# The openssl arguments for a new key of a type ($1, else the wanted one).
new_key_args() {
  case ${1:-$KEY_ALG} in
    ec-p256) printf '%s\n' -newkey ec -pkeyopt ec_paramgen_curve:P-256 ;;
    ml-dsa-65) printf '%s\n' -newkey ML-DSA-65 ;;
    *) err "LAB_CA_KEY_ALG is ml-dsa-65 or ec-p256, not ${1:-$KEY_ALG}"; return 1 ;;
  esac
}

# The key type of a certificate, in LAB_CA_KEY_ALG's words (anything else: its own name).
key_alg_of() {
  local alg
  alg=$(openssl x509 -noout -text -in "$1" 2>/dev/null | sed -n 's/^ *Public Key Algorithm: *//p' | head -1)
  case $alg in id-ecPublicKey) echo ec-p256 ;; ML-DSA-65) echo ml-dsa-65 ;; *) echo "${alg:-none}" ;; esac
}

# Whether a certificate still runs for $2 days (0: whether it runs now).
runs_for() { openssl x509 -noout -checkend $(($2 * DAY)) -in "$1" >/dev/null 2>&1; }

# Days a certificate has left (0 when it has run out).
days_left() {
  local end
  end=$(date -d "$(openssl x509 -noout -enddate -in "$1" | sed 's/^notAfter=//')" +%s)
  echo $(((end - $(date +%s)) / DAY > 0 ? (end - $(date +%s)) / DAY : 0))
}

# How many days ago a certificate began.
days_old() {
  local start
  start=$(date -d "$(openssl x509 -noout -startdate -in "$1" | sed 's/^notBefore=//')" +%s)
  echo $((($(date +%s) - start) / DAY))
}

# A new CA: $1.key and $1.crt in $LAB_CA_DIR (made beside, then moved, so a failure leaves nothing half).
make_ca() {
  local name=$1 args
  mapfile -t args < <(new_key_args) || return 1
  (umask 077 && openssl req -x509 "${args[@]}" -nodes -days "$CA_DAYS" -subj "/CN=Academy lab CA ($(hostname)) $(date -u +%Y-%m-%d)" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -keyout "$LAB_CA_DIR/$name.key.new" -out "$LAB_CA_DIR/$name.crt.new" 2>/dev/null) ||
    { rm -f "$LAB_CA_DIR/$name.key.new" "$LAB_CA_DIR/$name.crt.new"; err "the lab CA could not be made (openssl)" 2>&1; return 1; }
  chmod 600 "$LAB_CA_DIR/$name.key.new" && chmod 644 "$LAB_CA_DIR/$name.crt.new"
  mv -f "$LAB_CA_DIR/$name.key.new" "$LAB_CA_DIR/$name.key" && mv -f "$LAB_CA_DIR/$name.crt.new" "$LAB_CA_DIR/$name.crt"
}

# The CAs: the current one made once (taken over from $LAB_CA_FILE where an older deploy made it), the next one made
# when the current one nears its end or has another key type, and switched to once the nodes had time to fetch it.
rotate_ca() {
  local ca=$LAB_CA_DIR/ca
  if [ ! -s "$ca.crt" ] && [ -s "$ca.key" ] && [ -s "$LAB_CA_FILE" ]; then
    openssl x509 -in "$LAB_CA_FILE" -out "$ca.crt" 2>/dev/null && chmod 644 "$ca.crt"
  fi
  if [ ! -s "$ca.key" ] || [ ! -s "$ca.crt" ]; then
    make_ca ca || return 1
    rm -f "$LAB_CA_DIR/door.crt" "$LAB_CA_DIR/next.key" "$LAB_CA_DIR/next.crt"
    echo "lab CA: made, until $(openssl x509 -noout -enddate -in "$ca.crt" | sed 's/^notAfter=//')"
    return 0
  fi
  if [ ! -s "$LAB_CA_DIR/next.crt" ] && { ! runs_for "$ca.crt" 120 || [ "$(key_alg_of "$ca.crt")" != "$KEY_ALG" ]; }; then
    make_ca next || return 1
    echo "lab CA: the next one is made ($KEY_ALG); the nodes fetch it within the hour, it signs the door in 30 days"
  fi
  if [ -s "$LAB_CA_DIR/next.crt" ] && { [ "$(days_old "$LAB_CA_DIR/next.crt")" -ge 30 ] || ! runs_for "$ca.crt" 45; }; then
    cp -f "$ca.crt" "$LAB_CA_DIR/previous.crt"
    mv -f "$LAB_CA_DIR/next.key" "$ca.key" && mv -f "$LAB_CA_DIR/next.crt" "$ca.crt"
    echo "lab CA: switched to the next one; the one before stays trusted until it runs out"
  fi
  if [ -s "$LAB_CA_DIR/previous.crt" ] && ! runs_for "$LAB_CA_DIR/previous.crt" 0; then
    rm -f "$LAB_CA_DIR/previous.crt"
  fi
}

# $LAB_CA_FILE: every CA the nodes are to trust now (the current one first). Written only when it changed.
write_bundle() {
  local f
  install -d -m 755 "$(dirname "$LAB_CA_FILE")"
  for f in ca next previous; do
    [ ! -s "$LAB_CA_DIR/$f.crt" ] || cat "$LAB_CA_DIR/$f.crt"
  done > "$LAB_CA_FILE.new"
  chmod 644 "$LAB_CA_FILE.new"
  if cmp -s "$LAB_CA_FILE.new" "$LAB_CA_FILE"; then rm -f "$LAB_CA_FILE.new"; else mv -f "$LAB_CA_FILE.new" "$LAB_CA_FILE"; fi
}

# Whether nginx (with its own OpenSSL) loads a certificate and key: a config of their own, so nothing else of the
# server's nginx counts. True where nginx isn't installed (the tests, a server before its first deploy).
nginx_takes() {
  command -v nginx >/dev/null 2>&1 || return 0
  local d rc
  d=$(mktemp -d) || return 0
  printf 'events {}\nhttp { server { listen 127.0.0.1:9 ssl; ssl_certificate %s; ssl_certificate_key %s; } }\n' "$1" "$2" > "$d/nginx.conf"
  nginx -t -q -e stderr -p "$d" -c "$d/nginx.conf" -g "pid $d/nginx.pid;" >/dev/null 2>&1
  rc=$?
  rm -rf -- "$d"
  return $rc
}

# A new door key of a type ($2) and its certificate for the address ($1) from the current CA, for $3 days, as
# door.key.new and door.crt.new.
make_door() {
  local addr=$1 args
  mapfile -t args < <(new_key_args "$2") || return 1
  printf 'subjectAltName=IP:%s\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\nbasicConstraints=critical,CA:FALSE\n' "$addr" > "$LAB_CA_DIR/door.ext"
  (umask 077 && openssl req -new "${args[@]}" -nodes -subj "/CN=$addr" \
    -keyout "$LAB_CA_DIR/door.key.new" -out "$LAB_CA_DIR/door.csr" 2>/dev/null &&
    openssl x509 -req -in "$LAB_CA_DIR/door.csr" -CA "$LAB_CA_DIR/ca.crt" -CAkey "$LAB_CA_DIR/ca.key" \
      -set_serial "0x$(openssl rand -hex 16)" -days "$3" -extfile "$LAB_CA_DIR/door.ext" -out "$LAB_CA_DIR/door.crt.new" 2>/dev/null)
  local rc=$?
  rm -f "$LAB_CA_DIR/door.csr" "$LAB_CA_DIR/door.ext"
  [ "$rc" = 0 ] || rm -f "$LAB_CA_DIR/door.key.new" "$LAB_CA_DIR/door.crt.new"
  return $rc
}

# Whether the door's certificate holds: from the current CA, for the address, 30 days more, and a key of the CA's type
# (or, for a week after nginx refused that type, the P-256 fallback; ADR 0624).
door_fits() {
  local addr=$1 crt=$LAB_CA_DIR/door.crt alg
  alg=$(key_alg_of "$LAB_CA_DIR/ca.crt")
  [ -s "$crt" ] && openssl verify -CAfile "$LAB_CA_DIR/ca.crt" "$crt" >/dev/null 2>&1 &&
    openssl x509 -noout -checkip "$addr" -in "$crt" 2>/dev/null | grep -q 'does match' && runs_for "$crt" 30 &&
    { [ "$(key_alg_of "$crt")" = "$alg" ] ||
      { [ -n "$(find "$LAB_CA_DIR/door.fallback" -mtime -7 2>/dev/null)" ] && [ "$(key_alg_of "$crt")" = ec-p256 ]; }; }
}

# The door's certificate for its address, from the current CA, with a key of the CA's type (so the door turns ML-DSA
# exactly when its CA does); anew when door_fits says no. nginx must load the new one first: an nginx whose OpenSSL
# can't take an ML-DSA key gets a P-256 key signed by the same CA (the nodes check that signature with their Node) and
# a warning, tried again in a week; one it takes neither of leaves the door as it was. Prints "renewed" when it made one.
door_cert() {
  local addr=$1 crt=$LAB_CA_DIR/door.crt days alg
  door_fits "$addr" && return 0
  alg=$(key_alg_of "$LAB_CA_DIR/ca.crt")
  # Never past its CA's end.
  days=$(days_left "$LAB_CA_DIR/ca.crt")
  [ "$days" -lt "$DOOR_DAYS" ] || days=$DOOR_DAYS
  [ "$days" -gt 1 ] || { err "the lab CA runs out within a day: the door gets no certificate" 2>&1; return 1; }
  make_door "$addr" "$alg" "$days" || { err "the lab door's certificate could not be made (openssl)" 2>&1; return 1; }
  if ! nginx_takes "$crt.new" "$LAB_CA_DIR/door.key.new"; then
    rm -f "$LAB_CA_DIR/door.key.new" "$crt.new"
    if [ "$alg" = ec-p256 ] || ! make_door "$addr" ec-p256 "$days" || ! nginx_takes "$crt.new" "$LAB_CA_DIR/door.key.new"; then
      rm -f "$LAB_CA_DIR/door.key.new" "$crt.new"
      warn "nginx doesn't load the lab door's new certificate (nginx -t): the door keeps the one it has" 2>&1
      return 0
    fi
    touch "$LAB_CA_DIR/door.fallback"
    warn "nginx can't load an $alg key (its OpenSSL is older than 3.5): the lab door keeps a P-256 key, signed by the $alg lab CA; update nginx's OpenSSL, it is tried again in a week" 2>&1
  else
    rm -f "$LAB_CA_DIR/door.fallback"
  fi
  chmod 600 "$LAB_CA_DIR/door.key.new"
  mv -f "$LAB_CA_DIR/door.key.new" "$LAB_CA_DIR/door.key"
  mv -f "$crt.new" "$crt"
  install -m 644 "$crt" "$DOOR_PUBLIC"
  echo "lab door: certificate for $addr until $(openssl x509 -noout -enddate -in "$crt" | sed 's/^notAfter=//')"
  echo renewed
}

# The whole round: the CAs, the file the nodes fetch, the door; with --reload nginx reads a new door certificate.
main() {
  local reload="" out
  [ "${1:-}" != --reload ] || { reload=1; shift; }
  local addr=${1:-}
  [[ $addr =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { err "usage: lab-ca.sh [--reload] <the door's private address>" 2>&1; return 1; }
  install -d -m 700 "$LAB_CA_DIR"
  rotate_ca
  write_bundle
  out=$(door_cert "$addr") || { printf '%s\n' "$out"; return 1; }
  [ -z "$out" ] || printf '%s\n' "$out" | grep -v '^renewed$' || true
  if [ -n "$reload" ] && printf '%s' "$out" | grep -q '^renewed$' && systemctl is-active -q nginx 2>/dev/null; then
    systemctl reload nginx || warn "nginx did not reload: it keeps the door's certificate of before" 2>&1
  fi
}

[ "${BASH_SOURCE[0]}" != "$0" ] || main "$@"
