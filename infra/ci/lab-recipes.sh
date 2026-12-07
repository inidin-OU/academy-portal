#!/usr/bin/env bash
# Builds recipes of the base labs (infra/lab-images/<key>) and of the Git area's image (infra/git) as
# a test (.gitea/workflows/lab-recipes.yml). Nothing is pushed: the platform builds the base labs on a
# lab node when the console asks (ADR 0488), the portal's deploy builds the Git area's image.
#
#   bash infra/ci/lab-recipes.sh [folder ...]     (none: every recipe)
#
# Per folder: every FROM names its base by digest (FROM scratch aside), the build goes through, and a
# lab image has what the wrapper that runs learners' code needs (sh, tar, timeout, head, date and a
# /work anyone may write to), checked as nobody without network, and its container test in
# infra/ci/lab-tests/<key>.mjs passes where it has one. The exit code is 1 when one fails.
set -uo pipefail

# The runners reach outside only through the proxy: the builds' package installs too.
proxy=()
for v in HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy; do proxy+=(--build-arg "$v"); done
dirs=("$@")
[ ${#dirs[@]} -gt 0 ] || dirs=(infra/lab-images/*/ infra/git)
failed=0
for d in "${dirs[@]}"; do
  d=${d%/}
  [ -f "$d/Dockerfile" ] || continue
  if grep -E '^FROM ' "$d/Dockerfile" | grep -vE '@sha256:[0-9a-f]{64}( |$)|^FROM scratch( |$)' | grep -q .; then
    echo "!! $d/Dockerfile: every FROM needs a digest (image:tag@sha256:…)"
    failed=1
    continue
  fi
  tag="academy-recipe-test/$(basename "$d"):ci"
  echo "== $d"
  if ! docker build -q --pull "${proxy[@]}" -t "$tag" "$d" >/dev/null; then
    echo "!! $d: the build failed"
    failed=1
    continue
  fi
  case $d in
    infra/git | infra/lab-images/relay) ;;
    infra/lab-images/*)
      timeout --kill-after=10 60 docker run --rm --network=none --user=65534:65534 --memory=512m --pids-limit=128 \
        --entrypoint /bin/sh "$tag" -c \
        'for c in sh tar timeout head date; do command -v $c >/dev/null || { echo "missing: $c"; exit 3; }; done; test -w /work' ||
        { echo "!! $d: the image lacks what the lab's wrapper needs"; failed=1; }
      # A recipe's own container test, when it has one (infra/ci/lab-tests/<key>.mjs, ADR 0555): run in the
      # built image as nobody without network, read-only but /tmp, with limits and at most 5 minutes; the
      # script is piped in, so nothing of it goes into the image, and no environment of the runner goes along.
      t="infra/ci/lab-tests/$(basename "$d").mjs"
      if [ -f "$t" ]; then
        timeout --kill-after=10 300 docker run --rm -i --network=none --user=65534:65534 --read-only \
          --tmpfs /tmp:rw,size=64m --memory=1g --pids-limit=256 --cap-drop=ALL --security-opt=no-new-privileges \
          --entrypoint node "$tag" --no-warnings --input-type=module - <"$t" ||
          { echo "!! $d: its container test failed"; failed=1; }
      fi
      ;;
  esac
  docker image rm "$tag" >/dev/null 2>&1 || true
  echo "$d: ok"
done
exit "$failed"
