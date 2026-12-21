-- No hosted execution. Original owner-history rows are synthetic summaries.
\set ON_ERROR_STOP on
BEGIN;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id='00000000-0000-4000-8000-000000000010' WHERE singleton;
UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true WHERE singleton;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true),set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SELECT private.cl360_gateway_v1('set-grant','{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"free-activity-owner-sync-v1","expectedRevision":1,"allowed":true}');
DO $seed$
DECLARE a uuid:='00000000-0000-4000-8000-000000000001';c uuid:='00000000-0000-4000-8000-000000000010';i uuid;s jsonb;d text;
BEGIN
 FOREACH i IN ARRAY ARRAY['44444444-4444-4444-8444-444444444444'::uuid,'55555555-5555-4555-8555-555555555555'::uuid] LOOP
 s:=jsonb_build_object('schema','iberfit.free-activity.owner-summary.v1','activityId',i,'clientId',c,'origin','self-recorded','sport','running','startedAt',1800000000000,'endedAt',1800000001000,'activeMs',1000,'distanceMeters',2,'gpsPartial',true,'heartRate',NULL,'strength',NULL);
 d:=encode(sha256(convert_to('["IBERFIT|free-activity-owner-summary|v1","gjztkdwfmunnzhtvxrsu","'||a||'",'||private.cl360_canonical_v1(s,c,i)||']','UTF8')),'hex');
 PERFORM private.cl360_gateway_v1('commit',jsonb_build_object('clientId',c,'consentRevision',2,'items',jsonb_build_array(jsonb_build_object('activityId',i,'summary',s,'digest',d))));
 END LOOP;
END $seed$;
SET LOCAL ROLE iberfit_capture_worker;
DO $test$
DECLARE c text:='00000000-0000-4000-8000-000000000010';n text:=repeat('a',64);p jsonb;q jsonb;
BEGIN
 p:=iberfit_capture_broker.owner_history(jsonb_build_object('client',c,'cursor',NULL,'limit',1),n);
 IF jsonb_array_length(p->'rows')<>1 OR p->'rows'->0->>'activityId'<>'44444444-4444-4444-8444-444444444444' OR p->'next'->>'activityId'<>'44444444-4444-4444-8444-444444444444' THEN RAISE EXCEPTION 'TEST_HISTORY_PAGE'; END IF;
 q:=iberfit_capture_broker.owner_history(jsonb_build_object('client',c,'cursor',p->'next','limit',1),n);
 IF jsonb_array_length(q->'rows')<>1 OR q->'rows'->0->>'activityId'<>'55555555-5555-4555-8555-555555555555' OR q->'next' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'TEST_HISTORY_CURSOR'; END IF;
 BEGIN
  PERFORM iberfit_capture_broker.owner_history(jsonb_build_object('client','00000000-0000-4000-8000-000000000011','cursor',NULL,'limit',10),n);
  RAISE EXCEPTION 'TEST_FOREIGN_HISTORY';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
ROLLBACK;
