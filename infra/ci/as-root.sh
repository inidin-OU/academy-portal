#!/usr/bin/env sh
# Runs one command as root for CI (.gitea/workflows/ci.yml): in the container from
# root-tests.Dockerfile, in the current folder of the job's checkout (mounted at the same path,
# node_modules included), inside the network namespace of the job's Redis and PostgreSQL, where
# both answer on localhost. Files the command leaves in the checkout are handed back to the
# runner's user, so the next job can clean it up.
#   sh infra/ci/as-root.sh <command> [args…]      (CI_NAME as in the workflow)
set -eu
: "${CI_NAME:?run from the CI workflow}"
root=$(git rev-parse --show-toplevel)
exec docker run --rm --privileged \
  --network "container:$CI_NAME-redis" \
  -v "$root:$root" -w "$(pwd)" \
  -e CI=true \
  -e TEST_DATABASE_URL=postgres://academy:academy@127.0.0.1:5432/academy_test \
  -e TEST_REDIS_URL=redis://127.0.0.1:6379/15 \
  -e OWNER="$(id -u):$(id -g)" -e ROOT="$root" \
  "$CI_NAME-root" sh -c '"$@"; status=$?; find "$ROOT" -xdev -user 0 -exec chown -h "$OWNER" {} +; exit $status' sh "$@"
