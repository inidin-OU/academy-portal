#!/usr/bin/env bash
# The CI's test database (ADR 0615): PostgreSQL 18 with pgvector, set up as the
# platform's database server is (docs/operate/planning.md): TLS 1.3 only, the post-quantum hybrid
# X25519MLKEM768 as its only key-exchange group. The tests themselves connect over the loopback; the handshake
# check (apps/api/scripts/pg-tls-handshake.ts) connects over TLS with the API's own options.
#
#   infra/ci/test-pg.sh <container name> <network container> <image> <folder for the CA>
#
# The certificate is made here on the runner (a CA and a server certificate for 127.0.0.1 and localhost, one
# day) and reaches the container in its environment: no mount, the key written inside with the owner and mode
# PostgreSQL asks for. Leaves <folder>/ca.crt.
set -euo pipefail
name=$1 network=$2 image=$3 dir=$4
mkdir -p "$dir"
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 -subj "/CN=Academy CI test database CA" \
  -keyout "$t/ca.key" -out "$dir/ca.crt" -addext basicConstraints=critical,CA:TRUE \
  -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=127.0.0.1" -keyout "$t/server.key" \
  -out "$t/server.csr" 2>/dev/null
printf "subjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n" > "$t/ext.cnf"
openssl x509 -req -in "$t/server.csr" -CA "$dir/ca.crt" -CAkey "$t/ca.key" -CAcreateserial -days 1 \
  -extfile "$t/ext.cnf" -out "$t/server.crt" 2>/dev/null

# The image's own entrypoint after the key is in place (owned by postgres, 0600, beside PGDATA).
# shellcheck disable=SC2016
place='install -d -o postgres -g postgres -m 700 /var/lib/postgresql/tls
printf "%s\n" "$ACADEMY_TLS_KEY" > /var/lib/postgresql/tls/server.key
printf "%s\n" "$ACADEMY_TLS_CERT" > /var/lib/postgresql/tls/server.crt
chown postgres:postgres /var/lib/postgresql/tls/server.key /var/lib/postgresql/tls/server.crt
chmod 600 /var/lib/postgresql/tls/server.key
unset ACADEMY_TLS_KEY ACADEMY_TLS_CERT
exec docker-entrypoint.sh "$@"'

# pgvector for knowledge search (ADR 0017). The test setup drops and rebuilds the whole schema in one
# transaction: more locks than the default allows. The API tests run in several workers, each with its own
# copy of the database and its connections (ADR 0360). A database thrown away after the job needs no flush.
docker run -d --name "$name" --network "container:$network" \
  -e POSTGRES_USER=academy -e POSTGRES_PASSWORD=academy -e POSTGRES_DB=academy_test \
  -e ACADEMY_TLS_KEY="$(cat "$t/server.key")" -e ACADEMY_TLS_CERT="$(cat "$t/server.crt")" \
  --shm-size=1g --entrypoint bash "$image" -c "$place" academy-test-pg \
  postgres -c max_locks_per_transaction=1024 -c max_connections=300 -c shared_buffers=256MB \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off \
  -c ssl=on -c ssl_cert_file=/var/lib/postgresql/tls/server.crt -c ssl_key_file=/var/lib/postgresql/tls/server.key \
  -c ssl_min_protocol_version=TLSv1.3 -c ssl_groups=X25519MLKEM768 >/dev/null
