# Prepare PostgreSQL and Redis for a native installation

Do this **before installing the admin console**, including when the database, console and portal share one machine. The native installers create application databases, roles and schemas; they do not install or configure the database server. The Docker installation provides its own PostgreSQL and Redis containers and does not use this procedure.

Use a fresh server or an existing database service managed by your organisation. Choose your own addresses, credentials and certificate authority. Keep the CA private key and database administrator password outside all source checkouts and answers files.

## 1. Install the server packages

On Debian 13, PostgreSQL 18 comes from the PostgreSQL project's repository (PGDG):

```bash
sudo apt-get update
sudo apt-get install postgresql-common openssl ca-certificates redis-server
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh
sudo apt-get install postgresql-18 postgresql-18-pgvector
```

Debian 12 and Ubuntu 24.04 also take PostgreSQL 18 and pgvector from PGDG, but their OpenSSL 3.0 has no `X25519MLKEM768`: the database connection then uses the classic X25519. Use a server with OpenSSL 3.5 or newer (Debian 13) for the post-quantum key exchange. Follow the PGDG instructions for [Debian](https://www.postgresql.org/download/linux/debian/) or [Ubuntu](https://www.postgresql.org/download/linux/ubuntu/) before installing the same PostgreSQL packages. Use the distribution's Redis package with TLS support.

On Rocky, AlmaLinux or RHEL with the [PGDG repository configured](https://www.postgresql.org/download/linux/redhat/), the PostgreSQL packages are `postgresql18-server`, `postgresql18-contrib` and `pgvector_18`. Initialise a fresh cluster with `/usr/pgsql-18/bin/postgresql-18-setup initdb`. Do not initialise over existing data. RHEL-family version 10 uses Valkey in place of Redis; its configuration and client commands use the `valkey` name.

`btree_gist` and `vector` must both be available on the server. Installing pgvector alone is insufficient on PGDG RPM installations: `btree_gist` comes with `postgresql18-contrib`.

## 2. Configure PostgreSQL and its administrator

Locate `postgresql.conf` and `pg_hba.conf` for this cluster. On Debian/Ubuntu they normally reside in `/etc/postgresql/18/main`; on PGDG RPM installations in `/var/lib/pgsql/18/data`.

Set these PostgreSQL options, substituting your private address and certificate paths:

```ini
listen_addresses = '127.0.0.1,YOUR_DATABASE_PRIVATE_IP'
port = 5432
max_locks_per_transaction = 1024
password_encryption = 'scram-sha-256'
ssl = on
ssl_cert_file = '/path/to/database-server.crt'
ssl_key_file = '/path/to/database-server.key'
ssl_min_protocol_version = 'TLSv1.3'
ssl_groups = 'X25519MLKEM768'
```

`ssl_groups` names the post-quantum key exchange, and nothing else. It needs OpenSSL 3.5 or newer on the server: check `openssl list -kem-algorithms | grep -i ml-kem-768`. Without it, leave this one line out; the Academy then falls back to X25519 and the console's post-quantum overview shows a warning.

`psql` and `pg_dump` on the console's and the portal's server use that system's OpenSSL. If one of them runs AlmaLinux, Rocky or RHEL 9, Debian 12 or Ubuntu 24.04, they don't offer the hybrid, and the server refuses them with `ssl/tls alert handshake failure`. Set `ssl_groups = 'X25519MLKEM768:X25519'` then: the Academy's own connections still use the hybrid, only these tools fall back. On AlmaLinux, Rocky and RHEL 9, `sudo update-crypto-policies --set DEFAULT:PQ` lets them use the hybrid too; it applies to the whole system.

Use a certificate issued by your CA, with the DNS name or IP used as `DB_HOST` in its Subject Alternative Name. The PostgreSQL service must be able to read it; the private key needs mode `0600` when owned by that service. PostgreSQL's [TLS setup and certificate instructions](https://www.postgresql.org/docs/18/ssl-tcp.html) describe the alternatives and permissions.

Add a `hostssl` rule in `pg_hba.conf` for **each actual console/portal client address**, before broader rules that would match first:

```text
hostssl all all YOUR_CONSOLE_PRIVATE_IP/32 scram-sha-256
hostssl all all YOUR_PORTAL_PRIVATE_IP/32 scram-sha-256
```

For a single machine, use that machine's own private address for both roles. Preserve its local peer-authentication rules so you can administer it through the PostgreSQL operating-system account. Restart PostgreSQL after changing the server settings (`postgresql@18-main` on Debian/Ubuntu, `postgresql-18` on PGDG RPM installations).

Set your own database administrator password interactively:

```bash
sudo -u postgres psql
```

In psql, run `SET password_encryption = 'scram-sha-256';`, then `\password postgres`, enter the password and leave with `\q`. With PGDG RPMs use `/usr/pgsql-18/bin/psql` if `psql` is not on the service user's PATH.

## 3. Configure Redis or Valkey

Configure the server to bind to its private address and use TLS. Typical Redis settings are:

```text
bind 127.0.0.1 YOUR_DATABASE_PRIVATE_IP
port 0
tls-port 6380
tls-cert-file /path/to/redis-server.crt
tls-key-file /path/to/redis-server.key
tls-ca-cert-file /path/to/database-ca.crt
tls-auth-clients no
requirepass YOUR_OWN_RANDOM_PASSWORD
```

Use your own password in the private configuration file and make the key readable only by the service. `tls-auth-clients no` selects password authentication over TLS; it does not turn off encryption or server-certificate validation. See [Redis TLS configuration](https://redis.io/docs/latest/operate/oss_and_stack/management/security/encryption/). Restart the Redis/Valkey service after changing its configuration.

Allow TCP 5432 and 6380 through the database server's firewall only from the console/portal machines that need them. Lab nodes do not connect to either database service. Do not expose the unencrypted Redis port 6379.

## 4. Verify from the console and portal machines

Copy only the CA **certificate**, not its private key, to the client machines. Test PostgreSQL over the same name/address and trust settings that the installer will use; psql asks for your password:

```bash
psql "host=YOUR_DB_HOST port=5432 dbname=postgres user=postgres sslmode=verify-full sslrootcert=/path/to/database-ca.crt" -W
```

Check `SHOW max_locks_per_transaction;` and:

```sql
SELECT name FROM pg_available_extensions
WHERE name IN ('btree_gist', 'vector') ORDER BY name;
```

Both extensions must be listed. The console installer creates them in its application database. Verify Redis with your own host and CA; `--askpass` keeps its password out of the command line:

```bash
redis-cli --tls --cacert /path/to/database-ca.crt -h YOUR_DB_HOST -p 6380 --askpass PING
```

Expect `PONG`; use `valkey-cli` on a Valkey installation. Only then continue with the console installer, supplying `DB_HOST`, `DB_SSLMODE=verify-full`, `DB_SSL_CA_FILE`, the database administrator password, and the Redis TLS connection settings requested by the portal. `DB_ADDRS` is a separate firewall field and takes private IP addresses, even when `DB_HOST` is a DNS name.

## 5. Upgrade an existing PostgreSQL 17 server

The Academy connects with TLS 1.3 and offers `X25519MLKEM768`, then X25519. PostgreSQL 17 can only use a NIST curve (P-256 by default), so an updated portal or console no longer connects to it. Upgrade the database server to PostgreSQL 18 **before** updating the apps:

1. Back up the database and stop the apps.
2. Install PostgreSQL 18 and pgvector for 18 as in step 1, and upgrade the cluster with `pg_upgradecluster` (Debian/Ubuntu) or `pg_upgrade`.
3. Add the TLS settings of step 2 and restart PostgreSQL.
4. In each database run `ALTER EXTENSION vector UPDATE;`, then `vacuumdb --all --analyze-in-stages`.
5. Put psql and pg_dump of PostgreSQL 18 on every machine that runs an update: an older `pg_dump` can't make the backup before a migration.

There is no interim step with PostgreSQL 17: it cannot use X25519 for TLS. Keep the apps on the release you run until the database server is upgraded.

The Docker installation copies its own database into PostgreSQL 18 during the update; see [the installation guide](../install.md).

For a complete **disposable test-server example**, see [the installation matrix's database preparation](../../infra/ci/local-db.sh). It demonstrates package selection, certificates, authentication and service startup. It overwrites test-machine settings, uses short-lived test certificates and must not be run unchanged against an existing production database.
