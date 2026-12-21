#!/usr/bin/env bash
# Dedicated synthetic lane. Never run on a named hosted database.
set -Eeuo pipefail
cd "$(dirname "$0")"
[[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" == YES && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == postgres && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || exit 65
unset PGSERVICE PGSERVICEFILE PGOPTIONS PGHOSTADDR
pg=(psql -X -w -v ON_ERROR_STOP=1)
[[ "$("${pg[@]}" -Atc "SELECT current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND to_regnamespace('auth') IS NULL AND to_regnamespace('private') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AND NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public')")" == t ]] || exit 65
"${pg[@]}" -f final-release/backend/originals/connected-live360-postgres-fixture.sql -f final-release/backend/originals/connected-live360-postgres-candidate.sql -f ultimate-guided-authority/qa-originals/private.cl360_gateway_v1.sql
"${pg[@]}" -c 'REVOKE ALL ON FUNCTION private.cl360_gateway_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role'
stage="$(node stage-capture-sql-qa.mjs --project-ref gjztkdwfmunnzhtvxrsu)"
trap 'rm -rf "$stage"' EXIT
gateway_before="$("${pg[@]}" -Atc "SELECT pg_catalog.pg_get_functiondef('private.cl360_gateway_v1(text,jsonb)'::regprocedure)")"
"${pg[@]}" -f "$stage/install-disabled.sql"
# Supabase postgres owns the automatic ADMIN-only membership (no SET/INHERIT).
"${pg[@]}" -c 'GRANT iberfit_capture_worker TO postgres WITH ADMIN TRUE, SET FALSE, INHERIT FALSE'
# Any other membership prevents pre-use rollback.
"${pg[@]}" -c 'CREATE ROLE capture_untrusted_test NOLOGIN; GRANT iberfit_capture_worker TO capture_untrusted_test'
if "${pg[@]}" -f "$stage/rollback-preuse.sql" >"$stage/member.log" 2>&1; then
  echo 'CAPTURE_ROLLBACK_UNEXPECTED_MEMBERSHIP_SUCCESS' >&2;exit 1
fi
grep -Fq 'CAPTURE_ROLLBACK_TARGET_OR_ROLE' "$stage/member.log" || { cat "$stage/member.log" >&2;exit 1; }
"${pg[@]}" -c 'REVOKE iberfit_capture_worker FROM capture_untrusted_test; DROP ROLE capture_untrusted_test'
# Unknown external dependency must cause RESTRICT failure and transaction rollback.
"${pg[@]}" -c 'CREATE VIEW public.capture_rollback_dependency_test AS SELECT singleton FROM iberfit_capture_authority.activation'
if "${pg[@]}" -f "$stage/rollback-preuse.sql" >"$stage/dependency.log" 2>&1; then
  echo 'CAPTURE_ROLLBACK_EXTERNAL_DEPENDENCY_UNEXPECTED_SUCCESS' >&2;exit 1
fi
grep -Fq 'depends on' "$stage/dependency.log" || { cat "$stage/dependency.log" >&2; exit 1; }
[[ "$("${pg[@]}" -Atc "SELECT to_regnamespace('iberfit_capture_authority') IS NOT NULL AND to_regclass('public.capture_rollback_dependency_test') IS NOT NULL")" == t ]]
"${pg[@]}" -c 'DROP VIEW public.capture_rollback_dependency_test'
"${pg[@]}" -f "$stage/rollback-preuse.sql"
[[ "$("${pg[@]}" -Atc "SELECT to_regnamespace('iberfit_capture_authority') IS NULL AND to_regnamespace('iberfit_capture_broker') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='iberfit_capture_worker')")" == t ]]
[[ "$("${pg[@]}" -Atc "SELECT pg_catalog.pg_get_functiondef('private.cl360_gateway_v1(text,jsonb)'::regprocedure)")" == "$gateway_before" ]]
"${pg[@]}" -f "$stage/install-disabled.sql"
# Additive history fence is reversible before any use and leaves the original
# gateway and history untouched. Reinstall to prove no stale dependencies.
"${pg[@]}" -f final-release/autonomy/server/history-admission-fence-qa.sql
"${pg[@]}" -f capture-sql/rollback-history-fence-preuse.sql
[[ "$("${pg[@]}" -Atc "SELECT count(*)=0 FROM pg_trigger WHERE tgname IN ('capture_history_admission_lock','capture_history_admission_at_commit','capture_reservation_history_guard')")" == t ]]
"${pg[@]}" -f final-release/autonomy/server/history-admission-fence-qa.sql
# A previously activated installation remains forward-only, even with no captures.
"${pg[@]}" -c 'UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true; UPDATE iberfit_capture_authority.activation SET enabled=false,legacy_fenced=false,ever_opened=false'
[[ "$("${pg[@]}" -Atc 'SELECT ever_opened FROM iberfit_capture_authority.activation')" == t ]]
if "${pg[@]}" -f "$stage/rollback-preuse.sql" >"$stage/used.log" 2>&1; then
  echo 'CAPTURE_ROLLBACK_AFTER_ACTIVATION_UNEXPECTED_SUCCESS' >&2;exit 1
fi
grep -Fq 'CAPTURE_ROLLBACK_USED_FORWARD_ONLY' "$stage/used.log"
if "${pg[@]}" -f capture-sql/rollback-history-fence-preuse.sql >"$stage/fence-used.log" 2>&1; then
  echo 'CAPTURE_FENCE_ROLLBACK_AFTER_ACTIVATION_UNEXPECTED_SUCCESS' >&2;exit 1
fi
grep -Fq 'CAPTURE_FENCE_ROLLBACK_USED_FORWARD_ONLY' "$stage/fence-used.log" || { cat "$stage/used.log" >&2; exit 1; }
echo 'CAPTURE_ATOMIC_INSTALL_PREUSE_ROLLBACK_AND_FORWARD_ONLY_PASS'
