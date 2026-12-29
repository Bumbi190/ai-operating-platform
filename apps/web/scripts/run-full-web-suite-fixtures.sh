#!/usr/bin/env bash
# Own a fresh fixture for this Vitest invocation and remove it on every exit.
set -euo pipefail

fixture=omnira-website-build-test-20261014
label=atlas-live-build-20261014
url=postgresql://postgres:local-fixture@127.0.0.1:54389/omnira_website_test
repo=$(git rev-parse --show-toplevel)
: "${RUNNER_TEMP:?Set RUNNER_TEMP for the Full Web JSON report}"

context=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
if [[ "$context" != unix://* || "${DOCKER_HOST:-$context}" != unix://* ]]; then
  echo '::error::The Full Web SQL fixture requires a local Docker socket.'
  exit 1
fi
if docker container inspect "$fixture" >/dev/null 2>&1; then
  echo '::error::The Full Web SQL fixture name is already in use.'
  exit 1
fi

container_id=$(docker run --detach --rm --name "$fixture" \
  --label "com.omnira.testplan=$label" \
  --publish 127.0.0.1:54389:5432 \
  --env POSTGRES_DB=omnira_website_test --env POSTGRES_PASSWORD=local-fixture \
  postgres@sha256:ca0bd484cb98bf4b24eb1010e73fb3fcbd6714d240fbc1a10eea5b7dbecb641d)
if [[ ! "$container_id" =~ ^[0-9a-f]{64}$ ]]; then
  echo '::error::No owned Full Web SQL fixture container ID.'
  exit 1
fi
trap 'docker rm --force "$container_id" >/dev/null' EXIT

ready=false
for attempt in {1..30}; do
  if PGCONNECT_TIMEOUT=1 psql -X -w -t -A -d "$url" -c 'select 1' 2>/dev/null | grep -qx 1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo '::error::Full Web SQL fixture did not become ready.'
  exit 1
fi

bootstrap_log=$(mktemp "$RUNNER_TEMP/full-web-sql-bootstrap.XXXXXX")
(
  cd "$repo"
  WEBSITE_BUILD_TEST_DATABASE_URL="$url" WEBSITE_BUILD_TEST_KEEP_DATABASE=1 \
    node apps/web/scripts/test-website-build-db.mjs
) | tee "$bootstrap_log"
mapfile -t templates < <(sed -nE 's/^KEEP_DB=(website_test_[0-9]{13})$/\1/p' "$bootstrap_log")
if (( ${#templates[@]} != 1 )); then
  echo '::error::Expected one freshly bootstrapped Full Web SQL template.'
  exit 1
fi
template="${templates[0]}"
# No test worker can connect to the shared template itself.
docker exec "$container_id" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres \
  -c "alter database \"$template\" allow_connections false;"

cd "$repo/apps/web"
unset WEBSITE_BUILD_TEST_DATABASE_NAME
export OMNIRA_FULL_WEB_SQL_TEMPLATE="$template"
export OMNIRA_FULL_WEB_SQL_CONTAINER_ID="$container_id"
npx --no vitest run \
  --reporter=default --reporter=json --outputFile="$RUNNER_TEMP/full-web-suite.json"
