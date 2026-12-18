-- Synthetic PostgreSQL 17 only. Signature validation is tested separately
-- in Node because the dedicated worker is the trusted cryptographic boundary.
\set ON_ERROR_STOP on
BEGIN;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id='00000000-0000-4000-8000-000000000010' WHERE singleton;
UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true WHERE singleton;
INSERT INTO auth.sessions(id,user_id,not_after) VALUES('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour');
SELECT set_config('cl360.actor','00000000-0000-4000-8000-000000000001',true),
 set_config('cl360.jwt','{"session_id":"00000000-0000-4000-8000-000000000021"}',true);
SELECT private.cl360_gateway_v1('set-grant','{"clientId":"00000000-0000-4000-8000-000000000010","purpose":"free-activity-owner-sync-v1","expectedRevision":1,"allowed":true}');
DO $acl$
BEGIN
 IF pg_catalog.has_schema_privilege('authenticated','iberfit_capture_broker','USAGE')
 OR pg_catalog.has_function_privilege('anon','iberfit_capture_broker.capture_call(text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('service_role','iberfit_capture_broker.enrollment_finish(jsonb,text,text,bigint)','EXECUTE')
 OR pg_catalog.has_table_privilege('iberfit_capture_worker','private.cl360_history_v1','SELECT')
 OR pg_catalog.has_function_privilege('iberfit_capture_worker','iberfit_capture_authority.reserve(text,uuid,uuid,uuid,text,text,uuid,text,text,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'TEST_ACL'; END IF;
END $acl$;
SET LOCAL ROLE iberfit_capture_worker;
DO $test$
DECLARE
 p text:='gjztkdwfmunnzhtvxrsu'; a text:='00000000-0000-4000-8000-000000000001';
 c text:='00000000-0000-4000-8000-000000000010'; old text:='00000000-0000-4000-8000-000000000021';
 fresh text:='00000000-0000-4000-8000-000000000031'; d text:=encode(sha256(decode('010203','hex')),'hex');
 id text:='44444444-4444-4444-8444-444444444444'; id2 text:='55555555-5555-4555-8555-555555555555';
 n text:=repeat('a',64); n2 text:=repeat('b',64); n3 text:=repeat('c',64);
 s jsonb; s2 jsonb; ch jsonb; scope jsonb; g text; receipt text; rd text; result jsonb;
BEGIN
 scope:=jsonb_build_object('project',p,'account',a,'client',c,'session',old,'device',d,'side','WATCH');
 ch:=iberfit_capture_broker.enrollment_challenge(scope,'AQID',n);
 IF iberfit_capture_broker.enrollment_finish(scope,'AQID',n,(ch->>'expires')::bigint)->>'result' IS DISTINCT FROM 'registered' THEN RAISE EXCEPTION 'TEST_ENROLL'; END IF;
 IF iberfit_capture_broker.enrollment_finish(scope,'AQID',n,(ch->>'expires')::bigint)->>'session' IS DISTINCT FROM old THEN RAISE EXCEPTION 'TEST_RETRY'; END IF;
 s:=scope||jsonb_build_object('activity',id,'sport','RUNNING','nonce',n2);
 g:=iberfit_capture_broker.capture_call('reserve',jsonb_build_array(p,a,c,old,d,'WATCH',id,'RUNNING',n2,60000))->>'grant';
 IF g IS NULL THEN RAISE EXCEPTION 'TEST_RESERVE'; END IF;
 -- Reauthentication with same key and explicit new signed challenge.
 PERFORM set_config('cl360.jwt',jsonb_build_object('session_id',fresh)::text,true);
 scope:=scope||jsonb_build_object('session',fresh);
 ch:=iberfit_capture_broker.enrollment_challenge(scope,'AQID',n3);
 IF iberfit_capture_broker.enrollment_finish(scope,'AQID',n3,(ch->>'expires')::bigint)->>'session' IS DISTINCT FROM fresh THEN RAISE EXCEPTION 'TEST_REBIND'; END IF;
 result:=iberfit_capture_broker.capture_call('context',jsonb_build_array(s))->'authority';
 IF result->>'session' IS DISTINCT FROM old OR result->>'currentSession' IS DISTINCT FROM fresh THEN RAISE EXCEPTION 'TEST_LINEAGE'; END IF;
 BEGIN
  PERFORM iberfit_capture_broker.capture_call('reserve',jsonb_build_array(p,a,c,old,d,'WATCH',id2,'RUNNING',repeat('d',64),60000));
  RAISE EXCEPTION 'TEST_STALE_RESERVE';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'CAPTURE_STALE_SESSION' THEN RAISE; END IF; END;
 -- The old exact signed cancel may resolve under revalidated current
 -- owner+key, without rewriting the original session or creating history.
 rd:=encode(sha256(convert_to(concat_ws('|','IBERFIT_CAPTURE_REQUEST_V1',p,a,c,old,d,'WATCH',id,'RUNNING',n2),'UTF8')),'hex');
 receipt:=iberfit_capture_broker.capture_call('cancel',jsonb_build_array(p,a,c,old,d,'WATCH',id,'RUNNING',n2,rd))->>'receipt';
 IF receipt IS DISTINCT FROM concat_ws('|','IBERFIT_CAPTURE_CANCEL_V1',rd,'TOMBSTONE_COMMITTED') THEN RAISE EXCEPTION 'TEST_RECONCILE'; END IF;
 g:=iberfit_capture_broker.capture_call('reserve',jsonb_build_array(p,a,c,fresh,d,'WATCH',id2,'RUNNING',repeat('d',64),60000))->>'grant';
 IF g IS NULL THEN RAISE EXCEPTION 'TEST_NEW_RESERVE'; END IF;
 -- Old session cannot reclaim registry.
 PERFORM set_config('cl360.jwt',jsonb_build_object('session_id',old)::text,true);
 BEGIN
  PERFORM iberfit_capture_broker.enrollment_challenge(scope||jsonb_build_object('session',old),'AQID',repeat('e',64));
  RAISE EXCEPTION 'TEST_OLD_REBIND';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'CAPTURE_ENROLL_CONFLICT' THEN RAISE; END IF; END;
 PERFORM set_config('cl360.jwt',jsonb_build_object('session_id',fresh)::text,true);
 IF NOT iberfit_capture_broker.revoke_device(c::uuid,d) THEN RAISE EXCEPTION 'TEST_REVOKE'; END IF;
 BEGIN
  PERFORM iberfit_capture_broker.capture_call('context',jsonb_build_array(scope||jsonb_build_object('activity',id2,'sport','RUNNING','nonce',repeat('d',64))));
  RAISE EXCEPTION 'TEST_REVOKED_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM 1 FROM private.cl360_history_v1;
  RAISE EXCEPTION 'TEST_DIRECT_TABLE_ACCESS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
DO $retention$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations WHERE activity_id='55555555-5555-4555-8555-555555555555' AND closed_at IS NULL) THEN RAISE EXCEPTION 'TEST_REVOKE_RELEASED_RESERVATION'; END IF;
 IF EXISTS(SELECT 1 FROM private.cl360_history_v1) THEN RAISE EXCEPTION 'TEST_SYNTHETIC_ACTIVITY'; END IF;
END $retention$;
ROLLBACK;
