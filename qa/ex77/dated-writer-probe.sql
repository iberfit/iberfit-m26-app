-- Real U31 writer, exact completion validator; synthetic identity/service guards.
CREATE FUNCTION private.iberfit_training_command_guard_v1(jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('allowed',coalesce(current_setting('ex79.service',true),'false')='true')
$$;
CREATE FUNCTION private.iberfit_session_delivery_guard_m28(jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('allowed',coalesce(current_setting('ex79.delivery',true),'false')='true')
$$;
ALTER TABLE public.domain_entities_v26 ADD PRIMARY KEY(entity_type,entity_id);
ALTER TABLE public.session_executions ADD PRIMARY KEY(id);
ALTER TABLE public.training_session_occurrences_v1 ADD PRIMARY KEY(id);
ALTER TABLE public.active_execution_locks_v26 ADD PRIMARY KEY(client_id);
ALTER TABLE public.command_receipts_v26 ADD PRIMARY KEY(operation_id);
CREATE FUNCTION public.ex79_assert(boolean,text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF $1 IS NOT TRUE THEN RAISE EXCEPTION 'EX79_ASSERT: %',$2; END IF; END;
$$;
DO $test$
DECLARE
 c constant uuid:='10000000-0000-4000-8000-000000000079';
 s constant uuid:='20000000-0000-4000-8000-000000000079';
 o constant uuid:='30000000-0000-4000-8000-000000000079';
 e constant uuid:='40000000-0000-4000-8000-000000000079';
 blocks jsonb:='[{"id":"b79","type":"exercise","exerciseId":"squat","sets":1,"measurementProfile":"strength","plannedWarmupMinutes":"5","prescriptionNotes":"Series de aproximación: 10 × barra vacía; 6 × 30 kg."}]';
 observed jsonb:='[{"blockId":"b79","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]';
 q jsonb; snapshot jsonb; cmd jsonb; start_cmd jsonb; progress_cmd jsonb; close_cmd jsonb; answer jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000079',true);
 PERFORM set_config('ex77.client',c::text,true);
 PERFORM set_config('ex77.role','cliente',true);
 PERFORM set_config('ex77.enabled','true',true);
 PERFORM set_config('ex79.service','true',true);
 PERFORM set_config('ex79.delivery','true',true);
 q:=private.iberfit_u32_build_execution_queue_v1(blocks);
 snapshot:=jsonb_build_object('clientId',c,'sessionId',s,'queue',q,'blocks',blocks);
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body)
 VALUES('session',s,c,'disponible',2,jsonb_build_object('visibleToClient',true,'deliveryOwnership','client_autonomous','clientVisibilityLevel','full','deliveryModality','guiada_en_app','blocks',blocks));
 INSERT INTO public.training_session_occurrences_v1(id,client_id,session_id,status,revision,prescription_revision,prescription_snapshot,local_date,time_zone)
 VALUES(o,c,s,'confirmada',1,2,snapshot,(now() AT TIME ZONE 'America/Santiago')::date,'America/Santiago');
 start_cmd:=jsonb_build_object('clientId',c,'entityId',o,'baseRevision',1,'type','OCURRENCIA_INICIAR','operationId','60000000-0000-4000-8000-000000000071','payload',jsonb_build_object('executionId',e));
 PERFORM set_config('ex79.service','false',true);
 answer:=private.iberfit_u31_occurrence_transition_v1(start_cmd);
 PERFORM public.ex79_assert(answer->>'reason'='TRAINING_SERVICE_NOT_ACTIVE','inactive service rejected');
 PERFORM set_config('ex79.service','true',true);
 answer:=private.iberfit_u31_occurrence_transition_v1(start_cmd);
 PERFORM public.ex79_assert(answer->>'kind'='ack' AND answer->>'executionRevision'='1','actual start');
 PERFORM public.ex79_assert((SELECT count(*)=1 FROM public.active_execution_locks_v26 WHERE client_id=c AND execution_id=e),'active lock');
 progress_cmd:=start_cmd||jsonb_build_object('type','OCURRENCIA_GUARDAR_PROGRESO','baseRevision',2,'operationId','60000000-0000-4000-8000-000000000072','payload',jsonb_build_object('executionId',e,'executionBaseRevision',1,'results','{}'::jsonb,'skippedSets','{}'::jsonb,'preparationResults',observed));
 answer:=private.iberfit_u31_occurrence_transition_v1(progress_cmd);
 PERFORM public.ex79_assert(answer->>'kind'='ack' AND answer->>'executionRevision'='2','first preparation write');
 answer:=private.iberfit_u31_occurrence_transition_v1(progress_cmd);
 PERFORM public.ex79_assert(answer->>'duplicate'='true','exact retry');
 cmd:=jsonb_set(progress_cmd,'{payload,preparationResults,0,reps}','9'::jsonb);
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='OPERATION_ID_REUSED','same ID changed payload rejected');
 PERFORM public.ex79_assert((SELECT d.revision=2 AND d.body->'preparationResults'=observed AND d.body->'results'='{}'::jsonb AND t.summary=d.body AND t.revision=d.revision FROM public.domain_entities_v26 d JOIN public.session_executions t ON t.id=d.entity_id WHERE d.entity_type='session_execution' AND d.entity_id=e),'first write exact mirror and effective separation');
 cmd:=progress_cmd||jsonb_build_object('operationId','60000000-0000-4000-8000-000000000073');
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='EXECUTION_REVISION_MISMATCH','stale revision conflict');
 cmd:=jsonb_set(cmd,'{payload,executionBaseRevision}','2'::jsonb);
 cmd:=jsonb_set(cmd,'{payload,preparationResults}','[]'::jsonb);
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='PREPARATION_CONTENT_INVALID','explicit erasure rejected');
 cmd:=jsonb_set(cmd,'{payload,preparationResults}',jsonb_set(observed,'{0,blockId}','"foreign"'::jsonb));
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='PREPARATION_CONTENT_INVALID','foreign target rejected');
 cmd:=cmd||jsonb_build_object('payload',((progress_cmd->'payload')-'preparationResults'::text)||jsonb_build_object('executionBaseRevision',2));
 UPDATE public.session_executions SET revision=99 WHERE id=e;
 BEGIN
  PERFORM private.iberfit_u31_occurrence_transition_v1(cmd);
  RAISE EXCEPTION 'EX79_MIRROR_CAS_NOT_REJECTED';
 EXCEPTION WHEN serialization_failure THEN
  IF SQLERRM IS DISTINCT FROM 'U31_PROGRESS_MIRROR_CAS_LOST' THEN RAISE; END IF;
 END;
 PERFORM public.ex79_assert((SELECT revision=2 AND body->'preparationResults'=observed FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'canonical update rolled back');
 PERFORM public.ex79_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id=(cmd->>'operationId')::uuid),'no receipt for failed CAS');
 UPDATE public.session_executions SET revision=2 WHERE id=e;
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'kind'='ack' AND answer->>'executionRevision'='3','legacy omission accepted');
 PERFORM public.ex79_assert(private.iberfit_u60_occurrence_preparation_detail_v1(c,o)#>'{executionBody,preparationResults}'=observed,'private readback after write');
 close_cmd:=cmd||jsonb_build_object('type','OCURRENCIA_COMPLETAR','operationId','60000000-0000-4000-8000-000000000074','payload',jsonb_build_object('executionId',e,'executionBaseRevision',3,'results','{}'::jsonb,'skippedSets','{}'::jsonb,'feedback',jsonb_build_object('sessionRpe',7,'comment','synthetic','pain',false)));
 answer:=private.iberfit_u31_occurrence_transition_v1(close_cmd);
 PERFORM public.ex79_assert(answer->>'reason'='M26_EXECUTION_NOT_READY_TO_COMPLETE','preparation cannot replace effective work');
 -- Simulate an existing paused execution without claiming the pause writer was tested.
 UPDATE public.domain_entities_v26 SET status='pausada' WHERE entity_type='session_execution' AND entity_id=e;
 cmd:=progress_cmd||jsonb_build_object('operationId','60000000-0000-4000-8000-000000000075');
 cmd:=jsonb_set(cmd,'{payload,executionBaseRevision}','3'::jsonb);
 cmd:=jsonb_set(cmd,'{payload,preparationResults,0,reps}','9'::jsonb);
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='PREPARATION_POSITION_INVALID','paused preparation correction rejected');
 UPDATE public.domain_entities_v26 SET status='en_curso' WHERE entity_type='session_execution' AND entity_id=e;
 -- A synthetic existing effective result isolates the late correction rule.
 UPDATE public.domain_entities_v26 SET body=jsonb_set(body,'{results}','{"b79:squat:1":{"reps":10}}'::jsonb) WHERE entity_type='session_execution' AND entity_id=e;
 answer:=private.iberfit_u31_occurrence_transition_v1(cmd);
 PERFORM public.ex79_assert(answer->>'reason'='PREPARATION_WORK_ALREADY_RECORDED','late correction rejected');
 UPDATE public.domain_entities_v26 SET body=jsonb_set(body,'{results}','{}'::jsonb) WHERE entity_type='session_execution' AND entity_id=e;
 PERFORM public.ex79_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id=(cmd->>'operationId')::uuid),'no receipts for rejected corrections');
 close_cmd:=jsonb_set(close_cmd,'{payload,results}','{"b79:squat:1":{"reps":10,"load":"40 kg"}}'::jsonb);
 answer:=private.iberfit_u31_occurrence_transition_v1(close_cmd);
 PERFORM public.ex79_assert(answer->>'kind'='ack' AND answer->>'status'='completada' AND answer->>'executionRevision'='4','actual completed transaction');
 answer:=private.iberfit_u31_occurrence_transition_v1(close_cmd);
 PERFORM public.ex79_assert(answer->>'duplicate'='true','completion retry');
 PERFORM public.ex79_assert((SELECT d.status='completada' AND d.revision=4 AND t.revision=4 AND t.summary=d.body AND t.remote_confirmed_at IS NOT NULL AND d.body->'preparationResults'=observed FROM public.domain_entities_v26 d JOIN public.session_executions t ON t.id=d.entity_id WHERE d.entity_type='session_execution' AND d.entity_id=e),'completed mirror and observations');
 PERFORM public.ex79_assert((SELECT status='disponible' AND revision=2 FROM public.domain_entities_v26 WHERE entity_type='session' AND entity_id=s),'source preserved');
 PERFORM public.ex79_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c),'lock released');
 PERFORM public.ex79_assert((SELECT count(*)=4 FROM public.command_receipts_v26 WHERE client_id=c),'four unique successful operations');
 PERFORM public.ex79_assert((SELECT count(*)=4 FROM public.domain_events_v26 WHERE client_id=c),'four applied events');
 PERFORM public.ex79_assert(private.iberfit_u60_occurrence_preparation_detail_v1(c,o)#>'{executionBody,preparationResults}'=observed,'completed private readback');
 RAISE NOTICE 'EX79_DATED_WRITER_TRANSACTION_PASS';
END;
$test$;
