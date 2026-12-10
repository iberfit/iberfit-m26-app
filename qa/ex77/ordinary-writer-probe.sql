-- EX80 actual RC29 candidate with a deliberately modeled persistence dependency.
-- Registry and transitions for these commands matched live QA and PROD.
ALTER TABLE public.domain_entities_v26 ADD PRIMARY KEY(entity_type,entity_id);
ALTER TABLE public.active_execution_locks_v26 ADD PRIMARY KEY(client_id);
ALTER TABLE public.command_receipts_v26 ADD PRIMARY KEY(operation_id);
INSERT INTO public.domain_command_registry_v26(command_type,entity_type,event_name,allowed_roles,requires_reason,requires_preview,snapshot_on_apply,conflict_sensitive,bootstrap_allowed,enabled)
VALUES ('SESION_INICIAR','session','INICIAR',ARRAY['coach','cliente'],false,false,false,true,false,true),
 ('EJECUCION_GUARDAR_PROGRESO','session_execution','GUARDAR',ARRAY['coach','cliente'],false,false,false,true,false,true),
 ('EJECUCION_COMPLETAR','session_execution','COMPLETAR',ARRAY['coach','cliente'],false,false,false,true,false,true);
INSERT INTO public.domain_transitions_v26(entity_type,from_status,event_name,to_status)
VALUES ('session','disponible','INICIAR','en_curso'),('session_execution','en_curso','GUARDAR','en_curso'),('session_execution','en_curso','COMPLETAR','completada');
CREATE FUNCTION public.iberfit_base_entity_v26(text,uuid,uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT body FROM public.domain_entities_v26 WHERE entity_type=$1 AND entity_id=$2 AND client_id=$3
$$;
-- This test double exercises transactions and injects failures, not the real mirror writer.
CREATE FUNCTION public.iberfit_persist_entity_v26(text,uuid,uuid,text,bigint,jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('ex80.fail_entity',true)=$1 THEN RAISE EXCEPTION 'EX80_MODELED_PERSISTENCE_FAILURE' USING errcode='40001'; END IF;
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body)
 VALUES($1,$2,$3,$4,$5,$6)
 ON CONFLICT(entity_type,entity_id) DO UPDATE SET status=excluded.status,revision=excluded.revision,body=excluded.body
 WHERE domain_entities_v26.client_id=excluded.client_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'EX80_MODELED_OWNER_CONFLICT'; END IF;
END;
$$;
CREATE FUNCTION public.ex80_assert(boolean,text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF $1 IS NOT TRUE THEN RAISE EXCEPTION 'EX80_ASSERT: %',$2; END IF; END;
$$;
DO $test$
DECLARE
 c constant uuid:='10000000-0000-4000-8000-000000000080';
 s constant uuid:='20000000-0000-4000-8000-000000000080';
 e constant uuid:='40000000-0000-4000-8000-000000000080';
 blocks jsonb:='[{"id":"b80","type":"exercise","exerciseId":"squat","sets":1,"measurementProfile":"strength","plannedWarmupMinutes":"5","prescriptionNotes":"Series de aproximación: 10 × barra vacía; 6 × 30 kg."}]';
 observed jsonb:='[{"blockId":"b80","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]';
 source jsonb; cmd jsonb; start_cmd jsonb; progress_cmd jsonb; close_cmd jsonb; reply jsonb; frozen jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000080',true);
 PERFORM set_config('ex77.client',c::text,true);
 PERFORM set_config('ex77.role','cliente',true);
 PERFORM set_config('ex77.enabled','true',true);
 source:=jsonb_build_object('id',s,'clientId',c,'revision',2,'status','disponible','visibleToClient',true,'deliveryOwnership','client_autonomous','clientVisibilityLevel','full','deliveryModality','guiada_en_app','blocks',blocks,'publishedSnapshot',blocks);
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body) VALUES('session',s,c,'disponible',2,source);
 start_cmd:=jsonb_build_object('clientId',c,'entityId',s,'entityType','session','baseRevision',2,'type','SESION_INICIAR','operationId','60000000-0000-4000-8000-000000000081','payload',jsonb_build_object('executionId',e,'preparationWriteVersion',1,'planSnapshot','forged'));
 cmd:=jsonb_set(start_cmd,'{payload,patch}','{"blocks":[]}'::jsonb);
 reply:=public.iberfit_execute_command_v26_rc29(cmd);
 PERFORM public.ex80_assert(reply->>'reason'='M37_START_PATCH_FORBIDDEN','start patch denied');
 reply:=public.iberfit_execute_command_v26_rc29(start_cmd);
 PERFORM public.ex80_assert(reply->>'kind'='ack','enrolled start');
 SELECT body->'preparationSourceV1' INTO frozen FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 PERFORM public.ex80_assert(frozen->'queue'=private.iberfit_u32_build_execution_queue_v1(blocks) AND frozen->>'executionId'=e::text AND frozen->>'clientId'=c::text AND frozen->>'sourceRevision'='2','authoritative source frozen');
 progress_cmd:=jsonb_build_object('clientId',c,'entityId',e,'entityType','session_execution','baseRevision',1,'type','EJECUCION_GUARDAR_PROGRESO','operationId','60000000-0000-4000-8000-000000000082','payload',jsonb_build_object('preparationWriteVersion',1,'preparationResults',observed,'progressSnapshot',jsonb_build_object('results','{}'::jsonb,'skippedSets','{}'::jsonb)));
 cmd:=jsonb_set(progress_cmd,'{payload,patch}','{"preparationResults":[]}'::jsonb);
 BEGIN
  PERFORM public.iberfit_execute_command_v26_rc29(cmd); RAISE EXCEPTION 'EX80_RESERVED_PATCH_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN
  IF SQLERRM IS DISTINCT FROM 'EX45_RESERVED_PREPARATION_FIELD' THEN RAISE; END IF;
 END;
 reply:=public.iberfit_execute_command_v26_rc29(progress_cmd);
 PERFORM public.ex80_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='2','actual ordinary preparation write');
 reply:=public.iberfit_execute_command_v26_rc29(progress_cmd);
 PERFORM public.ex80_assert(reply->>'duplicate'='true','exact retry');
 PERFORM public.ex80_assert((SELECT revision=2 AND body->'preparationResults'=observed AND body->'preparationSourceV1'=frozen AND body#>'{progressSnapshot,results}'='{}'::jsonb FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'ordinary preparation independent of effective results');
 cmd:=progress_cmd||jsonb_build_object('operationId','60000000-0000-4000-8000-000000000083','baseRevision',2);
 cmd:=jsonb_set(cmd,'{payload,preparationResults}','[]'::jsonb);
 BEGIN
  PERFORM public.iberfit_execute_command_v26_rc29(cmd); RAISE EXCEPTION 'EX80_ERASURE_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN
  IF SQLERRM IS DISTINCT FROM 'EX45_PREPARATION_CONTENT_INVALID' THEN RAISE; END IF;
 END;
 cmd:=cmd||jsonb_build_object('payload',((progress_cmd->'payload')-'preparationResults'::text)-'preparationWriteVersion'::text);
 cmd:=jsonb_set(cmd,'{payload,patch}',jsonb_build_object('sourceRevision',99));
 BEGIN
  PERFORM public.iberfit_execute_command_v26_rc29(cmd); RAISE EXCEPTION 'EX80_SOURCE_DRIFT_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM IS DISTINCT FROM 'EX45_FROZEN_SOURCE_DRIFT' THEN RAISE; END IF;
 END;
 cmd:=cmd||jsonb_build_object('payload',((progress_cmd->'payload')-'preparationResults'::text)-'preparationWriteVersion'::text);
 reply:=public.iberfit_execute_command_v26_rc29(cmd);
 PERFORM public.ex80_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='3','legacy omission');
 close_cmd:=cmd||jsonb_build_object('type','EJECUCION_COMPLETAR','baseRevision',3,'operationId','60000000-0000-4000-8000-000000000084','payload',jsonb_build_object('feedback',jsonb_build_object('sessionRpe',7),'patch',jsonb_build_object('results',jsonb_build_object('b80:squat:1',jsonb_build_object('reps',10)))));
 PERFORM set_config('ex80.fail_entity','session_execution',true);
 BEGIN
  PERFORM public.iberfit_execute_command_v26_rc29(close_cmd); RAISE EXCEPTION 'EX80_FAILURE_NOT_PROPAGATED';
 EXCEPTION WHEN serialization_failure THEN
  IF SQLERRM IS DISTINCT FROM 'EX80_MODELED_PERSISTENCE_FAILURE' THEN RAISE; END IF;
 END;
 PERFORM public.ex80_assert((SELECT revision=3 AND status='en_curso' FROM public.domain_entities_v26 WHERE entity_type='session' AND entity_id=s),'session update rolled back');
 PERFORM public.ex80_assert(EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c AND execution_id=e),'lock deletion rolled back');
 PERFORM public.ex80_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id=(close_cmd->>'operationId')::uuid),'no failed receipt');
 PERFORM set_config('ex80.fail_entity','',true);
 reply:=public.iberfit_execute_command_v26_rc29(close_cmd);
 PERFORM public.ex80_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='4','ordinary inner completion');
 PERFORM public.ex80_assert((SELECT revision=4 AND status='completada' AND body->'preparationResults'=observed AND body->'preparationSourceV1'=frozen FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'completion preserves observations');
 PERFORM public.ex80_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c),'lock released');
 PERFORM public.ex80_assert((SELECT count(*)=4 FROM public.command_receipts_v26 WHERE client_id=c),'four distinct successful receipts');
 RAISE NOTICE 'EX80_ORDINARY_INNER_TRANSACTION_PASS';
END;
$test$;
