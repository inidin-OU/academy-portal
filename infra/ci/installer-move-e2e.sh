#!/usr/bin/env bash
# CI (.gitea/workflows/installer-e2e.yml, job move): the data of the old server moved onto the servers
# install.sh sets up, with academy-move (ADR 0443, 0444; the console's tool, its ADR 0007), as an administrator does it by hand
# (docs/deploy.md, "Moving the data of an old installation").
#
#   old     an installation in the old layout, from the last commits before the move to APP_DIR (portal
#           f4d9d98f, console 7b417179, website 1a8cd4a5), all on one machine, the apps from checkouts
#           in /srv, their settings in /etc/Academy-*.env, the files in /var/lib/academy/storage,
#           the Git area in /srv/academy-git, the C2PA files in /etc/academy/c2pa, and one database
#           "academy" in the Docker container academy-postgres-1 (pgvector/pgvector:0.8.7-pg16-trixie,
#           superuser academy) with the schemas public, admin and site. Its roles and schemas are made
#           as those deploys made them: each repository's role SQL as the superuser, then its own
#           migrations as its own role, from those very commits. Debian 13 stands in for its
#           AlmaLinux; the apps don't run (an export stops them first): their units and timers are
#           stand-ins. Then synthetic data: rows, one value sealed with the portal's KMS master key,
#           files, a locked maintenance window.
#   export  academy-move (this commit's file, copied by hand: it needs nothing new) stops the units
#           and timers, dumps the schemas inside the container, counts the rows, takes the files and
#           the keys (encrypted, the key to them apart).
#   new     the database server as a provision (PostgreSQL 18 and Redis, infra/ci/e2e-lib.sh) and one
#           web server with the console (its main, first: ADR 0449), the portal (this commit) and the
#           website (its main), each installed fresh from its checkout; on web, over the network, academy-move import-db, then
#           import-web (undo-web once and again), then the order import-web names: the portal's
#           deploy/update.sh (its migrations forward, the console's keys moved off the master key:
#           console keys rekey, ADR 0442), the console's install.sh --db-setup and deploy/update.sh,
#           the website's install.sh --db-setup and deploy/update.sh: first releases on the imported
#           schemas, their migrations forward in the window that came along.
# Checked: the counts, every file's SHA-256, the keys, the sealed value, the migrations forward, the
# apps answering, the console's side after the move.
#   bash infra/ci/installer-move-e2e.sh <old portal> <old console> <old website> <the console checkout> <the website checkout>
#   (the old ones: checkouts with their dependencies installed; CI_NAME as in the workflow)
set -euo pipefail
: "${CI_NAME:?run from the CI workflow}"
old_portal=$(realpath "${1:?the old portal checkout}")
old_admin=$(realpath "${2:?the old console checkout}")
old_site=$(realpath "${3:?the old website checkout}")
admin_src=$(realpath "${4:?the console checkout}")
site_src=$(realpath "${5:?the website checkout}")
root=$(git rev-parse --show-toplevel)
cd "$root"
failed=0
keys=$(mktemp -d)
# shellcheck source=infra/ci/e2e-lib.sh
. infra/ci/e2e-lib.sh
net="$CI_NAME-move" old="$CI_NAME-move-old" db="$CI_NAME-move-db" web="$CI_NAME-move-web"

cleanup() {
  if [ "$failed" != 0 ]; then
    echo "== Logs (web)"
    docker exec "$web" journalctl -u Academy-api -u academy-portal -u academy-admin-api -u academy-admin -u Academy --no-pager -n 60 2>&1 | tail -60 || true
  fi
  docker rm -f "$old" "$db" "$web" >/dev/null 2>&1 || true
  docker volume rm -f "$old-docker" "$old-containerd" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf "$keys"
}
trap cleanup EXIT
b64() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }

commit=$(git rev-parse HEAD) admin_commit=$(git -C "$admin_src" rev-parse HEAD) site_commit=$(git -C "$site_src" rev-parse HEAD)
echo "new: portal $commit, admin $admin_commit, site $site_commit"
echo "old: portal $(git -C "$old_portal" rev-parse HEAD), admin $(git -C "$old_admin" rev-parse HEAD), site $(git -C "$old_site" rev-parse HEAD)"
# The installers' shared files, byte for byte the console's (ADR 0481), before anything is installed with them.
for f in db/ask.sh answers.sh keys.sh; do
  cmp -s "deploy/$f" "$admin_src/deploy/$f" && ok "deploy/$f is the console's, byte for byte" || bad "deploy/$f differs from the console's copy"
done

echo "== Machines (Debian 13 with systemd)"
machine_image
docker network create "$net" >/dev/null
start_machine "$net" "$old" old docker
start_machine "$net" "$db" db
start_machine "$net" "$web" web
old_ip=$(addr "$old") db_ip=$(addr "$db") web_ip=$(addr "$web")
echo "old $old_ip, db $db_ip, web $web_ip"
use_network "$old_ip" "$db_ip" "$web_ip"
wait_systemd "$old" "$db" "$web"

echo "== old: Docker and the database container academy-postgres-1 (PostgreSQL 16 with pgvector)"
# CI only (e2e-lib.sh inner_docker): docker0 off 172.17.0.0/16, dockerd with the proxy.
inner_docker "$old"
su_password=$(hex 24)
if docker exec "${direct[@]}" -e "SU=$su_password" "$old" bash -c 'set -e; export DEBIAN_FRONTEND=noninteractive
  for i in 1 2 3 4 5 6; do
    { apt-get update -qq && apt-get install -y -qq ca-certificates curl git >/dev/null && . /etc/os-release && install -d -m 755 /etc/apt/keyrings &&
      curl -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc &&
      printf "deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n" "$(dpkg --print-architecture)" "$ID" "$VERSION_CODENAME" > /etc/apt/sources.list.d/docker.list &&
      apt-get update -qq && apt-get install -y -qq docker-ce docker-ce-cli containerd.io >/dev/null; } && break
    [ "$i" = 6 ] && exit 1; sleep 3
  done
  systemctl enable --now docker >/dev/null
  for i in 1 2 3 4 5 6 7 8; do docker pull -q pgvector/pgvector:0.8.7-pg16-trixie@sha256:c28c0b700f3f1b5eec14082b31ad6e7c8a566d14386323609c615315e7c0ffc8 >/dev/null && break; [ "$i" = 8 ] && exit 1; sleep 3; done
  docker run -d --name academy-postgres-1 --restart unless-stopped -e POSTGRES_USER=academy -e "POSTGRES_PASSWORD=$SU" -e POSTGRES_DB=academy \
    -p 5432:5432 -v academy_pgdata:/var/lib/postgresql/data pgvector/pgvector:0.8.7-pg16-trixie@sha256:c28c0b700f3f1b5eec14082b31ad6e7c8a566d14386323609c615315e7c0ffc8 >/dev/null
  for i in $(seq 1 60); do docker exec academy-postgres-1 pg_isready -U academy -d academy >/dev/null 2>&1 && exit 0; sleep 1; done; exit 1' > "$keys/old-docker.log" 2>&1; then
  ok "old: academy-postgres-1 ($(docker exec "$old" docker exec academy-postgres-1 postgres --version))"
else
  tail -30 "$keys/old-docker.log"
  bad "old: Docker or the database container"
  exit 1
fi
# The superuser's psql, as the old deploys ran it: docker exec, SQL on standard input.
su_sql() { docker exec -i "$old" docker exec -i academy-postgres-1 sh -c 'psql -v ON_ERROR_STOP=1 -qtA -U "${POSTGRES_USER:-postgres}" -d academy'; }
for _ in $(seq 1 30); do (exec 3<>"/dev/tcp/$old_ip/5432") 2>/dev/null && break; sleep 1; done
if (exec 3<>"/dev/tcp/$old_ip/5432") 2>/dev/null; then ok "old: the database reached from CI's machine (the old migrations run from here)"; else bad "old: $old_ip:5432 unreachable from CI's machine"; exit 1; fi
url() { printf 'postgres://%s:%s@%s:5432/academy' "$1" "$2" "$old_ip"; }

echo "== old: roles and schemas, as those deploys made them"
p_portal=$(hex 24) p_admin=$(hex 24) p_core=$(hex 24) p_owner=$(hex 24) p_site=$(hex 24) p_reader=$(hex 24) p_relay=$(hex 24) p_monitor=$(hex 24)
# The old server's keys, made here: the console's migrator wants its ADMIN_DATA_KEY already (a
# database on another host counts as production for it).
kms=$(b64 32) jwt=$(b64 48) admin_key=$(b64 32) seal_key=$(b64 32) assistant_secret=$(hex 24)
echo "create extension if not exists vector schema public; create extension if not exists btree_gist schema public;" | su_sql >/dev/null
# 1. The portal's role (deploy/database-role.sql; a new database: no old role).
if sed -e "s/{{role}}/academy_portal/g" -e "s/{{password}}/$p_portal/g" -e "s/{{database}}/academy/g" -e "s/{{old}}//g" "$old_portal/deploy/database-role.sql" | su_sql >/dev/null; then
  ok "old: the portal's role academy_portal"
else
  bad "old: the portal's role SQL"; exit 1
fi
# 2. The portal's migrations, as academy_portal, by its own migrator.
if (cd "$old_portal/apps/api" && DATABASE_URL="$(url academy_portal "$p_portal")" NODE_ENV=development node_modules/.bin/tsx src/db/migrate-cli.ts) > "$keys/old-migrate-portal.log" 2>&1; then
  ok "old: the portal's migrations ($(tail -1 "$keys/old-migrate-portal.log"))"
else
  tail -30 "$keys/old-migrate-portal.log"; bad "old: the portal's migrations"; exit 1
fi
# 3. What update.sh did as the superuser after them: the owner, the relay's and the monitor's roles.
su_sql >/dev/null <<SQL
do \$\$ begin
  if (select nspowner from pg_namespace where nspname = 'public') = (select oid from pg_roles where rolname = 'academy_portal') then
    alter schema public owner to pg_database_owner;
  end if;
end \$\$;
grant connect, temporary on database academy to academy_portal;
revoke create on database academy from academy_portal;
grant usage, create on schema public to academy_portal;
do \$\$ begin if exists (select from pg_roles where rolname = 'academy_relay') then alter role academy_relay login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '$p_relay'; else create role academy_relay login nosuperuser nocreaterole nocreatedb noreplication nobypassrls password '$p_relay'; end if; end \$\$;
grant connect on database academy to academy_relay;
grant usage on schema public to academy_relay;
grant select, insert on public.relay_nodes to academy_relay;
grant update (region, public_url, capacity, public_key, version, active_sessions, last_seen_at) on public.relay_nodes to academy_relay;
grant select on public.relay_sessions to academy_relay;
grant update (ticket_hash, credential, connected_at, ended_at, seconds, frames_in, frames_out, end_reason) on public.relay_sessions to academy_relay;
SQL
if [ -f "$old_portal/deploy/fleet-agent/monitor-role.sql" ]; then
  sed -e "s/{{password}}/$p_monitor/g" -e "s/{{database}}/academy/g" "$old_portal/deploy/fleet-agent/monitor-role.sql" | su_sql >/dev/null
fi
ok "old: the superuser's grants (database, relay, monitor)"
# 4. The console's roles (its deploy/database-role.sql, then -split.sql), 5. its migrations as academy_admin.
for f in database-role.sql database-role-split.sql; do
  pw=$p_admin cpw=$p_core
  [ "$f" = database-role.sql ] || { pw=""; cpw=""; }
  sed -e "s/{{role}}/academy_admin/g" -e "s/{{core_role}}/academy_admin_core/g" -e "s/{{password}}/$pw/g" -e "s/{{core_password}}/$cpw/g" \
    -e "s/{{database}}/academy/g" -e "s/{{owner}}/academy_portal/g" "$old_admin/deploy/$f" | su_sql >/dev/null || { bad "old: the console's $f"; exit 1; }
done
# The portal's default privileges for the console's core role, as its next deploy set them.
su_sql >/dev/null <<'SQL'
alter default privileges for role academy_portal in schema public grant select, insert, update, delete on tables to academy_admin_core;
alter default privileges for role academy_portal in schema public grant usage, select on sequences to academy_admin_core;
SQL
ok "old: the console's roles academy_admin and academy_admin_core"
if (cd "$old_admin/apps/api" && DATABASE_URL="$(url academy_admin "$p_admin")" CORE_DATABASE_URL="$(url academy_admin_core "$p_core")" ADMIN_DATA_KEY="$admin_key" NODE_ENV=development node_modules/.bin/tsx src/migrate-cli.ts) > "$keys/old-migrate-admin.log" 2>&1; then
  ok "old: the console's migrations ($(tail -1 "$keys/old-migrate-admin.log"))"
else
  tail -30 "$keys/old-migrate-admin.log"; bad "old: the console's migrations"; exit 1
fi
# 6. The website's roles (its deploy/database-roles.sql), 7. its migrations as academy_site_owner.
if sed -e "s/{{owner}}/academy_site_owner/g" -e "s/{{site}}/academy_site/g" -e "s/{{reader}}/academy_site_reader/g" \
  -e "s/{{owner_password}}/$p_owner/g" -e "s/{{site_password}}/$p_site/g" -e "s/{{reader_password}}/$p_reader/g" -e "s/{{database}}/academy/g" \
  "$old_site/deploy/database-roles.sql" | su_sql >/dev/null; then
  ok "old: the website's roles"
else
  bad "old: the website's database-roles.sql"; exit 1
fi
if (cd "$old_site/apps/web" && DATABASE_URL="$(url academy_site_owner "$p_owner")" node scripts/migrate.mjs) > "$keys/old-migrate-site.log" 2>&1; then
  ok "old: the website's migrations ($(tail -1 "$keys/old-migrate-site.log"))"
else
  tail -30 "$keys/old-migrate-site.log"; bad "old: the website's migrations"; exit 1
fi
for s in public admin site; do
  echo "old: $s: $(echo "select count(*) || ' migrations, the last ' || max(name) from $s.schema_migrations;" | su_sql)"
done

echo "== old: its settings, checkouts, units, files and synthetic data"
docker exec -i "$old" sh -c 'umask 077; cat > /etc/Academy-api.env' <<EOF
NODE_ENV=production
DATABASE_URL=postgres://academy_portal:$p_portal@127.0.0.1:5432/academy
KMS_MASTER_KEY=$kms
JWT_SECRET=$jwt
STORAGE_DIR=/var/lib/academy/storage
GIT_ROOT=/srv/academy-git
PORT=4000
EOF
docker exec -i "$old" sh -c 'umask 077; cat > /etc/Academy-admin.env' <<EOF
NODE_ENV=production
DATABASE_URL=postgres://academy_admin:$p_admin@127.0.0.1:5432/academy
CORE_DATABASE_URL=postgres://academy_admin_core:$p_core@127.0.0.1:5432/academy
ADMIN_DATA_KEY=$admin_key
KMS_MASTER_KEY=$kms
EOF
docker exec -i "$old" sh -c 'umask 077; cat > /etc/Academy-site.env' <<EOF
NODE_ENV=production
DATABASE_URL=postgres://academy_site:$p_site@127.0.0.1:5432/academy
PORTAL_DATABASE_URL=postgres://academy_site_reader:$p_reader@127.0.0.1:5432/academy
ASSISTANT_SEAL_KEY=$seal_key
ASSISTANT_SECRET=$assistant_secret
EOF
docker exec -i "$old" sh -c 'umask 077; cat > /etc/Academy-site-owner.env' <<EOF
DATABASE_URL=postgres://academy_site_owner:$p_owner@127.0.0.1:5432/academy
EOF
docker exec "$old" sh -c 'umask 077; printf "{\"ci\": \"the website assistant of the old server\"}\n" > /etc/Academy-site.assistant.json'
# The checkouts at the old deploys' commits (their .git: academy-move reads the commits from them).
for pair in "Academy-portal:$old_portal" "Academy-admin:$old_admin" "Academy:$old_site"; do
  docker exec "$old" mkdir -p "/srv/${pair%%:*}"
  tar -C "${pair#*:}" -cf - .git | docker exec -i "$old" tar -C "/srv/${pair%%:*}" -xf -
done
# The old server's units and timers (stand-ins: the apps don't run here, the export stops them).
docker exec "$old" bash -c 'set -e
  for u in Academy-api academy-portal academy-admin-api academy-admin Academy academy-portals academy-portal-renew academy-restore-check academy-mail-relay dnf-automatic dnf-automatic-install; do
    printf "[Unit]\nDescription=CI stand-in for %s\n[Service]\nExecStart=/bin/sleep infinity\n[Install]\nWantedBy=multi-user.target\n" "$u" > "/etc/systemd/system/$u.service"
  done
  for t in academy-portals academy-portal-renew academy-restore-check academy-mail-relay dnf-automatic dnf-automatic-install; do
    printf "[Unit]\nDescription=CI stand-in timer %s\n[Timer]\nOnCalendar=hourly\n[Install]\nWantedBy=timers.target\n" "$t" > "/etc/systemd/system/$t.timer"
  done
  systemctl daemon-reload
  systemctl enable -q --now Academy-api academy-portal academy-admin-api academy-admin Academy
  systemctl enable -q --now academy-portals.timer academy-portal-renew.timer academy-restore-check.timer academy-mail-relay.timer dnf-automatic.timer dnf-automatic-install.timer'
# Files: 40 in STORAGE_DIR (some in folders), the Git area, the C2PA files, the erasure log.
docker exec "$old" bash -c 'set -e; s=/var/lib/academy/storage
  mkdir -p "$s/ci-move/a/b" "$s/ci-move/c" /srv/academy-git/ci/repo.git /etc/academy/c2pa /var/lib/academy/erasure-log
  for i in $(seq 1 40); do d=$s/ci-move; [ $((i % 3)) = 0 ] && d=$s/ci-move/a/b; [ $((i % 5)) = 0 ] && d=$s/ci-move/c; head -c $((i * 997)) /dev/urandom > "$d/file-$i.bin"; done
  printf "ci-move\n" > /srv/academy-git/ci/repo.git/description
  head -c 256 /dev/urandom > /etc/academy/c2pa/signer.key && chmod 600 /etc/academy/c2pa/signer.key
  printf "{\"erased\": \"ci\"}\n" > /var/lib/academy/erasure-log/erasures.jsonl'
docker exec "$old" bash -c 'cd /var/lib/academy/storage && find . -type f -print0 | sort -z | xargs -0 sha256sum' > "$keys/old-files.sha256"
ok "old: settings, checkouts, units, $(wc -l < "$keys/old-files.sha256") files"
# Synthetic rows in a table of the portal's role, one value sealed as the API seals its secrets
# (AES-256-GCM, iv | tag | ciphertext, AAD "secret", KMS_MASTER_KEY): it opens after the move only if
# the database and that key came over together.
seal_hex() { K=$kms P=$1 node -e '
  const c = require("node:crypto"); const key = Buffer.from(process.env.K, "base64"); const iv = c.randomBytes(12);
  const x = c.createCipheriv("aes-256-gcm", key, iv); x.setAAD(Buffer.from("secret"));
  const body = Buffer.concat([x.update(process.env.P), x.final()]);
  process.stdout.write(Buffer.concat([iv, x.getAuthTag(), body]).toString("hex"));'; }
sealed=$(seal_hex "ci-move: sealed on the old server")
# The platform's Stripe keys as the console kept them before ADR 0442: sealed with the master key.
# After the move the portal's deploy reseals them with the console's own key (CK1…).
stripe_secret=$(seal_hex "sk_test_ci_move") stripe_webhook=$(seal_hex "whsec_ci_move")
su_sql >/dev/null <<SQL
set role academy_portal;
create table public.ci_move_check (id int primary key, note text not null, sealed bytea);
insert into public.ci_move_check (id, note) select i, 'row ' || i || ' ' || md5(i::text) from generate_series(1, 250) i;
update public.ci_move_check set sealed = decode('$sealed', 'hex') where id = 1;
insert into public.platform_stripe (secret_key, webhook_secret, key_hint, livemode)
values (decode('$stripe_secret', 'hex'), decode('$stripe_webhook', 'hex'), 'sk_test_…move', false);
reset role;
insert into public.maintenance_windows (starts_at, planned_end_at, reason, created_by, locked_at, locked_by)
values (now(), now() + interval '2 hours', 'CI: the move to the new servers', 'ci-move', now(), 'ci-move');
SQL
ok "old: 250 rows, a sealed value, the platform's Stripe keys sealed with the master key, a locked window"
counts_old=$(echo "select count(*) from public.ci_move_check;" | su_sql)
old_key=$(printf '%s\n' "$kms" | sha256sum | cut -c1-16)

echo "== old: academy-move export (copied by hand, as the administrator does)"
# age 1.3 or newer: academy-move seals every dump with a post-quantum key (console ADR 0032, portal ADR 0623). The
# release the fleet pins (its host/age-release.env), checked by its SHA-256, into the old and the web server.
age_version=1.3.2
age_sha256=cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10
curl -fsSL -o "$keys/age.tgz" "https://github.com/FiloSottile/age/releases/download/v$age_version/age-v$age_version-linux-amd64.tar.gz" &&
  echo "$age_sha256  $keys/age.tgz" | sha256sum -c - > /dev/null || { bad "age $age_version: download or checksum"; exit 1; }
put_age() { docker exec -i "$1" tar -xzf - -C /usr/local/bin --strip-components=1 age/age age/age-keygen < "$keys/age.tgz"; }
put_age "$old" && ok "old: age $age_version" || { bad "old: age"; exit 1; }
docker exec -i "$old" sh -c 'cat > /usr/local/sbin/academy-move && chmod 755 /usr/local/sbin/academy-move' < "$admin_src/deploy/academy-move"
if docker exec "$old" academy-move export --out /root/move > "$keys/export.log" 2>&1; then
  ok "old: academy-move export"
else
  tail -40 "$keys/export.log"; bad "old: academy-move export"; exit 1
fi
for u in Academy-api academy-admin-api Academy academy-portals.timer academy-portal-renew.timer academy-mail-relay.timer dnf-automatic.timer dnf-automatic-install.timer; do
  [ "$(docker exec "$old" systemctl is-active "$u" 2>&1)" != active ] && ok "old: $u stopped by the export" || bad "old: $u still active after the export"
done
mode=$(docker exec "$old" stat -c '%a %U' /root/move.key 2>&1 || true)
[ "$mode" = "600 root" ] && ok "old: the export's key: 600 root, beside the folder" || bad "old: move.key: $mode"
if grep -qF "$(docker exec "$old" cat /root/move.key)" "$keys/export.log"; then bad "the export's key in its output"; else ok "the export's key in no output"; fi
docker exec "$old" academy-move verify /root/move > "$keys/verify-old.log" 2>&1 && ok "old: academy-move verify" || { tail -10 "$keys/verify-old.log"; bad "old: academy-move verify"; }
manifest=$(docker exec "$old" cat /root/move/manifest.env || true)
mval() { printf '%s\n' "$manifest" | sed -n "s/^$1=//p" | tr -d '"'; }
[ "$(mval WINDOW_LOCKED)" = yes ] && ok "old: exported in a locked window" || bad "old: the manifest has no locked window"
case $(mval POSTGRES) in 16*) ok "old: exported from PostgreSQL $(mval POSTGRES)" ;; *) bad "old: the export's PostgreSQL: $(mval POSTGRES)" ;; esac
[ "$(mval SCHEMAS)" = "public admin site" ] && ok "old: the schemas public, admin and site" || bad "old: the manifest's schemas: $(mval SCHEMAS)"
for pair in "portal:$old_portal" "admin:$old_admin" "site:$old_site"; do
  [ "$(mval "COMMIT_${pair%%:*}")" = "$(git -C "${pair#*:}" rev-parse HEAD)" ] && ok "old: the ${pair%%:*} commit in the manifest" || bad "old: COMMIT_${pair%%:*} in the manifest: $(mval "COMMIT_${pair%%:*}")"
done
# The folder and, by its own way, the key to the portal's server.
docker exec "$old" tar -C /root -cf - move > "$keys/move.tar"
docker exec -i "$web" tar -C /root -xf - < "$keys/move.tar"
docker exec "$old" cat /root/move.key | docker exec -i "$web" sh -c 'umask 077; cat > /root/move.key'
rm -f "$keys/move.tar"

echo "== db: the provision"
provision_db "$db" "$db_ip" || exit 1
db_sql() { docker exec -i "$db" runuser -u postgres -- psql -d academy -XqtA -v ON_ERROR_STOP=1; }

echo "== web: the console, the portal and the website, each installed fresh from its checkout"
put_checkout "$web" "$root" /srv/Academy-portal || exit 1
put_checkout "$web" "$admin_src" /srv/Academy-admin || exit 1
put_checkout "$web" "$site_src" /srv/Academy || exit 1
admin_files "$web"
docker exec -i "$web" sh -c 'umask 077; cat > /root/portal.env' <<EOF
ROLES=portal
INSTALL_MODE=native
DB_HOST=$db_ip
DB_SSLMODE=verify-full
DB_CA_FILE=/etc/academy/db-ca.crt
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
REDIS_HOST=$db_ip
REDIS_PORT=6380
REDIS_TLS=yes
REDIS_PASSWORD=$(cat "$keys/redis")
PORTAL_HOST=portal.academy.test
BASE_DOMAIN=academy.test
API_HOST=api.academy.test
AUTO_UPDATES=no
CERT_EMAIL=ci@academy.test
MAIL_FROM="Academy CI <no-reply@academy.test>"
ALLOW_SIGNUP=false
MODULES=none
THIS_ADDR=$web_ip
PORTAL_ADDRS=$web_ip
DB_ADDRS=$db_ip
LAB_ADDRS=
ADMIN_SSH_FROM=
INSTALL_CI_TEST=yes
EOF
docker exec -i "$web" sh -c 'umask 077; cat > /root/admin.env' <<EOF
ADMIN_HOST=admin.academy.test
BASE_DOMAIN=academy.test
API_HOST=api.academy.test
CERT_EMAIL=ci@academy.test
ADMIN_FIRST_EMAIL=admin@academy.test
AUTO_UPDATES=no
DB_HOST=$db_ip
DB_SSLMODE=verify-full
DB_SSL_CA_FILE=/etc/academy/db-ca.crt
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
INSTALL_CI_TEST=yes
EOF
docker exec -i "$web" sh -c 'umask 077; cat > /root/site.env' <<EOF
SITE_HOST=academy.test
SITE_ALIASES=
CERT_EMAIL=ci@academy.test
AUTO_UPDATES=no
PORTAL_ENV=/etc/Academy-api.env
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
INSTALL_CI_TEST=yes
EOF
docker exec "$web" sh -c "printf '%s %s\n' '$web_ip' 'portal.academy.test api.academy.test admin.academy.test academy.test' >> /etc/hosts"
# The console first, alone (ADR 0449), then the portal on it, then the website.
for r in "admin /srv/Academy-admin" "portal /srv/Academy-portal" "site /srv/Academy"; do
  set -- $r
  if docker exec "${inst[@]}" -w "$2" "$web" bash ./install.sh --answers "/root/$1.env" > "$keys/install-$1.log" 2>&1; then
    ok "web: the $1's install.sh from its checkout"
  else
    tail -50 "$keys/install-$1.log"; bad "web: the $1's install.sh"; exit 1
  fi
done
web_key() { docker exec "$web" sh -c 'sed -n "s/^KMS_MASTER_KEY=//p" /etc/Academy-api.env | tail -1' | sha256sum | cut -c1-16; }
fresh_key=$(web_key)
[ "$fresh_key" != "$old_key" ] && ok "web: keys of its own before the import" || bad "web: the fresh install has the old key already"
# academy-move on the portal's server, from the console's checkout (it is the console's), as the administrator copies it.
docker exec "$web" install -m 755 /srv/Academy-admin/deploy/academy-move /usr/local/sbin/academy-move
put_age "$web" && ok "web: age $age_version" || { bad "web: age"; exit 1; }

echo "== web: academy-move import-db (over the network, with the admin access)"
mv_env=(-e PORTAL_ENV=/etc/Academy-api.env -e DB_ADMIN_USER=postgres -e DB_ADMIN_PASSWORD_FILE=/root/db-admin-password)
docker exec "$web" academy-move verify /root/move > /dev/null 2>&1 && ok "web: academy-move verify" || bad "web: academy-move verify"
if docker exec "${mv_env[@]}" "$web" academy-move import-db /root/move --key /root/move.key > "$keys/import-db.log" 2>&1; then
  ok "web: academy-move import-db (the row counts match the old server's)"
else
  tail -40 "$keys/import-db.log"; bad "web: academy-move import-db"; exit 1
fi
n=$(echo "select count(*) from public.ci_move_check;" | db_sql 2>&1 || true)
[ "$n" = "$counts_old" ] && ok "db: the old server's $n rows" || bad "db: ci_move_check: $n (old $counts_old)"
n=$(docker exec "$web" sh -c 'ls /var/backups/academy/move/db/*.dump.age 2>/dev/null | wc -l' || true)
[ "${n:-0}" -ge 3 ] && ok "web: the fresh schemas backed up before the import ($n sealed dumps)" || bad "web: the backups of the fresh schemas: $n"
n=$(docker exec "$web" sh -c 'find /var/backups/academy/move /root/move -name "*.dump" | wc -l' || true)
[ "${n:-1}" = 0 ] && ok "web: no plain dump anywhere (console ADR 0032)" || bad "web: $n plain dumps"

echo "== web: academy-move import-web, undo-web, import-web again"
import_web() {
  docker exec "$web" academy-move import-web /root/move --key /root/move.key > "$keys/import-web.log" 2>&1 || { tail -40 "$keys/import-web.log"; return 1; }
  if grep -qF "$(docker exec "$web" cat /root/move.key)" "$keys/import-web.log"; then echo "the key in import-web's output"; return 1; fi
}
storage_sums() { docker exec "$web" bash -c 's=$(sed -n "s/^STORAGE_DIR=//p" /etc/Academy-api.env | tail -1); cd "${s:-/var/lib/academy/storage}" && find . -type f -print0 | sort -z | xargs -0 -r sha256sum'; }
currents() { local r; for r in portal admin site; do printf '%s=%s ' "$r" "$(docker exec "$web" readlink "/opt/academy/$r/current" 2>/dev/null || true)"; done; }
setting_sum() { docker exec "$web" sh -c "sed -n 's/^$2=//p' $1 | tail -1" | sha256sum | cut -c1-16; }
before=$(currents)
if import_web; then ok "web: academy-move import-web (each file checked)"; else bad "web: academy-move import-web"; exit 1; fi
[ "$(web_key)" = "$old_key" ] && ok "web: the old server's KMS master key in the portal's settings" || bad "web: KMS_MASTER_KEY isn't the old server's"
[ "$(setting_sum /etc/Academy-api.env JWT_SECRET)" = "$(printf '%s\n' "$jwt" | sha256sum | cut -c1-16)" ] && ok "web: the old JWT_SECRET" || bad "web: JWT_SECRET isn't the old server's"
[ "$(setting_sum /etc/academy/admin/admin.env ADMIN_DATA_KEY)" = "$(printf '%s\n' "$admin_key" | sha256sum | cut -c1-16)" ] && ok "web: the old ADMIN_DATA_KEY in the console's settings" || bad "web: ADMIN_DATA_KEY isn't the old server's"
[ "$(setting_sum /etc/academy/site/site.env ASSISTANT_SEAL_KEY)" = "$(printf '%s\n' "$seal_key" | sha256sum | cut -c1-16)" ] && ok "web: the old ASSISTANT_SEAL_KEY in the website's settings" || bad "web: ASSISTANT_SEAL_KEY isn't the old server's"
id=$(docker exec "$web" sh -c 'ls -t /var/backups/academy/move | grep -v "^db$" | head -1' || true)
if docker exec "$web" academy-move undo-web "$id" > "$keys/undo.log" 2>&1; then ok "web: academy-move undo-web $id"; else tail -20 "$keys/undo.log"; bad "web: academy-move undo-web"; fi
[ "$(web_key)" = "$fresh_key" ] && ok "undo-web: the fresh key back" || bad "undo-web: KMS_MASTER_KEY isn't the fresh one"
[ "$(currents)" = "$before" ] && ok "undo-web: the releases on the switch again" || bad "undo-web: $(currents) instead of $before"
if storage_sums | grep -q 'ci-move/'; then bad "undo-web: the old server's files are still there"; else ok "undo-web: the files as before the import"; fi
sleep 1
if import_web; then ok "web: academy-move import-web again"; else bad "web: academy-move import-web again"; exit 1; fi
diff <(sort -k2 "$keys/old-files.sha256") <(storage_sums | sort -k2) > "$keys/files.diff" && ok "web: every file of the old server, the same SHA-256" || { head -10 "$keys/files.diff"; bad "web: the files differ from the old server's"; }

echo "== web: the updates from the checkouts, in import-web's order"
for step in "deploy/update.sh" "install.sh --db-setup" ; do
  grep -qF "$step" "$keys/import-web.log" && ok "import-web names $step among the next steps" || bad "import-web's next steps don't name $step"
done
step() { # name, folder, command …
  local name=$1 dir=$2
  shift 2
  if docker exec "${inst[@]}" -w "$dir" "$web" "$@" > "$keys/$name.log" 2>&1; then
    ok "web: $name"
  else
    tail -50 "$keys/$name.log"; bad "web: $name"
  fi
}
step "portal update" /srv/Academy-portal bash deploy/update.sh
grep -q 'console keys (rekey)' "$keys/portal update.log" && ok "the portal's update: the console's keys moved (rekey)" || bad "the portal's update: no 'console keys (rekey)' line"
step "console db-setup" /srv/Academy-admin bash ./install.sh --db-setup --answers /root/admin.env
step "console update" /srv/Academy-admin bash deploy/update.sh
step "website db-setup" /srv/Academy bash ./install.sh --db-setup --answers /root/site.env
step "website update" /srv/Academy bash deploy/update.sh
docker exec "$web" rm -f /root/db-admin-password
release_at "$web" /opt/academy/portal "$commit" portal
release_at "$web" /opt/academy/admin "$admin_commit" console
release_at "$web" /opt/academy/site "$site_commit" website
active "$web" Academy-api academy-portal academy-admin-api academy-admin Academy
http_code "$web" http://127.0.0.1:4000/readyz 200
http_code "$web" http://127.0.0.1:3001/login 200
http_code "$web" http://127.0.0.1:3002/login 200
http_code "$web" http://127.0.0.1:3010/ 200
for s in public admin site; do
  n=$(echo "select count(*) || ' ' || max(name) from $s.schema_migrations;" | db_sql 2>&1 || true)
  o=$(mval "MIGRATIONS_$s")
  if [[ ${n%% *} =~ ^[0-9]+$ ]] && [ "${n%% *}" -gt "${o:-0}" ]; then ok "db: $s migrated forward ($o on the old server, now $n)"; else bad "db: $s: $n (old $o)"; fi
done
n=$(echo "select count(*) from public.ci_move_check;" | db_sql 2>&1 || true)
[ "$n" = "$counts_old" ] && ok "db: the $n rows after the updates" || bad "db: ci_move_check after the updates: $n"
hex_sealed=$(echo "select encode(sealed, 'hex') from public.ci_move_check where id = 1;" | db_sql 2>&1 || true)
opened=$(docker exec -e "S=$hex_sealed" "$web" sh -c '. /etc/academy-portal-deploy.env && K=$(sed -n "s/^KMS_MASTER_KEY=//p" /etc/Academy-api.env | tail -1) "$ACADEMY_PATH/node" -e "
  const c = require(\"node:crypto\"); const key = Buffer.from(process.env.K, \"base64\"); const s = Buffer.from(process.env.S, \"hex\");
  const d = c.createDecipheriv(\"aes-256-gcm\", key, s.subarray(0, 12)); d.setAAD(Buffer.from(\"secret\")); d.setAuthTag(s.subarray(12, 28));
  process.stdout.write(Buffer.concat([d.update(s.subarray(28)), d.final()]).toString());"' 2>&1 || true)
[ "$opened" = "ci-move: sealed on the old server" ] && ok "web: the old server's sealed value opens with the portal's key" || bad "web: the sealed value: $opened"
# The console's side after the move (ADR 0442): its core role bypasses no row-level security, its
# policies are there, it reaches no organisation's keys or submissions, it holds the console's key
# and not the master key, and the platform's secrets are sealed with the console's key.
[ "$(echo "select rolbypassrls from pg_roles where rolname = 'academy_admin_core';" | db_sql 2>&1 || true)" = f ] &&
  ok "db: academy_admin_core bypasses no row-level security" || bad "db: academy_admin_core bypasses row-level security"
n=$(echo "select count(*) from pg_policies where policyname like 'console\_core\_%';" | db_sql 2>&1 || true)
[[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 0 ] && ok "db: the console's $n console_core_* policies" || bad "db: console_core_* policies: $n"
for t in tenant_keys assignment_submissions; do
  r=$(echo "select case when to_regclass('public.$t') is null then 'none' else (has_table_privilege('academy_admin_core', 'public.$t', 'select') or has_table_privilege('academy_admin_core', 'public.$t', 'insert') or has_table_privilege('academy_admin_core', 'public.$t', 'update') or has_table_privilege('academy_admin_core', 'public.$t', 'delete'))::text end;" | db_sql 2>&1 || true)
  case $r in false | none) ok "db: academy_admin_core has no rights on $t" ;; *) bad "db: academy_admin_core on $t: $r" ;; esac
done
# The shared keys in their files only (deploy/keys.sh, ADR 0481): none in the console's or the portal's settings.
admin_env=$(docker exec "$web" cat /etc/academy/admin/admin.env 2>/dev/null || true)
docker exec "$web" sh -c 'grep -q "^CONSOLE_KMS_KEY=." /etc/academy/keys/console-kms-key.env' && ! printf '%s\n' "$admin_env" | grep -q '^KMS_MASTER_KEY=' &&
  ok "web: the console's key file holds CONSOLE_KMS_KEY, its settings not the master key" || bad "web: CONSOLE_KMS_KEY in /etc/academy/keys, KMS_MASTER_KEY $(printf '%s\n' "$admin_env" | grep -c '^KMS_MASTER_KEY=') in admin.env"
docker exec "$web" sh -c 'grep -qE "^(CONSOLE_KMS_KEY|MAIL_SETTINGS_KEY)=" /etc/academy/admin/admin.env /etc/Academy-api.env' &&
  bad "web: a shared key in the console's or the portal's settings after the move" || ok "web: the shared keys only in /etc/academy/keys after the move"
admin_env=""
# (ADR 0459: the table is in the console's schema by now; the portal's reseal ran before the move)
stripe=$(echo "select encode(secret_key, 'hex') from platform.platform_stripe;" | db_sql 2>&1 || true)
case $stripe in 434b31*) ok "db: the platform's Stripe key sealed with the console's key (CK1)" ;; *) bad "db: platform_stripe.secret_key doesn't start with CK1" ;; esac
opened=$(docker exec -e "S=$stripe" "$web" sh -c '. /etc/academy-portal-deploy.env && K=$(sed -n "s/^CONSOLE_KMS_KEY=//p" /etc/academy/keys/console-kms-key.env | tail -1) "$ACADEMY_PATH/node" -e "
  const c = require(\"node:crypto\"); const key = Buffer.from(process.env.K, \"base64\"); const s = Buffer.from(process.env.S, \"hex\").subarray(3);
  const d = c.createDecipheriv(\"aes-256-gcm\", key, s.subarray(0, 12)); d.setAAD(Buffer.from(\"console-secret\")); d.setAuthTag(s.subarray(12, 28));
  process.stdout.write(Buffer.concat([d.update(s.subarray(28)), d.final()]).toString());"' 2>&1 || true)
[ "$opened" = sk_test_ci_move ] && ok "web: the console's key opens the old server's Stripe key" || bad "web: the Stripe key with the console's key: $opened"
moved=$(echo "select (select count(*) from pg_tables where schemaname = 'platform' and tablename in ('pricing_plans', 'pricing_costs', 'premium_settings', 'platform_settings', 'platform_operator', 'platform_legal_texts', 'legal_documents', 'legal_document_texts', 'platform_providers', 'platform_content_credentials_settings', 'beta_codes', 'maintenance_windows', 'maintenance_notices', 'maintenance_backups', 'portal_deploys', 'platform_jobs', 'platform_audit_log', 'lab_nodes', 'lab_node_joins')) || ':' || (select count(*) from pg_tables where schemaname = 'public' and tablename in ('platform_settings', 'maintenance_windows', 'beta_codes', 'lab_nodes')) || ':' || (select pg_get_userbyid(relowner) from pg_class where oid = 'platform.maintenance_windows'::regclass);" | db_sql 2>&1 || true)
[ "$moved" = "19:0:academy_admin" ] && ok "db: the old server's operator tables moved into the console's schema platform (ADR 0449)" || bad "db: the operator's tables after the move: $moved"
moved2=$(echo "select (select count(*) from pg_tables where schemaname = 'platform' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage')) || ':' || (select count(*) from pg_tables where schemaname = 'public' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage')) || ':' || (select count(*) from platform.platform_stripe);" | db_sql 2>&1 || true)
[ "$moved2" = "28:0:1" ] && ok "db: ADR 0459's 28 tables moved too, with the platform's Stripe row (ADR 0459)" || bad "db: ADR 0459's tables after the move: $moved2"
locked=$(echo "select count(*) from platform.maintenance_windows where reason = 'CI: the move to the new servers' and ended_at is null;" | db_sql 2>&1 || true)
[ "$locked" = 1 ] && ok "db: the old server's locked window came along" || bad "db: the window: $locked"
pw=$(cat "$keys/db-admin")
for log in "$keys"/*.log; do grep -qF "$pw" "$log" && bad "the admin password in $(basename "$log")"; done
pw=""

[ "$failed" = 0 ] || exit 1
echo "== The old server's data on the new servers (academy-move over the network): all checks passed"
