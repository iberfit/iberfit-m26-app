-- Execute ONLY in the fresh local cluster created by the runner.
\set ON_ERROR_STOP on
\ir connected-live360-postgres-fixture.sql
\ir connected-live360-postgres-candidate.sql
BEGIN;
CREATE FUNCTION public.cl360_test_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %',label; END IF; RAISE NOTICE 'PASS %',label; END $$;
CREATE FUNCTION public.cl360_test_denied(op text,r jsonb,code text,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$ BEGIN BEGIN PERFORM public.iberfit_free_activity_v1(op,r); EXCEPTION WHEN OTHERS THEN IF SQLSTATE<>code THEN RAISE EXCEPTION 'FAIL % expected % got %: %',label,code,SQLSTATE,SQLERRM; END IF; RAISE NOTICE 'PASS %',label; RETURN; END; RAISE EXCEPTION 'FAIL % unexpectedly allowed',label; END $$;
SELECT public.cl360_test_assert(NOT has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE'),'default RPC closed');
SELECT public.cl360_test_assert(NOT has_function_privilege('anon','private.cl360_gateway_v1(text,jsonb)','EXECUTE'),'anonymous gateway closed');
SELECT public.cl360_test_assert((SELECT count(*)=3 FROM pg_class WHERE relnamespace='private'::regnamespace AND relname IN ('cl360_release_v1','cl360_grant_v1','cl360_history_v1') AND relrowsecurity AND relforcerowsecurity),'three forced RLS tables');
SELECT public.cl360_test_assert(NOT has_function_privilege('service_role','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE'),'service role RPC closed');
SELECT public.cl360_test_assert(NOT has_function_privilege('authenticated','private.cl360_gateway_v1(text,jsonb)','EXECUTE'),'authenticated gateway closed despite schema usage');
SELECT public.cl360_test_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role_name) CROSS JOIN unnest(ARRAY['private.cl360_release_v1','private.cl360_grant_v1','private.cl360_history_v1']) AS t(table_name) WHERE has_table_privilege(r.role_name,t.table_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),'all API roles lack direct table privileges');
-- Temporary activation in disposable database, rolled back. No direct table access.
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.cl360_gateway_v1(text,jsonb),public.iberfit_free_activity_v1(text,jsonb) TO authenticated;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SELECT '{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"free-activity-owner-sync-v1"}'::jsonb AS owner_req, '{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"coaching-free-activity-summary-v1","assignmentId":"00000000-0000-4000-8000-000000000030"}'::jsonb AS coach_req \gset
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','release closed despite EXECUTE');
RESET ROLE;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id='00000000-0000-4000-8000-000000000010';
SET LOCAL ROLE authenticated;
-- Real denial under effective roles; fixture claims are never used as grants.
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','anonymous cannot execute wrapper');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','service role cannot execute wrapper');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('cl360.jwt','{}',true);
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','JWT without session denied');
SELECT set_config('cl360.jwt','{"session_id":"invalid"}',true);
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','malformed session denied');
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000022"}',true);
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','other user session denied');
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021","is_anonymous":true}',true);
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','anonymous authenticated claim denied');
RESET ROLE;
UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 second' WHERE id='00000000-0000-4000-8000-000000000021';
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','expired session denied');
RESET ROLE;
UPDATE auth.sessions SET not_after=clock_timestamp()+interval '1 hour' WHERE id='00000000-0000-4000-8000-000000000021';
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000004',true);
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000024"}',true);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','admin not a sports data principal');
RESET ROLE;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000002',true);
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000022"}',true);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','other owner denied same client');
RESET ROLE;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true);
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'owner_req'::jsonb)->>'allowed')='false','default consent denied');
SELECT jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId','challenge',repeat('a',64)) AS native_req \gset
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('native-binding-authority',:'native_req'::jsonb)->>'ownerId')='00000000-0000-4000-8000-000000000001','native binding owner derived from auth');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('native-binding-authority',:'native_req'::jsonb)->>'sessionId')='00000000-0000-4000-8000-000000000021','native binding current session');
SELECT public.cl360_test_denied('native-binding-authority',:'native_req'::jsonb||'{"ownerId":"00000000-0000-4000-8000-000000000002"}','42501','native binding rejects supplied owner');
SELECT public.cl360_test_denied('native-binding-authority',jsonb_set(:'native_req'::jsonb,'{challenge}','"short"'),'42501','native binding rejects invalid challenge');
SELECT public.cl360_test_denied('native-binding-authority',jsonb_set(:'native_req'::jsonb,'{clientId}','"00000000-0000-4000-8000-000000000011"'),'42501','native binding rejects foreign client');

-- CPI67: reproduce the missing canonical QA assignment in this disposable
-- fixture only. Legacy linkage alone is not authorization. Creating a row
-- is a fixture transition, not a test of the hosted Admin/WebAuthn command.
RESET ROLE;
DELETE FROM public.iberfit_coach_client_assignments WHERE id='00000000-0000-4000-8000-000000000030';
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_assert(jsonb_array_length(public.iberfit_free_activity_v1('recipients',jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId'))->'recipients')=0,'missing canonical assignment hides recipient');
SELECT public.cl360_test_denied('grant',:'coach_req'::jsonb,'42501','legacy assignment alone denies coach grant');
SELECT public.cl360_test_denied('set-grant',:'coach_req'::jsonb||'{"expectedRevision":1,"allowed":true,"expectedCoachId":"00000000-0000-4000-8000-000000000003","expectedAssignmentRevision":1}','42501','missing canonical assignment denies sharing consent');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'owner_req'::jsonb)->>'allowed')='false','owner grant remains independent without canonical assignment');
RESET ROLE;
INSERT INTO public.iberfit_coach_client_assignments(id,coach_user_id,client_id,status,starts_at,ends_at,revision)
VALUES ('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000010','active',current_date-1,null,1);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('recipients',jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId'))->'recipients'->0->>'assignmentId')='00000000-0000-4000-8000-000000000030','owner recipient discovery');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'coach_req'::jsonb)->>'allowed')='false','new assignment alone does not authorize sharing');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('set-grant',:'owner_req'::jsonb||'{"expectedRevision":1,"allowed":true}')->>'revision')='2','owner CAS');
SELECT public.cl360_test_denied('set-grant',:'owner_req'::jsonb||'{"expectedRevision":1,"allowed":false}','40001','stale CAS');
SELECT public.cl360_test_assert(NOT has_table_privilege(current_user,'private.cl360_history_v1','SELECT'),'no direct history read');
SELECT public.cl360_test_denied('grant',jsonb_set(:'owner_req'::jsonb,'{clientId}','"00000000-0000-4000-8000-000000000011"'),'42501','cross-client denied');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('set-grant',:'coach_req'::jsonb||'{"expectedRevision":1,"allowed":true,"expectedCoachId":"00000000-0000-4000-8000-000000000003","expectedAssignmentRevision":1}')->>'revision')='2','independent coach consent');

SELECT public.cl360_test_denied('set-grant',:'coach_req'::jsonb||'{"expectedRevision":2,"allowed":false,"expectedCoachId":"00000000-0000-4000-8000-000000000004","expectedAssignmentRevision":1}','40001','wrong coach cannot receive consent');
SELECT public.cl360_test_denied('set-grant',:'coach_req'::jsonb||'{"expectedRevision":2,"allowed":false,"expectedCoachId":"00000000-0000-4000-8000-000000000003","expectedAssignmentRevision":2}','40001','stale assignment revision denied');
-- Node-generated independent SHA-256 vector (mixed HR and decimals).
SELECT '{"clientId":"00000000-0000-4000-8000-000000000010","consentRevision":2,"items":[{"activityId":"00000000-0000-4000-8000-000000000041","digest":"55b452d5e52353e64f9170f70e93d7860541a8a32e8c457780a3766ee35ee646","summary":{"schema":"iberfit.free-activity.owner-summary.v1","activityId":"00000000-0000-4000-8000-000000000041","clientId":"00000000-0000-4000-8000-000000000010","origin":"self-recorded","sport":"walking","startedAt":1760000000000,"endedAt":1760000120000,"activeMs":120000,"distanceMeters":123.45,"gpsPartial":false,"heartRate":{"sampleCount":3,"meanBpm":101.33,"minBpm":100,"maxBpm":103,"sourceCounts":{"ble_direct":1,"wear_os_health_services":2}},"strength":null}}]}'::jsonb AS commit_req, '{"clientId":"00000000-0000-4000-8000-000000000010","consentRevision":2,"items":[{"activityId":"00000000-0000-4000-8000-000000000041","digest":"55b452d5e52353e64f9170f70e93d7860541a8a32e8c457780a3766ee35ee646"}]}'::jsonb AS inspect_req, '{"clientId":"00000000-0000-4000-8000-000000000010","consentRevision":2,"items":[{"activityId":"00000000-0000-4000-8000-000000000042","digest":"cb9d5cd32738277a2b005928781d0b0ab6275813ac9f8feeffe326440cfa6461","summary":{"schema":"iberfit.free-activity.owner-summary.v1","activityId":"00000000-0000-4000-8000-000000000042","clientId":"00000000-0000-4000-8000-000000000010","origin":"self-recorded","sport":"walking","startedAt":1760000000000,"endedAt":1760000120000,"activeMs":120000,"distanceMeters":123.45,"gpsPartial":false,"heartRate":{"sampleCount":3,"meanBpm":101.33,"minBpm":100,"maxBpm":103,"sourceCounts":{"ble_direct":1,"wear_os_health_services":2}},"strength":null}},{"activityId":"00000000-0000-4000-8000-000000000041","digest":"0000000000000000000000000000000000000000000000000000000000000000","summary":{"schema":"iberfit.free-activity.owner-summary.v1","activityId":"00000000-0000-4000-8000-000000000041","clientId":"00000000-0000-4000-8000-000000000010","origin":"self-recorded","sport":"walking","startedAt":1760000000000,"endedAt":1760000120000,"activeMs":120000,"distanceMeters":123.45,"gpsPartial":false,"heartRate":{"sampleCount":3,"meanBpm":101.33,"minBpm":100,"maxBpm":103,"sourceCounts":{"ble_direct":1,"wear_os_health_services":2}},"strength":null}}]}'::jsonb AS bad_batch \gset
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('inspect',:'inspect_req'::jsonb)->'items'->0->>'status')='missing','missing receipt');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('commit',:'commit_req'::jsonb)->'items'->0->>'status')='stored','canonical JS SHA-256 commit');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('commit',:'commit_req'::jsonb)->'items'->0->>'status')='present','idempotent commit');
SELECT public.cl360_test_denied('commit',:'bad_batch'::jsonb,'22023','atomic batch on invalid digest');
RESET ROLE;
SELECT public.cl360_test_assert((SELECT count(*)=1 FROM private.cl360_history_v1),'invalid batch rolled back');
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('set-grant',:'owner_req'::jsonb||'{"expectedRevision":2,"allowed":false}')->>'revision')='3','owner withdrawal advances revision');
SELECT public.cl360_test_denied('commit',:'commit_req'::jsonb,'42501','withdrawal rejects old commit');
SELECT public.cl360_test_denied('inspect',:'inspect_req'::jsonb,'42501','withdrawal rejects old inspect');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'coach_req'::jsonb)->>'allowed')='true','owner sync withdrawal does not change separate coach consent');
RESET ROLE;
SELECT public.cl360_test_assert((SELECT count(*)=1 FROM private.cl360_history_v1),'withdrawal preserves historical record');

SET LOCAL ROLE authenticated;
RESET ROLE;
UPDATE public.m26_canary_clients_v26 SET active=false WHERE client_id='00000000-0000-4000-8000-000000000010';
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'owner_req'::jsonb,'42501','disabled Canary scope');
RESET ROLE;
UPDATE public.m26_canary_clients_v26 SET active=true;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000003',true);
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000023"}',true);
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'coach_req'::jsonb,'42501','coach without assurance');
SELECT public.cl360_test_denied('recipients',jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId'),'42501','recipient discovery requires assurance');
SELECT set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000023","test_assurance":"verified"}',true);
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'coach_req'::jsonb)->>'allowed')='true','coach current consent');
SELECT public.cl360_test_denied('native-binding-authority',:'native_req'::jsonb,'42501','coach cannot bind client native journal');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('recipients',jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId'))->'recipients'->0->>'coachId')='00000000-0000-4000-8000-000000000003','coach discovery restricted to actor');
SELECT public.cl360_test_denied('set-grant',:'coach_req'::jsonb||'{"expectedRevision":2,"allowed":false,"expectedCoachId":"00000000-0000-4000-8000-000000000003","expectedAssignmentRevision":1}','42501','coach cannot mutate consent');
SELECT public.cl360_test_assert((SELECT jsonb_array_length(x->'rows')=1 AND NOT ((x->'rows'->0) ? 'heartRate') AND NOT ((x->'rows'->0) ? 'summary') FROM (SELECT public.iberfit_free_activity_v1('coach-history',:'coach_req'::jsonb||'{"consentRevision":2,"cursor":null,"limit":10}') x) q),'coach summary excludes biometrics');
RESET ROLE;
UPDATE public.iberfit_coach_client_assignments SET status='ended',revision=2 WHERE id='00000000-0000-4000-8000-000000000030';
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'coach_req'::jsonb,'42501','ended canonical assignment denies prior grant');
SELECT public.cl360_test_denied('coach-history',:'coach_req'::jsonb||'{"consentRevision":2,"cursor":null,"limit":10}','42501','ended canonical assignment denies prior history');
SELECT public.cl360_test_assert(jsonb_array_length(public.iberfit_free_activity_v1('recipients',jsonb_build_object('clientId',:'owner_req'::jsonb->>'clientId'))->'recipients')=0,'ended canonical assignment hides recipient');
RESET ROLE;
UPDATE public.iberfit_coach_client_assignments SET status='active' WHERE id='00000000-0000-4000-8000-000000000030' AND revision=2;
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('coach-history',:'coach_req'::jsonb||'{"consentRevision":2,"cursor":null,"limit":10}','42501','reactivated assignment cannot reuse old consent');
SELECT public.cl360_test_assert((public.iberfit_free_activity_v1('grant',:'coach_req'::jsonb)->>'allowed')='false','assignment revision invalidates consent');
RESET ROLE;
DELETE FROM auth.sessions WHERE user_id='00000000-0000-4000-8000-000000000003';
SET LOCAL ROLE authenticated;
SELECT public.cl360_test_denied('grant',:'coach_req'::jsonb,'42501','revoked session');
RESET ROLE;
ROLLBACK;
