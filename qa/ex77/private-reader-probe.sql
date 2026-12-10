-- Only synthetic rows in a disposable DB. The exact private reader is exercised.
DO $test$
DECLARE
 c constant uuid:='10000000-0000-4000-8000-000000000001';
 s constant uuid:='20000000-0000-4000-8000-000000000001';
 o constant uuid:='30000000-0000-4000-8000-000000000001';
 e constant uuid:='40000000-0000-4000-8000-000000000001';
 blocks jsonb:='[{"id":"b","type":"exercise","exerciseId":"squat","sets":3,"measurementProfile":"strength","plannedWarmupMinutes":"5","prescriptionNotes":"Series de aproximación: 10 × barra vacía; 6 × 30 kg."}]';
 observed jsonb:='[{"blockId":"b","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]';
 q jsonb; snapshot jsonb; execution_body jsonb; result jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000001',true);
 PERFORM set_config('ex77.client',c::text,true);
 PERFORM set_config('ex77.role','cliente',true);
 PERFORM set_config('ex77.enabled','true',true);
 q:=private.iberfit_u32_build_execution_queue_v1(blocks);
 IF jsonb_array_length(q) IS DISTINCT FROM 1 OR q#>>'{0,sets}' IS DISTINCT FROM '3' OR q#>>'{0,prescription,plannedWarmupMinutes}' IS DISTINCT FROM '5' THEN RAISE EXCEPTION 'EX77_QUEUE_DRIFT'; END IF;
 snapshot:=jsonb_build_object('clientId',c,'sessionId',s,'queue',q,'blocks',blocks);
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body)
 VALUES('session',s,c,'disponible',2,'{"visibleToClient":true,"deliveryOwnership":"client_autonomous","clientVisibilityLevel":"full","deliveryModality":"guiada_en_app"}');
 INSERT INTO public.training_session_occurrences_v1(id,client_id,session_id,status,revision,prescription_revision,prescription_snapshot)
 VALUES(o,c,s,'confirmada',1,2,snapshot);
 result:=private.iberfit_u60_occurrence_preparation_detail_v1(c,o);
 IF result->>'preparationContractVersion' IS DISTINCT FROM '1' OR result->'executionBody' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'EX77_NO_EXECUTION_CONTRACT'; END IF;
 execution_body:=jsonb_build_object('id',e,'clientId',c,'sessionId',s,'occurrenceId',o,'queue',q,'sourceSnapshot',snapshot,'results','{}'::jsonb);
 UPDATE public.training_session_occurrences_v1 SET status='en_curso',execution_id=e WHERE id=o;
 INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body) VALUES('session_execution',e,c,'en_curso',1,execution_body);
 INSERT INTO public.session_executions(id,session_id,client_id,occurrence_id,execution_status,revision,summary) VALUES(e,s,c,o,'activa',1,execution_body);
 result:=private.iberfit_u60_occurrence_preparation_detail_v1(c,o);
 IF result#>'{executionBody,preparationResults}' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'EX77_LEGACY_OMISSION'; END IF;
 execution_body:=execution_body||jsonb_build_object('preparationResults',observed);
 UPDATE public.domain_entities_v26 SET body=domain_entities_v26.body||jsonb_build_object('preparationResults',observed) WHERE entity_id=e;
 UPDATE public.session_executions SET summary=execution_body WHERE id=e;
 result:=private.iberfit_u60_occurrence_preparation_detail_v1(c,o);
 IF result#>'{executionBody,preparationResults}' IS DISTINCT FROM observed OR result#>'{executionBody,results}' IS DISTINCT FROM '{}'::jsonb THEN RAISE EXCEPTION 'EX77_READBACK_OR_EFFECTIVE_RESULTS'; END IF;
 result:=private.iberfit_u60_occurrence_detail_v1(c,o);
 IF result ? 'preparationContractVersion' OR (result->'executionBody') ? 'preparationResults' THEN RAISE EXCEPTION 'EX77_LEGACY_LEAK'; END IF;
 PERFORM set_config('ex77.role','coach',true);
 IF private.iberfit_u60_occurrence_preparation_detail_v1(c,o)#>'{executionBody,preparationResults}' IS DISTINCT FROM observed THEN RAISE EXCEPTION 'EX77_COACH_READ'; END IF;
 PERFORM set_config('ex77.client','10000000-0000-4000-8000-000000000002',true);
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_FOREIGN_OWNER_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('ex77.client',c::text,true);
 PERFORM set_config('ex77.role','admin',true);
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_ADMIN_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('ex77.role','cliente',true);
 PERFORM set_config('ex77.enabled','false',true);
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_DISABLED_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('ex77.enabled','true',true);
 PERFORM set_config('ex77.actor','',true);
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_ANON_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000001',true);
 UPDATE public.session_executions SET revision=2 WHERE id=e;
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_MIRROR_DRIFT_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.session_executions SET revision=1 WHERE id=e;
 -- Corrupt both copies consistently: the preparation guard must still reject.
 UPDATE public.domain_entities_v26 d SET body=d.body||'{"preparationResults":[{"blockId":"foreign","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]}'::jsonb WHERE entity_id=e;
 UPDATE public.session_executions SET summary=(SELECT d.body FROM public.domain_entities_v26 d WHERE d.entity_id=e) WHERE id=e;
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o); RAISE EXCEPTION 'EX77_MALFORMED_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM IS DISTINCT FROM 'EX44_PREPARATION_READ_INTEGRITY' THEN RAISE; END IF;
 END;
END;
$test$;
