-- Catalog rows installed from the live metadata capture. Only synthetic data.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'private.iberfit_finalize_execution_cancel_v26(jsonb)','EXECUTE')),'EX94 cancel finalizer private');
END;
$acl$;
DO $proof_acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'public.iberfit_ordinary_cancellation_proof_v1(uuid,jsonb,integer)','EXECUTE')
 OR has_function_privilege(r.role,'private.iberfit_cancelled_preparation_read_ex94_v1(uuid,uuid,uuid,integer)','EXECUTE')),'EX94C3 proof and internal reader closed');
END;
$proof_acl$;
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_cancellation_proof_v1(uuid,jsonb,integer) TO authenticated;
-- The original EX88 ordinary execution is active at revision 2.
-- Test actual writer with no appointment, then synthetic linked appointment
-- while paused, in independent savepoints. No data survives either scenario.
SAVEPOINT ex94_cancel_unlinked;
SET LOCAL ex94.cancel_case='unlinked';
SET LOCAL ROLE authenticated;
DO $cancel$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 v_actor constant uuid:='50000000-0000-4000-8000-000000000083';
 linked boolean:=current_setting('ex94.cancel_case')='linked';
 base bigint; cmd jsonb; ack jsonb; prev jsonb; evidence jsonb;
BEGIN
 PERFORM set_config('ex77.actor',v_actor::text,true); PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 SELECT summary->'preparationResults',revision INTO STRICT prev,base FROM public.session_executions WHERE id=e AND client_id=c;
 cmd:=jsonb_build_object('type','EJECUCION_CANCELAR','entityType','session_execution','entityId',e,'clientId',c,
 'baseRevision',base,'operationId','60000000-0000-4000-8000-000000000896','reason','synthetic cancellation',
 'payload',jsonb_build_object('patch',jsonb_build_object('id',e,'clientId',c,'sessionId',s,'revision',base,'status','cancelled',
 'results','{}'::jsonb,'events','[{"type":"SESSION_CANCELLED"}]'::jsonb,'activeSince',NULL,'restUntil',NULL,'accumulatedActiveMs',1000,'cancellationReason','synthetic cancellation')));
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 BEGIN
  PERFORM public.iberfit_execute_command_v26(cmd);
  RAISE EXCEPTION 'EX94_CANCEL_FOREIGN_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor',v_actor::text,true);
 BEGIN
  ack:=public.iberfit_execute_command_v26(cmd-'reason');
  PERFORM public.ex81_assert(ack->>'kind'='rejected' AND ack->>'reason'='REASON_REQUIRED','EX94 cancellation requires reason');
  RAISE EXCEPTION 'EX94_CANCEL_RESTORE_REASON' USING errcode='P0096';
 EXCEPTION WHEN SQLSTATE 'P0096' THEN IF SQLERRM IS DISTINCT FROM 'EX94_CANCEL_RESTORE_REASON' THEN RAISE; END IF; END;
 ack:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->'duplicate'='false'::jsonb AND ack->'remoteRevision'=to_jsonb(base+1),'EX94 cancel canonical ACK');
 PERFORM public.ex81_assert((SELECT revision=base+1 AND execution_status='cierre_rechazado' AND summary->'preparationResults'=prev
 AND summary->>'closeReason'='synthetic cancellation' FROM public.session_executions WHERE id=e),'EX94 cancel persisted preparation and reason');
 -- Real proof must refuse production and accept only the disposable QA marker.
 BEGIN
  PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
  RAISE EXCEPTION 'EX94C3_PROD_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_QA_ONLY' THEN RAISE; END IF; END;
 PERFORM set_config('ex94.cancel_command',cmd::text,true);
 evidence:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(evidence->>'kind'='ack' AND evidence->'duplicate'='true'::jsonb,'EX94 cancel exact replay');
END;
$cancel$;
RESET ROLE;
DO $persisted$
DECLARE linked boolean:=current_setting('ex94.cancel_case')='linked';
 c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083'; a constant uuid:='70000000-0000-4000-8000-000000000094';
 o constant uuid:='60000000-0000-4000-8000-000000000896';
BEGIN
 PERFORM public.ex81_assert((SELECT d.status='cancelada' AND d.revision=t.revision AND d.body=t.summary FROM public.domain_entities_v26 d JOIN public.session_executions t ON t.id=d.entity_id WHERE d.entity_type='session_execution' AND d.entity_id=e),'EX94 cancel exact mirror');
 PERFORM public.ex81_assert((SELECT d.status='cancelada' AND t.status='retirado' AND d.revision=t.revision AND d.body->>'activeExecutionId' IS NULL
 FROM public.domain_entities_v26 d JOIN public.sessions t ON t.id=d.entity_id WHERE d.entity_type='session' AND d.entity_id=s),'EX94 cancel session cascade');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c OR execution_id=e),'EX94 cancel lock released');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id=o),'EX94 cancel single receipt');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session_execution' AND phase='applied' AND to_status='cancelada'),'EX94 cancel single applied event');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session' AND phase='related_applied'),'EX94 cancel single session event');
 IF linked THEN
  PERFORM public.ex81_assert((SELECT d.status='cancelada' AND t.status='cancelada' AND t.revision=d.revision AND t.payload=d.body AND t.cancellation_reason='synthetic cancellation'
  FROM public.domain_entities_v26 d JOIN public.appointments t ON t.id=d.entity_id WHERE d.entity_type='appointment' AND d.entity_id=a),'EX94 cancel linked appointment mirror');
  PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='appointment' AND phase='related_applied'),'EX94 cancel single appointment event');
 END IF;
 -- Each matrix runs under the synthetic QA marker; role is checked in proof.
 UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 DECLARE cmd jsonb:=current_setting('ex94.cancel_command')::jsonb; proof jsonb; scenario text;
 BEGIN
  proof:=public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
  PERFORM public.ex81_assert(proof->>'kind'='verified-ordinary-cancellation-evidence' AND proof->'appointmentLinked'=to_jsonb(linked)
  AND proof->'submittedPreparationVerified'='false'::jsonb AND proof->'journalRetirementAllowed'='false'::jsonb
  AND proof->'fullExecutionVerified'='false'::jsonb,'EX94C3 bounded cancellation proof');
  FOREACH scenario IN ARRAY ARRAY['altered-command','foreign-actor','mirror','missing-event','old-lock','preparation-invalid'] LOOP
   BEGIN
    IF scenario='foreign-actor' THEN PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
    ELSIF scenario='mirror' THEN UPDATE public.session_executions SET summary=summary||'{"drift":true}'::jsonb WHERE id=e;
    ELSIF scenario='missing-event' THEN DELETE FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session' AND phase='related_applied';
    ELSIF scenario='old-lock' THEN INSERT INTO public.active_execution_locks_v26(client_id,session_id,execution_id,acquired_by) VALUES(c,s,e,'50000000-0000-4000-8000-000000000083');
    ELSIF scenario='preparation-invalid' THEN
     UPDATE public.domain_entities_v26 SET body=jsonb_set(body,'{preparationResults,0,reps}','101'::jsonb) WHERE entity_type='session_execution' AND entity_id=e;
     UPDATE public.session_executions SET summary=(SELECT body FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e) WHERE id=e;
    END IF;
    BEGIN
     PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,CASE WHEN scenario='altered-command' THEN jsonb_set(cmd,'{reason}','"different"'::jsonb) ELSE cmd END,1);
     RAISE EXCEPTION 'EX94C3_NEGATIVE_ACCEPTED:%',scenario;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'EX94C3_RESTORE' USING errcode='P0097';
   EXCEPTION WHEN SQLSTATE 'P0097' THEN IF SQLERRM IS DISTINCT FROM 'EX94C3_RESTORE' THEN RAISE; END IF; END;
  END LOOP;
  -- Inject an extra divergent event while keeping every expected row intact.
  -- Each corruption is rolled back in its own subtransaction.
  FOREACH scenario IN ARRAY ARRAY['applied','related_applied'] LOOP
   BEGIN
    INSERT INTO public.domain_events_v26(operation_id,command_type,entity_type,entity_id,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details)
    SELECT operation_id,command_type,entity_type,'40000000-0000-4000-8000-000000000099'::uuid,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details
    FROM public.domain_events_v26 WHERE operation_id=o AND phase=scenario AND entity_type=CASE WHEN scenario='applied' THEN 'session_execution' ELSE 'session' END;
    BEGIN
     PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
     RAISE EXCEPTION 'EX94C3_EXTRA_EVENT_ACCEPTED:%',scenario;
    EXCEPTION WHEN insufficient_privilege THEN
     IF SQLERRM IS DISTINCT FROM 'EX94_CANCEL_EVENT_CARDINALITY' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION 'EX94C3_EVENT_RESTORE' USING errcode='P0098';
   EXCEPTION WHEN SQLSTATE 'P0098' THEN
    IF SQLERRM IS DISTINCT FROM 'EX94C3_EVENT_RESTORE' THEN RAISE; END IF;
   END;
  END LOOP;
  PERFORM public.ex81_assert(public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1)=proof,'EX94C3 extra event rollback');
  -- A later activity belonging to the same client is not the cancelled lock.
  INSERT INTO public.active_execution_locks_v26(client_id,session_id,execution_id,acquired_by)
  VALUES(c,'20000000-0000-4000-8000-000000000099','40000000-0000-4000-8000-000000000099','50000000-0000-4000-8000-000000000083');
  PERFORM public.ex81_assert(public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1)=proof,'EX94C3 unrelated future lock does not invalidate cancellation');
  DELETE FROM public.active_execution_locks_v26 WHERE client_id=c AND execution_id='40000000-0000-4000-8000-000000000099';
 END;
END;
$persisted$;
SET LOCAL ROLE authenticated;
DO $proof_role$
DECLARE proof jsonb;
BEGIN
 proof:=public.iberfit_ordinary_cancellation_proof_v1('20000000-0000-4000-8000-000000000081',current_setting('ex94.cancel_command')::jsonb,1);
 PERFORM public.ex81_assert(proof->>'kind'='verified-ordinary-cancellation-evidence'
 AND proof->'journalRetirementAllowed'='false'::jsonb
 AND NOT (proof ?| ARRAY['payload','reason','results','events','receipt','preparationResults']),'EX94C3 authenticated minimal proof');
END;
$proof_role$;
RESET ROLE;
ROLLBACK TO SAVEPOINT ex94_cancel_unlinked;
RELEASE SAVEPOINT ex94_cancel_unlinked;
SAVEPOINT ex94_cancel_linked;
SET LOCAL ex94.cancel_case='linked';
-- Model a confirmed appointment linked to the existing enrolled execution.
-- This seeding is deliberately not a claim of an appointment-start test.
DO $link$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083'; a constant uuid:='70000000-0000-4000-8000-000000000094';
 b jsonb; rev bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.appointments'::regclass AND contype='p') THEN
  ALTER TABLE public.appointments ADD PRIMARY KEY(id);
 END IF;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM public.iberfit_persist_entity_v26('appointment',a,c,'confirmada',1,jsonb_build_object('id',a,'clientId',c,'sessionId',s,'status','confirmada','revision',1,'type','session','startAt','2026-12-10T12:00:00Z','endAt','2026-12-10T13:00:00Z'));
 SELECT body,revision INTO STRICT b,rev FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 PERFORM public.iberfit_persist_entity_v26('session_execution',e,c,'en_curso',rev,b||jsonb_build_object('appointmentId',a));
END;
$link$;
SET LOCAL ROLE authenticated;
DO $pause$
DECLARE cmd jsonb; reply jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true); PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 cmd:=public.ex88_command('ordinary-progress')||jsonb_build_object('type','EJECUCION_PAUSAR','baseRevision',2,'operationId','60000000-0000-4000-8000-000000000899',
 'payload',jsonb_build_object('patch',jsonb_build_object('activeSince',NULL,'restUntil',NULL,'accumulatedActiveMs',1000)));
 reply:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='3','EX94 linked pause');
END;
$pause$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $cancel$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 v_actor constant uuid:='50000000-0000-4000-8000-000000000083';
 linked boolean:=current_setting('ex94.cancel_case')='linked';
 base bigint; cmd jsonb; ack jsonb; prev jsonb; evidence jsonb;
BEGIN
 PERFORM set_config('ex77.actor',v_actor::text,true); PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 SELECT summary->'preparationResults',revision INTO STRICT prev,base FROM public.session_executions WHERE id=e AND client_id=c;
 cmd:=jsonb_build_object('type','EJECUCION_CANCELAR','entityType','session_execution','entityId',e,'clientId',c,
 'baseRevision',base,'operationId','60000000-0000-4000-8000-000000000896','reason','synthetic cancellation',
 'payload',jsonb_build_object('patch',jsonb_build_object('id',e,'clientId',c,'sessionId',s,'revision',base,'status','cancelled',
 'results','{}'::jsonb,'events','[{"type":"SESSION_CANCELLED"}]'::jsonb,'activeSince',NULL,'restUntil',NULL,'accumulatedActiveMs',1000,'cancellationReason','synthetic cancellation')));
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 BEGIN
  PERFORM public.iberfit_execute_command_v26(cmd);
  RAISE EXCEPTION 'EX94_CANCEL_FOREIGN_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor',v_actor::text,true);
 BEGIN
  ack:=public.iberfit_execute_command_v26(cmd-'reason');
  PERFORM public.ex81_assert(ack->>'kind'='rejected' AND ack->>'reason'='REASON_REQUIRED','EX94 cancellation requires reason');
  RAISE EXCEPTION 'EX94_CANCEL_RESTORE_REASON' USING errcode='P0096';
 EXCEPTION WHEN SQLSTATE 'P0096' THEN IF SQLERRM IS DISTINCT FROM 'EX94_CANCEL_RESTORE_REASON' THEN RAISE; END IF; END;
 ack:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->'duplicate'='false'::jsonb AND ack->'remoteRevision'=to_jsonb(base+1),'EX94 cancel canonical ACK');
 PERFORM public.ex81_assert((SELECT revision=base+1 AND execution_status='cierre_rechazado' AND summary->'preparationResults'=prev
 AND summary->>'closeReason'='synthetic cancellation' FROM public.session_executions WHERE id=e),'EX94 cancel persisted preparation and reason');
 -- Real proof must refuse production and accept only the disposable QA marker.
 BEGIN
  PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
  RAISE EXCEPTION 'EX94C3_PROD_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_QA_ONLY' THEN RAISE; END IF; END;
 PERFORM set_config('ex94.cancel_command',cmd::text,true);
 evidence:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(evidence->>'kind'='ack' AND evidence->'duplicate'='true'::jsonb,'EX94 cancel exact replay');
END;
$cancel$;
RESET ROLE;
DO $persisted$
DECLARE linked boolean:=current_setting('ex94.cancel_case')='linked';
 c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083'; a constant uuid:='70000000-0000-4000-8000-000000000094';
 o constant uuid:='60000000-0000-4000-8000-000000000896';
BEGIN
 PERFORM public.ex81_assert((SELECT d.status='cancelada' AND d.revision=t.revision AND d.body=t.summary FROM public.domain_entities_v26 d JOIN public.session_executions t ON t.id=d.entity_id WHERE d.entity_type='session_execution' AND d.entity_id=e),'EX94 cancel exact mirror');
 PERFORM public.ex81_assert((SELECT d.status='cancelada' AND t.status='retirado' AND d.revision=t.revision AND d.body->>'activeExecutionId' IS NULL
 FROM public.domain_entities_v26 d JOIN public.sessions t ON t.id=d.entity_id WHERE d.entity_type='session' AND d.entity_id=s),'EX94 cancel session cascade');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c OR execution_id=e),'EX94 cancel lock released');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id=o),'EX94 cancel single receipt');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session_execution' AND phase='applied' AND to_status='cancelada'),'EX94 cancel single applied event');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session' AND phase='related_applied'),'EX94 cancel single session event');
 IF linked THEN
  PERFORM public.ex81_assert((SELECT d.status='cancelada' AND t.status='cancelada' AND t.revision=d.revision AND t.payload=d.body AND t.cancellation_reason='synthetic cancellation'
  FROM public.domain_entities_v26 d JOIN public.appointments t ON t.id=d.entity_id WHERE d.entity_type='appointment' AND d.entity_id=a),'EX94 cancel linked appointment mirror');
  PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='appointment' AND phase='related_applied'),'EX94 cancel single appointment event');
 END IF;
 -- Each matrix runs under the synthetic QA marker; role is checked in proof.
 UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 DECLARE cmd jsonb:=current_setting('ex94.cancel_command')::jsonb; proof jsonb; scenario text;
 BEGIN
  proof:=public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
  PERFORM public.ex81_assert(proof->>'kind'='verified-ordinary-cancellation-evidence' AND proof->'appointmentLinked'=to_jsonb(linked)
  AND proof->'submittedPreparationVerified'='false'::jsonb AND proof->'journalRetirementAllowed'='false'::jsonb
  AND proof->'fullExecutionVerified'='false'::jsonb,'EX94C3 bounded cancellation proof');
  FOREACH scenario IN ARRAY ARRAY['altered-command','foreign-actor','mirror','missing-event','old-lock','preparation-invalid'] LOOP
   BEGIN
    IF scenario='foreign-actor' THEN PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
    ELSIF scenario='mirror' THEN UPDATE public.session_executions SET summary=summary||'{"drift":true}'::jsonb WHERE id=e;
    ELSIF scenario='missing-event' THEN DELETE FROM public.domain_events_v26 WHERE operation_id=o AND entity_type='session' AND phase='related_applied';
    ELSIF scenario='old-lock' THEN INSERT INTO public.active_execution_locks_v26(client_id,session_id,execution_id,acquired_by) VALUES(c,s,e,'50000000-0000-4000-8000-000000000083');
    ELSIF scenario='preparation-invalid' THEN
     UPDATE public.domain_entities_v26 SET body=jsonb_set(body,'{preparationResults,0,reps}','101'::jsonb) WHERE entity_type='session_execution' AND entity_id=e;
     UPDATE public.session_executions SET summary=(SELECT body FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e) WHERE id=e;
    END IF;
    BEGIN
     PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,CASE WHEN scenario='altered-command' THEN jsonb_set(cmd,'{reason}','"different"'::jsonb) ELSE cmd END,1);
     RAISE EXCEPTION 'EX94C3_NEGATIVE_ACCEPTED:%',scenario;
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RAISE EXCEPTION 'EX94C3_RESTORE' USING errcode='P0097';
   EXCEPTION WHEN SQLSTATE 'P0097' THEN IF SQLERRM IS DISTINCT FROM 'EX94C3_RESTORE' THEN RAISE; END IF; END;
  END LOOP;
  -- Inject an extra divergent event while keeping every expected row intact.
  -- Each corruption is rolled back in its own subtransaction.
  FOREACH scenario IN ARRAY ARRAY['applied','related_applied'] LOOP
   BEGIN
    INSERT INTO public.domain_events_v26(operation_id,command_type,entity_type,entity_id,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details)
    SELECT operation_id,command_type,entity_type,'40000000-0000-4000-8000-000000000099'::uuid,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details
    FROM public.domain_events_v26 WHERE operation_id=o AND phase=scenario AND entity_type=CASE WHEN scenario='applied' THEN 'session_execution' ELSE 'session' END;
    BEGIN
     PERFORM public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1);
     RAISE EXCEPTION 'EX94C3_EXTRA_EVENT_ACCEPTED:%',scenario;
    EXCEPTION WHEN insufficient_privilege THEN
     IF SQLERRM IS DISTINCT FROM 'EX94_CANCEL_EVENT_CARDINALITY' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION 'EX94C3_EVENT_RESTORE' USING errcode='P0098';
   EXCEPTION WHEN SQLSTATE 'P0098' THEN
    IF SQLERRM IS DISTINCT FROM 'EX94C3_EVENT_RESTORE' THEN RAISE; END IF;
   END;
  END LOOP;
  PERFORM public.ex81_assert(public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1)=proof,'EX94C3 extra event rollback');
  -- A later activity belonging to the same client is not the cancelled lock.
  INSERT INTO public.active_execution_locks_v26(client_id,session_id,execution_id,acquired_by)
  VALUES(c,'20000000-0000-4000-8000-000000000099','40000000-0000-4000-8000-000000000099','50000000-0000-4000-8000-000000000083');
  PERFORM public.ex81_assert(public.iberfit_ordinary_cancellation_proof_v1(s,cmd,1)=proof,'EX94C3 unrelated future lock does not invalidate cancellation');
  DELETE FROM public.active_execution_locks_v26 WHERE client_id=c AND execution_id='40000000-0000-4000-8000-000000000099';
 END;
END;
$persisted$;
SET LOCAL ROLE authenticated;
DO $proof_role$
DECLARE proof jsonb;
BEGIN
 proof:=public.iberfit_ordinary_cancellation_proof_v1('20000000-0000-4000-8000-000000000081',current_setting('ex94.cancel_command')::jsonb,1);
 PERFORM public.ex81_assert(proof->>'kind'='verified-ordinary-cancellation-evidence'
 AND proof->'journalRetirementAllowed'='false'::jsonb
 AND NOT (proof ?| ARRAY['payload','reason','results','events','receipt','preparationResults']),'EX94C3 authenticated minimal proof');
END;
$proof_role$;
RESET ROLE;
ROLLBACK TO SAVEPOINT ex94_cancel_linked;
RELEASE SAVEPOINT ex94_cancel_linked;
DO $restored$
BEGIN
 PERFORM public.ex81_assert((SELECT revision=2 AND execution_status='activa' FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083'),'EX94 cancel baseline restored');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000896','60000000-0000-4000-8000-000000000899')),'EX94 cancel no retained test receipt');
END;
$restored$;
DROP FUNCTION private.iberfit_finalize_execution_cancel_v26(jsonb);
DELETE FROM public.domain_transitions_v26 WHERE entity_type='session_execution' AND event_name IN ('CANCELAR','PAUSAR','REANUDAR');
DELETE FROM public.domain_command_registry_v26 WHERE command_type IN ('EJECUCION_CANCELAR','EJECUCION_PAUSAR','EJECUCION_REANUDAR');
