-- Disposable PG17 only. No physical sensor attestation is simulated.
\set ON_ERROR_STOP on
BEGIN;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id='00000000-0000-4000-8000-000000000010' WHERE singleton;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true),
 set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
DO $test$
BEGIN
 IF NOT iberfit_capture_authority.qa_server_fence_ready('00000000-0000-4000-8000-000000000010')
 OR iberfit_capture_authority.qa_server_fence_ready('00000000-0000-4000-8000-000000000099')
 THEN RAISE EXCEPTION 'TEST_FENCE_SCOPE'; END IF;
 BEGIN
  PERFORM iberfit_capture_authority.open_qa_capture();
  RAISE EXCEPTION 'TEST_OPEN_WITHOUT_DEVICE';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'CAPTURE_FIRST_OPEN_NOT_READY' THEN RAISE; END IF; END;
 IF has_function_privilege('iberfit_capture_worker','iberfit_capture_authority.open_qa_capture()','EXECUTE')
 OR has_function_privilege('authenticated','iberfit_capture_authority.open_qa_capture()','EXECUTE') THEN RAISE EXCEPTION 'TEST_OPEN_PRIVILEGE'; END IF;
END $test$;
SELECT private.cl360_gateway_v1('set-grant','{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"free-activity-owner-sync-v1","expectedRevision":1,"allowed":true}');
SET LOCAL ROLE iberfit_capture_worker;
DO $register$
DECLARE s jsonb:=jsonb_build_object('project','gjztkdwfmunnzhtvxrsu','account','00000000-0000-4000-8000-000000000001','client','00000000-0000-4000-8000-000000000010','session','00000000-0000-4000-8000-000000000021','device',encode(sha256(decode('010203','hex')),'hex'),'side','WATCH'); ch jsonb;
BEGIN
 ch:=iberfit_capture_broker.enrollment_challenge(s,'AQID',repeat('a',64));
 PERFORM iberfit_capture_broker.enrollment_finish(s,'AQID',repeat('a',64),(ch->>'expires')::bigint);
END $register$;
RESET ROLE;
-- An actual guard removal or legacy permission grant must block opening.
ALTER TABLE private.cl360_history_v1 DISABLE TRIGGER capture_outdoor_exclusive_at_commit;
DO $missing$
BEGIN
 IF iberfit_capture_authority.qa_server_fence_ready('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'TEST_MISSING_TRIGGER'; END IF;
 BEGIN
  UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true WHERE singleton;
  RAISE EXCEPTION 'TEST_MANUAL_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'CAPTURE_FIRST_OPEN_NOT_READY' THEN RAISE; END IF; END;
END $missing$;
ALTER TABLE private.cl360_history_v1 ENABLE TRIGGER capture_outdoor_exclusive_at_commit;
GRANT EXECUTE ON FUNCTION public.iberfit_free_activity_v1(text,jsonb) TO authenticated;
DO $acl$
BEGIN
 IF iberfit_capture_authority.qa_server_fence_ready('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'TEST_LEGACY_ACL_BYPASS'; END IF;
END $acl$;
REVOKE EXECUTE ON FUNCTION public.iberfit_free_activity_v1(text,jsonb) FROM authenticated;
SELECT iberfit_capture_authority.open_qa_capture();
DO $reserve$
DECLARE p text:='gjztkdwfmunnzhtvxrsu'; a uuid:='00000000-0000-4000-8000-000000000001'; c uuid:='00000000-0000-4000-8000-000000000010'; sess uuid:='00000000-0000-4000-8000-000000000021'; d text:=encode(sha256(decode('010203','hex')),'hex');
BEGIN
 IF NOT iberfit_capture_authority.legacy_exclusive(jsonb_build_object('project',p,'client',c)) THEN RAISE EXCEPTION 'TEST_DERIVED_OPEN'; END IF;
 IF iberfit_capture_authority.reserve(p,a,c,sess,d,'WATCH','44444444-4444-4444-8444-444444444444','RUNNING',repeat('b',64),60000) IS NULL THEN RAISE EXCEPTION 'TEST_RESERVE'; END IF;
END $reserve$;
ALTER TABLE private.cl360_history_v1 DISABLE TRIGGER capture_outdoor_exclusive_at_commit;
DO $drift$
DECLARE p text:='gjztkdwfmunnzhtvxrsu'; a uuid:='00000000-0000-4000-8000-000000000001'; c uuid:='00000000-0000-4000-8000-000000000010'; sess uuid:='00000000-0000-4000-8000-000000000021'; d text:=encode(sha256(decode('010203','hex')),'hex');
BEGIN
 IF iberfit_capture_authority.legacy_exclusive(jsonb_build_object('project',p,'client',c)) THEN RAISE EXCEPTION 'TEST_DRIFT_REPORTED_READY'; END IF;
 BEGIN
  PERFORM iberfit_capture_authority.reserve(p,a,c,sess,d,'WATCH','55555555-5555-4555-8555-555555555555','RUNNING',repeat('c',64),60000);
  RAISE EXCEPTION 'TEST_DIRECT_RESERVATION_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'CAPTURE_SERVER_FENCE_CLOSED' THEN RAISE; END IF; END;
END $drift$;
ALTER TABLE private.cl360_history_v1 ENABLE TRIGGER capture_outdoor_exclusive_at_commit;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
