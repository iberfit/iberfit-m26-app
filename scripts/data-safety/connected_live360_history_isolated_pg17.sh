#!/usr/bin/env bash
# CI synthetic cluster only; exact candidate SQL, no hosted database.
set -Eeuo pipefail
if [[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" != YES || "${PGHOST:-}" != 127.0.0.1 ||
      "${PGPORT:-}" != 5432 || "${PGUSER:-}" != postgres || "${PGDATABASE:-}" != postgres ||
      ! "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]]; then
  echo CL360_ISOLATED_PG17_ONLY >&2; exit 65
fi
cd "$(dirname "$0")/../.."
psql_synthetic(){
  docker run --interactive --rm --network host \
    -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE \
    -v "$PWD:/repo:ro" postgres:17-alpine psql -X -q -v ON_ERROR_STOP=1 "$@"
}
[[ "$(psql_synthetic -Atc "SELECT current_setting('server_version_num')::int/10000=17 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private')) AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')) AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role'))")" == t ]] || { echo CL360_FRESH_PG17_REQUIRED >&2; exit 65; }
psql_synthetic -f /repo/qa/sql/connected-live360-postgres-certification.sql
# Test transaction rolls back activation/grants and fixtures remain synthetic.
[[ "$(psql_synthetic -Atc "SELECT NOT enabled AND qa_client_id IS NULL AND NOT has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE') AND NOT has_function_privilege('authenticated','private.cl360_gateway_v1(text,jsonb)','EXECUTE') AND (SELECT count(*)=0 FROM private.cl360_grant_v1) AND (SELECT count(*)=0 FROM private.cl360_history_v1) FROM private.cl360_release_v1")" == t ]] || { echo CL360_POST_TEST_CLOSURE_FAILED >&2; exit 65; }
echo CL360_DISPOSABLE_POSTGRES_PASS
