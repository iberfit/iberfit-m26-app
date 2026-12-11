-- Diagnostic wire capture only: the transaction drops receipt lookup and restores reader ACL.
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer),public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer) TO authenticated;
-- EX88 original enrolled execution at revision 2. Model only the two
-- registry rows from the command catalog and canonical transition table.
-- The actual writer/authorization chain is not replaced.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'public.iberfit_ordinary_pause_resume_proof_v1(uuid,jsonb,integer)','EXECUTE')),'EX94C closed by default');
END;
$acl$;
INSERT INTO public.domain_command_registry_v26(command_type,entity_type,event_name,allowed_roles,requires_reason,requires_preview,snapshot_on_apply,conflict_sensitive,bootstrap_allowed,enabled)
VALUES ('EJECUCION_PAUSAR','session_execution','PAUSAR',ARRAY['coach','cliente'],false,false,false,true,false,true),
       ('EJECUCION_REANUDAR','session_execution','REANUDAR',ARRAY['coach','cliente'],false,false,false,true,false,true);
INSERT INTO public.domain_transitions_v26(entity_type,from_status,event_name,to_status)
VALUES ('session_execution','en_curso','PAUSAR','pausada'),('session_execution','pausada','REANUDAR','en_curso');
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_pause_resume_proof_v1(uuid,jsonb,integer) TO authenticated;
SET LOCAL ROLE authenticated;
DO $matrix$
DECLARE
 c constant uuid:='10000000-0000-4000-8000-000000000083';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 pause_cmd jsonb; resume_cmd jsonb; patch jsonb; ack jsonb; evidence jsonb;
 prior jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true);
 PERFORM set_config('ex81.assurance','true',true);
 SELECT summary->'preparationResults' INTO STRICT prior FROM public.session_executions WHERE id=e AND client_id=c;
 patch:=jsonb_build_object('id',e,'clientId',c,'sessionId',s,'revision',2,'status','paused',
 'results','{}'::jsonb,'events','[{"type":"SESSION_PAUSED"}]'::jsonb,'activeSince',NULL,'restUntil',NULL,'accumulatedActiveMs',1000);
 pause_cmd:=jsonb_build_object('type','EJECUCION_PAUSAR','entityType','session_execution','entityId',e,'clientId',c,
 'baseRevision',2,'operationId','60000000-0000-4000-8000-000000000894','payload',jsonb_build_object('patch',patch));
 resume_cmd:=pause_cmd||jsonb_build_object('type','EJECUCION_REANUDAR','baseRevision',3,'operationId','60000000-0000-4000-8000-000000000895',
 'payload',jsonb_build_object('patch',patch||jsonb_build_object('revision',3,'status','active','activeSince','2026-12-10T12:00:00Z',
 'events','[{"type":"SESSION_PAUSED"},{"type":"SESSION_RESUMED"}]'::jsonb)));
 BEGIN
  ack:=public.iberfit_execute_command_v26(pause_cmd);
  PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->>'remoteRevision'='3','EX94C pause written by canonical writer');
  evidence:=public.iberfit_ordinary_pause_resume_proof_v1(s,pause_cmd,1);
 RAISE NOTICE 'EX94_WIRE:%',jsonb_build_object('environment',current_setting('ex94.fixture_environment'),'case', 'pause','command',pause_cmd,'proof',evidence,'receipt',public.iberfit_ordinary_preparation_receipt_lookup_v1(s,pause_cmd,1),'readback',public.iberfit_execution_preparation_read_v1(c,s,e,1));
  PERFORM public.ex81_assert(evidence->>'kind'='verified-ordinary-pause-resume-evidence' AND evidence->'activeLockVerified'='true'::jsonb
    AND evidence->'submittedPatchVerified'='true'::jsonb AND evidence->'submittedPreparationVerified'='false'::jsonb
    AND evidence->'fullExecutionVerified'='false'::jsonb AND evidence->'journalRetirementAllowed'='false'::jsonb,'EX94C pause bounded proof');
  PERFORM public.ex81_assert((SELECT revision=3 AND execution_status='pausada' AND summary->'preparationResults'=prior FROM public.session_executions WHERE id=e),'EX94C pause preserves observations');
  BEGIN
   PERFORM public.iberfit_ordinary_pause_resume_proof_v1(s,jsonb_set(pause_cmd,'{payload,patch,accumulatedActiveMs}','999'::jsonb),1);
   RAISE EXCEPTION 'EX94C_ALTERED_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_RECEIPT_UNVERIFIED' THEN RAISE; END IF; END;
  PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
  BEGIN
   PERFORM public.iberfit_ordinary_pause_resume_proof_v1(s,pause_cmd,1);
   RAISE EXCEPTION 'EX94C_FOREIGN_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
  PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
  ack:=public.iberfit_execute_command_v26(resume_cmd);
  PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->>'remoteRevision'='4','EX94C resume written by canonical writer');
  evidence:=public.iberfit_ordinary_pause_resume_proof_v1(s,resume_cmd,1);
 RAISE NOTICE 'EX94_WIRE:%',jsonb_build_object('environment',current_setting('ex94.fixture_environment'),'case', 'resume','command',resume_cmd,'proof',evidence,'receipt',public.iberfit_ordinary_preparation_receipt_lookup_v1(s,resume_cmd,1),'readback',public.iberfit_execution_preparation_read_v1(c,s,e,1));
  PERFORM public.ex81_assert(evidence->'transitionEventVerified'='true'::jsonb AND evidence->'submittedClockFieldsVerified'='true'::jsonb
    AND evidence->'currentExecutionRevision'='4'::jsonb,'EX94C resume bounded proof');
  PERFORM public.ex81_assert((SELECT revision=4 AND execution_status='activa' AND summary->'preparationResults'=prior FROM public.session_executions WHERE id=e),'EX94C resume preserves observations');
  BEGIN
   PERFORM public.iberfit_ordinary_pause_resume_proof_v1(s,pause_cmd,1);
   RAISE EXCEPTION 'EX94C_SUPERSEDED_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94C_REVISION_SUPERSEDED' THEN RAISE; END IF; END;
  RAISE EXCEPTION 'EX94C_RESTORE' USING errcode='P0095';
 EXCEPTION WHEN SQLSTATE 'P0095' THEN IF SQLERRM IS DISTINCT FROM 'EX94C_RESTORE' THEN RAISE; END IF; END;
END;
$matrix$;
RESET ROLE;
DO $restored$
BEGIN
 PERFORM public.ex81_assert((SELECT revision=2 AND execution_status='activa' FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083'),'EX94C rollback restores progress');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000894','60000000-0000-4000-8000-000000000895')),'EX94C rollback no receipt');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000894','60000000-0000-4000-8000-000000000895')),'EX94C rollback no identity');
END;
$restored$;
REVOKE EXECUTE ON FUNCTION public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer) FROM authenticated;
DROP FUNCTION public.iberfit_ordinary_pause_resume_proof_v1(uuid,jsonb,integer);
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
DELETE FROM public.domain_transitions_v26 WHERE entity_type='session_execution' AND event_name IN ('PAUSAR','REANUDAR');
DELETE FROM public.domain_command_registry_v26 WHERE command_type IN ('EJECUCION_PAUSAR','EJECUCION_REANUDAR');
UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
