DO $test$
DECLARE
 c constant uuid:='10000000-0000-4000-8000-000000000081';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000081';
 actor constant uuid:='50000000-0000-4000-8000-000000000081';
 blocks jsonb:='[{"id":"b81","type":"exercise","exerciseId":"squat","sets":1,"measurementProfile":"strength","plannedWarmupMinutes":"5","prescriptionNotes":"Series de aproximación: 10 × barra vacía; 6 × 30 kg."}]';
 observed jsonb:='[{"blockId":"b81","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]';
 source jsonb; q jsonb; frozen jsonb; start_cmd jsonb; progress_cmd jsonb; close_cmd jsonb; cmd jsonb; reply jsonb; feedback jsonb:='{"sessionRpe":7,"comment":"synthetic closure","pain":false}';
BEGIN
 PERFORM set_config('ex77.actor',actor::text,true);
 PERFORM set_config('ex77.client',c::text,true);
 PERFORM set_config('ex77.role','cliente',true);
 PERFORM set_config('ex77.enabled','true',true);
 PERFORM set_config('ex81.service','true',true);
 PERFORM set_config('ex81.delivery','true',true);
 PERFORM set_config('ex81.assurance','true',true);
 source:=jsonb_build_object('id',s,'clientId',c,'revision',2,'status','disponible','visibleToClient',true,'deliveryOwnership','client_autonomous','clientVisibilityLevel','full','deliveryModality','guiada_en_app','blocks',blocks,'publishedSnapshot',blocks);
 q:=private.iberfit_u32_build_execution_queue_v1(blocks);
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body) VALUES('session',s,c,'disponible',2,source);
 INSERT INTO public.sessions(id,client_id,title,execution_type,prescription,status,revision) VALUES(s,c,'synthetic','guiada_en_app',source,'publicado',2);
 start_cmd:=jsonb_build_object('clientId',c,'entityId',s,'entityType','session','baseRevision',2,'type','SESION_INICIAR','operationId','60000000-0000-4000-8000-000000000091','payload',jsonb_build_object('executionId',e,'preparationWriteVersion',1));
 -- Service must block before identity claims.
 PERFORM set_config('ex81.service','false',true);
 reply:=public.iberfit_execute_command_v26(start_cmd);
 PERFORM public.ex81_assert(reply->>'reason'='TRAINING_SERVICE_NOT_ACTIVE','service gate');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id=(start_cmd->>'operationId')::uuid),'no claim before service approval');
 PERFORM set_config('ex81.service','true',true);
 -- Prove the observed environment-specific assurance behavior without retaining the trial.
 PERFORM set_config('ex81.assurance','false',true);
 BEGIN
  reply:=public.iberfit_execute_command_v26(start_cmd);
  IF current_setting('ex82.catalog_environment',true) IS DISTINCT FROM 'qa' OR reply->>'kind' IS DISTINCT FROM 'ack' THEN
   RAISE EXCEPTION 'EX82_UNEXPECTED_ASSURANCE_ACCEPTANCE';
  END IF;
  RAISE EXCEPTION 'EX82_QA_TRIAL_ROLLBACK' USING errcode='P0081';
 EXCEPTION
  WHEN SQLSTATE 'P0081' THEN NULL;
  WHEN insufficient_privilege THEN
   IF current_setting('ex82.catalog_environment',true) IS DISTINCT FROM 'prod' OR SQLERRM IS DISTINCT FROM 'EX81_MODELED_ASSURANCE_REQUIRED' THEN RAISE; END IF;
 END;
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id=(start_cmd->>'operationId')::uuid),'assurance trial leaves no identity');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c),'assurance trial leaves no lock');
 PERFORM set_config('ex81.assurance','true',true);
 reply:=public.iberfit_execute_command_v26(start_cmd);
 PERFORM public.ex81_assert(reply->>'kind'='ack','actual outer start');
 SELECT body->'preparationSourceV1' INTO frozen FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 PERFORM public.ex81_assert(frozen->'queue'=q AND frozen->>'executionId'=e::text,'source frozen');
 PERFORM public.ex81_assert((SELECT t.summary=d.body AND t.revision=d.revision AND t.client_id=c AND t.session_id=s FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_id=t.id AND d.entity_type='session_execution' WHERE t.id=e),'actual start mirror');
 progress_cmd:=jsonb_build_object('clientId',c,'entityId',e,'entityType','session_execution','baseRevision',1,'type','EJECUCION_GUARDAR_PROGRESO','operationId','60000000-0000-4000-8000-000000000092','payload',jsonb_build_object('preparationWriteVersion',1,'preparationResults',observed,'progressSnapshot',jsonb_build_object('results','{}'::jsonb,'skippedSets','{}'::jsonb)));
 reply:=public.iberfit_execute_command_v26(progress_cmd);
 PERFORM public.ex81_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='2','actual outer progress');
 reply:=public.iberfit_execute_command_v26(progress_cmd);
 PERFORM public.ex81_assert(reply->>'duplicate'='true','exact replay');
 cmd:=jsonb_set(progress_cmd,'{payload,preparationResults,0,reps}','9'::jsonb);
 reply:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(reply->>'reason'='OPERATION_ID_COLLISION','changed preparation payload collision');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000082',true);
 reply:=public.iberfit_execute_command_v26(progress_cmd);
 PERFORM public.ex81_assert(reply->>'reason'='OPERATION_ID_COLLISION','changed actor collision');
 PERFORM set_config('ex77.actor',actor::text,true);
 PERFORM public.ex81_assert((SELECT t.summary=d.body AND t.revision=2 AND d.revision=2 AND d.body->'preparationResults'=observed AND d.body#>'{progressSnapshot,results}'='{}'::jsonb FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_id=t.id AND d.entity_type='session_execution' WHERE t.id=e),'actual progress mirror');
 close_cmd:=progress_cmd||jsonb_build_object('type','EJECUCION_COMPLETAR','baseRevision',2,'operationId','60000000-0000-4000-8000-000000000093','payload',jsonb_build_object('feedback',feedback,'patch',jsonb_build_object('queue',q,'results','{}'::jsonb,'skippedSets','{}'::jsonb,'events',jsonb_build_array(jsonb_build_object('type','SESSION_COMPLETED','payload',feedback)))));
 BEGIN
  PERFORM public.iberfit_execute_command_v26(close_cmd);
  RAISE EXCEPTION 'EX81_MISSING_EFFECTIVE_WORK_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN
  IF SQLERRM IS DISTINCT FROM 'M26_EXECUTION_NOT_READY_TO_COMPLETE' THEN RAISE; END IF;
 END;
 PERFORM public.ex81_assert((SELECT revision=3 AND status='en_curso' FROM public.domain_entities_v26 WHERE entity_type='session' AND entity_id=s),'related session rollback');
 PERFORM public.ex81_assert(EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c AND execution_id=e),'lock rollback');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id=(close_cmd->>'operationId')::uuid),'identity claim rollback');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id=(close_cmd->>'operationId')::uuid),'receipt rollback');
 close_cmd:=jsonb_set(close_cmd,'{payload,patch,results}','{"b81:squat:1":{"reps":10,"load":"40 kg"}}'::jsonb);
 reply:=public.iberfit_execute_command_v26(close_cmd);
 PERFORM public.ex81_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='3','actual outer closure');
 reply:=public.iberfit_execute_command_v26(close_cmd);
 PERFORM public.ex81_assert(reply->>'duplicate'='true','closure exact replay');
 PERFORM public.ex81_assert((SELECT t.summary=d.body AND t.revision=3 AND d.revision=3 AND t.execution_status='cerrada_confirmada' AND d.body->'preparationResults'=observed AND d.body->'preparationSourceV1'=frozen AND d.body#>>'{feedback,sessionRpe}'='7' FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_id=t.id AND d.entity_type='session_execution' WHERE t.id=e),'actual completed mirror');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id=c),'completed lock release');
 PERFORM public.ex81_assert((SELECT count(*)=3 FROM public.command_receipts_v26 WHERE client_id=c),'exact receipts');
 PERFORM public.ex81_assert((SELECT count(*)=3 FROM public.command_operation_identities_v26 WHERE client_id=c),'exact operation identities');
 RAISE NOTICE 'EX81_OUTER_PERSISTENCE_IDENTITY_PASS';
END;
$test$;
