#!/usr/bin/env bash
set -euo pipefail
# Synthetic-only networkless PostgreSQL runner. No hosted database or secret.
if [[ "${IBERFIT_M44_ACL_RUNNER_SYNTHETIC_ONLY:-}" != true ]] ||
   [[ ! "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ ]] ||
   [[ ! "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]; then
  echo 'IBERFIT_M44_ACL_CONTAINER_RUNNER_ISOLATION_REQUIRED' >&2
  exit 60
fi
umask 077
scratch="$(mktemp -d)"
chmod 700 "$scratch"
container="iberfit-m44-acl-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$scratch"
}
trap cleanup EXIT
# Ephemeral synthetic-only credential; never use a repository secret.
fixture_nonce=$(openssl rand -hex 32)
fixture_credential=m44-fixture-$fixture_nonce
export POSTGRES_PASSWORD=$fixture_credential
unset fixture_nonce fixture_credential
echo "::add-mask::$POSTGRES_PASSWORD"
export PGPASSWORD=$POSTGRES_PASSWORD
node scripts/ops/foundation_identity_authority_contract.mjs --generate-isolated-fixture > "$scratch/identity-rehearsal.sql"
node scripts/ops/foundation_draft_authority_contract.mjs --generate-isolated-fixture > "$scratch/draft-rehearsal.sql"
# The image may be pulled by the Docker daemon beforehand;
# the running database and pg_dump/pg_restore share ONE container
# whose network is disabled. No host or runner ports are published.
docker run --detach --name "$container" --network none \
  -e POSTGRES_USER=supabase_admin \
  -e POSTGRES_PASSWORD \
  -e POSTGRES_DB=postgres \
  -v "$scratch:/work" \
  -v "$PWD/scripts/ops/m44_synthetic_acl_restore_drill.sh:/drill.sh:ro" \
  -v "$PWD/scripts/ops/foundation_legacy_ddl_rehearsal.sql:/foundation-fixture.sql:ro" \
  supabase/postgres:17.6.1.147 >/dev/null
[[ "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")" == none ]]
[[ -z "$(docker port "$container")" ]]
ready=false
for attempt in $(seq 1 90); do
  if docker exec -e PGPASSWORD "$container" \
    psql -X -A -t -h 127.0.0.1 -p 5432 -U supabase_admin -d postgres \
    -v ON_ERROR_STOP=1 -c 'SELECT 1' 2>/dev/null | grep -qx 1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "$ready" != true ]]; then
  echo 'IBERFIT_M44_OFFLINE_POSTGRES_START_FAILED'
  exit 61
fi
docker exec "$container" sh -n /drill.sh
docker exec \
  -e IBERFIT_M44_SYNTHETIC_ONLY=true \
  -e PGHOST=127.0.0.1 -e PGPORT=5432 \
  -e PGDATABASE=postgres -e PGUSER=supabase_admin \
  -e PGPASSWORD \
  -e IBERFIT_M44_DRILL_DIR=/work \
  "$container" sh /drill.sh
# Same isolated PG17 container; a fresh synthetic-only database.
docker exec -e PGPASSWORD "$container" \
  createdb -h 127.0.0.1 -p 5432 -U supabase_admin iberfit_foundation_acl_rehearsal
docker exec -e PGPASSWORD \
  -e PGOPTIONS='-c iberfit.foundation_fixture=true' "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_acl_rehearsal -v ON_ERROR_STOP=1 -f /foundation-fixture.sql \
  | grep -qx 'FOUNDATION_ACL_DML_RLS_EXISTING_TRIGGER_FK_SYNTHETIC_PASS'
docker exec -e PGPASSWORD "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_acl_rehearsal -v ON_ERROR_STOP=1 \
  -c "SELECT CASE WHEN to_regclass('public.foundation_fixture_sessions') IS NULL AND to_regrole('foundation_fixture_auth') IS NULL THEN 'FOUNDATION_FIXTURE_ROLLBACK_VERIFIED' ELSE 'FAIL' END" \
  | grep -qx 'FOUNDATION_FIXTURE_ROLLBACK_VERIFIED'
# Exact PROD/QA source and selected policies, synthetic rows only.
docker exec -e PGPASSWORD "$container" \
  createdb -h 127.0.0.1 -p 5432 -U supabase_admin -T template0 -O postgres iberfit_foundation_identity_rehearsal
docker exec -e PGPASSWORD \
  -e PGOPTIONS='-c iberfit.foundation_fixture=true' "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_identity_rehearsal -v ON_ERROR_STOP=1 -f /work/identity-rehearsal.sql \
  | grep -qx 'FOUNDATION_IDENTITY_EXACT_SOURCE_POLICY_MATRIX_PASS'
docker exec -e PGPASSWORD "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_identity_rehearsal -v ON_ERROR_STOP=1 \
  -c "SELECT CASE WHEN to_regclass('public.user_profiles') IS NULL AND to_regnamespace('private') IS NULL THEN 'FOUNDATION_IDENTITY_FIXTURE_ROLLBACK_VERIFIED' ELSE 'FAIL' END" \
  | grep -qx 'FOUNDATION_IDENTITY_FIXTURE_ROLLBACK_VERIFIED'
# Exact draft RPCs from both environments; test only synthetic actors and rows.
docker exec -e PGPASSWORD "$container" \
  createdb -h 127.0.0.1 -p 5432 -U supabase_admin -T template0 -O postgres iberfit_foundation_draft_rehearsal
docker exec -e PGPASSWORD \
  -e PGOPTIONS='-c iberfit.foundation_fixture=true' "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_draft_rehearsal -v ON_ERROR_STOP=1 -f /work/draft-rehearsal.sql \
  | grep -qx 'FOUNDATION_DRAFT_EXACT_SOURCE_NULL_SCOPE_MATRIX_PASS'
docker exec -e PGPASSWORD "$container" \
  psql -X -qAt -h 127.0.0.1 -p 5432 -U supabase_admin \
  -d iberfit_foundation_draft_rehearsal -v ON_ERROR_STOP=1 \
  -c "SELECT CASE WHEN to_regclass('public.m26_session_drafts_v431') IS NULL AND to_regnamespace('auth') IS NULL THEN 'FOUNDATION_DRAFT_FIXTURE_ROLLBACK_VERIFIED' ELSE 'FAIL' END" \
  | grep -qx 'FOUNDATION_DRAFT_FIXTURE_ROLLBACK_VERIFIED'
echo 'FOUNDATION_DRAFT_EXACT_SOURCE_NULL_SCOPE_MATRIX_AND_ROLLBACK_VERIFIED'
echo 'IBERFIT_M44_SYNTHETIC_DATABASE_NETWORK_NONE_NO_PORTS_VERIFIED'
