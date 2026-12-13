#!/usr/bin/env bash
# CI (.github/workflows/install-e2e.yml): a self-hosted installation as a stranger does it from the public
# repositories on GitHub, on fresh machines (privileged containers with systemd, as infra/ci/installer-e2e.sh
# has them). The console and the lab node are cloned from GitHub on the machine, with no token (git clone
# over https); the portal is this commit, cloned on the machine from a copy of the runner's checkout. Each
# installer is run with an answers file in the order the install guides give, then each repository's update
# path once more with nothing new to deploy. One job per call:
#
#   native <system>  one machine (system: debian12, debian13, ubuntu2404, rocky9 or alma10) with the database
#                    server on it (infra/ci/local-db.sh: PostgreSQL 18 with pgvector and Redis over TLS, as
#                    docs/operate/planning.md asks of it), the console first, then the portal (relay and lab,
#                    LAB_NODES=internal), the console's --db-setup and --portal-settings; a lab node on a second
#                    machine of the same system, paired in the private network through the portal's door, the
#                    console's half of the pairing as installer-e2e.sh does it, python built there and a learner's
#                    program run under gVisor. Then the updates: the console's deploy/update.sh, the portal's,
#                    the lab node's install.sh again; everything checked once more.
#   docker           the runner itself as the machine (Docker and its compose plugin are there): the portal with
#                    INSTALL_MODE=docker, then the console beside it with install.sh --docker behind the portal's
#                    Caddy (docs/install.md, "With Docker"); the containers healthy, the API, the portal and the
#                    console over HTTPS through the proxy. Then both install.sh --update, checked again. Host
#                    names under .internal, for which Caddy makes certificates with its own CA (no Let's Encrypt
#                    here); that CA's root is what the checks trust.
#   tunnel           not run yet (the workflow runs it only when asked): Debian 13, the portal and the console with
#                    LAB_NODES=wireguard, a lab node on a second machine joining with install.sh --tunnel <join
#                    token>; the node seen in the console's table, then its update (install.sh again, no answers),
#                    which must keep it in the tunnel. The portal's API gets HTTPS from a CA of this test (nginx on
#                    443 with its certificate, standing in for Let's Encrypt), which the node's machine trusts.
#
# Host names: *.academy.example.com (the docker job: *.academy.internal) with the installers' CI switch
# (INSTALL_CI_TEST=yes in the answers, ACADEMY_INSTALL_CI_TEST=1 and GITHUB_ACTIONS=true in the environment:
# install.sh ci_test_guard), which skips only the DNS, Let's Encrypt and mail server checks. certbot fails for
# those names, as on the maintainers' installer test; the checks go to the services' own ports.
# The installers' warnings ("!!" lines) are listed; with E2E_STRICT_WARNINGS=1 one not expected without public
# DNS fails the run (e2e-lib.sh warnings). The services' logs are printed when a check failed.
#
#   bash infra/ci/public-install-e2e.sh <native|docker|tunnel> [system]
#   (CI_NAME, ADMIN_REF and LAB_NODE_REF, main by default, as in the workflow)
set -euo pipefail
: "${CI_NAME:?run from the CI workflow}"
job=${1:?native, docker or tunnel}
system=${2:-debian13}
ADMIN_REPO=${ADMIN_REPO:-https://github.com/${GITHUB_REPOSITORY_OWNER:?set the public GitHub owner}/academy-admin.git}
LAB_NODE_REPO=${LAB_NODE_REPO:-https://github.com/${GITHUB_REPOSITORY_OWNER:?set the public GitHub owner}/academy-lab-node.git}
ADMIN_REF=${ADMIN_REF:-main}
LAB_NODE_REF=${LAB_NODE_REF:-main}
for ref in "$ADMIN_REF" "$LAB_NODE_REF"; do
  [[ $ref =~ ^[A-Za-z0-9._/-]{1,100}$ && $ref != -* && $ref != *..* ]] || { echo "not a branch name: $ref" >&2; exit 2; }
done
root=$(git rev-parse --show-toplevel)
cd "$root"
failed=0
keys=$(mktemp -d)
# shellcheck source=infra/ci/e2e-lib.sh
. infra/ci/e2e-lib.sh
commit=$(git rev-parse HEAD)
net="$CI_NAME-net" portal="$CI_NAME-portal" lab="$CI_NAME-lab"
base=academy.example.com
api_host=api.$base admin_host=admin.$base portal_host=portal.$base

# The systems, each a Dockerfile under infra/ci and its base image pinned by its digest (Debian 13: the
# maintainers' installer test's image, pinned in its Dockerfile).
system_image() {
  case $1 in
    debian12) echo "infra/ci/systemd-deb.Dockerfile debian:bookworm@sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75" ;;
    debian13) echo "infra/ci/debian13.Dockerfile" ;;
    ubuntu2404) echo "infra/ci/systemd-deb.Dockerfile ubuntu:24.04@sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b" ;;
    rocky9) echo "infra/ci/systemd-el.Dockerfile rockylinux/rockylinux:9@sha256:bb5755f96bec05ff26165e779ec843d7167544be9e50770508f307019a6d05c4" ;;
    alma10) echo "infra/ci/systemd-el.Dockerfile almalinux:10@sha256:ccf217024b3d5e268cc208d1edb384a1edee6359370cf6ea1ecbc42254e57375" ;;
    *) return 1 ;;
  esac
}

machines() { # the image of $system, then the portal's and the lab node's machine on one network
  local spec file from
  spec=$(system_image "$system") || { echo "unknown system $system (debian12, debian13, ubuntu2404, rocky9, alma10)" >&2; exit 2; }
  read -r file from <<< "$spec"
  echo "== Machines ($system with systemd)"
  if [ -n "${from:-}" ]; then
    machine_image "$file" "academy-ci-$system" --build-arg "BASE=$from"
  else
    machine_image "$file" "academy-ci-$system"
  fi
  docker network create "$net" >/dev/null
  start_machine "$net" "$portal" portal docker
  start_machine "$net" "$lab" lab docker
  portal_ip=$(addr "$portal") lab_ip=$(addr "$lab")
  echo "portal $portal_ip, lab $lab_ip"
  use_network "$portal_ip" "$lab_ip"
  wait_systemd "$portal" "$lab"
  for m in "$portal" "$lab"; do
    [ "$(docker exec "$m" systemctl is-system-running 2>/dev/null || true)" != starting ] || bad "$m: systemd is still starting after a minute"
  done
  inner_docker "$portal"
  inner_docker "$lab"
  # The test's names point at the portal's machine (its installers check them; certbot can't reach them).
  docker exec "$portal" sh -c "printf '%s %s\n' '$portal_ip' '$portal_host $api_host $admin_host relay.$base' >> /etc/hosts"
  for m in "$portal" "$lab"; do
    docker exec "${direct[@]}" "$m" sh -c 'command -v git >/dev/null && exit 0
      if command -v apt-get >/dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git
      else dnf install -y -q git; fi' >/dev/null 2>&1 || { bad "$m: git could not be installed"; exit 1; }
  done
}

# git clone from GitHub on the machine, as a stranger does (no token): main as the default branch, another
# branch alone (then without origin/main, which its update says).
clone_public() { # machine, url, ref, folder
  local m=$1 url=$2 ref=$3 dir=$4 one=()
  [ "$ref" = main ] || one=(--single-branch --branch "$ref")
  # shellcheck disable=SC2016
  if bash infra/ci/retry.sh docker exec "${direct[@]}" "$m" bash -c 'dir=$1 url=$2; shift 2; rm -rf "$dir" && git clone -q "$@" "$url" "$dir"' _ "$dir" "$url" ${one[@]+"${one[@]}"}; then
    ok "$m: git clone $url ($ref) at $(docker exec "$m" git -C "$dir" rev-parse --short=12 HEAD)"
  else
    bad "$m: git clone $url ($ref)"; exit 1
  fi
}

# SQL on the database on the portal's machine (its socket, as postgres; PGDG's tools on RHEL-like systems).
psql_db() { docker exec -i -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/pgsql-18/bin "$portal" runuser -u postgres -- psql -d academy -XqtA -v ON_ERROR_STOP=1; }
q() { echo "$1" | psql_db 2>&1 || true; }

# The installers' warnings (e2e-lib.sh warnings): listed, or with E2E_STRICT_WARNINGS=1 checked as on the
# maintainers' test, where one not expected without public DNS fails the run.
[ "${E2E_STRICT_WARNINGS:-}" = 1 ] || export E2E_WARNINGS=list

run_logged() { # log name, what, machine, folder, command…: the command on the machine, its log kept
  local log=$keys/$1.log what=$2 m=$3 dir=$4
  shift 4
  # An installation takes some minutes; one that hangs ends here with its last lines, not with the job and none.
  if timeout 45m docker exec "${inst[@]}" -w "$dir" "$m" "$@" > "$log" 2>&1; then
    ok "$what"
  else
    [ $? -ne 124 ] || { echo "still running after 45 minutes:"; docker exec "$m" ps -eo pid,etime,args --sort=etime | head -40; }
    tail -60 "$log"; bad "$what"
  fi
}

# What a self-hoster does before the installers: the database server (here on the portal's own machine), its
# CA beside the installers, the admin password in a root-only file.
database_server() {
  echo "== The database server on the portal's machine (infra/ci/local-db.sh)"
  hex 24 > "$keys/db-admin"
  hex 24 > "$keys/redis"
  chmod 600 "$keys/db-admin" "$keys/redis"
  docker cp infra/ci/local-db.sh "$portal:/root/local-db.sh" >/dev/null
  if { cat "$keys/db-admin"; echo; cat "$keys/redis"; echo; } | docker exec -i "${direct[@]}" -e "DB_IP=$portal_ip" "$portal" bash /root/local-db.sh > "$keys/local-db.log" 2>&1; then
    ok "db: $(tail -1 "$keys/local-db.log")"
  else
    tail -40 "$keys/local-db.log"; bad "db: PostgreSQL 18 and Redis on the portal's machine"; exit 1
  fi
  docker exec "$portal" cat /root/db-ca.crt > "$keys/db-ca.crt"
  admin_files "$portal"
  local v
  # Before the console there is no database academy yet: asked in postgres.
  v=$(echo "select current_setting('server_version_num')::int / 10000 || ' ' || current_setting('max_locks_per_transaction') || ' ' || (select count(*) from pg_available_extensions where name = 'vector')" |
    docker exec -i -e PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/pgsql-18/bin "$portal" runuser -u postgres -- psql -d postgres -XqtA 2>&1 || true)
  [ "$v" = "18 1024 1" ] && ok "db: PostgreSQL 18, max_locks_per_transaction 1024, pgvector there" || bad "db: $v"
}

console_answers() { # machine; the lab node's address
  docker exec -i "$1" sh -c 'umask 077; cat > /root/admin.env' <<EOF
ADMIN_HOST=$admin_host
BASE_DOMAIN=$base
API_HOST=$api_host
CERT_EMAIL=ci@example.com
ADMIN_FIRST_EMAIL=admin@example.com
AUTO_UPDATES=no
DATA_DIR=none
DB_HOST=$portal_ip
DB_PORT=5432
DB_NAME=academy
DB_SSLMODE=verify-full
DB_SSL_CA_FILE=/etc/academy/db-ca.crt
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
THIS_ADDR=$portal_ip
PORTAL_ADDRS=$portal_ip
WEB_ADDRS=$portal_ip
DB_ADDRS=$portal_ip
LAB_ADDRS=$2
ADMIN_SSH_FROM=
INSTALL_CI_TEST=yes
EOF
}

portal_answers() { # machine; LAB_NODES; the lab node's address
  docker exec -i "$1" sh -c 'umask 077; cat > /root/portal.env' <<EOF
ROLES=portal
INSTALL_MODE=native
DB_HOST=$portal_ip
DB_PORT=5432
DB_NAME=academy
DB_SSLMODE=verify-full
DB_CA_FILE=/etc/academy/db-ca.crt
DB_ADMIN_USER=postgres
DB_ADMIN_PASSWORD_FILE=/root/db-admin-password
REDIS_HOST=$portal_ip
REDIS_PORT=6380
REDIS_TLS=yes
REDIS_PASSWORD=$(cat "$keys/redis")
PORTAL_HOST=$portal_host
BASE_DOMAIN=$base
API_HOST=$api_host
AUTO_UPDATES=no
CERT_EMAIL=ci@example.com
MAIL_FROM="Academy CI <no-reply@example.com>"
ALLOW_SIGNUP=false
MODULES="relay lab"
LAB_NODES=$2
LAB_TUNNEL_HOST=$portal_ip
DATA_DIR=none
THIS_ADDR=$portal_ip
PORTAL_ADDRS=$portal_ip
DB_ADDRS=$portal_ip
LAB_ADDRS=$3
ADMIN_SSH_FROM=
INSTALL_CI_TEST=yes
EOF
}

# The console first, then the portal on top, then the console's second steps (docs/install.md, the order).
console_and_portal() { # LAB_NODES
  echo "== The console: git clone from GitHub, install.sh (it comes first)"
  clone_public "$portal" "$ADMIN_REPO" "$ADMIN_REF" /srv/Academy-admin
  admin_commit=$(docker exec "$portal" git -C /srv/Academy-admin rev-parse HEAD)
  console_answers "$portal" "$lab_ip"
  run_logged install-admin "console: install.sh --answers" "$portal" /srv/Academy-admin bash ./install.sh --answers /root/admin.env
  grep -q "== The admin console is installed" "$keys/install-admin.log" && ok "console: \"The admin console is installed\"" || bad "console: no \"The admin console is installed\" line"
  warnings "$keys/install-admin.log" "console: install.sh"
  release_at "$portal" /opt/academy/admin "$admin_commit" console
  active "$portal" academy-admin-api academy-admin
  http_code "$portal" http://127.0.0.1:3002/login 200

  echo "== The portal: this commit, install.sh on the console"
  put_checkout "$portal" "$root" /srv/Academy-portal || exit 1
  portal_answers "$portal" "$1" "$lab_ip"
  run_logged install-portal "portal: install.sh --answers" "$portal" /srv/Academy-portal bash ./install.sh --answers /root/portal.env
  warnings "$keys/install-portal.log" "portal: install.sh"

  echo "== The console's second steps: --db-setup and --portal-settings"
  run_logged admin-db-setup "console: install.sh --db-setup after the portal" "$portal" /srv/Academy-admin bash ./install.sh --db-setup --answers /root/admin.env
  run_logged admin-portal-settings "console: install.sh --portal-settings" "$portal" /srv/Academy-admin bash ./install.sh --portal-settings --answers /root/admin.env
  docker exec "$portal" rm -f /root/db-admin-password
}

portal_checks() {
  echo "== The portal and the console: what runs"
  release_at "$portal" /opt/academy/portal "$commit" portal
  active "$portal" Academy-api academy-portal academy-relay academy-admin-api academy-admin nginx
  http_code "$portal" http://127.0.0.1:4000/healthz 200
  http_code "$portal" http://127.0.0.1:4000/readyz 200
  docker exec "$portal" curl -s --max-time 10 http://127.0.0.1:4000/readyz | grep -q "$commit" && ok "/readyz names $commit" || bad "/readyz doesn't name $commit"
  http_code "$portal" http://127.0.0.1:3001/login 200
  http_code "$portal" http://127.0.0.1:4180/health 200
  http_code "$portal" http://127.0.0.1:3002/login 200
  local sites host
  sites=$(docker exec "$portal" nginx -T 2>/dev/null || true)
  for host in "$portal_host" "$api_host" "$admin_host"; do
    printf '%s\n' "$sites" | grep -qE "server_name[^;]*[[:space:]]${host//./[.]}([[:space:]]|;)" && ok "nginx has a site for $host" || bad "nginx has no site for $host"
  done
  local n
  n=$(q "select count(*) from public.schema_migrations")
  [[ $n =~ ^[0-9]+$ ]] && [ "$n" -gt 0 ] && ok "db: $n of the portal's migrations applied" || bad "db: schema_migrations: $n"
  [ "$(q "select count(*) from pg_namespace where nspname in ('platform', 'admin')")" = 2 ] && ok "db: the console's schemas platform and admin" || bad "db: the console's schemas"
}

# The lab node in the private network: the portal's door with TLS, a pairing code, the console's half.
lab_node_internal() {
  echo "== The lab node: git clone from GitHub, install.sh, paired through the portal's door"
  door=$(docker exec "$portal" sed -n 's/^LAB_DOOR_URL=//p' /etc/Academy-api.env 2>/dev/null | tail -1 || true)
  [ "$door" = "https://$portal_ip:4443" ] && ok "the API knows its door: $door" || bad "LAB_DOOR_URL in the API's settings: $door"
  local ca_file release
  ca_file=$(docker exec "$portal" sed -n 's/^LAB_DOOR_CA_FILE=//p' /etc/Academy-api.env 2>/dev/null | tail -1 || true)
  docker exec "$portal" cat "${ca_file:-/nonexistent}" > "$keys/lab-ca.crt" 2>/dev/null || true
  grep -q 'BEGIN CERTIFICATE' "$keys/lab-ca.crt" && ok "the lab CA's certificate: $ca_file" || bad "no lab CA certificate at LAB_DOOR_CA_FILE ($ca_file)"
  clone_public "$lab" "$LAB_NODE_REPO" "$LAB_NODE_REF" /srv/Academy-lab-node
  docker exec -i "$lab" sh -c 'umask 077; cat > /root/answers.env' <<EOF
LAB_NODES=internal
THIS_ADDR=$lab_ip
PORTAL_ADDRS=$portal_ip
ADMIN_SSH_FROM=
AUTO_UPDATES=no
DATA_DIR=none
EOF
  run_logged install-lab "the lab node's install.sh (a pairing code)" "$lab" /srv/Academy-lab-node bash ./install.sh --answers /root/answers.env
  warnings "$keys/install-lab.log" "the lab node's install.sh" "lab images: docker keeps them on the system disk"
  lab_pair
  active "$lab" academy-lab-agent
  release=$(docker exec "$lab" sh -c 'sed -n "s/^ACADEMY_VERSION=//p" /opt/academy-lab/current/release.env' 2>/dev/null || true)
  [ "$release" = "$(docker exec "$lab" git -C /srv/Academy-lab-node rev-parse HEAD)" ] && ok "the agent's release is the clone's commit ${release:0:12}" || bad "the agent's release: ${release:-none}"
  if docker exec "$lab" docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q '"runsc"'; then
    ok "docker has gVisor's runsc"
  else
    bad "no runsc runtime in docker (gVisor in a container on this runner: journalctl -u docker below)"
  fi
  lab_python
  lab_run
}

native_updates() {
  echo "== The updates, nothing new to deploy: each repository's own update path"
  local before
  before=$(q "select now()")
  if docker exec "${direct[@]}" -w /srv/Academy-admin "$portal" bash deploy/update.sh > "$keys/update-admin.log" 2>&1; then
    ok "console: deploy/update.sh"
  else
    tail -40 "$keys/update-admin.log"; bad "console: deploy/update.sh"
  fi
  warnings "$keys/update-admin.log" "console: deploy/update.sh"
  local out
  out=$(docker exec "${direct[@]}" -w /srv/Academy-portal "$portal" bash deploy/update.sh 2>&1) && ok "portal: deploy/update.sh" || { printf '%s\n' "$out" | tail -40; bad "portal: deploy/update.sh"; }
  printf '%s\n' "$out" > "$keys/update-portal.log"
  case $out in *"already running"*) ok "portal: deploy/update.sh says the commit is already running, healthy" ;; *) bad "portal: deploy/update.sh: $(printf '%s' "$out" | tail -3 | tr '\n' ' ')" ;; esac
  if docker exec "${direct[@]}" -w /srv/Academy-lab-node "$lab" bash ./install.sh < /dev/null > "$keys/update-lab.log" 2>&1; then
    ok "the lab node: install.sh again (its update), no answers"
  else
    tail -40 "$keys/update-lab.log"; bad "the lab node: install.sh again"
  fi
  warnings "$keys/update-lab.log" "the lab node's update" "lab images: docker keeps them on the system disk"
  portal_checks
  active "$lab" academy-lab-agent
  local row=""
  for _ in $(seq 1 30); do
    row=$(q "select status, last_seen_at > '$before'::timestamptz from platform.lab_nodes where name = 'ci-lab'")
    [ "$row" = "active|t" ] && break
    sleep 5
  done
  [ "$row" = "active|t" ] && ok "ci-lab active and seen again after the updates" || bad "ci-lab after the updates: $row"
  docker exec "$lab" sh -c 'ls /etc/wireguard/*.conf 2>/dev/null' | grep -q . && bad "the update put a tunnel on the internal node" || ok "the node stays in the private network (no tunnel)"
  lab_run
}

native_job() {
  machines
  database_server
  console_and_portal internal
  portal_checks
  lab_node_internal
  native_updates
}

# ── The tunnel (not run yet) ────────────────────────────────────────────

# HTTPS for the API with a certificate of this test's own CA, which the node's machine trusts: what Let's
# Encrypt gives a real server. nginx on 443 for the API's name, beside the update's site on 80.
tunnel_tls() {
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Academy CI web CA" -keyout "$keys/web-ca.key" -out "$keys/web-ca.crt" \
    -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$api_host" -keyout "$keys/api.key" -out "$keys/api.csr" 2>/dev/null
  printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\n' "$api_host" > "$keys/api.ext"
  openssl x509 -req -in "$keys/api.csr" -CA "$keys/web-ca.crt" -CAkey "$keys/web-ca.key" -CAcreateserial -days 2 -extfile "$keys/api.ext" -out "$keys/api.crt" 2>/dev/null
  docker exec "$portal" install -d -m 700 /etc/academy/ci-tls
  docker exec -i "$portal" sh -c 'cat > /etc/academy/ci-tls/api.crt' < "$keys/api.crt"
  docker exec -i "$portal" sh -c 'umask 077; cat > /etc/academy/ci-tls/api.key' < "$keys/api.key"
  docker exec -i "$portal" sh -c 'cat > /etc/nginx/conf.d/academy-ci-api-tls.conf && nginx -t -q && systemctl reload nginx' <<EOF
# The public install test only: HTTPS for the API with the test's own CA, where a real server has Let's Encrypt's.
server {
  listen 443 ssl;
  server_name $api_host;
  ssl_certificate /etc/academy/ci-tls/api.crt;
  ssl_certificate_key /etc/academy/ci-tls/api.key;
  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_set_header X-Forwarded-Proto https;
  }
}
EOF
  docker exec -i "$lab" sh -c 'cat > /usr/local/share/ca-certificates/academy-ci-web.crt && update-ca-certificates >/dev/null' < "$keys/web-ca.crt"
  docker exec "$lab" sh -c "printf '%s %s\n' '$portal_ip' '$api_host' >> /etc/hosts"
  local code
  code=$(docker exec "${direct[@]}" "$lab" curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$api_host/healthz" || true)
  [ "$code" = 200 ] && ok "the node's machine reaches https://$api_host/healthz (the test's CA)" || bad "https://$api_host/healthz from the node's machine: $code"
}

tunnel_job() {
  [ "$system" = debian13 ] || { echo "the tunnel job runs on debian13 only" >&2; exit 2; }
  machines
  database_server
  console_and_portal wireguard
  portal_checks
  echo "== The tunnel's hub on the portal"
  docker exec "$portal" sh -c 'ls /etc/wireguard/*.conf 2>/dev/null' | grep -q . && ok "the portal has the tunnel's hub" || bad "no WireGuard hub on the portal"
  tunnel_tls
  # Exercise the hub with the installed firewall active, before a node consumes its join token.
  docker exec "$portal" /usr/local/sbin/academy-network check
  docker exec "$portal" /usr/local/sbin/academy-network apply
  docker exec "$portal" /usr/local/sbin/academy-network confirm
  echo "== The lab node: git clone from GitHub, install.sh --tunnel <join token>"
  local token token_hash row before
  token="lj_$(head -c 32 /dev/urandom | base64 -w0 | tr '+/' '-_' | tr -d '=')"
  token_hash=$(printf '%s' "$token" | sha256sum | cut -d' ' -f1)
  # The join as the console's Lab nodes → Add a node makes it: only the token's hash, good for a day.
  q "insert into platform.lab_node_joins (name, tenant_id, class, token_hash, expires_at) values ('ci-tunnel', null, 'standard', '$token_hash', now() + interval '1 day')" >/dev/null
  clone_public "$lab" "$LAB_NODE_REPO" "$LAB_NODE_REF" /srv/Academy-lab-node
  docker exec -i "$lab" sh -c 'umask 077; cat > /root/answers.env' <<EOF
API_HOST=$api_host
THIS_ADDR=$lab_ip
PORTAL_ADDRS=$portal_ip
ADMIN_SSH_FROM=
AUTO_UPDATES=no
DATA_DIR=none
EOF
  run_logged install-lab "the lab node: install.sh --tunnel <join token>" "$lab" /srv/Academy-lab-node bash ./install.sh --tunnel "$token" --answers /root/answers.env
  token=""
  warnings "$keys/install-lab.log" "the lab node's install.sh" "lab images: docker keeps them on the system disk"
  for _ in $(seq 1 60); do
    row=$(q "select status, tunnel_ip is not null, last_seen_at > now() - interval '2 minutes' from platform.lab_nodes where name = 'ci-tunnel'")
    [ "$row" = "active|t|t" ] && break
    sleep 5
  done
  [ "$row" = "active|t|t" ] && ok "lab_nodes: ci-tunnel active with its tunnel address, seen now" || bad "lab_nodes: ci-tunnel: $row"
  tunnel_node_checks

  echo "== The node's update: install.sh again, no answers; it stays in the tunnel"
  before=$(q "select now()")
  if docker exec "${direct[@]}" -w /srv/Academy-lab-node "$lab" bash ./install.sh < /dev/null > "$keys/update-lab.log" 2>&1; then
    ok "the lab node: install.sh again (its update)"
  else
    tail -40 "$keys/update-lab.log"; bad "the lab node: install.sh again"
  fi
  warnings "$keys/update-lab.log" "the lab node's update" "lab images: docker keeps them on the system disk"
  tunnel_node_checks
  for _ in $(seq 1 30); do
    row=$(q "select status, last_seen_at > '$before'::timestamptz from platform.lab_nodes where name = 'ci-tunnel'")
    [ "$row" = "active|t" ] && break
    sleep 5
  done
  [ "$row" = "active|t" ] && ok "ci-tunnel active and seen again after its update" || bad "ci-tunnel after its update: $row"
}

tunnel_node_checks() {
  local wg agent
  wg=$(docker exec "$lab" sh -c 'ls /etc/wireguard/*.conf 2>/dev/null' | head -1 || true)
  if [ -n "$wg" ]; then
    wg=$(basename "$wg" .conf)
    active "$lab" "wg-quick@$wg" academy-lab-agent
  else
    bad "no WireGuard tunnel on the node"
  fi
  agent=$(docker exec "$lab" cat /etc/academy/lab-agent.env 2>/dev/null | sed 's/^LAB_AGENT_TOKEN=.*/LAB_AGENT_TOKEN=…/' || true)
  printf '%s\n' "$agent" | grep -q '^LAB_AGENT_API_CA=' && bad "the node has the door's CA: it went to the private network" || ok "the node talks to the API through the tunnel (no door CA)"
}

# ── Docker on the runner ────────────────────────────────────────────────

docker_job() {
  local ip src=/srv/Academy-portal adm=/srv/Academy-admin dbase=academy.internal ca=$keys/caddy-root.crt
  local dportal=portal.academy.internal dapi=api.academy.internal dadmin=admin.academy.internal
  local runner_env=(env ACADEMY_INSTALL_CI_TEST=1 GITHUB_ACTIONS=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0)
  ip=$(hostname -I | awk '{print $1}')
  [ ! -e "$src" ] && [ ! -e "$adm" ] || { echo "$src or $adm exists: the docker job wants a fresh runner" >&2; exit 2; }
  echo "== The runner as the machine: Docker $(docker version --format '{{.Server.Version}}'), $(docker compose version --short 2>/dev/null)"
  printf '%s %s %s %s\n' "$ip" "$dportal" "$dapi" "$dadmin" | sudo tee -a /etc/hosts >/dev/null
  # This commit as the portal's main, cloned where its installer's default is.
  git init -q --bare "$keys/academy-portal.git"
  git -C "$keys/academy-portal.git" config receive.shallowUpdate true
  git -c safe.directory='*' -C "$root" push -q "$keys/academy-portal.git" HEAD:refs/heads/main
  sudo git -c safe.directory='*' clone -q --branch main "$keys/academy-portal.git" "$src"
  cat > "$keys/portal.env" <<EOF
INSTALL_MODE=docker
PORTAL_HOST=$dportal
BASE_DOMAIN=$dbase
API_HOST=$dapi
AUTO_UPDATES=no
CERT_EMAIL=ci@example.com
MAIL_FROM="Academy CI <no-reply@example.com>"
ALLOW_SIGNUP=false
BETA_MODE=yes
MODULES=none
INSTALL_CI_TEST=yes
EOF
  echo "== The portal: install.sh with INSTALL_MODE=docker"
  if (cd "$src" && sudo "${runner_env[@]}" ./install.sh --answers "$keys/portal.env") > "$keys/install-portal.log" 2>&1; then
    ok "portal: install.sh (Docker)"
  else
    tail -60 "$keys/install-portal.log"; bad "portal: install.sh (Docker)"
  fi
  warnings "$keys/install-portal.log" "portal: install.sh (Docker)"

  echo "== The console: git clone from GitHub, install.sh --docker beside the portal"
  local one=()
  [ "$ADMIN_REF" = main ] || one=(--single-branch --branch "$ADMIN_REF")
  bash infra/ci/retry.sh sudo bash -c 'rm -rf "$1" && git clone -q "${@:3}" "$2" "$1"' _ "$adm" "$ADMIN_REPO" ${one[@]+"${one[@]}"} ||
    { bad "git clone $ADMIN_REPO ($ADMIN_REF)"; exit 1; }
  ok "git clone $ADMIN_REPO ($ADMIN_REF) at $(sudo git -C "$adm" rev-parse --short=12 HEAD)"
  cat > "$keys/admin.env" <<EOF
ADMIN_HOST=$dadmin
CERT_EMAIL=ci@example.com
ADMIN_FIRST_EMAIL=admin@example.com
AUTO_UPDATES=no
PORTAL_DIR=$src
ADMIN_PROXY=portal
INSTALL_CI_TEST=yes
EOF
  if (cd "$adm" && sudo "${runner_env[@]}" ./install.sh --docker --answers "$keys/admin.env") > "$keys/install-admin.log" 2>&1; then
    ok "console: install.sh --docker"
  else
    tail -60 "$keys/install-admin.log"; bad "console: install.sh --docker"
  fi
  warnings "$keys/install-admin.log" "console: install.sh --docker"

  # Caddy's own CA for the .internal names: its root, which the checks (and the runner, for the updates'
  # own health checks) trust.
  for _ in $(seq 1 30); do
    sudo docker compose --project-directory "$src/deploy/docker" -f "$src/deploy/docker/compose.yml" exec -T proxy \
      cat /data/caddy/pki/authorities/local/root.crt > "$ca" 2>/dev/null && grep -q 'BEGIN CERTIFICATE' "$ca" && break
    sleep 2
  done
  if grep -q 'BEGIN CERTIFICATE' "$ca" 2>/dev/null; then
    ok "Caddy's own CA for the .internal names"
    sudo install -m 644 "$ca" /usr/local/share/ca-certificates/academy-ci-caddy.crt && sudo update-ca-certificates >/dev/null
  else
    bad "no root certificate of Caddy's own CA (did it take the .internal names as internal?)"
  fi
  docker_checks

  echo "== The updates, nothing new to deploy: install.sh --update in each checkout"
  if (cd "$src" && sudo ./install.sh --update) > "$keys/update-portal.log" 2>&1; then ok "portal: install.sh --update"; else tail -40 "$keys/update-portal.log"; bad "portal: install.sh --update"; fi
  warnings "$keys/update-portal.log" "portal: install.sh --update"
  grep -q "https://$dportal and https://$dapi answer" "$keys/update-portal.log" && ok "portal: its update's own health check passed" || bad "portal: its update's own health check didn't pass"
  if (cd "$adm" && sudo ./install.sh --update) > "$keys/update-admin.log" 2>&1; then ok "console: install.sh --update"; else tail -40 "$keys/update-admin.log"; bad "console: install.sh --update"; fi
  warnings "$keys/update-admin.log" "console: install.sh --update"
  grep -q "https://$dadmin answers" "$keys/update-admin.log" && ok "console: its update's own health check passed" || bad "console: its update's own health check didn't pass"
  docker_checks
}

docker_checks() {
  local c state project code
  for project in academy-portal academy-admin; do
    for _ in $(seq 1 30); do
      state=$(docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.Names}}' |
        xargs -r docker inspect -f '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' 2>/dev/null |
        grep -vE ' running (healthy|-)$' || true)
      [ -z "$state" ] && break
      sleep 5
    done
    c=$(docker ps --filter "label=com.docker.compose.project=$project" --format '{{.Names}}' | wc -l)
    if [ "$c" -gt 0 ] && [ -z "$state" ]; then ok "$project: $c containers running, the ones with a health check healthy"; else bad "$project: $c running; not ready: $(printf '%s' "$state" | tr '\n' ' ')"; fi
  done
  for c in "https://api.academy.internal/healthz 200" "https://api.academy.internal/readyz 200" "https://portal.academy.internal/login 200" \
    "https://admin.academy.internal/login 200" "https://admin.academy.internal/api/healthz 200"; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --cacert "$keys/caddy-root.crt" --max-time 20 "${c% *}" || true)
    [ "$code" = "${c##* }" ] && ok "through the portal's Caddy: ${c% *}: $code" || bad "through the portal's Caddy: ${c% *}: $code (expected ${c##* })"
  done
}

cleanup() {
  local code=$?
  [ "$code" = 0 ] || failed=1
  if [ "$failed" != 0 ]; then
    if [ "$job" = docker ]; then
      echo "== Logs (Docker)"
      for p in /srv/Academy-portal/deploy/docker /srv/Academy-admin/docker; do
        [ -d "$p" ] && (cd "$p" && sudo docker compose --project-directory "$p" logs --no-color --tail 60 2>&1 | tail -150) || true
      done
    else
      echo "== Logs (portal's machine)"
      docker exec "$portal" journalctl -u Academy-api -u academy-portal -u academy-relay -u academy-admin-api -u academy-admin -u nginx \
        -u postgresql@18-main -u postgresql-18 -u redis-server -u redis -u valkey --no-pager -n 120 2>&1 | tail -120 || true
      echo "== Logs (lab node's machine)"
      docker exec "$lab" journalctl -u academy-lab-pair -u academy-lab-agent -u docker -u 'wg-quick@*' --no-pager -n 80 2>&1 | tail -80 || true
    fi
  fi
  if [ "$job" != docker ]; then
    docker rm -f "$portal" "$lab" >/dev/null 2>&1 || true
    docker volume rm -f "$portal-docker" "$portal-containerd" "$lab-docker" "$lab-containerd" >/dev/null 2>&1 || true
    docker network rm "$net" >/dev/null 2>&1 || true
  fi
  rm -rf "$keys"
  [ "$failed" = 0 ] || exit 1
}
trap cleanup EXIT

echo "portal $commit (this checkout), console $ADMIN_REPO $ADMIN_REF, lab node $LAB_NODE_REPO $LAB_NODE_REF"
case $job in
  native) native_job ;;
  docker) docker_job ;;
  tunnel) tunnel_job ;;
  *) echo "the job is native, docker or tunnel" >&2; exit 2 ;;
esac
[ "$failed" = 0 ] || exit 1
echo "== $job${2:+ on $system}: all checks passed"
