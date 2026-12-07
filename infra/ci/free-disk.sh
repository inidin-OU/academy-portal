#!/usr/bin/env bash
# GitHub's hosted runner, for the public install test (.github/workflows/install-e2e.yml): the toolchains
# the test doesn't use go, so the builds and docker's images on the machines fit (the portal's installer
# wants 20 GB free, a lab node 20 GB in /var/lib). Plain rm, no action of anyone's. GitHub's runners only.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] || { echo "free-disk.sh is for GitHub's hosted runners only" >&2; exit 1; }
df -h /
sudo rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /usr/local/.ghcup /usr/share/swift /usr/local/share/boost \
  /usr/local/share/powershell /usr/local/share/chromium /usr/local/lib/heroku /opt/hostedtoolcache/CodeQL \
  /opt/hostedtoolcache/go /opt/hostedtoolcache/PyPy /opt/hostedtoolcache/Ruby /opt/az /opt/microsoft /opt/google
docker image prune -af >/dev/null 2>&1 || true
df -h /
