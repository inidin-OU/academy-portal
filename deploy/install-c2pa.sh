#!/usr/bin/env bash
# Content Credentials (C2PA) on AI-made pictures and videos (ADR 0290). Run as root:
#   sudo deploy/install-c2pa.sh <api settings file> <checkout>
# deploy/update.sh runs it on every deploy. It
# - fetches the native part of @contentauth/c2pa-node through deploy/c2pa-binary.mjs, which refuses
#   it unless its SHA-256 is the pinned one, into /var/lib/academy-c2pa, and sets C2PA_LIBRARY_PATH;
# - while no certificate is set (C2PA_SIGNING_CERT, C2PA_SIGNING_KEY), makes a TEST certificate: a
#   CA of this server's own and a signing certificate under it, in /etc/academy/c2pa (the key readable
#   by the API's group only). Verifiers show the credentials as valid but the signer as untrusted. For
#   trusted credentials, put a certificate from a CA on the C2PA trust list there and point the two
#   settings at it; this script then leaves it alone;
# - signs in the API's own process where the library loads on this host, else (AlmaLinux 9: its C++
#   runtime is too old for the library) runs the signer in a container, academy-c2pa.service (no
#   network, read-only), and sets C2PA_SIGNER_SOCKET: the API then sends it the files.
# With a line "#C2PA_LIBRARY_PATH=" in the API settings, or C2PA_MODE=off, Content Credentials are
# switched off and left alone (AI media still carry the IPTC label in their XMP).
# C2PA_MODE=production (ADR 0299): no test certificate is ever made; missing files are an error.
# C2PA_KEY_SOURCE=transit (ADR 0298): the key is in a KMS, no certificate files are needed.
# The test certificate has the key usages of the C2PA certificate policy (claim signing with
# document signing); one an older version made has email protection and stays as it is.
set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"


env_file=${1:?api settings file}
dir=${2:?checkout}
lib_dir=/var/lib/academy-c2pa
cert_dir=/etc/academy/c2pa
group=academy-api

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
grep -q '^#C2PA_LIBRARY_PATH=' "$env_file" && { echo "Content Credentials switched off (#C2PA_LIBRARY_PATH=)"; exit 0; }

set_setting() {
  sed -i "/^$1=/d" "$env_file"
  printf '%s=%s\n' "$1" "$2" >> "$env_file"
}
setting() { sed -n "s/^$1=//p" "$env_file" | tail -1; }

# How Content Credentials run (ADR 0299): test (the default), production or off.
mode=$(setting C2PA_MODE)
mode=${mode:-test}
source=$(setting C2PA_KEY_SOURCE)
case "$mode" in
  off) echo "Content Credentials switched off (C2PA_MODE=off)"; exit 0 ;;
  test | production) ;;
  *) fail "C2PA_MODE is production, test or off; got \"$mode\": no Content Credentials" ;;
esac

install -d -m 0755 "$lib_dir"
library=$(node "$dir/deploy/c2pa-binary.mjs" "$lib_dir") || fail "the C2PA library could not be fetched or was refused: no Content Credentials"
chmod 0755 "$(dirname "$library")"
[ "$(setting C2PA_LIBRARY_PATH)" = "$library" ] || set_setting C2PA_LIBRARY_PATH "$library"
# Older versions' folders go once the new one is in place.
find "$lib_dir" -mindepth 1 -maxdepth 1 -type d ! -path "$(dirname "$library")" -exec rm -rf {} +

# A test certificate of this server's own, while none is set.
test_certificate() {
command -v openssl >/dev/null || fail "openssl is missing: no test certificate, no Content Credentials"
host=$(setting PUBLIC_WEB_URL | sed -E 's#^https?://##; s#[:/].*$##')
host=${host:-academy}
install -d -m 0750 -o root -g "$group" "$cert_dir"
tmp=$(mktemp -d)
ui_on_exit 'rm -rf "$tmp"'
cat > "$tmp/ca.cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = $host test CA (C2PA, not trusted)
O = Academy test certificate
[v3_ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
EOF
cat > "$tmp/ee.cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = $host content signer (test)
O = Academy test certificate
[v3_ee]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, nonRepudiation
extendedKeyUsage = 1.3.6.1.4.1.62558.2.1, 1.3.6.1.5.5.7.3.36
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
EOF
openssl ecparam -name prime256v1 -genkey -noout -out "$tmp/ca.key" 2>/dev/null
openssl req -new -x509 -key "$tmp/ca.key" -sha256 -days 3650 -config "$tmp/ca.cnf" -extensions v3_ca -out "$tmp/ca.pem" 2>/dev/null
openssl ecparam -name prime256v1 -genkey -noout -out "$tmp/ee.ec" 2>/dev/null
openssl pkcs8 -topk8 -nocrypt -in "$tmp/ee.ec" -out "$tmp/ee.key"
openssl req -new -key "$tmp/ee.key" -config "$tmp/ee.cnf" -out "$tmp/ee.csr" 2>/dev/null
openssl x509 -req -in "$tmp/ee.csr" -CA "$tmp/ca.pem" -CAkey "$tmp/ca.key" -CAcreateserial -sha256 -days 1825 -extfile "$tmp/ee.cnf" -extensions v3_ee -out "$tmp/ee.pem" 2>/dev/null
cat "$tmp/ee.pem" "$tmp/ca.pem" > "$tmp/chain.pem"
install -m 0644 -o root -g "$group" "$tmp/chain.pem" "$cert_dir/test-chain.pem"
install -m 0640 -o root -g "$group" "$tmp/ee.key" "$cert_dir/test-key.pem"
# The test CA's own key is not kept: nothing more is signed with it.
set_setting C2PA_SIGNING_CERT "$cert_dir/test-chain.pem"
set_setting C2PA_SIGNING_KEY "$cert_dir/test-key.pem"
set_setting C2PA_SIGNING_ALG es256
echo "Content Credentials: made a TEST certificate in $cert_dir (verifiers show the signer as untrusted; ADR 0290)"
}

# The key in a KMS: no key file, and never a test certificate. With transit (OpenBao, Vault; ADR 0298)
# the chain is the one stored with the key there; with okms (OVHcloud KMS, ADR 0303) it is the file
# C2PA_SIGNING_CERT names. Only where the library loads on this host: the signer's container has no
# network and so no way to a KMS.
if [ "$source" = transit ] || [ "$source" = okms ]; then
  if [ "$source" = okms ]; then
    where=$(setting C2PA_OKMS_ENDPOINT)
    chain=$(setting C2PA_SIGNING_CERT)
    [ -n "$chain" ] && [ -s "$chain" ] || warn "C2PA_KEY_SOURCE=okms and no certificate chain at C2PA_SIGNING_CERT (\"$chain\"): nothing can be signed until it is there"
  else
    where=$(setting C2PA_TRANSIT_ADDR)
  fi
  if node -e 'require(process.argv[1])' "$library" 2>/dev/null; then
    if [ -f /etc/systemd/system/academy-c2pa.service ]; then systemctl disable --now academy-c2pa.service >/dev/null 2>&1 || true; rm -f /etc/systemd/system/academy-c2pa.service; systemctl daemon-reload; fi
    sed -i '/^C2PA_SIGNER_SOCKET=/d' "$env_file"
    echo "Content Credentials: signed in the API's process, the key in the KMS at $where ($source, $mode mode)"
    exit 0
  fi
  warn "C2PA_KEY_SOURCE=$source needs the C2PA library on this host; it doesn't load here, and the signer's container can't reach a KMS: no Content Credentials"
  exit 1
fi

cert=$(setting C2PA_SIGNING_CERT)
key=$(setting C2PA_SIGNING_KEY)
if [ -z "$cert" ] || [ -z "$key" ] || [ ! -f "$cert" ] || [ ! -f "$key" ]; then
  # Production never gets a test certificate made for it: a missing one is an error to see, not to paper over.
  if [ "$mode" = production ]; then
    warn "C2PA_MODE=production and no certificate files (C2PA_SIGNING_CERT, C2PA_SIGNING_KEY): no Content Credentials. No test certificate is made in production."
    exit 1
  fi
  test_certificate
  cert=$(setting C2PA_SIGNING_CERT)
  key=$(setting C2PA_SIGNING_KEY)
fi
if [ "$cert" = "$cert_dir/test-chain.pem" ] && [ "$mode" = production ]; then
  warn "C2PA_MODE=production with this server's TEST certificate: the signer proves itself against the C2PA trust list first and will sign nothing with it (ADR 0299)"
elif [ "$cert" = "$cert_dir/test-chain.pem" ]; then
  echo "Content Credentials: signed with this server's TEST certificate (replace it for trusted credentials, ADR 0290)"
else
  echo "Content Credentials: signed with $cert"
fi

# Where to sign: in the API's process where the library loads here, else in the container.
unit=/etc/systemd/system/academy-c2pa.service
socket=/run/academy-c2pa/sign.sock
if node -e 'require(process.argv[1])' "$library" 2>/dev/null; then
  if [ -f "$unit" ]; then systemctl disable --now academy-c2pa.service >/dev/null 2>&1 || true; rm -f "$unit"; systemctl daemon-reload; fi
  sed -i '/^C2PA_SIGNER_SOCKET=/d' "$env_file"
  echo "Content Credentials: signed in the API's process"
  exit 0
fi
echo "the C2PA library doesn't load on this host ($(node -e 'try{require(process.argv[1])}catch(e){console.log(String(e.message).split("
")[0])}' "$library")): the signer runs in a container"
command -v docker >/dev/null || fail "docker is missing: no Content Credentials"
# Debian trixie (glibc and C++ runtime new enough), fixed by its digest.
image=node:26-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc
timeout 600 docker pull -q "$image" >/dev/null || fail "the signer's image could not be pulled: no Content Credentials"
gid=$(getent group "$group" | cut -d: -f3)
[ -n "$gid" ] || fail "no group $group"
version=$(basename "$(dirname "$library")")
alg=$(setting C2PA_SIGNING_ALG); alg=${alg:-es256}
sed -e "s#@GID@#$gid#g" -e "s#@VERSION@#$version#g" -e "s#@ALG@#$alg#g" -e "s#@MODE@#$mode#g" -e "s#@CHECKOUT@#$dir#g"   -e "s#@CERT@#$cert#g" -e "s#@KEY@#$key#g" -e "s#@IMAGE@#$image#g" -e "s#/usr/bin/docker#$(command -v docker)#g"   "$dir/deploy/academy-c2pa.service" > "$unit.new"
if cmp -s "$unit.new" "$unit"; then
  rm -f "$unit.new"
  # Same unit: a new checkout (signer code) or certificate still needs a restart.
  systemctl restart academy-c2pa.service
else
  mv "$unit.new" "$unit"
  systemctl daemon-reload
  systemctl enable academy-c2pa.service >/dev/null 2>&1
  systemctl restart academy-c2pa.service
fi
for _ in $(seq 1 60); do [ -S "$socket" ] && break; sleep 1; done
[ -S "$socket" ] || { err "the signer has no socket (journalctl -u academy-c2pa): no Content Credentials"; sed -i '/^C2PA_SIGNER_SOCKET=/d' "$env_file"; exit 1; }
[ "$(setting C2PA_SIGNER_SOCKET)" = "$socket" ] || set_setting C2PA_SIGNER_SOCKET "$socket"
echo "Content Credentials: signed by academy-c2pa at $socket"
