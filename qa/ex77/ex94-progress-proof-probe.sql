-- Diagnostic wire capture only: the transaction drops receipt lookup and restores reader ACL.
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer),public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer) TO authenticated;
-- Use the already enrolled EX88 execution at revision 2, then roll back.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer)','EXECUTE')),'EX94 progress proof default closed');
END;
$acl$;
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer) TO authenticated;
SAVEPOINT ex94_progress;
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
SET LOCAL ROLE authenticated;
DO $write$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 cmd jsonb; snap jsonb; rows jsonb; ack jsonb; proof jsonb; first_cmd jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true); PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 SELECT summary->'preparationResults' INTO STRICT rows FROM public.session_executions WHERE id=e;
 snap:=jsonb_build_object('id',e,'clientId',c,'sessionId',s,'revision',2,'status','active',
 'results','{"b83:squat:1":{"reps":10,"load":"40 kg"}}'::jsonb,'skippedSets','{}'::jsonb,'events','[{"type":"SET_RECORDED"}]'::jsonb,
 'startedAt','2026-12-10T12:00:00Z','activeSince','2026-12-10T12:00:00Z','accumulatedActiveMs',1000,
 'items','[{"id":"b83"}]'::jsonb,'cursor','{"itemIndex":0,"setIndex":1}'::jsonb,'incidents','[]'::jsonb);
 cmd:=jsonb_build_object('type','EJECUCION_GUARDAR_PROGRESO','entityType','session_execution','entityId',e,'clientId',c,
 'baseRevision',2,'operationId','60000000-0000-4000-8000-000000000901','payload',jsonb_build_object('progressSnapshot',snap,'preparationWriteVersion',1,'preparationResults',rows));
 ack:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->>'remoteRevision'='3','EX94 progress write');
 proof:=public.iberfit_ordinary_progress_proof_v1(s,cmd,1);
 RAISE NOTICE 'EX94_WIRE:%',jsonb_build_object('environment',current_setting('ex94.fixture_environment'),'case', 'progress-submitted','command',cmd,'proof',proof,'receipt',public.iberfit_ordinary_preparation_receipt_lookup_v1(s,cmd,1),'readback',public.iberfit_execution_preparation_read_v1(c,s,e,1));
 PERFORM public.ex81_assert(proof->>'kind'='verified-ordinary-progress-evidence' AND proof->'submittedSnapshotVerified'='true'::jsonb
 AND proof->'submittedPreparationVerified'='true'::jsonb AND proof->'submittedClockFieldsVerified'='true'::jsonb
 AND proof->'fullExecutionVerified'='false'::jsonb AND proof->'journalRetirementAllowed'='false'::jsonb,'EX94 exact progress proof');
 first_cmd:=cmd;
 cmd:=cmd||jsonb_build_object('baseRevision',3,'operationId','60000000-0000-4000-8000-000000000902',
 'payload',jsonb_build_object('progressSnapshot',jsonb_set(snap,'{revision}','3'::jsonb)));
 ack:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->>'remoteRevision'='4','EX94 progress without preparation submission');
 proof:=public.iberfit_ordinary_progress_proof_v1(s,cmd,1);
 RAISE NOTICE 'EX94_WIRE:%',jsonb_build_object('environment',current_setting('ex94.fixture_environment'),'case', 'progress-omitted','command',cmd,'proof',proof,'receipt',public.iberfit_ordinary_preparation_receipt_lookup_v1(s,cmd,1),'readback',public.iberfit_execution_preparation_read_v1(c,s,e,1));
 PERFORM public.ex81_assert(proof->'submittedPreparationVerified'='false'::jsonb AND proof->'preparationReadValidated'='true'::jsonb,'EX94 omission not historical equality');
 BEGIN
  PERFORM public.iberfit_ordinary_progress_proof_v1(s,first_cmd,1);
  RAISE EXCEPTION 'EX94_PROGRESS_OLD_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94_PROGRESS_SUPERSEDED' THEN RAISE; END IF; END;
 PERFORM set_config('ex94.progress_command',cmd::text,true);
END;
$write$;
RESET ROLE;
DO $negatives$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083'; op constant uuid:='60000000-0000-4000-8000-000000000902';
 cmd jsonb:=current_setting('ex94.progress_command')::jsonb; scenario text; proof jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 proof:=public.iberfit_ordinary_progress_proof_v1(s,cmd,1);
 FOREACH scenario IN ARRAY ARRAY['foreign','command','mirror','projection','snapshot','lock','event','extra-applied','extra-related','environment'] LOOP
  BEGIN
   IF scenario='foreign' THEN PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
   ELSIF scenario='mirror' THEN UPDATE public.session_executions SET summary=summary||'{"drift":true}'::jsonb WHERE id=e;
   ELSIF scenario IN ('projection','snapshot') THEN
    UPDATE public.domain_entities_v26 SET body=CASE scenario WHEN 'projection' THEN jsonb_set(body,'{cursor}','{}'::jsonb)
    ELSE jsonb_set(body,'{progressSnapshot,results}','{}'::jsonb) END WHERE entity_type='session_execution' AND entity_id=e;
    UPDATE public.session_executions SET summary=(SELECT body FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e) WHERE id=e;
   ELSIF scenario='lock' THEN DELETE FROM public.active_execution_locks_v26 WHERE execution_id=e;
   ELSIF scenario='event' THEN DELETE FROM public.domain_events_v26 WHERE operation_id=op AND phase='applied';
   ELSIF scenario IN ('extra-applied','extra-related') THEN
    INSERT INTO public.domain_events_v26(operation_id,command_type,entity_type,entity_id,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details)
    SELECT operation_id,command_type,entity_type,'40000000-0000-4000-8000-000000000099'::uuid,client_id,actor_user_id,actor_role,
    CASE WHEN scenario='extra-applied' THEN 'applied' ELSE 'related_applied' END,from_status,to_status,base_revision,remote_revision,reason,details
    FROM public.domain_events_v26 WHERE operation_id=op AND phase='applied' LIMIT 1;
   ELSIF scenario='environment' THEN UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
   END IF;
   BEGIN
    PERFORM public.iberfit_ordinary_progress_proof_v1(s,CASE WHEN scenario='command' THEN jsonb_set(cmd,'{payload,progressSnapshot,results}','{}'::jsonb) ELSE cmd END,1);
    RAISE EXCEPTION 'EX94_PROGRESS_NEGATIVE_ACCEPTED:%',scenario;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RAISE EXCEPTION 'EX94_PROGRESS_RESTORE' USING errcode='P0098';
  EXCEPTION WHEN SQLSTATE 'P0098' THEN IF SQLERRM IS DISTINCT FROM 'EX94_PROGRESS_RESTORE' THEN RAISE; END IF; END;
 END LOOP;
 PERFORM public.ex81_assert(public.iberfit_ordinary_progress_proof_v1(s,cmd,1)=proof,'EX94 progress unchanged after negative probes');
END;
$negatives$;
ROLLBACK TO SAVEPOINT ex94_progress;
RELEASE SAVEPOINT ex94_progress;
DO $restore$
BEGIN
 PERFORM public.ex81_assert((SELECT revision=2 AND execution_status='activa' FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083'),'EX94 progress rollback');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000901','60000000-0000-4000-8000-000000000902')),'EX94 progress no retained receipt');
END;
$restore$;
REVOKE EXECUTE ON FUNCTION public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer) FROM authenticated;
DROP FUNCTION public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer);
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
