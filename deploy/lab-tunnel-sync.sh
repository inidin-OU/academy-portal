#!/usr/bin/env bash
# Brings the hub's WireGuard peers in line with the joined lab nodes (ADR 0213): a node that joins
# is in the tunnel within 30 s, one that is removed is out. Run by academy-lab-tunnel-sync.timer;
# deploy/update.sh puts in the checkout, the API's settings, the shared keys' folder (deploy/keys.sh) and node.
set -euo pipefail
dir=__ACADEMY_DIR__
env_file=__ACADEMY_ENV_FILE__
keys_dir=__ACADEMY_KEYS_DIR__
node=__ACADEMY_NODE__
wg=academy-lab

peers=$(cd "$dir/apps/api" && "$node" --env-file="$env_file" --env-file="$keys_dir/console-kms-key.env" --env-file="$keys_dir/mail-settings-key.env" dist/labs/tunnel-cli.js)
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
{ wg-quick strip "$wg"; printf '\n%s\n' "$peers"; } > "$tmp"
wg syncconf "$wg" "$tmp"
