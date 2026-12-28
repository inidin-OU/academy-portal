#!/usr/bin/env bash
# Updates this Academy portal installation to the checkout's HEAD (or to one given commit), safely:
#   build while the old version keeps serving → migrate → restart → health check →
#   back to the previous commit if anything fails.
#
# Run as root on the server:
#   sudo git -C /srv/Academy-portal pull --ff-only && sudo /srv/Academy-portal/deploy/update.sh [commit]
# It never pulls, never fetches and never moves the branch (ADR 0481): the administrator pulls by
# hand, and this works from the checkout as it is, without reaching the Git server (no credentials asked).
# It compares with origin/main as that pull left it: without a commit, HEAD must be origin/main
# itself (behind it, it stops: git pull first); a given commit must be on origin/main, and the checkout is
# back on its branch afterwards. The keys it shares with the console and the website are the files in
# /etc/academy/keys (deploy/keys.sh), which the console makes: it never makes one and keeps no copy.
# Where the deploy settings name APP_DIR (install.sh, ADR 0444), the build
# stays in the checkout and only the runtime goes to $APP_DIR/releases/<commit> (deploy/app-update.sh):
#   sudo deploy/update.sh [commit]     build, deliver, back up, migrate, switch, check; back on a failure
#   sudo deploy/update.sh rollback     current back to the release before
# No CI job runs it: no deploy is steered from the Git server. An administrator runs it on a server
# that has a checkout. "deploy <commit> bundle" takes the
# code as a git bundle on stdin (its main counts as origin/main); without "bundle" origin/main is what the
# administrator's git pull left in the checkout.
#
# In the runtime this script delivered into APP_DIR (releases/<commit>, the switch current), an
# administrator runs these commands by hand, without Git and without pnpm:
#   sudo /opt/academy/portal/current/deploy/update.sh restore-check
#   sudo /opt/academy/portal/current/deploy/update.sh preview-certificate
#   sudo /opt/academy/portal/current/deploy/update.sh "maintenance-backup <window id>"
#   sudo /opt/academy/portal/current/deploy/update.sh "maintenance-restore <backup id>"
#   sudo /opt/academy/portal/current/deploy/update.sh "verify-compliance <commit>"
# A deploy runs from the checkout, never from APP_DIR (ADR 0444: each repository installs from its
# own checkout and delivers only its runtime to APP_DIR). After the
# switch, deploy/app-update.sh calls what is set up beside the apps from the runtime:
#   deploy/update.sh companions /opt/academy/portal/current
# (release_companions below: no git, no pnpm, no migration, no image built on the server).
#
# It works out the installation by itself: the repository is where this script lives;
# the services are the systemd units whose working directory is inside it; the API's
# settings file is that unit's EnvironmentFile. Override any of it in
# /etc/academy-portal-deploy.env, e.g.:
#   ACADEMY_SERVICES="Academy-api.service academy-portal.service"
#   ACADEMY_ENV_FILE=/etc/Academy-api.env
#   ACADEMY_API_URL=http://127.0.0.1:4000   ACADEMY_WEB_URL=http://127.0.0.1:3000
#   ACADEMY_PATH=/opt/node/bin   (only if node or pnpm live outside the usual folders)
#   ACADEMY_AUTO_UPDATES=no   (leave the system's daily security updates to whoever runs the server)
#   ACADEMY_DOMAIN=academy.example.com   (the base of content., docs., git. and preview.; default: the web app's host)
#   ACADEMY_LAB_TUNNEL=on ACADEMY_LAB_TUNNEL_HOST=10.0.0.10   (over deploy/lab-tunnel.conf: the nodes' hub)
#   ACADEMY_LEGACY_HOSTS="api.old.example.org=api.academy.example.com portal.old.example.org=portal.academy.example.com"
#     (after a move to new host names, ADR 0501: the old names keep answering, see legacy_sites)
#   BACKUP_SKIP_SCHEMAS="platform admin"   (the console on another server backs its schemas up there; deploy/app-update.sh)

set -euo pipefail

# Status lines and the run's verdict (log, say, ok, warn, err, fail): deploy/ui.sh, ADR 0626.
# shellcheck source=deploy/ui.sh
declare -F ui_end >/dev/null || . "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/ui.sh"
# The shared keys' files (key_file, keys_take_over, keys_drop_copies …), read before any checkout moves.
# shellcheck source=deploy/keys.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/keys.sh"
# The loud notice for a backup kept unsealed (unsealed_dump_notice, ADR 0623).
# shellcheck source=deploy/dump-notice.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/dump-notice.sh"

# The update's functions, in deploy/update/ beside this script, in this order (each part says what it holds).
# Each is read whole when it is sourced, here, before main runs: a checkout that moves during the deploy
# changes nothing that runs.
# shellcheck source=deploy/update/main.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/main.sh"
# shellcheck source=deploy/update/deploy.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/deploy.sh"
# shellcheck source=deploy/update/hosts-role.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/hosts-role.sh"
# shellcheck source=deploy/update/services.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/services.sh"
# shellcheck source=deploy/update/preview-lab.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/preview-lab.sh"
# shellcheck source=deploy/update/media.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/media.sh"
# shellcheck source=deploy/update/sites.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/sites.sh"
# shellcheck source=deploy/update/git-health.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/update/git-health.sh"
# shellcheck source=deploy/edge-tls.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/edge-tls.sh"
# The logs' retention on this server (log_retention, ADR 0666): the same file on every server of the installation.
# shellcheck source=deploy/host-probe/log-retention.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/host-probe/log-retention.sh"

# Parsed in full before it runs, so a deploy that updates this file can't change it mid-run.
main "$@"; exit $?
