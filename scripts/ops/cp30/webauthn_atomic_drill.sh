#!/usr/bin/env bash
# CP30: execute only in the existing run-bound, networkless PG17 fixture.
set -euo pipefail
umask 077
for name in IBERFIT_PROD_DATABASE_URL IBERFIT_PROD_STORAGE_SERVICE_KEY IBERFIT_BACKUP_PASSPHRASE SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL; do
  [[ -z "${!name:-}" ]] || { echo CP30_SYNTHETIC_EXCESS_CREDENTIAL >&2; exit 60; }
done
source scripts/ops/m44_synthetic_recovery_service.sh
m44_fixture_connect
pg(){ docker exec -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER "$M44_SYNTHETIC_CONTAINER" "$@"; }
db=iberfit_cp30_webauthn_synthetic
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
sql(){ pg psql -X -qAt -v ON_ERROR_STOP=1 -d "$db" "$@"; }
pg createdb "$db"
sql <<'SQL'
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users);
INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
INSERT INTO auth.sessions VALUES
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000002');
SQL
# Apply the actual repository table/RLS definitions, not hand-copied approximations.
for migration in supabase/migrations/20260830033156_rc65c1_free_webauthn_assurance.sql supabase/migrations/20260908103000_webauthn_multihost_rp_binding_v1.sql; do
  awk '/^create or replace function public\.iberfit_privileged_assurance_context_v65d\(\)/{found=1;exit} {print} END{if(!found)exit 1}' "$migration" | sql
done
sql < scripts/ops/cp30/webauthn_atomic_candidate.sql
# The service role is the only executable boundary; helpers are private.
sql <<'SQL'
DO $probe$
DECLARE fn record; role_name text;
BEGIN
 FOR fn IN SELECT oid,proname FROM pg_proc WHERE pronamespace='public'::regnamespace
  AND proname IN ('iberfit_webauthn_lock_session_v1','iberfit_webauthn_commit_assurance_v1','iberfit_webauthn_finalize_registration_v1','iberfit_webauthn_finalize_authentication_v1')
 LOOP
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','authenticator'] LOOP
   IF has_function_privilege(role_name,fn.oid,'EXECUTE') THEN RAISE EXCEPTION 'CP30_RPC_EXPOSED'; END IF;
  END LOOP;
  IF has_function_privilege('service_role',fn.oid,'EXECUTE') IS DISTINCT FROM (fn.proname LIKE 'iberfit_webauthn_finalize_%') THEN
   RAISE EXCEPTION 'CP30_SERVICE_ROLE_ACL';
  END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('iberfit_webauthn_lock_session_v1','iberfit_webauthn_commit_assurance_v1','iberfit_webauthn_finalize_registration_v1','iberfit_webauthn_finalize_authentication_v1'))<>4 THEN RAISE EXCEPTION 'CP30_RPC_COUNT'; END IF;
END $probe$;
SQL
# Two independent connections. Observe the first transaction sleeping *after*
# the write, then contend on its owner lock from the other session.
sql > "$scratch/first" <<'SQL' &
SET application_name='cp30_first_enrollment';
SET statement_timeout='20s';
BEGIN;
SET LOCAL ROLE service_role;
SELECT public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureA','AQID',0,ARRAY['internal'],'singleDevice',false)->>'ok';
SELECT pg_sleep(10);
COMMIT;
SQL
first_pid=$!
ready=false
for attempt in $(seq 1 80); do
 if [[ "$(sql -c "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='cp30_first_enrollment' AND wait_event='PgSleep')")" == t ]]; then ready=true; break; fi
 sleep 0.05
done
[[ "$ready" == true ]] || { wait "$first_pid" || true; echo CP30_CONCURRENCY_BARRIER_FAILED >&2; exit 61; }
sql > "$scratch/second" <<'SQL' &
SET application_name='cp30_second_enrollment';
SET statement_timeout='20s';
SET ROLE service_role;
SELECT public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012','app.iberfit.cl','fixtureB','AQID',0,ARRAY['internal'],'singleDevice',false)->>'code';
SQL
second_pid=$!
blocked=false
for attempt in $(seq 1 80); do
 if [[ "$(sql -c "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='cp30_second_enrollment' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0)")" == t ]]; then blocked=true; break; fi
 sleep 0.05
done
wait "$first_pid"
wait "$second_pid"
[[ "$blocked" == true ]] || { echo CP30_CONCURRENCY_LOCK_NOT_OBSERVED >&2; exit 61; }
grep -qx true "$scratch/first"
grep -qx M26_WEBAUTHN_EXISTING_VERIFICATION_REQUIRED "$scratch/second"
sql <<'SQL'
DO $probe$
BEGIN
 IF (SELECT count(*) FROM public.iberfit_webauthn_credentials_v1)<>1 OR
    (SELECT count(*) FROM public.iberfit_privileged_assurance_v1)<>1 THEN
  RAISE EXCEPTION 'CP30_FIRST_ENROLLMENT_NOT_ATOMIC';
 END IF;
END $probe$;
-- Verified same-session additional enrollment remains allowed.
SET ROLE service_role;
DO $probe$
DECLARE r jsonb;
BEGIN
 r:=public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureExtra','AQID',0,ARRAY['internal'],'singleDevice',false);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CP30_VERIFIED_ENROLLMENT_DENIED'; END IF;
 r:=public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021','app.iberfit.cl','fixtureWrong','AQID',0,ARRAY['internal'],'singleDevice',false);
 IF r->>'code' IS DISTINCT FROM 'M26_AUTH_SESSION_INVALID' THEN RAISE EXCEPTION 'CP30_SESSION_SCOPE'; END IF;
 r:=public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','coach.iberfit.cl','fixtureA',0,1);
 IF r->>'code' IS DISTINCT FROM 'M26_WEBAUTHN_CREDENTIAL_CHANGED_RETRY' THEN RAISE EXCEPTION 'CP30_RP_SCOPE'; END IF;
 r:=public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureA',0,0);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CP30_ZERO_COUNTER'; END IF;
 r:=public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureA',0,3);
 IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'CP30_COUNTER_ADVANCE'; END IF;
 r:=public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000012','app.iberfit.cl','fixtureA',0,3);
 IF r->>'code' IS DISTINCT FROM 'M26_WEBAUTHN_CREDENTIAL_CHANGED_RETRY' THEN RAISE EXCEPTION 'CP30_STALE_COUNTER'; END IF;
END $probe$;
RESET ROLE;
UPDATE public.iberfit_privileged_assurance_v1 SET verified_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour';
SET ROLE service_role;
DO $probe$
BEGIN
 IF public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureExpired','AQID',0,ARRAY['internal'],'singleDevice',false)->>'code' IS DISTINCT FROM 'M26_WEBAUTHN_EXISTING_VERIFICATION_REQUIRED' THEN RAISE EXCEPTION 'CP30_EXPIRED_ASSURANCE'; END IF;
END $probe$;
RESET ROLE;
-- Force an assurance write failure; both enrollment and counter update must roll back.
ALTER TABLE public.iberfit_privileged_assurance_v1 ADD CONSTRAINT cp30_injected_failure CHECK(session_id NOT IN ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000013'));
SET ROLE service_role;
DO $probe$
BEGIN
 BEGIN
  PERFORM public.iberfit_webauthn_finalize_registration_v1('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000021','app.iberfit.cl','fixtureRollback','AQID',0,ARRAY['internal'],'singleDevice',false);
  RAISE EXCEPTION 'CP30_REGISTRATION_FAILURE_NOT_TRIGGERED';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  PERFORM public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000013','app.iberfit.cl','fixtureA',3,4);
  RAISE EXCEPTION 'CP30_AUTHENTICATION_FAILURE_NOT_TRIGGERED';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $probe$;
RESET ROLE;
DO $probe$
BEGIN
 IF EXISTS(SELECT 1 FROM public.iberfit_webauthn_credentials_v1 WHERE credential_id='fixtureRollback')
 OR (SELECT counter FROM public.iberfit_webauthn_credentials_v1 WHERE credential_id='fixtureA') IS DISTINCT FROM 3::bigint
 OR (SELECT count(*) FROM public.iberfit_privileged_assurance_v1)<>1 THEN RAISE EXCEPTION 'CP30_PARTIAL_WRITE'; END IF;
END $probe$;
UPDATE public.iberfit_webauthn_credentials_v1 SET revoked_at=clock_timestamp() WHERE credential_id='fixtureA';
SET ROLE service_role;
DO $probe$
BEGIN
 IF public.iberfit_webauthn_finalize_authentication_v1('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000011','app.iberfit.cl','fixtureA',3,4)->>'code' IS DISTINCT FROM 'M26_WEBAUTHN_CREDENTIAL_CHANGED_RETRY' THEN RAISE EXCEPTION 'CP30_REVOKED_CREDENTIAL'; END IF;
END $probe$;
RESET ROLE;
SQL
sql < scripts/ops/cp30/webauthn_atomic_rollback.sql
sql <<'SQL'
DO $probe$
BEGIN
 IF to_regprocedure('public.iberfit_webauthn_finalize_registration_v1(uuid,uuid,text,text,text,bigint,text[],text,boolean)') IS NOT NULL
 OR to_regprocedure('public.iberfit_webauthn_finalize_authentication_v1(uuid,uuid,text,text,bigint,bigint)') IS NOT NULL
 OR (SELECT count(*) FROM public.iberfit_webauthn_credentials_v1)<>2
 OR (SELECT count(*) FROM public.iberfit_privileged_assurance_v1)<>1 THEN RAISE EXCEPTION 'CP30_ROLLBACK_PARITY'; END IF;
END $probe$;
SQL
echo CP30_PG17_ATOMIC_ENROLLMENT_AUTHENTICATION_ACL_AND_ROLLBACK_VERIFIED
