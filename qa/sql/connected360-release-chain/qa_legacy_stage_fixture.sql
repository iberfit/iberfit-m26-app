-- Disposable PG17 fixture ONLY. Commit legacy activity while new providers
-- remain structurally closed; later inverse must retain the exact activity.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'gx_hosted_qa_rehearsal'
 OR current_user<>'postgres'
 OR to_regnamespace('gx_rehearsal_helpers') IS NULL
 OR to_regnamespace('gx_test') IS NOT NULL
 OR (public.iberfit_environment() @> '{"environment":"QA","realDataAllowed":false,"productionBlocked":true}'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'C360_LEGACY_STAGE_FIXTURE_ONLY'; END IF;
END $guard$;
SELECT gx_rehearsal_helpers.expect_error('UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true WHERE id','23514','general switch structurally closed');
SELECT gx_rehearsal_helpers.expect_error('UPDATE public.m26_wearable_v46_release_control_prod SET swimming_enabled=true WHERE id','23514','swimming structurally closed');
SELECT gx_rehearsal_helpers.expect_error('UPDATE public.m26_wearable_v46_release_control_prod SET apple_exercise_enabled=true WHERE id','23514','Apple structurally closed');
INSERT INTO public.m26_wearable_authorization_sources_v3(owner_user_id,client_id,provider,grant_id,revocation_cursor,scopes)
VALUES('10000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','health_connect','70000000-0000-4000-8000-000000000003',0,ARRAY['steps']);
SELECT gx_rehearsal_helpers.actor('10000000-0000-4000-8000-000000000003');
SET ROLE authenticated;
DO $test$
DECLARE
 g uuid:='70000000-0000-4000-8000-000000000003';
 p jsonb;
 d date:=(now() AT TIME ZONE 'America/Santiago')::date-2;
 st timestamptz:=(d::timestamp+interval '12 hours') AT TIME ZONE 'America/Santiago';
 en timestamptz:=(d::timestamp+interval '13 hours') AT TIME ZONE 'America/Santiago';
 ac timestamptz:=date_trunc('second',now());
BEGIN
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v46_extend_scopes_explicit_qa_v1(g,0,ARRAY['exerciseSessions'])->>'grantId'=g::text,'existing grant extension');
 p:=jsonb_build_object('schema','iberfit.connected360.qa.v46.explicit.v1','heartRateDaily','[]'::jsonb,'exerciseEvidence',jsonb_build_array(jsonb_build_object('observationKey',repeat('d',64),'sport','running','startedAt',st,'endedAt',en,'acquiredAt',ac,'distanceMeters',3500)));
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v46_import_explicit_qa_v1(g,p)->>'inserted'='1','legacy explicit import');
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v46_import_explicit_qa_v1(g,p)->>'unchanged'='1','legacy exact replay');
 PERFORM gx_rehearsal_helpers.expect_error(format('SELECT public.m26_wearable_v46_import_explicit_qa_v1(%L,%L)',g,jsonb_set(p,'{exerciseEvidence,0,avgBpm}','140')),'42501','legacy pulse requires independent scope');
 PERFORM gx_rehearsal_helpers.expect_error(format('SELECT public.m26_wearable_v46_import_explicit_qa_v1(%L,%L)','70000000-0000-4000-8000-000000000009',p),'42501','wrong grant denied');
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v46_capabilities_prod_v1()->>'serverEnabled'='false','candidate disabled');
 PERFORM gx_rehearsal_helpers.expect_error('SELECT public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL)','42501','candidate history disabled');
 PERFORM gx_rehearsal_helpers.expect_error('SELECT public.m26_wearable_v47_authorize_prod_v1(NULL,0,ARRAY[''exerciseSessions''])','42501','candidate Android authorization disabled');
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v53_apple_exercise_status_v1()->>'reason'='release-disabled','candidate Apple disabled');
 PERFORM gx_rehearsal_helpers.expect_error('SELECT public.m26_wearable_v53_authorize_apple_exercise_v1(NULL,0,true)','42501','candidate Apple authorization disabled');
 PERFORM gx_rehearsal_helpers.assert(jsonb_array_length(public.m26_wearable_v55_apple_owner_history_v1(NULL,NULL)->'exerciseEvidence')=0,'Android activity cannot leak into Apple history');
END $test$;
RESET ROLE;
SELECT gx_rehearsal_helpers.actor('10000000-0000-4000-8000-000000000002');
SET ROLE authenticated;
SELECT gx_rehearsal_helpers.expect_error($q$SELECT public.m26_wearable_v60_android_coach_activity_page_v1('30000000-0000-4000-8000-000000000002',NULL,NULL)$q$,'42501','no candidate professional access');
RESET ROLE;
SELECT gx_rehearsal_helpers.actor('10000000-0000-4000-8000-000000000003');
SET ROLE authenticated;
SELECT gx_rehearsal_helpers.assert(public.m26_wearable_v46_extend_scopes_explicit_qa_v1('70000000-0000-4000-8000-000000000003',0,ARRAY['generalHeartRate'])->>'grantId'='70000000-0000-4000-8000-000000000003','legacy independent HR scope');
DO $test$
DECLARE
 d date:=(now() AT TIME ZONE 'America/Santiago')::date-2;
 st timestamptz:=d::timestamp AT TIME ZONE 'America/Santiago';
 en timestamptz:=(d+1)::timestamp AT TIME ZONE 'America/Santiago';
 p jsonb;
BEGIN
 p:=jsonb_build_object('schema','iberfit.connected360.qa.v46.explicit.v1','exerciseEvidence','[]'::jsonb,'heartRateDaily',jsonb_build_array(jsonb_build_object('date',d,'aggregationTimeZone','America/Santiago','windowStartedAt',st,'windowEndedAt',en,'acquiredAt',date_trunc('second',now()),'sourceKey',repeat('e',64),'sampleCount',4,'avgBpm',120,'minBpm',100,'maxBpm',140)));
 PERFORM gx_rehearsal_helpers.assert(public.m26_wearable_v46_import_explicit_qa_v1('70000000-0000-4000-8000-000000000003',p)->>'inserted'='1','legacy HR persists');
END $test$;
RESET ROLE;
SELECT gx_rehearsal_helpers.assert((SELECT count(*)=1 FROM public.m26_wearable_exercise_evidence_v46 WHERE provider='health_connect' AND active_seconds IS NULL AND sport='running'),'legacy workout row');
SELECT gx_rehearsal_helpers.assert((SELECT count(*)=1 FROM public.m26_wearable_heart_rate_daily_v46 WHERE provider='health_connect'),'legacy pulse row');
SELECT gx_rehearsal_helpers.assert(NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_consents_prod) AND NOT EXISTS(SELECT 1 FROM public.m26_wearable_v47_consents_prod) AND NOT EXISTS(SELECT 1 FROM private.m26_wearable_coach_consent_v49),'legacy grants do not create candidate consent receipts');
COMMIT;
