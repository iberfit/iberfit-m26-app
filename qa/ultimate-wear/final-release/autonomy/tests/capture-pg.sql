-- Disposable original PostgreSQL 17 fixtures only. No hosted QA/PROD.
-- SQL verification does not replace independent signatures tested in Node.
\set ON_ERROR_STOP on
BEGIN;
DO $test$
DECLARE
 p text:='gjztkdwfmunnzhtvxrsu'; a uuid:='00000000-0000-4000-8000-000000000001';
 c uuid:='00000000-0000-4000-8000-000000000010'; sess uuid:='00000000-0000-4000-8000-000000000021';
 id uuid:='44444444-4444-4444-8444-444444444444'; id2 uuid:='55555555-5555-4555-8555-555555555555';
 spki bytea:=decode('010203','hex'); d text; n text:=repeat('b',64); n2 text:=repeat('c',64);
 s jsonb; s2 jsonb; item jsonb; summary jsonb; proof jsonb; saved jsonb; g text; g2 text; w text:='SUJBMwAAAAAA'; wh text; gh text; terminal text; t text; expected text; hx text;
BEGIN
 d:=encode(sha256(spki),'hex');
 PERFORM set_config('cl360.actor',a::text,true);
 PERFORM set_config('cl360.jwt',jsonb_build_object('session_id',sess)::text,true);
 UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id=c WHERE singleton;
 s:=jsonb_build_object('project',p,'account',a,'client',c,'session',sess,'device',d,'side','WATCH','activity',id,'sport','RUNNING','nonce',n);
 BEGIN
  PERFORM iberfit_capture_authority.canonical_context(s);
  RAISE EXCEPTION 'TEST_DISABLED_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true WHERE singleton;
 INSERT INTO iberfit_capture_authority.devices(project,account_id,client_id,session_id,device,capture_side,spki) VALUES(p,a,c,sess,d,'WATCH',spki);
 BEGIN
  PERFORM iberfit_capture_authority.canonical_context(s);
  RAISE EXCEPTION 'TEST_CONSENT_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM private.cl360_gateway_v1('set-grant',jsonb_build_object('clientId',c,'purpose','free-activity-owner-sync-v1','expectedRevision',1,'allowed',true));
 IF iberfit_capture_authority.canonical_context(s)->>'pin' IS DISTINCT FROM d THEN RAISE EXCEPTION 'TEST_AUTH'; END IF;
 BEGIN
  PERFORM iberfit_capture_authority.canonical_context(s||jsonb_build_object('session',id2));
  RAISE EXCEPTION 'TEST_SESSION_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 g:=iberfit_capture_authority.reserve(p,a,c,sess,d,'WATCH',id,'RUNNING',n,60000);
 gh:=encode(sha256(convert_to(g,'UTF8')),'hex'); wh:=encode(sha256(convert_to(w,'UTF8')),'hex');
 terminal:=concat_ws('|','IBERFIT_WATCH_TERMINAL_V1',gh,wh,'STOPPED_RETIRED_FINISHED'); t:=encode(sha256(convert_to(terminal,'UTF8')),'hex');
 proof:=jsonb_build_object('grant',gh,'record',wh,'terminal',t);
 expected:=concat_ws('|','IBERFIT_CANONICAL_IMPORT_V1',gh,wh,t,'COMMITTED_CLOSED');
 IF iberfit_capture_authority.canonical_read(s) IS NOT NULL THEN RAISE EXCEPTION 'TEST_PHANTOM_ROW'; END IF;
 -- Synthetic wire here deliberately tests SQL atomicity, not codec. Driver's
 -- real IBA3 decode + projection + signatures are independently tested.
 summary:=jsonb_build_object('schema','iberfit.free-activity.owner-summary.v1','activityId',id,'clientId',c,'origin','self-recorded','sport','running','startedAt',1800000000000,'endedAt',1800000001000,'activeMs',1000,'distanceMeters',2,'gpsPartial',true,'heartRate',jsonb_build_object('sampleCount',2,'meanBpm',90,'minBpm',80,'maxBpm',100,'sourceCounts',jsonb_build_object('wear_os_health_services',2)),'strength',NULL);
 hx:=encode(sha256(convert_to('["IBERFIT|free-activity-owner-summary|v1","'||p||'","'||a||'",'||private.cl360_canonical_v1(summary,c,id)||']','UTF8')),'hex');
 item:=jsonb_build_object('activityId',id,'summary',summary,'digest',hx);
 -- Closing without writing the canonical row must fail at constraint check.
 BEGIN
  PERFORM iberfit_capture_authority.close_finished(p,id,d,n,g,wh,terminal);
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'TEST_ATOMIC_BYPASS';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'CAPTURE_ATOMIC_COMPLETION_REQUIRED' THEN RAISE; END IF; END;
 SET CONSTRAINTS ALL DEFERRED;
 -- Original write and close in one transaction. Inject failure and prove rollback.
 BEGIN
  PERFORM iberfit_capture_authority.canonical_write(s,item,w,proof);
  RAISE EXCEPTION 'TEST_ROLLBACK';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'TEST_ROLLBACK' THEN RAISE; END IF; END;
 IF iberfit_capture_authority.canonical_read(s) IS NOT NULL THEN RAISE EXCEPTION 'TEST_PARTIAL_WRITE'; END IF;
 IF NOT iberfit_capture_authority.canonical_write(s,item,w,proof) THEN RAISE EXCEPTION 'TEST_WRITE'; END IF;
 saved:=iberfit_capture_authority.canonical_read(s);
 IF saved->>'digest' IS DISTINCT FROM hx OR saved->'summary' IS DISTINCT FROM summary OR saved->'proof' IS DISTINCT FROM proof THEN RAISE EXCEPTION 'TEST_READBACK'; END IF;
 IF iberfit_capture_authority.close_finished(p,id,d,n,g,wh,terminal) IS DISTINCT FROM expected THEN RAISE EXCEPTION 'TEST_CLOSE'; END IF;
 SET CONSTRAINTS ALL IMMEDIATE;
 IF iberfit_capture_authority.lock_finished(p,id,d,n,g,wh,terminal) IS DISTINCT FROM expected THEN RAISE EXCEPTION 'TEST_RETRY'; END IF;
 SET CONSTRAINTS ALL DEFERRED;
 -- Legacy writes cannot poison a reserved activity, even using the original gateway.
 s2:=s||jsonb_build_object('activity',id2,'nonce',n2);
 g2:=iberfit_capture_authority.reserve(p,a,c,sess,d,'WATCH',id2,'RUNNING',n2,60000);
 summary:=summary||jsonb_build_object('activityId',id2);
 hx:=encode(sha256(convert_to('["IBERFIT|free-activity-owner-summary|v1","'||p||'","'||a||'",'||private.cl360_canonical_v1(summary,c,id2)||']','UTF8')),'hex');
 item:=jsonb_build_object('activityId',id2,'summary',summary,'digest',hx);
 BEGIN
  PERFORM private.cl360_gateway_v1('commit',jsonb_build_object('clientId',c,'consentRevision',2,'items',jsonb_build_array(item)));
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'TEST_LEGACY_BYPASS';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM<>'CAPTURE_HISTORY_RESERVED' THEN RAISE; END IF;
 END;
 SET CONSTRAINTS ALL DEFERRED;
 IF iberfit_capture_authority.canonical_read(s2) IS NOT NULL THEN RAISE EXCEPTION 'TEST_LEGACY_POISON'; END IF;
 -- Original history without a reservation remains writable (including while
 -- another activity is reserved). It cannot later be adopted as native proof.
 s2:=s||jsonb_build_object('activity','66666666-6666-4666-8666-666666666666','nonce',repeat('d',64));
 summary:=summary||jsonb_build_object('activityId',s2->>'activity');
 hx:=encode(sha256(convert_to('["IBERFIT|free-activity-owner-summary|v1","'||p||'","'||a||'",'||private.cl360_canonical_v1(summary,c,(s2->>'activity')::uuid)||']','UTF8')),'hex');
 item:=jsonb_build_object('activityId',s2->>'activity','summary',summary,'digest',hx);
 IF to_regprocedure('iberfit_capture_authority.assert_exclusive_outdoor_history()') IS NOT NULL THEN
  BEGIN
   PERFORM private.cl360_gateway_v1('commit',jsonb_build_object('clientId',c,'consentRevision',2,'items',jsonb_build_array(item)));
   SET CONSTRAINTS ALL IMMEDIATE;
   RAISE EXCEPTION 'TEST_UNRESERVED_LEGACY_BYPASS';
  EXCEPTION WHEN insufficient_privilege THEN
   IF SQLERRM<>'CAPTURE_EXCLUSIVE_HISTORY_REQUIRED' THEN RAISE; END IF;
  END;
 ELSE
 PERFORM private.cl360_gateway_v1('commit',jsonb_build_object('clientId',c,'consentRevision',2,'items',jsonb_build_array(item)));
 SET CONSTRAINTS ALL IMMEDIATE;
 BEGIN
  PERFORM iberfit_capture_authority.reserve(p,a,c,sess,d,'WATCH',(s2->>'activity')::uuid,'RUNNING',repeat('d',64),60000);
  RAISE EXCEPTION 'TEST_LEGACY_ADOPTED';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM<>'CAPTURE_HISTORY_ALREADY_EXISTS' THEN RAISE; END IF;
 END;
 END IF;
 SET CONSTRAINTS ALL DEFERRED;
 IF pg_catalog.has_function_privilege('authenticated','iberfit_capture_authority.canonical_write(jsonb,jsonb,text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('anon','iberfit_capture_authority.canonical_context(jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('service_role','iberfit_capture_authority.canonical_read(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'TEST_API_PRIVILEGE'; END IF;
END $test$;
ROLLBACK;
