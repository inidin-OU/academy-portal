# Shared by the installer's end-to-end tests (infra/ci/installer-e2e.sh, installer-move-e2e.sh; ADR
# 0444): the machines (Debian 13 with systemd, privileged containers), the database server as a
# provision, the checkouts an administrator clones there, the installers' warnings. Sourced, not run.
# The caller sets $keys (a folder of its own) and failed=0 first.

ok() { echo "ok    $*"; }
bad() { echo "FAIL  $*"; failed=1; }
hex() { od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'; }

# The runners' proxy for the machines (docker run) and the image's build.
proxy=() build=()
for v in HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy; do
  [ -z "${!v:-}" ] || { proxy+=(-e "$v"); build+=(--build-arg "$v"); }
done

# The machines' image: Debian 13 (infra/ci/debian13.Dockerfile), or a Dockerfile, a tag and build arguments
# of the caller's (infra/ci/public-install-e2e.sh: one image per system). start_machine starts the last one built.
machine_tag=academy-ci-debian13
machine_image() {
  local file=infra/ci/debian13.Dockerfile
  if [ $# -ge 2 ]; then file=$1 machine_tag=$2; shift 2; fi
  bash infra/ci/retry.sh docker build -q ${build[@]+"${build[@]}"} "$@" --target systemd -t "$machine_tag" -f "$file" infra/ci >/dev/null
}

# A machine on network $1, named $2, its host name $3; "docker" as $4: docker will run inside it, whose
# folders need volumes (overlay can't mount on the container's own overlay root).
start_machine() {
  local net=$1 name=$2 host=$3 vols=()
  [ "${4:-}" != docker ] || vols=(-v "$name-docker:/var/lib/docker" -v "$name-containerd:/var/lib/containerd")
  docker run -d --name "$name" --hostname "$host" --network "$net" --privileged --cgroupns=private \
    ${vols[@]+"${vols[@]}"} --tmpfs /run --tmpfs /run/lock --shm-size=256m ${proxy[@]+"${proxy[@]}"} "$machine_tag" >/dev/null
}

addr() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"; }

wait_systemd() {
  local m state
  for m in "$@"; do
    for _ in $(seq 1 60); do
      state=$(docker exec "$m" systemctl is-system-running 2>/dev/null || true)
      case $state in running | degraded) break ;; esac
      sleep 1
    done
  done
}

# What the installers run with on these machines (set by use_network): the other machines and the test's
# hosts directly, everything else through the runners' proxy, for curl, apt, npm, pnpm, corepack and
# Node's own fetch alike.
direct=() inst=() noproxy=""
use_network() { # the machines' addresses
  local np http https v
  np="${NO_PROXY:-${no_proxy:-}}"
  np="${np:+$np,}$(echo "$@" | tr ' ' ','),localhost,127.0.0.1,.academy.test,academy.test"
  noproxy=$np
  direct=(-e "NO_PROXY=$np" -e "no_proxy=$np")
  http=${HTTP_PROXY:-${http_proxy:-}} https=${HTTPS_PROXY:-${https_proxy:-$http}}
  inst=(-e ACADEMY_INSTALL_CI_TEST=1 -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 -e NEXT_TELEMETRY_DISABLED=1 "${direct[@]}")
  # The runner's own mark, the third lock of the installers' test switch (ci_test_guard): Gitea's runners
  # set GITEA_ACTIONS=true, GitHub's GITHUB_ACTIONS=true. Only what this runner has goes to the machines.
  for v in GITEA_ACTIONS GITHUB_ACTIONS; do [ "${!v:-}" != true ] || inst+=(-e "$v=true"); done
  if [ -n "$http$https" ]; then
    inst+=(-e NODE_USE_ENV_PROXY=1)
    for v in npm_config_ pnpm_config_; do
      [ -z "$http" ] || inst+=(-e "${v}proxy=$http")
      [ -z "$https" ] || inst+=(-e "${v}https_proxy=$https")
      inst+=(-e "${v}noproxy=$np")
    done
  fi
  for v in npm_config_fetch_retries npm_config_fetch_retry_mintimeout npm_config_fetch_retry_maxtimeout \
    pnpm_config_fetch_retries pnpm_config_fetch_retry_mintimeout pnpm_config_fetch_retry_maxtimeout; do
    [ -z "${!v:-}" ] || inst+=(-e "$v=${!v}")
  done
}

# CI only, where docker will run inside a machine: its docker0 off 172.17.0.0/16 (the outer network,
# where the runners' proxy is), dockerd with the proxy for Docker Hub but direct to the other machines.
# Written before docker is installed; its packages bring no daemon.json of their own.
inner_docker() { # machine (after use_network: dockerd goes to the other machines directly, a lab node
  # to the portal's door; through the runners' proxy it reaches none of them)
  local np=$noproxy
  [ -n "$np" ] || { bad "inner_docker before use_network: no NO_PROXY for dockerd"; return 1; }
  docker exec -i "$1" sh -c 'install -d /etc/docker /etc/systemd/system/docker.service.d && cat > /etc/docker/daemon.json' <<'EOF'
{"bip": "10.213.0.1/24", "default-address-pools": [{"base": "10.214.0.0/16", "size": 24}]}
EOF
  {
    echo "[Service]"
    for v in HTTP_PROXY HTTPS_PROXY http_proxy https_proxy; do [ -z "${!v:-}" ] || echo "Environment=$v=${!v}"; done
    echo "Environment=NO_PROXY=$np"
    echo "Environment=no_proxy=$np"
  } | docker exec -i "$1" sh -c 'cat > /etc/systemd/system/docker.service.d/ci-proxy.conf'
}

# The database server as the provider hands it over (ADR 0444): PostgreSQL 18 with pgvector from PGDG, Redis,
# both over TLS with a CA of their own (PostgreSQL: TLS 1.3 and the post-quantum X25519MLKEM768 only, as the
# owner sets the platform's up, ADR 0615), an admin user postgres, max_locks_per_transaction = 1024 (the
# data move's one-transaction restore). Nothing of ours on it. Leaves on the runner: $keys/db-ca.crt
# (what an administrator copies to the portal's server), $keys/db-admin (the admin password, handed over
# apart) and $keys/redis (Redis's password).
provision_db() { # machine, its address
  local m=$1 ip=$2
  hex 24 > "$keys/db-admin"
  hex 24 > "$keys/redis"
  chmod 600 "$keys/db-admin" "$keys/redis"
  # The passwords reach the machine on standard input, never on a command line.
  if { cat "$keys/db-admin"; echo; cat "$keys/redis"; echo; } | docker exec -i "${direct[@]}" -e "DB_IP=$ip" "$m" bash -c '
    set -euo pipefail
    read -r pg_pw; read -r redis_pw
    export DEBIAN_FRONTEND=noninteractive
    for i in 1 2 3 4 5 6; do
      apt-get update -qq && apt-get install -y -qq postgresql-common redis-server openssl ca-certificates >/dev/null &&
        /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null &&
        apt-get install -y -qq postgresql-18 postgresql-18-pgvector >/dev/null && break
      [ "$i" = 6 ] && exit 1; sleep 3
    done
    t=$(mktemp -d)
    openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=Academy CI database CA" -keyout "$t/ca.key" -out "$t/ca.crt" \
      -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -subj "/CN=$DB_IP" -keyout "$t/server.key" -out "$t/server.csr" 2>/dev/null
    printf "subjectAltName=IP:%s,DNS:db\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n" "$DB_IP" > "$t/ext.cnf"
    openssl x509 -req -in "$t/server.csr" -CA "$t/ca.crt" -CAkey "$t/ca.key" -CAcreateserial -days 30 -extfile "$t/ext.cnf" -out "$t/server.crt" 2>/dev/null
    install -m 644 "$t/ca.crt" /root/db-ca.crt
    pg=/etc/postgresql/18/main
    install -o postgres -g postgres -m 600 "$t/server.key" "$pg/academy-ci.key"
    install -o postgres -g postgres -m 644 "$t/server.crt" "$pg/academy-ci.crt"
    printf "%s\n" "listen_addresses = '"'"'*'"'"'" "ssl = on" "ssl_cert_file = '"'"'$pg/academy-ci.crt'"'"'" "ssl_key_file = '"'"'$pg/academy-ci.key'"'"'" \
      "max_locks_per_transaction = 1024" "password_encryption = scram-sha-256" \
      "ssl_min_protocol_version = '"'"'TLSv1.3'"'"'" "ssl_groups = '"'"'X25519MLKEM768'"'"'" > "$pg/conf.d/academy-ci.conf"
    echo "hostssl all all 0.0.0.0/0 scram-sha-256" >> "$pg/pg_hba.conf"
    systemctl restart postgresql@18-main
    for i in $(seq 1 30); do runuser -u postgres -- pg_isready -q && break; sleep 1; done
    runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -v "pw=$pg_pw" <<<"alter role postgres password :'"'"'pw'"'"';"
    install -d -o redis -g redis -m 750 /etc/redis/tls
    install -o redis -g redis -m 600 "$t/server.key" /etc/redis/tls/server.key
    install -o redis -g redis -m 644 "$t/server.crt" /etc/redis/tls/server.crt
    install -o redis -g redis -m 644 "$t/ca.crt" /etc/redis/tls/ca.crt
    (umask 027; printf "%s\n" "port 0" "tls-port 6380" "tls-cert-file /etc/redis/tls/server.crt" "tls-key-file /etc/redis/tls/server.key" \
      "tls-ca-cert-file /etc/redis/tls/ca.crt" "tls-auth-clients no" "bind * -::*" "requirepass $redis_pw" >> /etc/redis/redis.conf)
    systemctl restart redis-server
    rm -rf "$t"
    pg_pw="" redis_pw=""' > "$keys/provision.log" 2>&1; then
    ok "db: the provision (PostgreSQL 18 with pgvector, Redis over TLS)"
  else
    tail -30 "$keys/provision.log"; bad "db: the provision"; return 1
  fi
  docker exec "$m" cat /root/db-ca.crt > "$keys/db-ca.crt"
  local v
  v=$(PGPASSWORD=$(cat "$keys/db-admin") docker exec -i -e PGPASSWORD "$m" psql -X -qtA "host=$ip user=postgres dbname=postgres sslmode=verify-full sslrootcert=/root/db-ca.crt" \
    -c "select current_setting('server_version_num')::int / 10000 || ' ' || current_setting('max_locks_per_transaction') || ' ' || (select count(*) from pg_available_extensions where name = 'vector')" 2>&1 || true)
  [ "$v" = "18 1024 1" ] && ok "db: PostgreSQL 18 over TLS with its CA, pgvector there, max_locks_per_transaction 1024" || bad "db: PostgreSQL over TLS: $v"
  # The handshake the clients get (ADR 0615): TLS 1.3 with X25519MLKEM768, and nothing for a classic-only client.
  v=$(docker exec "$m" sh -c "openssl s_client -starttls postgres -connect $ip:5432 -tls1_3 -groups X25519MLKEM768 -CAfile /root/db-ca.crt -verify_return_error </dev/null 2>&1" || true)
  printf '%s\n' "$v" | grep -q "Negotiated TLS1.3 group: X25519MLKEM768" && ok "db: TLS 1.3 with X25519MLKEM768" ||
    bad "db: no post-quantum handshake: $(printf '%s\n' "$v" | grep -iE 'group|error|alert' | head -3)"
  if docker exec "$m" sh -c "openssl s_client -starttls postgres -connect $ip:5432 -tls1_3 -groups X25519:prime256v1 -CAfile /root/db-ca.crt </dev/null" >/dev/null 2>&1; then
    bad "db: a classic-only client got a handshake (ssl_groups)"
  else
    ok "db: a classic-only client is refused"
  fi
  v=$(REDISCLI_AUTH=$(cat "$keys/redis") docker exec -e REDISCLI_AUTH "$m" redis-cli --no-auth-warning --tls --cacert /root/db-ca.crt -h "$ip" -p 6380 ping 2>&1 || true)
  [ "$v" = PONG ] && ok "db: Redis over TLS on 6380" || bad "db: Redis over TLS: $v"
}

# What an administrator does on a new server before its installer: git, a clone of the repository
# (here from a copy of the runner's checkout at its commit, as main, standing in for the repository's Git server),
# the database server's CA beside it, the admin password in a root-only file. $1 machine, $2 the
# runner's checkout, $3 the folder on the machine.
put_checkout() {
  local m=$1 src=$2 dst=$3 name t
  name=$(basename "$dst")
  docker exec "${direct[@]}" "$m" bash -c 'command -v git >/dev/null && exit 0; export DEBIAN_FRONTEND=noninteractive
    for i in 1 2 3 4 5 6; do apt-get update -qq && apt-get install -y -qq git >/dev/null && exit 0; sleep 3; done; exit 1' >/dev/null ||
    { bad "$m: git could not be installed"; return 1; }
  t=$(mktemp -d)
  git init -q --bare "$t/$name.git"
  git -C "$t/$name.git" config receive.shallowUpdate true
  git -c safe.directory='*' -C "$src" push -q "$t/$name.git" "HEAD:refs/heads/main"
  docker exec "$m" mkdir -p /root/git
  # Owned by root on the machine: tar as root would keep the runner's owner, and git refuses to read
  # a repository that isn't the reader's ("dubious ownership").
  tar -C "$t" -cf - "$name.git" | docker exec -i "$m" tar -C /root/git --no-same-owner -xf -
  rm -rf "$t"
  docker exec "$m" git clone -q --branch main "/root/git/$name.git" "$dst" || { bad "$m: git clone into $dst"; return 1; }
}

admin_files() { # machine: the database server's CA and the admin password, root only
  docker exec "$1" install -d -m 755 /etc/academy
  docker exec -i "$1" sh -c 'cat > /etc/academy/db-ca.crt && chmod 644 /etc/academy/db-ca.crt' < "$keys/db-ca.crt"
  docker exec -i "$1" sh -c 'umask 077; cat > /root/db-admin-password' < "$keys/db-admin"
}

# The installers' warnings (lines with "!!"). Only those a container without internet and public DNS
# must show are expected (certbot for *.test, the C2PA library from github.com, the CI switch itself,
# the reminder to delete the admin password's file, and $3: what the caller expects besides). Any other
# one, and every failed companion, a real server would show too: it fails the run. With E2E_WARNINGS=list
# (the public install test on systems the maintainers' servers don't run) they are only listed; a failed
# companion still fails the run.
warnings() {
  local log=$1 what=$2 extra=${3:-} expected others
  expected="certbot could not get a certificate|the C2PA library could not be fetched|Content Credentials could not be set up|CI TEST|delete /root/db-admin-password now${extra:+|$extra}"
  if grep -q 'a companion failed' "$log"; then
    bad "$what: a companion failed (the lines before it in the log say which)"
  fi
  if [ "${E2E_WARNINGS:-}" = list ]; then
    grep -E '^[[:space:]]*!! ' "$log" | sed "s|^[[:space:]]*|      $what said: |" || true
    return 0
  fi
  others=$(grep -E '^[[:space:]]*!! ' "$log" | grep -vE "$expected" || true)
  if [ -z "$others" ]; then
    ok "$what: only the warnings expected without internet and public DNS"
  else
    bad "$what: warnings a real server would show too: $(printf '%s' "$others" | tr '\n' ' ')"
  fi
  grep -E '^[[:space:]]*!! ' "$log" | grep -E "$expected" | sed 's/^[[:space:]]*/      expected here: /' || true
}

active() { # machine, units
  local m=$1 u s
  shift
  for u in "$@"; do
    s=$(docker exec "$m" systemctl is-active "$u" 2>&1 || true)
    [ "$s" = active ] && ok "$u active" || bad "$u: $s"
  done
}

http_code() { # machine, url, expected
  local code
  code=$(docker exec "$1" curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$2" || true)
  [ "$code" = "$3" ] && ok "$2: $code" || bad "$2: $code (expected $3)"
}

# Where a release runs from: APP_DIR/current → releases/<commit>, no Git in it.
release_at() { # machine, APP_DIR, commit, name
  local cur
  cur=$(docker exec "$1" readlink -f "$2/current" 2>&1 || true)
  case $cur in "$2/releases/$3") ok "$4: current is releases/${3:0:12}" ;; *) bad "$4: current is $cur, not releases/$3" ;; esac
  docker exec "$1" test -e "$2/current/.git" && bad "$4: a Git checkout in $2/current" || ok "$4: only the runtime in $2/current (no .git)"
}

# The lab node's pairing with the console, its python image and a learner's run (infra/ci/installer-e2e.sh,
# public-install-e2e.sh). They use the caller's globals: $keys (the node's install log in
# $keys/install-lab.log, its lab CA in $keys/lab-ca.crt), $portal and $lab (the machines), $lab_ip, $door (the
# portal's lab door), $noproxy, and q (SQL on the database, the answer's rows).
lab_pair() {
  local pair b fields p_addr p_port p_fp p_secret seen token token_hash body code row n
  # The console's half of the pairing (its Lab nodes → Add a node): the code names the node's address, its
  # certificate's SHA-256 and a secret. The certificate is checked, then a join (its row as the console
  # inserts it: only the token's hash, good for a day) goes with the door and the lab CA.
  pair=$(grep -oE 'lp1_[A-Za-z0-9_-]+' "$keys/install-lab.log" | tail -1 || true)
  b=$(printf '%s' "${pair#lp1_}" | tr -- '-_' '+/')
  while [ $(( ${#b} % 4 )) -ne 0 ]; do b="$b="; done
  fields=$(printf '%s' "$b" | base64 -d 2>/dev/null || true)
  IFS=: read -r p_addr p_port p_fp p_secret _ <<< "$fields"
  if [ "$p_addr" = "$lab_ip" ] && [ "$p_port" = 7071 ] && [[ $p_fp =~ ^[0-9a-f]{64}$ && $p_secret =~ ^[0-9a-f]{32}$ ]]; then
    ok "a pairing code for $p_addr:$p_port"
  else
    bad "no pairing code in the installer's output"
  fi
  # CI only: the join the pairing starts runs under systemd, which knows nothing of the runners' proxy
  # (gVisor's download); the service waits with it, as dockerd does (inner_docker).
  {
    echo "[Service]"
    for v in HTTP_PROXY HTTPS_PROXY http_proxy https_proxy; do [ -z "${!v:-}" ] || echo "Environment=$v=${!v}"; done
    echo "Environment=NO_PROXY=$noproxy"
    echo "Environment=no_proxy=$noproxy"
  } | docker exec -i "$lab" sh -c 'install -d /etc/systemd/system/academy-lab-pair.service.d && cat > /etc/systemd/system/academy-lab-pair.service.d/ci-proxy.conf && systemctl daemon-reload && systemctl restart academy-lab-pair'
  active "$lab" academy-lab-pair
  docker cp infra/ci/pair-console.mjs "$portal:/root/pair-console.mjs" >/dev/null
  # Right after its restart the service may not listen yet.
  for _ in 1 2 3 4 5; do
    seen=$(docker exec "${direct[@]}" "$portal" node /root/pair-console.mjs "$p_addr" "$p_port" fingerprint || true)
    [ -z "$seen" ] || break
    sleep 2
  done
  [ "$seen" = "$p_fp" ] && ok "the node's certificate is the one in the code" || bad "the node's certificate: $seen, the code: $p_fp"
  token="lj_$(head -c 32 /dev/urandom | base64 -w0 | tr '+/' '-_' | tr -d '=')"
  token_hash=$(printf '%s' "$token" | sha256sum | cut -d' ' -f1)
  q "insert into platform.lab_node_joins (name, tenant_id, class, token_hash, expires_at) values ('ci-lab', null, 'standard', '$token_hash', now() + interval '1 day')" >/dev/null
  # A PEM has no quotes or backslashes: its line ends alone become \n for JSON.
  body=$(printf '{"secret":"%s","token":"%s","doorUrl":"%s","ca":"%s"}' "$p_secret" "$token" "$door" "$(sed ':a;N;$!ba;s/\n/\\n/g' "$keys/lab-ca.crt")")
  token="" p_secret=""
  code=$(printf '%s' "$body" | docker exec -i "${direct[@]}" "$portal" node /root/pair-console.mjs "$p_addr" "$p_port" pair || true)
  body=""
  [ "$code" = 202 ] && ok "the pairing taken (202): the node joins" || bad "the pairing answered $code"
  for _ in $(seq 1 120); do
    row=$(q "select status, address, dispatch_cert is not null, last_seen_at > now() - interval '2 minutes' from platform.lab_nodes where name = 'ci-lab'")
    [ "$row" = "active|https://$lab_ip:7071|t|t" ] && break
    sleep 5
  done
  docker exec "$lab" journalctl -u academy-lab-pair --no-pager > "$keys/lab-pair.log" 2>&1 || true
  if [ "$row" = "active|https://$lab_ip:7071|t|t" ]; then
    ok "lab_nodes: ci-lab active at https://$lab_ip:7071, its certificate pinned, seen now"
  else
    tail -40 "$keys/lab-pair.log"; bad "lab_nodes: ci-lab: $row"
  fi
  warnings "$keys/lab-pair.log" "the join after the pairing" "lab images: docker keeps them on the system disk"
  n=$(q "select count(*) from platform.lab_node_joins where name = 'ci-lab' and used_at is not null and node_id is not null")
  [[ $n == 1 ]] && ok "the join was used once and tied to its node" || bad "lab_node_joins: ci-lab used: $n"
  docker exec "$lab" test -e /etc/academy/lab-pair.env && bad "the pairing's settings still there" || ok "the pairing used up"
}

lab_python() {
  local cproxy row built label
  # The python image, as the console assigns it (Lab → Images): the update put the checkout's template in
  # as the platform's python image, version 1. The node fetches its description, builds it, tests it under
  # gVisor; only then is it the node's active one. A build reaches the internet through the runners' proxy.
  cproxy=${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}
  [ -z "$cproxy" ] || q "update platform.lab_nodes set build_proxy = '$cproxy' where name = 'ci-lab'" >/dev/null
  row=$(q "insert into platform.lab_node_images (node_id, image_id, wanted_version)
    select n.id, i.id, v.id from platform.lab_nodes n, platform.lab_images i join platform.lab_image_versions v on v.image_id = i.id and v.number = 1
    where n.name = 'ci-lab' and i.tenant_id is null and i.key = 'python' returning wanted_version is not null")
  [ "$row" = t ] && ok "python assigned to ci-lab, as the console does" || bad "python could not be assigned: $row"
  built=""
  for _ in $(seq 1 180); do
    built=$(q "select coalesce(ni.build_ok::text, '-'), coalesce(ni.active_version = ni.wanted_version, false) from platform.lab_node_images ni
      join platform.lab_nodes n on n.id = ni.node_id join platform.lab_images i on i.id = ni.image_id where n.name = 'ci-lab' and i.key = 'python'")
    case $built in "true|t" | false*) break ;; esac
    sleep 5
  done
  if [ "$built" = "true|t" ]; then
    ok "ci-lab built python, its smoke test passed: active"
  else
    q "select build_log from platform.lab_node_images ni join platform.lab_nodes n on n.id = ni.node_id where n.name = 'ci-lab'" | tail -30
    bad "python on ci-lab: $built"
  fi
  label=$(docker exec "$lab" docker image inspect --format '{{index .Config.Labels "academy.image"}}' academy-lab/python:latest 2>/dev/null || true)
  [ -n "$label" ] && ok "academy-lab/python:latest is the node's own build ($label)" || bad "academy-lab/python:latest isn't a build of the node's"
  for _ in $(seq 1 30); do
    row=$(q "select 'python' = any(languages) from platform.lab_nodes where name = 'ci-lab'")
    [ "$row" = t ] && break
    sleep 2
  done
  [ "$row" = t ] && ok "ci-lab offers python now" || bad "ci-lab doesn't offer python: $row"
}

lab_run() {
  local id run
  # A learner's program as the API queues one: the node takes it through the door, runs it under gVisor.
  id=$(q "insert into lab_execs (language, request) values ('python', '{\"language\": \"python\", \"code\": \"print(input()[::-1])\", \"stdin\": \"olleh\", \"timeoutMs\": 10000}'::jsonb) returning id")
  if [[ $id =~ ^[0-9a-f-]{36}$ ]]; then
    for _ in $(seq 1 60); do
      run=$(q "select status, coalesce(result->>'stdout', ''), coalesce(error, '') from lab_execs where id = '$id'")
      case $run in done* | failed*) break ;; esac
      sleep 2
    done
    case $run in
      "done|hello"*) ok "a python run on ci-lab under gVisor: hello" ;;
      *) bad "the run on ci-lab: $run" ;;
    esac
  else
    bad "no run could be queued: $id"
  fi
}

# Post-quantum stage 3 (ADR 0624): a lab peer seen by Debian 13's openssl (3.5) on a machine, trusting only one file:
# TLS 1.3 with X25519MLKEM768, a verified chain for the address, an ML-DSA-65 key that signed the handshake.
pq_peer() { # machine, address, port, CA file, what it is
  local out
  out=$(docker exec "${direct[@]}" "$1" sh -c "openssl s_client -connect '$2:$3' -tls1_3 -groups X25519MLKEM768 -CAfile '$4' -verify_ip '$2' -verify_return_error -showcerts </dev/null 2>&1; openssl x509 -noout -text -in '$4'" || true)
  if printf '%s' "$out" | grep -q 'Verify return code: 0 (ok)' && printf '%s' "$out" | grep -qi 'group: *X25519MLKEM768' &&
    printf '%s' "$out" | grep -Eqi 'Peer signature type: *ml-?dsa-?65' && printf '%s' "$out" | grep -q 'Public Key Algorithm: ML-DSA-65'; then
    ok "$5: TLS 1.3, X25519MLKEM768, ML-DSA-65 key and signature, verified by openssl $(docker exec "$1" openssl version | cut -d' ' -f2)"
  else
    bad "$5 with ML-DSA-65: $(printf '%s' "$out" | grep -Ei 'return code|group|signature|Public Key Algorithm|error' | head -6 | tr '\n' ' ')"
  fi
}
