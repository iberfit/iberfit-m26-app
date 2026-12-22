-- Disposable PostgreSQL only. The cryptographic challenge is verified by Node.
\set ON_ERROR_STOP on
BEGIN;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id='00000000-0000-4000-8000-000000000010' WHERE singleton;
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true),
 set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SET LOCAL ROLE iberfit_capture_worker;
DO $denied$
DECLARE s jsonb:=jsonb_build_object('project','gjztkdwfmunnzhtvxrsu','account','00000000-0000-4000-8000-000000000001','client','00000000-0000-4000-8000-000000000010','session','00000000-0000-4000-8000-000000000021','device',encode(sha256(decode('010203','hex')),'hex'),'side','WATCH');
BEGIN
 BEGIN
  PERFORM iberfit_capture_broker.enrollment_challenge(s,'AQID',repeat('a',64));
  RAISE EXCEPTION 'TEST_CONSENT_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $denied$;
RESET ROLE;
SELECT private.cl360_gateway_v1('set-grant','{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"free-activity-owner-sync-v1","expectedRevision":1,"allowed":true}');
SET LOCAL ROLE iberfit_capture_worker;
DO $test$
DECLARE s jsonb:=jsonb_build_object('project','gjztkdwfmunnzhtvxrsu','account','00000000-0000-4000-8000-000000000001','client','00000000-0000-4000-8000-000000000010','session','00000000-0000-4000-8000-000000000021','device',encode(sha256(decode('010203','hex')),'hex'),'side','WATCH');
 ch jsonb; n text:=repeat('a',64);
BEGIN
 ch:=iberfit_capture_broker.enrollment_challenge(s,'AQID',n);
 IF iberfit_capture_broker.enrollment_finish(s,'AQID',n,(ch->>'expires')::bigint)->>'result' IS DISTINCT FROM 'registered' THEN RAISE EXCEPTION 'TEST_ENROLL_CLOSED'; END IF;
 BEGIN
  PERFORM iberfit_capture_broker.capture_call('reserve',jsonb_build_array(s->>'project',s->>'account',s->>'client',s->>'session',s->>'device','WATCH','44444444-4444-4444-8444-444444444444','RUNNING',repeat('b',64),60000));
  RAISE EXCEPTION 'TEST_CAPTURE_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'CAPTURE_CLOSED' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
ALTER TABLE private.cl360_history_v1 DISABLE TRIGGER capture_outdoor_exclusive_at_commit;
SET LOCAL ROLE iberfit_capture_worker;
DO $fence$
DECLARE s jsonb:=jsonb_build_object('project','gjztkdwfmunnzhtvxrsu','account','00000000-0000-4000-8000-000000000001','client','00000000-0000-4000-8000-000000000010','session','00000000-0000-4000-8000-000000000021','device',encode(sha256(decode('010203','hex')),'hex'),'side','WATCH');
BEGIN
 BEGIN
  PERFORM iberfit_capture_broker.enrollment_challenge(s,'AQID',repeat('c',64));
  RAISE EXCEPTION 'TEST_MISSING_FENCE_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'CAPTURE_ENROLLMENT_PREPARATION_CLOSED' THEN RAISE; END IF; END;
END $fence$;
RESET ROLE;
ALTER TABLE private.cl360_history_v1 ENABLE TRIGGER capture_outdoor_exclusive_at_commit;
DO $check$
BEGIN
 IF (SELECT count(*) FROM iberfit_capture_authority.devices)<>1
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM private.cl360_history_v1)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE enabled OR legacy_fenced)
 THEN RAISE EXCEPTION 'TEST_PREPARATION_SIDE_EFFECT'; END IF;
END $check$;
ROLLBACK;
