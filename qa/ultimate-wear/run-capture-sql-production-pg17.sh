#!/usr/bin/env bash
# Disposable synthetic production-shaped fixture only; never connects to hosted PROD.
set -Eeuo pipefail
cd "$(dirname "$0")"
[[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" == YES && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == postgres && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || exit 65
unset PGSERVICE PGSERVICEFILE PGOPTIONS PGHOSTADDR
pg=(psql -X -w -v ON_ERROR_STOP=1)
[[ "$("${pg[@]}" -Atc "SELECT current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND to_regnamespace('auth') IS NULL AND to_regnamespace('private') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AND NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public')")" == t ]] || exit 65
"${pg[@]}" -f final-release/backend/originals/connected-live360-postgres-fixture.sql
stage="$(node stage-capture-sql-production.mjs --project-ref pjhmrhejsoofmouedavw)"
trap 'rm -rf "$stage"' EXIT
if "${pg[@]}" -f "$stage/install-disabled.sql" >"$stage/wrong-environment.log" 2>&1; then
 echo 'CAPTURE_PRODUCTION_WRONG_ENVIRONMENT_OPENED' >&2;exit 1
fi
grep -Fq 'CAPTURE_INSTALL_TARGET_DRIFT' "$stage/wrong-environment.log"
[[ "$("${pg[@]}" -Atc "SELECT to_regclass('private.cl360_release_v1') IS NULL AND to_regnamespace('iberfit_capture_authority') IS NULL")" == t ]]
"${pg[@]}" <<'SQL'
CREATE OR REPLACE FUNCTION public.iberfit_environment() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"environment":"PRODUCTION"}'::jsonb $$;
DROP TABLE public.m26_canary_clients_v26;
SQL
"${pg[@]}" -f "$stage/install-disabled.sql"
"${pg[@]}" <<'SQL'
DO $assert$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.cl360_release_v1 WHERE singleton AND NOT enabled AND project_ref='pjhmrhejsoofmouedavw') THEN RAISE EXCEPTION 'MISSING_PRODUCTION_RELEASE'; END IF;
 BEGIN
  UPDATE private.cl360_release_v1 SET enabled=true;
  RAISE EXCEPTION 'PRODUCTION_RELEASE_OPENED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true;
  RAISE EXCEPTION 'PRODUCTION_AUTHORITY_OPENED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE iberfit_capture_authority.activation SET ever_opened=true;
  RAISE EXCEPTION 'PRODUCTION_HISTORY_MARKER_FALSIFIED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 PERFORM set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
 BEGIN
  PERFORM private.cl360_gateway_v1('native-binding-authority',jsonb_build_object('clientId','00000000-0000-4000-8000-000000000010','challenge',repeat('a',64)));
  RAISE EXCEPTION 'PRODUCTION_GATEWAY_OPENED';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM<>'CL360_RELEASE_CLOSED' THEN RAISE; END IF;
 END;
END $assert$;
SQL
# Supabase postgres owns automatic ADMIN-only membership; disposable superuser can model it.
"${pg[@]}" -c 'GRANT iberfit_capture_worker TO postgres WITH ADMIN TRUE, SET FALSE, INHERIT FALSE'
"${pg[@]}" -f "$stage/rollback-preuse.sql"
[[ "$("${pg[@]}" -Atc "SELECT to_regnamespace('iberfit_capture_authority') IS NULL AND to_regnamespace('iberfit_capture_broker') IS NULL AND to_regclass('private.cl360_release_v1') IS NULL AND to_regclass('private.cl360_history_v1') IS NULL AND to_regprocedure('private.cl360_gateway_v1(text,jsonb)') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='iberfit_capture_worker') AND (SELECT count(*) FROM public.clients)=2")" == t ]]
"${pg[@]}" -f "$stage/install-disabled.sql"
echo 'CAPTURE_PRODUCTION_ATOMIC_CLOSED_INSTALL_AND_ROLLBACK_PASS'
