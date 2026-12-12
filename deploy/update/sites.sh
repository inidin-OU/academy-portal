# shellcheck shell=bash
# Part of deploy/update.sh, sourced by it (never run on its own): nginx and Caddy sites. Writing a site from
# its template (caddy_site, nginx_site), the upload size, the frame options, the maintenance pages, who may
# read /readyz, and the content and docs sites.

caddy_site() {
  local dir=$1 domain=$2 file=/etc/caddy/Caddyfile
  grep -q "^$domain" "$file" && return 0
  cp -p "$file" "$file.before-livekit"
  # The template's rtc block (its placeholder host), with this server's name.
  { printf '\n'; awk '$1 == "rtc.academy.example.com" {on=1} on {print} on && /^}/ {exit}' "$dir/deploy/Caddyfile" | sed "s/rtc\.academy\.example\.com/$domain/g"; } >> "$file"
  if caddy validate --config "$file" --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy; then
    echo "Caddy serves $domain (before: $file.before-livekit)"
  else
    cp -p "$file.before-livekit" "$file"
    warn "Caddy rejected the $domain site; its file is as before. Add it from deploy/Caddyfile by hand" 2>&1
  fi
}

nginx_site() {
  local dir=$1 domain=$2 template=${3:-$1/deploy/nginx-rtc.conf} placeholder=${4:-rtc\.academy\.example\.com} file link=""
  if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
    file=/etc/nginx/sites-available/$domain
    link=/etc/nginx/sites-enabled/$domain
  else
    file=/etc/nginx/conf.d/$domain.conf
  fi
  if [ ! -f "$file" ]; then
    sed "s/$placeholder/$domain/g" "$template" > "$file"
    [ -z "$link" ] || ln -sf "../sites-available/$domain" "$link"
    local checked
    if checked=$(nginx -t 2>&1) && systemctl reload nginx; then
      echo "nginx serves $domain over HTTP ($file)"
    else
      rm -f "$file" ${link:+"$link"}
      warn "nginx rejected the $domain site; removed it again. Add $template by hand. nginx -t said:" 2>&1
      printf '%s\n' "$checked" | grep -E 'emerg|error|failed' | sed 's/^/   /' | head -5
      return 0
    fi
  fi
  # HTTPS: certbot adds the certificate and the redirect to the site (once; it renews by itself).
  if [ ! -d "/etc/letsencrypt/live/$domain" ]; then
    if ! command -v certbot >/dev/null; then
      warn "certbot not found: add a certificate for $domain by hand" 2>&1
      return 0
    fi
    # A new server's certbot has no account yet: ACADEMY_CERT_EMAIL (install.sh writes it) registers one.
    certbot --nginx -d "$domain" --non-interactive --redirect --keep-until-expiring ${ACADEMY_CERT_EMAIL:+--agree-tos -m "$ACADEMY_CERT_EMAIL"} 9>&- \
      && echo "certificate for $domain from Let's Encrypt" \
      || warn "certbot could not get a certificate for $domain (DNS, port 80?): see /var/log/letsencrypt" 2>&1
  fi
}

# Large files go to the API: Studio recordings (also the videos put on slides, ADR 0113) and creative
# canvases (ADR 0101). nginx in front of it must let such bodies through. Raises client_max_body_size
# to 2048m in the server blocks of the API's host (PUBLIC_API_URL), never lowers it (0 = unlimited
# stays), adds it where a block has none; checks nginx and reloads. If nginx rejects the change, the
# files before are put back.
upload_size() {
  # Copies of the files before go outside nginx's folders, where no include would load them.
  local host files f changed="" keep=/var/lib/academy/nginx-before-upload-size
  command -v nginx >/dev/null || return 0
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  host=$(sed -n 's/^PUBLIC_API_URL=//p' "$env_file" | head -1 | sed -E 's#^https?://##; s#[:/].*$##')
  [ -n "$host" ] || return 0
  # No match is no error here: under pipefail grep's 1 would end update.sh before the message below.
  files=$(grep -rlE "server_name[^;#]*[[:space:]]${host//./[.]}([[:space:]]|;)" /etc/nginx 2>/dev/null | grep -vE '\.(before-upload-size|removed|bak)$' || true)
  if [ -z "$files" ]; then echo "upload size: no nginx site for $host found; let it accept 2048m by hand"; return 0; fi
  for f in $files; do
    awk -v host="${host//./[.]}" -v want=2048 '
      function bytes(v,  n, u) {
        n = v + 0; u = tolower(substr(v, length(v)))
        if (u == "k") return n * 1024
        if (u == "m") return n * 1048576
        if (u == "g") return n * 1073741824
        return n
      }
      function opens(s,  t) { t = s; sub(/#.*/, "", t); return gsub(/\{/, "{", t) }
      function closes(s,  t) { t = s; sub(/#.*/, "", t); return gsub(/\}/, "}", t) }
      { line[++n] = $0 }
      END {
        i = 1
        while (i <= n) {
          if (line[i] ~ /^[[:space:]]*server[[:space:]]*\{/) {
            s = i; depth = 0; e = n
            for (j = i; j <= n; j++) { depth += opens(line[j]) - closes(line[j]); if (depth <= 0) { e = j; break } }
            ours = 0
            for (j = s; j <= e; j++) if (line[j] ~ ("^[[:space:]]*server_name[^;#]*[[:space:]]" host "([[:space:]]|;)")) ours = 1
            if (ours) {
              top = 0; named = 0; depth = 0
              for (j = s; j <= e; j++) {
                if (line[j] ~ /^[[:space:]]*client_max_body_size[[:space:]]+[0-9]+[kKmMgG]?[[:space:]]*;/) {
                  v = line[j]; sub(/^[[:space:]]*client_max_body_size[[:space:]]+/, "", v); sub(/[[:space:]]*;.*/, "", v)
                  if (v != "0" && bytes(v) < want * 1048576) sub(/client_max_body_size[[:space:]]+[0-9]+[kKmMgG]?/, "client_max_body_size " want "m", line[j])
                  if (depth == 1) top = 1
                }
                if (!named && line[j] ~ /^[[:space:]]*server_name[[:space:]]/) named = j
                depth += opens(line[j]) - closes(line[j])
              }
              for (j = s; j <= e; j++) {
                print line[j]
                if (!top && j == named) { ind = line[j]; sub(/[^[:space:]].*/, "", ind); print ind "client_max_body_size " want "m; # deploy/update.sh: Studio recordings up to 2 GB (ADR 0113)" }
              }
            } else for (j = s; j <= e; j++) print line[j]
            i = e + 1
          } else { print line[i]; i++ }
        }
      }' "$f" > "$f.upload-size" || { rm -f "$f.upload-size"; continue; }
    if cmp -s "$f" "$f.upload-size"; then rm -f "$f.upload-size"; continue; fi
    mkdir -p "$keep"
    cp -p "$f" "$keep/$(basename "$f")"
    cat "$f.upload-size" > "$f"; rm -f "$f.upload-size"
    changed="$changed $f"
  done
  [ -n "$changed" ] || return 0
  log "nginx: uploads of up to 2048m to $host"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx; then
    echo "nginx lets $host take bodies of up to 2048m (changed:$changed; before: $keep/)"
  else
    for f in $changed; do cat "$keep/$(basename "$f")" > "$f"; done
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    warn "nginx rejected the larger upload size; the files are as before. Set client_max_body_size 2048m for $host by hand" 2>&1
  fi
}

# The Teams tab (/v1/teams/tab, ADR 0072) is framed by Teams; it says so with frame-ancestors. nginx
# adds "X-Frame-Options: SAMEORIGIN" to every answer, the tab's too. Turns each such add_header into
# $academy_frame_options, a map (in conf.d) that is empty for the tab, so nginx leaves the header out
# there, and SAMEORIGIN everywhere else. If nginx rejects the change, the files before are put back.
# The files are the ones nginx loads (nginx -T), wherever they are. Where none sets the header like
# that, it says what the configuration has instead.
frame_options() {
  local files f found changed="" keep=/var/lib/academy/nginx-before-frame-options map=/etc/nginx/conf.d/academy-frame-options.conf
  local pattern="^([[:space:]]*add_header[[:space:]]+[\"']?X-Frame-Options[\"']?[[:space:]]+)[\"']?SAMEORIGIN[\"']?"
  command -v nginx >/dev/null || return 0
  [ -d /etc/nginx/conf.d ] || return 0
  files=$(nginx -T 2>/dev/null | awk -v pattern="$pattern" '
    /^# configuration file / { file = substr($0, 22); sub(/:$/, "", file); next }
    tolower($0) ~ tolower(pattern) && file != "" && !(file in seen) { seen[file] = 1; print file }')
  if [ -z "$files" ]; then
    grep -q academy_frame_options "$map" 2>/dev/null && return 0
    # Nothing found is the usual case on a fresh nginx: grep's "no match" must not end the deploy.
    found=$(nginx -T 2>/dev/null | grep -i -E 'x-frame-options|^# configuration file ' | grep -i -B1 'x-frame-options' | head -12 || true)
    if [ -n "$found" ]; then
      printf 'frame options: nginx sets X-Frame-Options, but not as "add_header X-Frame-Options SAMEORIGIN"; leave it out for /v1/teams/tab by hand:\n%s\n' "$found"
    else
      echo "frame options: nothing in nginx's configuration sets X-Frame-Options; it comes from in front of nginx"
    fi
    return 0
  fi
  mkdir -p "$keep"
  for f in $files; do
    cp -p "$f" "$keep/$(basename "$f")"
    sed -E -i "s#${pattern}#\\1\$academy_frame_options#I" "$f"
    changed="$changed $f"
  done
  if [ ! -f "$map" ]; then
    printf '%s\n' '# deploy/update.sh: the Teams tab may be framed by Teams (ADR 0072); everything else keeps SAMEORIGIN.' \
      'map $uri $academy_frame_options {' '  default SAMEORIGIN;' '  /v1/teams/tab "";' '}' > "$map"
    changed="$changed $map"
  fi
  log "nginx: no X-Frame-Options for the Teams tab"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx; then
    echo "nginx leaves X-Frame-Options out for /v1/teams/tab (changed:$changed; before: $keep/)"
  else
    for f in $changed; do
      if [ "$f" = "$map" ]; then rm -f "$map"; else cat "$keep/$(basename "$f")" > "$f"; fi
    done
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    warn "nginx rejected the change; the files are as before. Leave X-Frame-Options out for /v1/teams/tab by hand" 2>&1
  fi
}

# What nginx shows when a host of the portal can't answer (ADR 0284, ADR 0355): the static page
# deploy/maintenance/academy-maintenance.html for browsers, a short JSON 503 for every other caller,
# on the web app's, the API's, the content and the docs host. The page and the snippet are copied on
# every deploy; each server block of those hosts gets an include of the snippet once
# (deploy/maintenance/include.awk). If nginx rejects the change, the files before are put back.
maintenance_pages() {
  local dir=$1 root=${ACADEMY_MAINTENANCE_WWW:-/var/www/academy-maintenance} snippets=${ACADEMY_MAINTENANCE_NGINX:-/etc/nginx/academy-maintenance} host hosts base files f changed="" keep=${ACADEMY_MAINTENANCE_KEEP:-/var/lib/academy/nginx-before-maintenance}
  command -v nginx >/dev/null || return 0
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  install -d -m 755 "$root" "$snippets"
  install -m 644 "$dir/deploy/maintenance/academy-maintenance.html" "$root/academy-maintenance.html"
  install -m 644 "$dir/deploy/maintenance/nginx-web.conf" "$snippets/web.conf"
  install -m 644 "$dir/deploy/maintenance/nginx-api.conf" "$snippets/api.conf"
  ! command -v restorecon >/dev/null || restorecon -R "$root" "$snippets" 2>/dev/null || true
  mkdir -p "$keep"
  base=$(base_host)
  hosts="$(host_of "$(setting PUBLIC_WEB_URL)") $(host_of "$(setting PUBLIC_API_URL)")${base:+ content.$base docs.$base}"
  # The API's old names after a move serve the API too (legacy_sites).
  hosts="$hosts$(legacy_names "$(host_of "$(setting PUBLIC_API_URL)")")"
  for host in $hosts; do
    case "$host" in "" | localhost | 127.0.0.1) continue ;; esac
    # The files nginx loads that have a server block for this host.
    files=$(nginx -T 2>/dev/null | awk -v host="$host" '
      /^# configuration file / { file = substr($0, 22); sub(/:$/, "", file); next }
      $1 == "server_name" { for (i = 2; i <= NF; i++) { n = $i; sub(/;$/, "", n); if (n == host && !(file in seen)) { seen[file] = 1; print file } } }')
    for f in $files; do
      awk -v host="$host" -v inc="$snippets/web.conf" -f "$dir/deploy/maintenance/include.awk" "$f" "$f" > "$f.maintenance" || { rm -f "$f.maintenance"; continue; }
      if cmp -s "$f" "$f.maintenance"; then rm -f "$f.maintenance"; continue; fi
      case " $changed " in *" $f "*) ;; *) cp -p "$f" "$keep/$(basename "$f")"; changed="$changed $f" ;; esac
      cat "$f.maintenance" > "$f" && rm -f "$f.maintenance"
    done
  done
  [ -n "$changed" ] || return 0
  log "nginx: maintenance pages"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx; then
    echo "nginx shows the maintenance page when a host of the portal can't answer (changed:$changed; before: $keep/)"
  else
    for f in $changed; do cat "$keep/$(basename "$f")" > "$f"; done
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    warn "nginx rejected the maintenance pages; the files are as before. Include $snippets/web.conf by hand" 2>&1
  fi
}

# Who may ask the API's /readyz (ADR 0337): it names the cell, the region and the running release, which is
# the operator's business, not a customer's. The API's host answers it only to this machine and to the
# admin console's addresses (ADMIN_ADDRS, and THIS_ADDR, in /etc/academy/roles.env); /healthz stays open
# for everyone. The location lives in a snippet that every server block of the API's host includes once
# (deploy/readyz-include.awk), also the one deploy/nginx-api.conf makes for a new installation. If nginx
# rejects the change, the files before are put back.
readyz_access() {
  local dir=$1 snippets=${ACADEMY_READYZ_NGINX:-/etc/nginx/academy-readyz} keep=${ACADEMY_READYZ_KEEP:-/var/lib/academy/nginx-before-readyz}
  local roles=${ACADEMY_ROLES_FILE:-/etc/academy/roles.env} host port addr allow="" files f changed="" made old
  command -v nginx >/dev/null || return 0
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  host=$(host_of "$(setting PUBLIC_API_URL)")
  case "$host" in "" | localhost | 127.0.0.1) return 0 ;; esac
  port=${api_url##*:}
  port=${port%%/*}
  for addr in $( (sed -n 's/^ADMIN_ADDRS=//p; s/^THIS_ADDR=//p' "$roles" 2>/dev/null || true) | tr -d "\"'" | tr ' ' '\n' | sort -u); do
    printf '%s' "$addr" | grep -qE '^[0-9A-Fa-f.:]{2,45}$' && allow="$allow	allow $addr;
"
  done
  made=$(mktemp)
  {
    printf '%s\n' "# Written by deploy/update.sh (readyz_access): /readyz names the cell, the region and the running release," \
      "# so only this machine and the admin console (ADMIN_ADDRS in $roles) may ask. /healthz stays open." \
      "location = /readyz {" "	allow 127.0.0.1;" "	allow ::1;"
    printf '%s' "$allow"
    printf '%s\n' "	deny all;" "	proxy_pass http://127.0.0.1:$port;" "	proxy_http_version 1.1;" \
      '	proxy_set_header Host $host;' '	proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;' \
      '	proxy_set_header X-Forwarded-Proto $scheme;' "}"
  } > "$made"
  install -d -m 755 "$snippets" "$keep"
  old="$keep/api.conf.before"
  if [ -f "$snippets/api.conf" ]; then cp -p "$snippets/api.conf" "$old"; else rm -f "$old"; fi
  cmp -s "$made" "$snippets/api.conf" 2>/dev/null || { install -m 644 "$made" "$snippets/api.conf"; changed=" $snippets/api.conf"; }
  rm -f "$made"
  ! command -v restorecon >/dev/null || restorecon -R "$snippets" 2>/dev/null || true
  # The files nginx loads that have a server block for the API's host.
  files=$(nginx -T 2>/dev/null | awk -v host="$host" '
    /^# configuration file / { file = substr($0, 22); sub(/:$/, "", file); next }
    $1 == "server_name" { for (i = 2; i <= NF; i++) { n = $i; sub(/;$/, "", n); if (n == host && !(file in seen)) { seen[file] = 1; print file } } }')
  for f in $files; do
    awk -v host="$host" -v inc="$snippets/api.conf" -f "$dir/deploy/readyz-include.awk" "$f" "$f" > "$f.readyz" || { rm -f "$f.readyz"; continue; }
    if cmp -s "$f" "$f.readyz"; then rm -f "$f.readyz"; continue; fi
    case " $changed " in *" $f "*) ;; *) cp -p "$f" "$keep/$(basename "$f")"; changed="$changed $f" ;; esac
    cat "$f.readyz" > "$f" && rm -f "$f.readyz"
  done
  [ -n "$changed" ] || return 0
  log "nginx: /readyz only for this machine and the admin console"
  if nginx -t >/dev/null 2>&1 && systemctl reload nginx; then
    ok "nginx answers /readyz only to this machine and the admin console (changed:$changed; before: $keep/)"
  else
    for f in $changed; do
      if [ "$f" = "$snippets/api.conf" ]; then
        if [ -f "$old" ]; then cat "$old" > "$f"; else rm -f "$f"; fi
      else cat "$keep/$(basename "$f")" > "$f"; fi
    done
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    warn "nginx rejected the /readyz rule; the files are as before. Restrict /readyz by hand: $snippets/api.conf says how" 2>&1
  fi
}

# The maintenance window the static page names (ADR 0355) is written by the console (its
# ADR 0007): academy-maintenance-state.timer, every 30 seconds, apart from the API, into
# /var/www/academy-maintenance/academy-maintenance.json. This deploy installs the page and nginx's snippets only.

# The separate host SCORM packages are served from (ADR 0041): content.<base host> (base_host), proxied
# to the API's /scorm/ routes only. Set up once its DNS entry exists; the API's SCORM_CONTENT_URL is
# added (and the API restarted) when it answers over HTTPS. "#SCORM_CONTENT_URL=" switches it off.
content_host() {
  local dir=$1 services=$2 domain probe i
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#SCORM_CONTENT_URL=' "$env_file" && return 0
  command -v nginx >/dev/null || return 0
  # The public base host (ACADEMY_DOMAIN or PUBLIC_WEB_URL's host), not the local address of the health check.
  domain="content.$(base_host)"
  if [ "$domain" = "content." ]; then
    echo "content host not set up: PUBLIC_WEB_URL is missing in $env_file"
    return 0
  fi
  log "Content host (SCORM)"
  if ! getent hosts "$domain" >/dev/null 2>&1; then
    echo "content host not set up: $domain has no DNS entry yet (SCORM packages stay off until it has one)"
    return 0
  fi
  nginx_site "$dir" "$domain" "$dir/deploy/nginx-content.conf" 'content\.academy\.example\.com'
  if grep -q '^SCORM_CONTENT_URL=' "$env_file"; then return 0; fi
  # Before the first activation the API intentionally returns 404: it does not yet know
  # this content host. First verify HTTPS, then configure it and check its actual health.
  probe=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://$domain/scorm/healthz") || probe=000
  if [ "$probe" = 200 ] || [ "$probe" = 404 ]; then
    printf '\n# Host for SCORM packages (ADR 0041), set up by deploy/update.sh\nSCORM_CONTENT_URL=https://%s\n' "$domain" >> "$env_file"
    log "Restarting $services (SCORM content host)"
    # shellcheck disable=SC2086
    systemctl restart $services 9>&- || warn "restarting $services failed" 2>&1
    # The API first: with several modules its start takes longer than a minute on some servers.
    healthy "$api_url" "$web_url" >/dev/null 2>&1 || true
    for i in $(seq 1 45); do
      if curl -fsS -o /dev/null --max-time 5 "https://$domain/scorm/healthz" 2>/dev/null; then
        ok "https://$domain answers: learning packages are on"
        return 0
      fi
      sleep 2
    done
    warn "content host configured but its health check did not become ready" 2>&1
    return 1
  else
    warn "https://$domain does not answer yet: SCORM packages stay off" 2>&1
  fi
}

# The docs site (ADR 0274): the handbooks apps/docs builds, static on docs.<base host>. Its build is
# copied to /var/www/academy-docs (where nginx may read it, also under SELinux) on every deploy; nginx
# gets the site and certbot its certificate once the host has a DNS entry. Then DOCS_SITE_URL in the
# API's settings tells the portal where the site is ("All handbooks" in the help) and the API is
# restarted once; the next build also gives the site its sitemap. "#DOCS_SITE_URL=" switches it off.
docs_site() {
  local dir=$1 domain out=${ACADEMY_DOCS_DIR:-/var/www/academy-docs} probe
  [ -n "$env_file" ] && [ -f "$env_file" ] || return 0
  grep -q '^#DOCS_SITE_URL=' "$env_file" && return 0
  command -v nginx >/dev/null || return 0
  domain="docs.$(base_host)"
  [ "$domain" != "docs." ] || return 0
  log "Docs site"
  if [ ! -f "$dir/apps/docs/dist/index.html" ]; then
    warn "apps/docs/dist is missing: the docs site keeps what it had" 2>&1
    return 0
  fi
  # The new build beside the old one, then swapped: readers never get half a site.
  rm -rf "$out.new" "$out.old"
  mkdir -p "$(dirname "$out")"
  if ! { cp -r "$dir/apps/docs/dist" "$out.new" && chown -R root:root "$out.new" && chmod -R u=rwX,go=rX "$out.new"; }; then
    rm -rf "$out.new"
    warn "the docs site could not be copied to $out" 2>&1
    return 0
  fi
  [ ! -d "$out" ] || mv "$out" "$out.old"
  mv "$out.new" "$out"
  rm -rf "$out.old"
  ! command -v restorecon >/dev/null || restorecon -R "$out" 2>/dev/null || true
  echo "docs site: $(find "$out" -name '*.html' | wc -l) pages in $out"
  if ! getent hosts "$domain" >/dev/null 2>&1; then
    echo "docs site not served: $domain has no DNS entry yet"
    return 0
  fi
  nginx_site "$dir" "$domain" "$dir/deploy/nginx-docs.conf" 'docs\.academy\.example\.com'
  grep -q '^DOCS_SITE_URL=' "$env_file" && return 0
  probe=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://$domain/en/") || probe=000
  if [ "$probe" != 200 ]; then
    warn "https://$domain/en/ answered $probe: the portal doesn't link the docs site yet" 2>&1
    return 0
  fi
  printf '\n# The docs site (ADR 0274), set up by deploy/update.sh\nDOCS_SITE_URL=https://%s\n' "$domain" >> "$env_file"
  if [ -n "$api_service" ]; then
    log "Restarting $api_service (docs site)"
    systemctl restart "$api_service" 9>&- || warn "restarting $api_service failed" 2>&1
    healthy "$api_url" "$web_url" >/dev/null 2>&1 || true
  fi
  ok "https://$domain answers: the portal's help links it"
}
