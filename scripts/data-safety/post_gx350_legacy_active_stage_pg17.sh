#!/usr/bin/env bash
# No hosted secrets or real data. Use existing disposable PG17 runner.
set -Eeuo pipefail
[[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" == YES && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGUSER:-}" == postgres && "${PGDATABASE:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || exit 65
db(){ docker run --interactive --rm --network host -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE -v "$PWD:/repo:ro" postgres:17-alpine psql -X -q -v ON_ERROR_STOP=1 "$@"; }
[[ "$(db -Atc "SELECT current_setting('server_version_num')::int/10000=17 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test')) AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m'));")" == t ]] || exit 65
db -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
for p in 20261008190500_connected360_authorization_provider_domain_v5 20261012070000_connected360_v46_production_closed_staging 20261012160000_connected360_production_native_e2e_macro 20261012230000_connected360_v47_prod_daily_health_macro 20261103114500_connected360_v47_bounded_owner_history_read 20261111131000_connected360_v47_last_seven_owner_history; do
 db -f "/repo/supabase/migrations/$p.sql"
done
db -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
db <<'SQL'
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true,change_ticket='SYNTHETIC_LEGACY_ACTIVE' WHERE id;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
DO $legacy$ DECLARE g uuid; p jsonb; d date:=(now() AT TIME ZONE 'America/Santiago')::date-2; BEGIN
 g:=(public.m26_wearable_v47_authorize_prod_v1(NULL,0,ARRAY['exerciseSessions'])->>'grantId')::uuid;
 PERFORM gx_test.assert(g IS NOT NULL,'legacy grant');
 p:=jsonb_build_object('schema','iberfit.connected360.v46.ingest.v1','exerciseEvidence',jsonb_build_array(jsonb_build_object('observationKey',repeat('b',64),'sport','running','startedAt',(d::timestamp+interval '12 hours') AT TIME ZONE 'America/Santiago','endedAt',(d::timestamp+interval '13 hours') AT TIME ZONE 'America/Santiago','acquiredAt',date_trunc('second',now()),'distanceMeters',3000)));
 PERFORM gx_test.assert(public.m26_wearable_v46_import_prod_v1(g,p)->>'inserted'='1','legacy import before staging');
END $legacy$;
RESET ROLE;
SQL
before="$(db -Atc "SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.m26_wearable_exercise_evidence_v46 e;")"
[[ "$before" =~ ^[a-f0-9]{32}$ ]]
# First prove a failure after all installers and closure assertions aborts the
# entire transaction, restoring exact schema and existing activity.
work="$(mktemp -d)"; chmod 700 "$work"; trap 'rm -rf -- "$work"' EXIT
schema_digest(){
 docker run --rm --network host -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE postgres:17-alpine pg_dump --schema-only --format=plain | sed '/^\\restrict /d;/^\\unrestrict /d' | sha256sum | cut -d ' ' -f 1
}
schema_before="$(schema_digest)"
[[ "$schema_before" =~ ^[a-f0-9]{64}$ ]]
node qa/connected360/legacy-active-stage-proof.mjs --inject-failure > "$work/failed.sql"
if db < "$work/failed.sql" > "$work/failure.log" 2>&1; then echo 'C360_EXPECTED_FAILURE_MISSING' >&2; exit 65; fi
grep -Fq 'C360_ACTIVE_STAGE_INJECTED_FAILURE' "$work/failure.log"
[[ "$(schema_digest)" == "$schema_before" ]]
[[ "$(db -Atc "SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY id)::text) FROM public.m26_wearable_exercise_evidence_v46 e;")" == "$before" ]]
[[ "$(db -Atc "SELECT enabled AND to_regprocedure('public.m26_wearable_v60_android_coach_activity_page_v1(uuid,timestamptz,uuid)') IS NULL FROM public.m26_wearable_v46_release_control_prod WHERE id;")" == t ]]
echo 'POST_GX350_LEGACY_ACTIVE_ATOMIC_FAILURE_ROLLBACK_PASS'
node qa/connected360/legacy-active-stage-proof.mjs | db
after="$(db -Atc "SELECT md5(jsonb_agg(to_jsonb(e)-'active_seconds' ORDER BY id)::text) FROM public.m26_wearable_exercise_evidence_v46 e;")"
[[ "$before" == "$after" ]]
db <<'SQL'
SELECT gx_test.expect_error('UPDATE public.m26_wearable_v46_release_control_prod SET swimming_enabled=true WHERE id','23514','swimming closed');
SELECT gx_test.expect_error('UPDATE public.m26_wearable_v46_release_control_prod SET apple_exercise_enabled=true WHERE id','23514','Apple closed');
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
SELECT gx_test.assert(public.m26_wearable_v46_capabilities_prod_v1()->>'serverEnabled'='true','legacy service still active');
SELECT gx_test.assert(public.m26_wearable_v46_capabilities_prod_v1()->>'swimmingEnabled'='false','new swimming not advertised');
SELECT gx_test.assert(NOT (public.m26_wearable_v46_my_summary_prod_v1() ? 'activityHistoryAvailable'),'new history not advertised');
SELECT gx_test.expect_error('SELECT public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL)','42501','new history RPC closed');
SELECT gx_test.expect_error('SELECT public.m26_wearable_v53_authorize_apple_exercise_v1(NULL,0,true)','42501','new Apple RPC closed');
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000002');
SET ROLE authenticated;
SELECT gx_test.expect_error($q$SELECT public.m26_wearable_v60_android_coach_activity_page_v1('30000000-0000-4000-8000-000000000001',NULL,NULL)$q$,'42501','new Coach RPC closed');
RESET ROLE;
-- Post-commit old API must still write, replay and deny foreign grants.
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SELECT set_config('gx_test.stage_grant',(SELECT grant_id::text FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id='10000000-0000-4000-8000-000000000001' AND provider='health_connect'),false);
SET ROLE authenticated;
DO $continued$ DECLARE
 g uuid:=current_setting('gx_test.stage_grant')::uuid;
 p jsonb;
 d date:=(now() AT TIME ZONE 'America/Santiago')::date-1;
BEGIN
 p:=jsonb_build_object('schema','iberfit.connected360.v46.ingest.v1','exerciseEvidence',jsonb_build_array(jsonb_build_object('observationKey',repeat('c',64),'sport','running','startedAt',(d::timestamp+interval '12 hours') AT TIME ZONE 'America/Santiago','endedAt',(d::timestamp+interval '13 hours') AT TIME ZONE 'America/Santiago','acquiredAt',date_trunc('second',now()),'distanceMeters',4200)));
 PERFORM gx_test.assert(public.m26_wearable_v46_import_prod_v1(g,p)->>'inserted'='1','legacy post-stage import');
 PERFORM gx_test.assert(public.m26_wearable_v46_import_prod_v1(g,p)->>'unchanged'='1','legacy post-stage replay');
 PERFORM gx_test.expect_error(format('SELECT public.m26_wearable_v46_import_prod_v1(%L,%L)',g,jsonb_set(p,'{exerciseEvidence,0,sport}','"swimming"')),'42501','new swimming denied in legacy API');
 PERFORM gx_test.expect_error(format('SELECT public.m26_wearable_v46_import_prod_v1(%L,%L)',g,jsonb_set(p,'{exerciseEvidence,0,avgBpm}','140')),'42501','independent heart-rate permission');
 PERFORM set_config('gx_test.stage_payload',p::text,false);
END $continued$;
RESET ROLE;
SELECT gx_test.assert((SELECT count(*)=2 FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id='10000000-0000-4000-8000-000000000001' AND provider='health_connect'),'two retained legacy records');
SELECT gx_test.actor('10000000-0000-4000-8000-000000000003');
SET ROLE authenticated;
DO $foreign$ BEGIN
 PERFORM gx_test.expect_error(format('SELECT public.m26_wearable_v46_import_prod_v1(%L,%L)',current_setting('gx_test.stage_grant'),current_setting('gx_test.stage_payload')),'42501','foreign grant denied');
END $foreign$;
RESET ROLE;
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM private.m26_wearable_coach_consent_v49),'staged consent ledger stays empty');
-- Explicit owner deletion must keep functioning after V50 changes.
-- Switch the synthetic JWT back to the owner before firing the real trigger.
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
BEGIN;
INSERT INTO public.m26_wearable_consents_v44(actor_user_id,client_id,provider,action)
 VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','health_connect','delete');
INSERT INTO public.m26_wearable_revocation_events_v2(owner_user_id,client_id,provider)
 VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','health_connect');
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id='10000000-0000-4000-8000-000000000001'),'legacy owner erasure still works');
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
DO $revoked$ BEGIN
 PERFORM gx_test.expect_error(format('SELECT public.m26_wearable_v46_import_prod_v1(%L,%L)',current_setting('gx_test.stage_grant'),current_setting('gx_test.stage_payload')),'42501','revoked grant cannot reimport');
END $revoked$;
RESET ROLE;
ROLLBACK;
SELECT gx_test.assert((SELECT count(*)=2 FROM public.m26_wearable_exercise_evidence_v46 WHERE owner_user_id='10000000-0000-4000-8000-000000000001'),'synthetic erasure transaction rolled back');
SQL
echo 'POST_GX350_LEGACY_ACTIVE_WRITE_REPLAY_REVOCATION_PASS'
echo 'POST_GX350_LEGACY_ACTIVE_STAGE_SYNTHETIC_PASS_ONLY'
