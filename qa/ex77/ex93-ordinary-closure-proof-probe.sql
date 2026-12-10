-- Existing EX91 final closure; do not create another execution.
DO $closed$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
  WHERE has_function_privilege(r.role,'public.iberfit_ordinary_closure_proof_v1(uuid,jsonb,integer)','EXECUTE')),'EX93B closed by default');
END;
$closed$;
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_closure_proof_v1(uuid,jsonb,integer) TO authenticated;
-- Reconstruct the exact EX91 closure command from the same frozen fixture.
CREATE FUNCTION public.ex93b_fixture_command() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT public.ex88_command('ordinary-progress')||jsonb_build_object(
 'type','EJECUCION_COMPLETAR','baseRevision',2,'operationId','60000000-0000-4000-8000-000000000891',
 'payload',jsonb_build_object('feedback','{"sessionRpe":7,"comment":"synthetic","pain":false}'::jsonb,
 'patch',jsonb_build_object('queue',summary#>'{preparationSourceV1,queue}',
 'results','{"b83:squat:1":{"reps":10,"load":"40 kg"}}'::jsonb,'skippedSets','{}'::jsonb,
 'events','[{"type":"SESSION_COMPLETED","payload":{"sessionRpe":7,"comment":"synthetic","pain":false}}]'::jsonb)))
 FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083'
$$;
GRANT EXECUTE ON FUNCTION public.ex93b_fixture_command() TO authenticated;
SET LOCAL ROLE authenticated;
DO $positive$
DECLARE r jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true);
 r:=public.iberfit_ordinary_closure_proof_v1('20000000-0000-4000-8000-000000000081',public.ex93b_fixture_command(),1);
 PERFORM public.ex81_assert(r->>'kind'='verified-ordinary-closure-evidence' AND r->'submittedResultsVerified'='true'::jsonb
 AND r->'submittedSkippedSetsVerified'='true'::jsonb AND r->'submittedEventsVerified'='true'::jsonb
 AND r->'submittedFeedbackVerified'='true'::jsonb AND r->'terminalStateVerified'='true'::jsonb AND r->'closureSideEffectsVerified'='true'::jsonb
 AND r->'submittedClockFieldsVerified'='false'::jsonb AND r->'submittedPreparationVerified'='false'::jsonb
 AND r->'fullExecutionVerified'='false'::jsonb AND r->'journalRetirementAllowed'='false'::jsonb
 AND NOT (r ?| ARRAY['payload','feedback','results','events','receipt']),'EX93B bounded closure evidence');
END;
$positive$;
RESET ROLE;
DO $negative$
DECLARE original jsonb; cmd jsonb; altered jsonb; scenario text;
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 c constant uuid:='10000000-0000-4000-8000-000000000083';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 cmd:=public.ex93b_fixture_command();
 SELECT body INTO STRICT original FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 FOREACH scenario IN ARRAY ARRAY['results','skippedSets','events','feedback','revision','lock','session','mirror'] LOOP
  BEGIN
   IF scenario='lock' THEN INSERT INTO public.active_execution_locks_v26(client_id,session_id,execution_id,acquired_by) VALUES(c,s,e,auth.uid());
   ELSIF scenario='session' THEN UPDATE public.domain_entities_v26 SET status='en_curso' WHERE entity_type='session' AND entity_id=s;
   ELSIF scenario='mirror' THEN UPDATE public.session_executions SET summary=original||'{"drift":true}'::jsonb WHERE id=e;
   ELSIF scenario='revision' THEN
    UPDATE public.domain_entities_v26 SET revision=4,body=jsonb_set(original,'{revision}','4'::jsonb) WHERE entity_type='session_execution' AND entity_id=e;
    UPDATE public.session_executions SET revision=4,summary=jsonb_set(original,'{revision}','4'::jsonb) WHERE id=e;
   ELSE
    altered:=jsonb_set(original,ARRAY[scenario],CASE WHEN scenario='events' THEN '[]'::jsonb ELSE '{"changed":true}'::jsonb END);
    UPDATE public.domain_entities_v26 SET body=altered WHERE entity_type='session_execution' AND entity_id=e;
    UPDATE public.session_executions SET summary=altered WHERE id=e;
   END IF;
   BEGIN
    PERFORM public.iberfit_ordinary_closure_proof_v1(s,cmd,1);
    RAISE EXCEPTION 'EX93B_NEGATIVE_ACCEPTED:%',scenario;
   EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT IN ('EX93B_PAYLOAD_UNVERIFIED','EX93B_REVISION_SUPERSEDED','EX93B_CLOSURE_SIDE_EFFECT_UNVERIFIED','EX93_RECEIPT_UNVERIFIED') THEN RAISE; END IF;
   END;
   RAISE EXCEPTION 'EX93B_RESTORE_FIXTURE' USING errcode='P0093';
  EXCEPTION WHEN SQLSTATE 'P0093' THEN IF SQLERRM IS DISTINCT FROM 'EX93B_RESTORE_FIXTURE' THEN RAISE; END IF; END;
 END LOOP;
 PERFORM public.ex81_assert((SELECT body=original AND revision=3 FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'EX93B negative matrix restored');
END;
$negative$;
DROP FUNCTION public.ex93b_fixture_command();
REVOKE ALL ON FUNCTION public.iberfit_ordinary_closure_proof_v1(uuid,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.iberfit_ordinary_closure_proof_v1(uuid,jsonb,integer);
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
