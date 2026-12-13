#!/usr/bin/env bash
# The database server on the portal's own machine, for the public install test (infra/ci/public-install-e2e.sh):
# what a self-hoster puts there before the installers, as docs/operate/planning.md asks of it (PostgreSQL 18
# with pgvector, Redis or Valkey with a password, both over TLS with a CA of their own, an admin user postgres,
# max_locks_per_transaction = 1024). From the system's packages where they are new enough, else from the
# PostgreSQL project's repository (PGDG): Debian 13, Debian 12 and Ubuntu 24.04 take it from PGDG through
# postgresql-common, Rocky and AlmaLinux from PGDG's RPMs; Redis from the system (Valkey on EL 10).
# Run on the machine as root; the admin's and Redis's passwords come on standard input, one line each, and
# DB_IP is the address the others reach it by. Leaves the CA's certificate in /root/db-ca.crt.
set -euo pipefail
read -r pg_pw
read -r redis_pw
: "${DB_IP:?DB_IP, the address the others reach the database by}"
# shellcheck disable=SC1091
. /etc/os-release
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

case $ID in
  debian | ubuntu)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq postgresql-common openssl ca-certificates redis-server >/dev/null
    if ! apt-cache show postgresql-18-pgvector >/dev/null 2>&1; then
      /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
    fi
    apt-get install -y -qq postgresql-18 postgresql-18-pgvector >/dev/null
    pg_conf=/etc/postgresql/18/main/conf.d/academy-ci.conf pg_hba=/etc/postgresql/18/main/pg_hba.conf
    pg_dir=/etc/postgresql/18/main pg_unit=postgresql@18-main
    ;;
  rocky | almalinux | rhel)
    dnf install -y -q openssl >/dev/null
    rpm -q pgdg-redhat-repo >/dev/null 2>&1 ||
      dnf install -y -q "https://download.postgresql.org/pub/repos/yum/reporpms/EL-${VERSION_ID%%.*}-$(uname -m)/pgdg-redhat-repo-latest.noarch.rpm" >/dev/null
    dnf -qy module disable postgresql >/dev/null 2>&1 || true
    dnf install -y -q postgresql18-server postgresql18-contrib pgvector_18 >/dev/null
    [ -s /var/lib/pgsql/18/data/PG_VERSION ] ||
      PGSETUP_INITDB_OPTIONS="--auth-local=peer --auth-host=scram-sha-256" /usr/pgsql-18/bin/postgresql-18-setup initdb >/dev/null
    pg_dir=/var/lib/pgsql/18/data pg_unit=postgresql-18
    pg_conf=$pg_dir/postgresql.conf pg_hba=$pg_dir/pg_hba.conf
    dnf install -y -q redis >/dev/null 2>&1 || dnf install -y -q valkey >/dev/null
    ;;
  *) echo "no database server for $PRETTY_NAME in this test" >&2; exit 1 ;;
esac
systemctl enable -q "$pg_unit" 2>/dev/null || true

# One CA for both, a server certificate for the machine's address, its name db and the loopback.
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Academy CI database CA" -keyout "$t/ca.key" -out "$t/ca.crt" \
  -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=$DB_IP" -keyout "$t/server.key" -out "$t/server.csr" 2>/dev/null
printf "subjectAltName=IP:%s,IP:127.0.0.1,DNS:db\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" "$DB_IP" > "$t/ext.cnf"
openssl x509 -req -in "$t/server.csr" -CA "$t/ca.crt" -CAkey "$t/ca.key" -CAcreateserial -days 30 -extfile "$t/ext.cnf" -out "$t/server.crt" 2>/dev/null
install -m 644 "$t/ca.crt" /root/db-ca.crt

# PostgreSQL: TLS on every address, scram for connections over the network, the admin's password.
install -o postgres -g postgres -m 600 "$t/server.key" "$pg_dir/academy-ci.key"
install -o postgres -g postgres -m 644 "$t/server.crt" "$pg_dir/academy-ci.crt"
printf "%s\n" "listen_addresses = '*'" "ssl = on" "ssl_cert_file = '$pg_dir/academy-ci.crt'" "ssl_key_file = '$pg_dir/academy-ci.key'" \
  "max_locks_per_transaction = 1024" "password_encryption = scram-sha-256" "ssl_min_protocol_version = 'TLSv1.3'" >> "$pg_conf"
# The post-quantum hybrid as the only key exchange (ADR 0615), where the system's OpenSSL has ML-KEM (3.5 on:
# Debian 13, EL 10); an older one keeps its default groups, and the API's client logs the classic fallback. EL 9 has
# OpenSSL 3.5, but its DEFAULT crypto policy keeps the hybrid from psql: X25519 after it there (docs/operate/database.md).
if openssl list -kem-algorithms 2>/dev/null | grep -qi 'ML-KEM-768'; then
  groups=X25519MLKEM768
  policy=/etc/crypto-policies/back-ends/opensslcnf.config
  if grep -q '^Groups' "$policy" 2>/dev/null && ! grep -qi '^Groups.*MLKEM768' "$policy"; then groups=$groups:X25519; fi
  echo "ssl_groups = '$groups'" >> "$pg_conf"
fi
# First, before the system's own lines for the loopback (ident on RHEL-like systems).
sed -i '1i hostssl all all 0.0.0.0/0 scram-sha-256' "$pg_hba"
systemctl restart "$pg_unit"
psql=$(command -v psql || echo /usr/pgsql-18/bin/psql)
for _ in $(seq 1 30); do runuser -u postgres -- "$psql" -XqtA -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done
runuser -u postgres -- "$psql" -X -q -v ON_ERROR_STOP=1 -v "pw=$pg_pw" <<<"alter role postgres password :'pw';"

# Redis (or Valkey): TLS on 6380 only, a password.
if command -v valkey-server >/dev/null && ! command -v redis-server >/dev/null; then
  r_name=valkey r_unit=valkey
else
  r_name=redis r_unit=redis
  [ "$ID" = rocky ] || [ "$ID" = almalinux ] || [ "$ID" = rhel ] || r_unit=redis-server
fi
r_conf=/etc/$r_name/$r_name.conf
install -d -o "$r_name" -g "$r_name" -m 750 "/etc/$r_name/tls"
install -o "$r_name" -g "$r_name" -m 600 "$t/server.key" "/etc/$r_name/tls/server.key"
install -o "$r_name" -g "$r_name" -m 644 "$t/server.crt" "/etc/$r_name/tls/server.crt"
install -o "$r_name" -g "$r_name" -m 644 "$t/ca.crt" "/etc/$r_name/tls/ca.crt"
(umask 027; printf "%s\n" "port 0" "tls-port 6380" "tls-cert-file /etc/$r_name/tls/server.crt" "tls-key-file /etc/$r_name/tls/server.key" \
  "tls-ca-cert-file /etc/$r_name/tls/ca.crt" "tls-auth-clients no" "bind 0.0.0.0" "requirepass $redis_pw" >> "$r_conf")
systemctl enable -q "$r_unit" 2>/dev/null || true
systemctl restart "$r_unit"
pg_pw="" redis_pw=""
echo "database server: PostgreSQL 18 ($pg_unit) and $r_name ($r_unit) over TLS on $DB_IP"
