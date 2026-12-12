#!/usr/bin/env bash
# CI (.gitea/workflows/installer-e2e.yml, job e2e; ADR 0444): the installation end to end, as on the new
# servers, each repository from its own checkout, on fresh Debian 13 machines with systemd (privileged
# containers):
#   db      the database server as a provision: PostgreSQL 18 with pgvector and Redis, both over TLS,
#           an admin user (infra/ci/e2e-lib.sh provision_db). Nothing of ours on it.
#   console the console's checkout (its main, or the branch the workflow names) first, alone: the database, its schema platform, its key
#           and the operator's tables (ADR 0449), on the portal's machine;
#   portal  the portal's checkout (this commit) on top, install.sh with the database part over the network
#           (deploy/db/setup.sh, the admin password from a root file, deleted afterwards), the build here,
#           the runtime delivered to /opt/academy/portal, the live relay and the lab's door; then the
#           console's database part and settings once more, and the website's checkout (its main, or the branch named) with
#           its own install.sh on the same machine.
#   lab     a lab node in the private network (ADR 0213: TLS, no
#           tunnel): install.sh from the lab node's own checkout (its main, or the branch named; ADR 0497)
#           shows a pairing code; the console's
#           half of the pairing (Lab nodes, Add a node) hands it a join. The console assigns it python: it
#           builds and tests that image itself, then runs a learner's program under gVisor, queued as the API queues one.
# Checked: what runs, from where, its settings and their modes, the roles on the database server (the
# console's core role without BYPASSRLS, its policies, the website's roles), that the admin password is
# kept nowhere, the lab. The CI's test switch (install.sh ci_test_guard) skips only the DNS, Let's
# Encrypt and outgoing checks; it takes the answer and this job's environment together.
#   bash infra/ci/installer-e2e.sh <the console checkout> <the website checkout> <the lab node checkout>   (CI_NAME as in the workflow)
set -euo pipefail
: "${CI_NAME:?run from the CI workflow}"
admin_src=$(realpath "${1:?the console checkout}")
site_src=$(realpath "${2:?the website checkout}")
lab_src=$(realpath "${3:?the lab node checkout}")
root=$(git rev-parse --show-toplevel)
cd "$root"
failed=0
keys=$(mktemp -d)
# shellcheck source=infra/ci/e2e-lib.sh
. infra/ci/e2e-lib.sh
net="$CI_NAME-e2e" db="$CI_NAME-e2e-db" portal="$CI_NAME-e2e-portal" lab="$CI_NAME-e2e-lab"

cleanup() {
  if [ "$failed" != 0 ]; then
    echo "== Logs (portal)"
    docker exec "$portal" journalctl -u Academy-api -u academy-portal -u academy-admin-api -u academy-admin -u Academy --no-pager -n 80 2>&1 | tail -80 || true
    echo "== Logs (lab node)"
    docker exec "$lab" journalctl -u academy-lab-agent -u docker --no-pager -n 60 2>&1 | tail -60 || true
  fi
  docker rm -f "$db" "$portal" "$lab" >/dev/null 2>&1 || true
  docker volume rm -f "$portal-docker" "$portal-containerd" "$lab-docker" "$lab-containerd" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf "$keys"
}
trap cleanup EXIT

commit=$(git rev-parse HEAD) admin_commit=$(git -C "$admin_src" rev-parse HEAD) site_commit=$(git -C "$site_src" rev-parse HEAD)
echo "portal $commit, console $admin_commit, website $site_commit"

echo "== Machines (Debian 13 with systemd)"
machine_image
docker network create "$net" >/dev/null
start_machine "$net" "$db" db
start_machine "$net" "$portal" portal docker
start_machine "$net" "$lab" lab docker
db_ip=$(addr "$db") portal_ip=$(addr "$portal") lab_ip=$(addr "$lab")
echo "db $db_ip, portal $portal_ip, lab $lab_ip"
use_network "$db_ip" "$portal_ip" "$lab_ip"
wait_systemd "$db" "$portal" "$lab"
inner_docker "$portal"
inner_docker "$lab"
# The test's names point at the portal's machine (its installers check them; certbot can't reach them).
docker exec "$portal" sh -c "printf '%s %s\n' '$portal_ip' 'portal.academy.test api.academy.test admin.academy.test academy.test www.academy.test relay.academy.test' >> /etc/hosts"

echo "== db: the provision"
provision_db "$db" "$db_ip" || exit 1
psql_db() { docker exec -i "$db" runuser -u postgres -- psql -d academy -XqtA -v ON_ERROR_STOP=1; }
q() { echo "$1" | psql_db 2>&1 || true; }

echo "== The checkouts on the portal's machine, as an administrator clones them"
put_checkout "$portal" "$root" /srv/Academy-portal || exit 1
put_checkout "$portal" "$admin_src" /srv/Academy-admin || exit 1
put_checkout "$portal" "$site_src" /srv/Academy || exit 1
admin_files "$portal"

echo "== The console first: install.sh from its checkout, without a portal (ADR 0449)"
docker exec -i "$portal" sh -c 'umask 077; cat > /root/admin.env' <<EOF
ADMIN_HOST=admin.academy.test
BASE_DOMAIN=academy.test
API_HOST=api.academy.test
CERT_EMAIL=ci@academy.test
ADMIN_FIRST_EMAIL=admin@academy.test
AUTO_UPDATES=no
DB_HOST=$db_ip
DB_PORT=5432
DB_NAME=academy
DB_SSLMODE=verify-full
DB_SSL_CA_FILE=/etc/academy/db-ca.crt
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
THIS_ADDR=$portal_ip
PORTAL_ADDRS=$portal_ip
WEB_ADDRS=$portal_ip
DB_ADDRS=$db_ip
LAB_ADDRS=$lab_ip
ADMIN_SSH_FROM=
INSTALL_CI_TEST=yes
EOF
if docker exec "${inst[@]}" -w /srv/Academy-admin "$portal" bash ./install.sh --answers /root/admin.env > "$keys/install-admin.log" 2>&1; then
  ok "console: install.sh from its checkout, before the portal"
else
  tail -60 "$keys/install-admin.log"; bad "console: install.sh"
fi
grep -q "== The admin console is installed" "$keys/install-admin.log" && ok "admin: \"The admin console is installed\"" || bad "admin: no \"The admin console is installed\" line"
warnings "$keys/install-admin.log" "console: install.sh"
release_at "$portal" /opt/academy/admin "$admin_commit" console
active "$portal" academy-admin-api academy-admin
http_code "$portal" http://127.0.0.1:3002/login 200
# The 20 tables of ADR 0449 less platform_mail_relay (the console's ADR 0003; its later migrations may add more).
OPERATOR_TABLES="'pricing_plans', 'pricing_costs', 'premium_settings', 'platform_settings', 'platform_operator', 'platform_legal_texts', 'legal_documents', 'legal_document_texts', 'platform_providers', 'platform_content_credentials_settings', 'beta_codes', 'maintenance_windows', 'maintenance_notices', 'maintenance_backups', 'portal_deploys', 'platform_jobs', 'platform_audit_log', 'lab_nodes', 'lab_node_joins'"
n=$(q "select count(*) from pg_tables where schemaname = 'platform' and tablename in ($OPERATOR_TABLES)")
[ "$n" = 19 ] && ok "db: the console's schema platform with the operator's 19 tables" || bad "db: platform has $n of the operator's 19 tables"
[ "$(q "select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'platform'")" = academy_admin ] && ok "db: platform belongs to academy_admin" || bad "db: platform's owner: $(q "select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'platform'")"
[ "$(q "select value::text from platform.platform_settings where key = 'betaMode'")" = true ] && ok "db: the beta mode on before any portal (the closed start)" || bad "db: betaMode $(q "select value from platform.platform_settings where key = 'betaMode'")"
[ "$(q "select to_regclass('public.schema_migrations') is null")" = t ] && ok "db: no portal yet" || bad "db: the portal's tables are there before its install"
# The shared keys, each in one root-only file the console made (deploy/keys.sh, ADR 0481), no copy in its settings.
for k in CONSOLE_KMS_KEY:console-kms-key MAIL_SETTINGS_KEY:mail-settings-key; do
  f=/etc/academy/keys/${k#*:}.env
  [ "$(docker exec "$portal" sh -c "sed -n 's/^${k%%:*}=//p' $f | tail -1 | base64 -d 2>/dev/null | wc -c" 2>/dev/null || true)" = 32 ] &&
    ok "console: made ${k%%:*} in $f" || bad "console: no ${k%%:*} of 32 bytes in $f"
  mode=$(docker exec "$portal" stat -c '%a %U' "$f" 2>&1 || true)
  [ "$mode" = "600 root" ] && ok "$f: 600 root" || bad "$f: $mode"
done
docker exec "$portal" sh -c 'grep -qE "^(CONSOLE_KMS_KEY|MAIL_SETTINGS_KEY)=" /etc/academy/admin/admin.env' &&
  bad "console: a shared key in admin.env (the key files are the one source)" || ok "console: no shared key in admin.env"
# The key as the key file has it, for the comparisons below (never printed).
key_of() { docker exec "$portal" sh -c "sed -n 's/^$1=//p' /etc/academy/keys/$2.env | tail -1"; }
# The installation-wide tools are the console's (ADR 0449): roles.env, the firewall tool, the host probe.
roles=$(docker exec "$portal" cat /etc/academy/roles.env 2>/dev/null || true)
printf '%s\n' "$roles" | grep -qx 'ACADEMY_ROLES="admin"' && printf '%s\n' "$roles" | grep -qx "ADMIN_ADDRS=\"$portal_ip\"" &&
  ok "console: roles.env with its role and address" || bad "console: roles.env: $(printf '%s' "$roles" | grep -E '^(ACADEMY_ROLES|ADMIN_ADDRS)=' | tr '\n' ' ')"
[[ "$(docker exec "$portal" /usr/local/sbin/academy-network version 2>/dev/null || true)" =~ ^[0-9]+$ ]] &&
  ok "console: academy-network in /usr/local/sbin" || bad "console: no academy-network in /usr/local/sbin"
# The limits' tools exist in both repositories, byte for byte: the console's copy is the source for its hosts, the portal's
# for media and TURN servers, which have no console (the console's ADR 0007; lab nodes have their own copies, checked below).
for f in sizing.sh provision.sh data-dir.sh nginx-catch-all.sh academy-network host-probe/install.sh; do
  cmp -s "deploy/$f" "$admin_src/deploy/$f" && ok "the shared tools: deploy/$f is the console's, byte for byte" ||
    bad "deploy/$f differs from the console's copy: copy the newer one over the other, in both repositories (they must be identical)"
done
# The database questions of --db-setup, the installers' answers and the shared keys are one file each in all three
# repositories, byte for byte (the console's is the source, ADR 0481).
for f in db/ask.sh answers.sh keys.sh; do
  cmp -s "deploy/$f" "$admin_src/deploy/$f" && ok "the shared installer files: deploy/$f is the console's, byte for byte" ||
    bad "deploy/$f differs from the console's copy: copy the console's over the portal's (the console's is the source)"
  if [ -f "$site_src/deploy/$f" ]; then
    cmp -s "$site_src/deploy/$f" "$admin_src/deploy/$f" && ok "the shared installer files: the website's deploy/$f is the console's, byte for byte" ||
      bad "the website's deploy/$f differs from the console's copy: copy the console's over the website's"
  fi
done
# What the console alone has put on the server (the console's ADR 0005, 0007): its commands and libraries, the limits of
# this machine, the writer of the maintenance page's state, before any portal is there.
for f in /usr/local/sbin/academy-maintenance /usr/local/sbin/academy-restore-check /usr/local/lib/academy/sizing.sh   /usr/local/lib/academy/provision.sh /usr/local/lib/academy/restore-check.sh /etc/academy/sizing.env; do
  docker exec "$portal" test -s "$f" && ok "console alone: $f" || bad "console alone: no $f"
done
docker exec "$portal" test -x /usr/local/sbin/academy-maintenance && ok "console alone: academy-maintenance is executable" || bad "console alone: academy-maintenance is not executable"
docker exec "$portal" sh -c 'systemctl is-enabled academy-maintenance-state.timer >/dev/null 2>&1' && ok "console alone: the maintenance page's state timer is enabled" ||
  bad "console alone: academy-maintenance-state.timer is not enabled"
active "$portal" prometheus-node-exporter

echo "== portal: install.sh from its checkout, on the console"
docker exec -i "$portal" sh -c 'umask 077; cat > /root/portal.env' <<EOF
ROLES=portal
INSTALL_MODE=native
DB_HOST=$db_ip
DB_PORT=5432
DB_NAME=academy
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
# The live relay is mandatory (ADR 0334); lab for the lab node (on another machine,
# through the door); the others need the internet (LiveKit, Docling …).
MODULES="relay lab"
LAB_NODES=internal
THIS_ADDR=$portal_ip
PORTAL_ADDRS=$portal_ip
DB_ADDRS=$db_ip
LAB_ADDRS=$lab_ip
ADMIN_SSH_FROM=
# The CI's test switch: only with ACADEMY_INSTALL_CI_TEST=1 and GITEA_ACTIONS=true beside it.
INSTALL_CI_TEST=yes
EOF
if docker exec "${inst[@]}" -w /srv/Academy-portal "$portal" bash ./install.sh --answers /root/portal.env > "$keys/install-portal.log" 2>&1; then
  ok "portal: install.sh from its checkout"
else
  tail -60 "$keys/install-portal.log"; bad "portal: install.sh"
fi
warnings "$keys/install-portal.log" "portal: install.sh"

echo "== portal: checks"
release_at "$portal" /opt/academy/portal "$commit" portal
active "$portal" Academy-api academy-portal academy-relay
http_code "$portal" http://127.0.0.1:4000/readyz 200
http_code "$portal" http://127.0.0.1:3001/login 200
http_code "$portal" http://127.0.0.1:4180/health 200
docker exec "$portal" curl -s --max-time 10 http://127.0.0.1:4000/readyz | grep -q "$commit" && ok "/readyz names $commit" || bad "/readyz doesn't name $commit"
docker exec "$portal" test -f /opt/academy/portal/current/.release/manifest.json && ok "the runtime's manifest is in place" || bad "no .release/manifest.json in current"
for p in apps/api/src apps/api/test docs .gitea; do
  docker exec "$portal" test -e "/opt/academy/portal/current/$p" && bad "the runtime has $p" || ok "the runtime has no $p"
done
n=$(q "select count(*) from public.schema_migrations")
[[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 0 ] && ok "db: $n migrations applied" || bad "db: schema_migrations: $n"
# The portal's own role passes row level security by design (deploy/db/database-role.sql), but isn't a
# superuser; the relay's role has neither, and there is no monitor role any more (the console reads
# the ops_* views with its core role, its ADR 0001).
[ "$(q "select rolsuper::text || rolbypassrls::text from pg_roles where rolname = 'academy_portal'")" = falsetrue ] &&
  ok "db: academy_portal, no superuser (BYPASSRLS as database-role.sql gives it)" || bad "db: academy_portal: $(q "select rolsuper, rolbypassrls from pg_roles where rolname = 'academy_portal'")"
[ "$(q "select count(*) from pg_roles where rolname = 'academy_monitor'")" = 0 ] && ok "db: no academy_monitor" || bad "db: academy_monitor is made again"
for r in academy_relay; do
  [ "$(q "select rolsuper::text || rolbypassrls::text from pg_roles where rolname = '$r'")" = falsefalse ] &&
    ok "db: $r, neither superuser nor BYPASSRLS" || bad "db: $r: $(q "select rolsuper, rolbypassrls from pg_roles where rolname = '$r'")"
done
envf=$(docker exec "$portal" cat /etc/Academy-api.env || true)
printf '%s\n' "$envf" | grep -q "^DATABASE_URL=postgres://academy_portal:.*@$db_ip:5432/academy?sslmode=verify-full$" && ok "API: the database on db over TLS" || bad "API's DATABASE_URL"
printf '%s\n' "$envf" | grep -q "^REDIS_URL=rediss://:.*@$db_ip:6380$" && ok "API: Redis on db over TLS" || bad "API's REDIS_URL"
printf '%s\n' "$envf" | grep -qx "DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt" && ok "API: the db CA for its database client" || bad "API's DATABASE_SSL_CA_FILE"
master=$(printf '%s\n' "$envf" | sed -n 's/^KMS_MASTER_KEY=//p') console_key=$(key_of CONSOLE_KMS_KEY console-kms-key)
[ "$(printf '%s' "$console_key" | base64 -d 2>/dev/null | wc -c)" = 32 ] && [ "$(printf '%s' "$master" | base64 -d 2>/dev/null | wc -c)" = 32 ] && [ "$console_key" != "$master" ] &&
  ok "API: KMS_MASTER_KEY beside the console's key file, 32 bytes each, not the same" || bad "API's KMS_MASTER_KEY / the console's key file"
# No copy of a shared key in the API's settings: its unit reads the key files after them (ADR 0481).
printf '%s\n' "$envf" | grep -qE '^(CONSOLE_KMS_KEY|MAIL_SETTINGS_KEY)=' && bad "API: a shared key in /etc/Academy-api.env" || ok "API: no shared key in its settings"
files=$(docker exec "$portal" systemctl show -p EnvironmentFiles --value Academy-api 2>/dev/null | awk '{print $1}' | tr '\n' ' ' || true)
[ "$files" = "/etc/Academy-api.env /etc/academy/keys/console-kms-key.env /etc/academy/keys/mail-settings-key.env " ] &&
  ok "API's unit: its settings, then both key files" || bad "API's unit reads: $files"
# The running API has both keys, the key files' (compared, never printed).
pid=$(docker exec "$portal" systemctl show -p MainPID --value Academy-api 2>/dev/null || true)
for k in CONSOLE_KMS_KEY:console-kms-key MAIL_SETTINGS_KEY:mail-settings-key; do
  [ -n "$pid" ] && [ "$(docker exec "$portal" sh -c "tr '\\0' '\\n' < /proc/$pid/environ | sed -n 's/^${k%%:*}=//p'" 2>/dev/null | sha256sum)" = "$(key_of "${k%%:*}" "${k#*:}" | sha256sum)" ] &&
    ok "API: runs with ${k%%:*} from its key file" || bad "API: ${k%%:*} in its process isn't its key file's"
done
envf="" master=""
grep -q "console keys (rekey)" "$keys/install-portal.log" && ok "the migrations ran the console's keys step (console keys: rekey)" || bad "no 'console keys (rekey)' line in the install's log"
for f in /etc/Academy-api.env:640 /etc/academy/portal/db-roles.env:600 /etc/academy/portal/database.env:600 /etc/academy/relay.env:600; do
  mode=$(docker exec "$portal" stat -c '%a %U' "${f%:*}" 2>&1 || true)
  [ "$mode" = "${f##*:} root" ] && ok "${f%:*}: ${f##*:} root" || bad "${f%:*}: $mode"
done
relay=$(docker exec "$portal" cat /etc/academy/relay.env 2>/dev/null || true)
printf '%s\n' "$relay" | grep -q "^RELAY_DATABASE_URL=postgres://academy_relay:.*@$db_ip:" &&
  printf '%s\n' "$relay" | grep -qx "RELAY_DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt" &&
  printf '%s\n' "$relay" | grep -q '^RELAY_NODE_KEY=.' && ok "relay.env: db over TLS with its CA, a node key" ||
  bad "relay.env: $(printf '%s\n' "$relay" | sed 's/=.*/=…/' | tr '\n' ' ')"
relay=""
n=$(docker exec "$portal" sh -c 'ls /var/backups/academy/portal/*.dump 2>/dev/null | wc -l' || true)
[ "${n:-0}" -ge 1 ] && ok "the dump before the first migrations in /var/backups/academy/portal" || bad "no dump in /var/backups/academy/portal"
out=$(docker exec "${inst[@]}" -w /srv/Academy-portal "$portal" bash deploy/update.sh 2>&1 || true)
case $out in *"already running"*) ok "deploy/update.sh again: already running, healthy" ;; *) bad "deploy/update.sh again: $(printf '%s' "$out" | tail -3 | tr '\n' ' ')" ;; esac
case $out in *"Deploying ${commit:0:7} "*) ok "deploy/update.sh says first what it deploys" ;; *) bad "deploy/update.sh: no \"Deploying ${commit:0:7} …\" line" ;; esac

echo "== portal: deploy/update.sh never pulls, and stops at a key that differs (ADR 0481)"
# origin moves on (a commit pushed from another clone): the checkout is behind, and the update stops without pulling.
docker exec "$portal" sh -c 'rm -rf /root/ahead && git clone -q --branch main /root/git/Academy-portal.git /root/ahead && cd /root/ahead &&
  git -c user.email=ci@academy.test -c user.name=CI commit -q --allow-empty -m "CI: origin moves on" && git push -q origin HEAD:main' >/dev/null 2>&1 ||
  bad "the bare repository could not move on"
# deploy/update.sh never fetches (the owner, 28.11.2026): origin/main is what the administrator's git fetch or pull
# left in the checkout. Fetched here without the merge, so the checkout is behind it.
docker exec "$portal" git -C /srv/Academy-portal fetch -q origin || bad "the checkout could not fetch"
out=$(docker exec "${inst[@]}" -w /srv/Academy-portal "$portal" bash deploy/update.sh 2>&1) && bad "deploy/update.sh went on behind origin/main" ||
  case $out in *"this checkout is 1 commits behind origin/main: git pull first"*) ok "deploy/update.sh stops when the checkout is behind origin/main" ;; *) bad "deploy/update.sh behind origin/main: $(printf '%s' "$out" | tail -2 | tr '\n' ' ')" ;; esac
[ "$(docker exec "$portal" git -C /srv/Academy-portal rev-parse HEAD)" = "$commit" ] &&
  [ "$(docker exec "$portal" git -C /srv/Academy-portal symbolic-ref HEAD)" = refs/heads/main ] &&
  ok "deploy/update.sh pulled nothing: main is where it was" || bad "deploy/update.sh moved the checkout"
docker exec "$portal" sh -c "git -C /root/git/Academy-portal.git update-ref refs/heads/main $commit && git -C /srv/Academy-portal fetch -q origin && rm -rf /root/ahead" ||
  bad "the bare repository could not go back"
# A copy of a shared key in the API's settings that differs from its file stops the update; the copy stays.
docker exec "$portal" sh -c "printf 'MAIL_SETTINGS_KEY=%s\n' \"\$(openssl rand -base64 32)\" >> /etc/Academy-api.env"
out=$(docker exec "${inst[@]}" -w /srv/Academy-portal "$portal" bash deploy/update.sh 2>&1) && bad "deploy/update.sh went on with a key that differs" ||
  case $out in *"MAIL_SETTINGS_KEY in /etc/Academy-api.env differs from /etc/academy/keys/mail-settings-key.env"*) ok "deploy/update.sh stops at a copy of a key that differs" ;; *) bad "deploy/update.sh, a key that differs: $(printf '%s' "$out" | tail -2 | tr '\n' ' ')" ;; esac
docker exec "$portal" sed -i '/^MAIL_SETTINGS_KEY=/d' /etc/Academy-api.env
# A second --db-setup with nothing but the admin password's file: every answer from /etc/academy/answers.env.
docker exec "$portal" sh -c 'grep -q "^DB_HOST=" /etc/academy/answers.env && ! grep -qiE "PASSWORD|_KEY=" /etc/academy/answers.env' &&
  ok "/etc/academy/answers.env: the installers' answers, no secrets" || bad "/etc/academy/answers.env: no DB_HOST, or a secret in it"
if docker exec "${direct[@]}" -e DB_ADMIN_PASSWORD_FILE=/root/db-admin-password -w /srv/Academy-portal "$portal" bash ./install.sh --db-setup < /dev/null > "$keys/portal-db-setup.log" 2>&1; then
  ok "portal: install.sh --db-setup again, its answers from answers.env"
else
  tail -20 "$keys/portal-db-setup.log"; bad "portal: install.sh --db-setup with the answers of before"
fi
grep -qF "$db_ip" "$keys/portal-db-setup.log" || grep -q "roles: academy_portal" "$keys/portal-db-setup.log" || bad "portal: --db-setup's log names neither the database nor its roles"
http_code "$portal" http://127.0.0.1:4000/readyz 200

echo "== The console after the portal: its database part and the portal's settings again"
if docker exec "${inst[@]}" -w /srv/Academy-admin "$portal" bash ./install.sh --db-setup --answers /root/admin.env > "$keys/admin-db-setup.log" 2>&1 &&
   docker exec "${inst[@]}" -w /srv/Academy-admin "$portal" bash ./install.sh --portal-settings --answers /root/admin.env > "$keys/admin-portal-settings.log" 2>&1; then
  ok "console: install.sh --db-setup and --portal-settings after the portal"
else
  tail -n 40 "$keys/admin-db-setup.log"; tail -n 40 "$keys/admin-portal-settings.log" 2>/dev/null || true; bad "console: --db-setup / --portal-settings after the portal"
fi
[ "$(q "select count(*) from pg_tables where schemaname = 'public' and tablename in ('platform_settings', 'platform_jobs', 'lab_nodes', 'beta_codes')")" = 0 ] &&
  ok "db: the portal kept no copies of the operator's tables" || bad "db: the operator's tables in public too"
[ "$(q "select (select count(*) from pg_tables where schemaname = 'public' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage'))::text || ':' || (select count(*) from pg_tables where schemaname = 'platform' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage'))::text")" = 0:28 ] &&
  ok "db: ADR 0459's 28 operator tables (payment providers, DeepL, Slack, mascot, proxies, retention, models ...) are the console's only (ADR 0459)" || bad "db: ADR 0459's tables: public:platform = $(q "select (select count(*) from pg_tables where schemaname = 'public' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage'))::text || ':' || (select count(*) from pg_tables where schemaname = 'platform' and tablename in ('platform_stripe', 'platform_stripe_state', 'platform_mollie', 'platform_mangopay', 'platform_adyen', 'platform_viva', 'platform_marketplace', 'marketplace_tax_rates', 'platform_deepl', 'platform_slack', 'platform_mascot', 'platform_mascot_files', 'platform_proxies', 'platform_proxy_settings', 'platform_proxy_uses', 'platform_retention_plan', 'platform_retention_runs', 'platform_content_credentials_samples', 'companion_models', 'companion_catalog_keys', 'companion_catalog_state', 'companion_policy_profiles', 'companion_model_cleanup', 'commons_trust_list', 'commons_api_sources', 'search_connections', 'course_features', 'search_usage'))::text")"
[ "$(q "select pg_has_role('academy_portal', 'academy_platform_reader', 'member') and pg_has_role('academy_app', 'academy_platform_writer', 'member')")" = t ] &&
  ok "db: the portal's roles read and write back through the console's roles" || bad "db: the portal's roles lack academy_platform_reader/writer"
[ "$(q "select has_table_privilege('academy_portal', 'platform.platform_operator', 'update')::text || has_column_privilege('academy_portal', 'platform.beta_codes', 'used_at', 'update')::text")" = falsetrue ] &&
  ok "db: the portal can't change the operator's data, and redeems beta codes" || bad "db: the portal's rights on platform"
# One source per key (ADR 0481): after the console's runs, still no copy in either application's settings.
docker exec "$portal" sh -c 'grep -qE "^(CONSOLE_KMS_KEY|MAIL_SETTINGS_KEY)=" /etc/Academy-api.env /etc/academy/admin/admin.env' &&
  bad "a shared key in the portal's or the console's settings again" || ok "the shared keys only in /etc/academy/keys"
[ "$(key_of CONSOLE_KMS_KEY console-kms-key)" = "$console_key" ] && ok "the console's CONSOLE_KMS_KEY is the one the portal started with" || bad "CONSOLE_KMS_KEY changed"
pk="" ck=""
roles=$(docker exec "$portal" cat /etc/academy/roles.env 2>/dev/null || true)
printf '%s\n' "$roles" | grep -qx 'ACADEMY_ROLES="admin portal"' && printf '%s\n' "$roles" | grep -qx "ADMIN_ADDRS=\"$portal_ip\"" &&
  ok "portal: roles.env with the console's role and address kept, its own added" || bad "portal: roles.env: $(printf '%s' "$roles" | grep -E '^(ACADEMY_ROLES|ADMIN_ADDRS)=' | tr '\n' ' ')"
pk="" ck=""
http_code "$portal" http://127.0.0.1:3002/login 200

echo "== The website: install.sh from its checkout"
docker exec -i "$portal" sh -c 'umask 077; cat > /root/site.env' <<EOF
SITE_HOST=academy.test
SITE_ALIASES="www.academy.test"
CERT_EMAIL=ci@academy.test
AUTO_UPDATES=no
PORTAL_ENV=/etc/Academy-api.env
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
INSTALL_CI_TEST=yes
EOF
if docker exec "${inst[@]}" -w /srv/Academy "$portal" bash ./install.sh --answers /root/site.env > "$keys/install-site.log" 2>&1; then
  ok "website: install.sh from its checkout"
else
  tail -60 "$keys/install-site.log"; bad "website: install.sh"
fi
grep -q "== The website is installed" "$keys/install-site.log" && ok "site: \"The website is installed\"" || bad "site: no \"The website is installed\" line"
warnings "$keys/install-site.log" "website: install.sh"
release_at "$portal" /opt/academy/site "$site_commit" website
active "$portal" Academy
http_code "$portal" http://127.0.0.1:3010/ 200

echo "== The console's and the website's side"
sites=$(docker exec "$portal" nginx -T 2>/dev/null || true)
for host in portal.academy.test admin.academy.test academy.test; do
  printf '%s\n' "$sites" | grep -qE "server_name[^;]*[[:space:]]${host//./[.]}([[:space:]]|;)" && ok "nginx has a site for $host" || bad "nginx has no site for $host"
done
for schema in admin site; do
  n=$(q "select count(*) from information_schema.tables where table_schema = '$schema'")
  [[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 0 ] && ok "db: the $schema schema has $n tables" || bad "db: the $schema schema: $n"
done
# The console's core role without BYPASSRLS, with its policies, closed to the organisations' data keys,
# its other role without rights on the schema public; the console's settings with its own key and
# without the portal's master key (ADR 0442).
adminf=$(docker exec "$portal" cat /etc/academy/admin/admin.env 2>/dev/null || true)
core=$(printf '%s\n' "$adminf" | sed -n 's|^CORE_DATABASE_URL=postgres://\([a-z_]*\):.*|\1|p')
own=$(printf '%s\n' "$adminf" | sed -n 's|^DATABASE_URL=postgres://\([a-z_]*\):.*|\1|p')
[ -n "$core" ] && [ "$(q "select rolbypassrls::text || rolsuper::text from pg_roles where rolname = '$core'")" = falsefalse ] &&
  ok "db: the console's core role $core has neither BYPASSRLS nor superuser" || bad "db: core role '$core': $(q "select rolbypassrls, rolsuper from pg_roles where rolname = '$core'")"
n=$(q "select count(*) from pg_policies where schemaname = 'public' and policyname like 'console\_core\_%' and '$core' = any(roles)")
[[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 20 ] && ok "db: $n policies of the console's core role" || bad "db: the console's policies: $n"
[ "$(q "select has_table_privilege('$core', 'public.tenant_keys', 'select')")" = f ] && ok "db: tenant_keys closed to the console" || bad "db: the console may read tenant_keys"
[ -n "$own" ] && [ "$(q "select has_schema_privilege('$own', 'public', 'usage')")" = f ] && ok "db: the console's role $own has no usage on the schema public" || bad "db: the console's role '$own' on the schema public"
printf '%s\n' "$adminf" | grep -q '^CONSOLE_KMS_KEY=' && bad "console: a copy of CONSOLE_KMS_KEY in its settings" || ok "console: CONSOLE_KMS_KEY only in its key file"
printf '%s\n' "$adminf" | grep -q '^KMS_MASTER_KEY=' && bad "console: the portal's KMS_MASTER_KEY is in its settings" || ok "console: no KMS_MASTER_KEY in its settings"
adminf="" console_key=""
n=$(q "select count(*) || ' ' || count(*) filter (where rolsuper or rolbypassrls) from pg_roles where rolname like 'academy\\_site%'")
case $n in "0 "* | *" "[1-9]*) bad "db: the website's roles (how many, of them superuser or BYPASSRLS): $n" ;; *) ok "db: the website's ${n%% *} roles, none superuser or BYPASSRLS" ;; esac
[ "$(q "select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'site'")" = academy_site_owner ] && ok "db: the schema site owned by academy_site_owner" || bad "db: the schema site's owner: $(q "select pg_get_userbyid(nspowner) from pg_namespace where nspname = 'site'")"
for f in /etc/academy/admin/admin.env /etc/academy/admin/deploy.env /etc/academy/site/site.env /etc/academy/site/owner.env /etc/academy/site/deploy.env; do
  mode=$(docker exec "$portal" stat -c '%a %U' "$f" 2>&1 || true)
  case $mode in "600 root" | "640 root") ok "$f: $mode" ;; *) bad "$f: $mode" ;; esac
done

echo "== The admin password: kept nowhere"
docker exec "$portal" rm -f /root/db-admin-password
pw=$(cat "$keys/db-admin")
for log in "$keys"/install-*.log; do
  grep -qF "$pw" "$log" && bad "the admin password in $(basename "$log")" || ok "no admin password in $(basename "$log")"
done
if printf '%s' "$pw" | docker exec -i "$portal" sh -c 'read -r p; grep -rlsF --exclude-dir=node_modules -- "$p" /etc /root /var/log /var/lib/academy /var/backups /opt/academy 2>/dev/null' | grep -q .; then
  bad "the admin password in a file on the portal's machine"
else
  ok "the admin password in no file on the portal's machine (/etc, /root, /var/log, /var/lib/academy, /var/backups, /opt/academy)"
fi
pw=""
docker exec "$portal" sh -c 'grep -rl "INSTALL_CI_TEST" /etc 2>/dev/null' | grep -q . && bad "the CI switch in a settings file" || ok "the CI switch kept nowhere"

echo "== The lab node: in the private network, through the portal's door with TLS"
# The door on the portal: the lab CA's key root's only, nginx on its private address, no registry and no
# join file of before (nodes pair with the console and build their images themselves, ADR 0492/0493).
mode=$(docker exec "$portal" stat -c '%a %U' /etc/academy/lab-ca/ca.key 2>&1 || true)
[ "$mode" = "600 root" ] && ok "the lab CA's key: 600 root" || bad "the lab CA's key: $mode"
docker exec "$portal" test -e /etc/academy/lab-join.env && bad "a lab-join.env on the portal" || ok "no lab-join.env (nodes pair)"
docker exec "$portal" docker inspect academy-registry >/dev/null 2>&1 && bad "an image registry on the portal" || ok "no image registry on the portal"
door=$(docker exec "$portal" sed -n 's/^LAB_DOOR_URL=//p' /etc/Academy-api.env 2>/dev/null | tail -1 || true)
[ "$door" = "https://$portal_ip:4443" ] && ok "the API knows its door: $door" || bad "LAB_DOOR_URL in the API's settings: $door"
ca_file=$(docker exec "$portal" sed -n 's/^LAB_DOOR_CA_FILE=//p' /etc/Academy-api.env 2>/dev/null | tail -1 || true)
docker exec "$portal" cat "${ca_file:-/nonexistent}" > "$keys/lab-ca.crt" 2>/dev/null || true
grep -q 'BEGIN CERTIFICATE' "$keys/lab-ca.crt" && ok "the lab CA's certificate: $ca_file" || bad "no lab CA certificate at LAB_DOOR_CA_FILE ($ca_file)"
docker exec -i "$lab" sh -c 'cat > /root/lab-ca.crt' < "$keys/lab-ca.crt"
listen=$(docker exec "$portal" ss -Hltn 2>/dev/null | awk '{print $4}' | grep -E ':(5000|4443)$' | sort -u || true)
if printf '%s\n' "$listen" | grep -qx "$portal_ip:4443" && ! printf '%s\n' "$listen" | grep -qE ':5000$'; then
  ok "the door on $portal_ip:4443, nothing on 5000"
else
  bad "listening on 5000/4443: $(printf '%s' "$listen" | tr '\n' ' ')"
fi
# What the door lets through, seen from the node's machine, with the lab CA only.
door_code() { docker exec "${direct[@]}" "$lab" curl -s --cacert /root/lab-ca.crt -o /dev/null -w '%{http_code}' --max-time 10 "$@" || true; }
code=$(door_code "$door/v2/")
[ "$code" = 404 ] && ok "door: no registry behind it (404)" || bad "door: /v2/ answers $code"
code=$(door_code "$door/")
[ "$code" = 404 ] && ok "door: nothing else (404)" || bad "door: / answers $code"
code=$(door_code -X POST "$door/v1/lab-nodes/heartbeat")
[ "$code" = 401 ] && ok "door: the nodes' API, a token needed (401)" || bad "door: heartbeat without a token answers $code"
code=$(docker exec "${direct[@]}" "$lab" curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$door/v1/lab-nodes/heartbeat" || true)
[ "$code" = 000 ] && ok "door: not trusted without the lab CA" || bad "door: answered $code with the system's CAs"
# nginx serves the ML-DSA lab CA's door, curl (above) and openssl on Debian 13 verify it (ADR 0624).
pq_peer "$lab" "$portal_ip" 4443 /root/lab-ca.crt "the door (nginx)"

# The installer on the node, from the lab node's own checkout (ADR 0497), with no token: it builds the agent
# there, makes the dispatch certificate and shows a pairing code. The portal's checkout isn't on the node.
put_checkout "$lab" "$lab_src" /srv/Academy-lab-node || exit 1
docker exec -i "$lab" sh -c 'umask 077; cat > /root/answers.env' <<EOF
LAB_NODES=internal
THIS_ADDR=$lab_ip
PORTAL_ADDRS=$portal_ip
ADMIN_SSH_FROM=
AUTO_UPDATES=no
EOF
if docker exec "${inst[@]}" -w /srv/Academy-lab-node "$lab" bash ./install.sh --answers /root/answers.env > "$keys/install-lab.log" 2>&1; then
  ok "the lab node's install.sh (a pairing code)"
else
  tail -40 "$keys/install-lab.log"; bad "the lab node's install.sh"
fi
# The CI's lab container has no data disk of its own, so docker's images stay on its system disk (ADR 0487).
warnings "$keys/install-lab.log" "the lab node's install.sh" "lab images: docker keeps them on the system disk"
docker exec "$lab" test -e /srv/Academy-portal && bad "the portal's checkout on the lab node" || ok "no portal checkout on the lab node"
# A lab node has no console: its installer puts the firewall tool in place from its own copy (the console's ADR 0007).
[[ "$(docker exec "$lab" /usr/local/sbin/academy-network version 2>/dev/null || true)" =~ ^[0-9]+$ ]] &&
  ok "lab: academy-network in /usr/local/sbin (the lab node's copy, no console here)" || bad "lab: no academy-network in /usr/local/sbin"
# The shared tools of the lab node's repository are the console's, byte for byte.
for f in academy-network answers.sh data-dir.sh host-probe/install.sh; do
  cmp -s "$lab_src/deploy/$f" "$admin_src/deploy/$f" && ok "the lab node's deploy/$f is the console's, byte for byte" ||
    bad "the lab node's deploy/$f differs from the console's: copy the console's over it"
done
cmp -s "$lab_src/src/protocol/node-protocol.ts" "$root/apps/api/src/labs/node-protocol.ts" &&
  ok "the node protocol: one file in both repositories" || bad "the node protocol differs between the portal and the lab node (ADR 0497)"

lab_pair

# The node: its key and token root's only, the lab CA but never its key, no tunnel, gVisor in docker.
for f in /etc/academy/lab-agent.env /etc/academy/lab-dispatch.key; do
  mode=$(docker exec "$lab" stat -c '%a %U' "$f" 2>&1 || true)
  [ "$mode" = "600 root" ] && ok "$f: 600 root" || bad "$f: $mode"
done
docker exec "$lab" test -e /etc/academy/lab-ca/ca.key && bad "the lab CA's key on the node" || ok "no CA key on the node"
docker exec "$lab" sh -c 'ls /etc/wireguard/*.conf 2>/dev/null' | grep -q . && bad "a WireGuard tunnel on the node" || ok "no tunnel on the node"
agent=$(docker exec "$lab" cat /etc/academy/lab-agent.env 2>/dev/null | sed 's/^LAB_AGENT_TOKEN=.*/LAB_AGENT_TOKEN=…/')
printf '%s\n' "$agent" | grep -qx "LAB_AGENT_API_URL=$door" && printf '%s\n' "$agent" | grep -qx 'LAB_AGENT_API_CA=/etc/academy/lab-ca.crt' &&
  printf '%s\n' "$agent" | grep -qx "LAB_AGENT_LISTEN=$lab_ip:7071" &&
  ! printf '%s\n' "$agent" | grep -qE '^LAB_(REGISTRY|AGENT_SELF_UPDATE)' &&
  ok "the agent: the door with the lab CA, TLS on $lab_ip:7071, no registry, no self-update" || bad "lab-agent.env: $(printf '%s' "$agent" | tr '\n' ' ')"
# Its release from the lab node's checkout, named by its commit (ADR 0497).
release=$(docker exec "$lab" sh -c 'sed -n "s/^ACADEMY_VERSION=//p" /opt/academy-lab/current/release.env' 2>/dev/null || true)
[ "$release" = "$(git -C "$lab_src" rev-parse HEAD)" ] && docker exec "$lab" test -s /opt/academy-lab/current/lab-agent.mjs &&
  ok "the agent's release: /opt/academy-lab/current is the lab node's commit ${release:0:8}" || bad "the agent's release: ${release:-none}"
active "$lab" academy-lab-agent
docker exec "$lab" docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q '"runsc"' && ok "docker has gVisor's runsc" || bad "no runsc runtime in docker"

lab_python

# The node's dispatch server: TLS with exactly the pinned certificate.
q "select dispatch_cert from platform.lab_nodes where name = 'ci-lab'" > "$keys/ci-lab.crt"
docker exec -i "$portal" sh -c 'cat > /root/ci-lab.crt' < "$keys/ci-lab.crt"
code=$(docker exec "${direct[@]}" "$portal" curl -s --cacert /root/ci-lab.crt -o /dev/null -w '%{http_code}' --max-time 10 "https://$lab_ip:7071/" || true)
[ "$code" != 000 ] && ok "the node's dispatch server: TLS with the pinned certificate (HTTP $code)" || bad "the node's dispatch server doesn't answer with the pinned certificate"
pq_peer "$portal" "$lab_ip" 7071 /root/ci-lab.crt "the node's dispatch server (made by lab-cert.mjs)"
code=$(docker exec "${direct[@]}" "$portal" curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$lab_ip:7071/" || true)
[ "$code" = 000 ] && ok "the dispatch server isn't trusted without the pin" || bad "the dispatch server answered $code without the pin"

lab_run

# Removed, the node loses its pinned certificate (the trigger of migration 0482).
q "update platform.lab_nodes set status = 'removed' where name = 'ci-lab'" >/dev/null
row=$(q "select status, dispatch_cert is null from platform.lab_nodes where name = 'ci-lab'")
[ "$row" = "removed|t" ] && ok "removed, ci-lab's pinned certificate is gone" || bad "after removing ci-lab: $row"

[ "$failed" = 0 ] || exit 1
echo "== The database server as a provision, the portal, the console and the website each from its checkout, and a lab node over TLS: all checks passed"
