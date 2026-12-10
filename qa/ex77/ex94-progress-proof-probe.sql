-- Reuse EX88 real writer baseline, no hosted activity.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer)','EXECUTE')),'EX94C4 default closed');
END;
$acl$;
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer) TO authenticated;
SET LOCAL ROLE authenticated;
DO $prod$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 BEGIN
  PERFORM public.iberfit_ordinary_progress_proof_v1('20000000-0000-4000-8000-000000000081',public.ex88_command('ordinary-progress'),1);
  RAISE EXCEPTION 'EX94C4_PROD_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_QA_ONLY' THEN RAISE; END IF; END;
END;
$prod$;
RESET ROLE;
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
SET LOCAL ROLE authenticated;
DO $positive$
DECLARE s constant uuid:='20000000-0000-4000-8000-000000000081'; r jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 r:=public.iberfit_ordinary_progress_proof_v1(s,public.ex88_command('ordinary-progress'),1);
 PERFORM public.ex81_assert(r->>'kind'='verified-ordinary-progress-evidence'
 AND r->'submittedSnapshotVerified'='true'::jsonb AND r->'projectedFieldsVerified'='true'::jsonb
 AND r->'submittedPreparationVerified'='true'::jsonb AND r->'journalRetirementAllowed'='false'::jsonb
 AND r->'fullExecutionVerified'='false'::jsonb AND NOT (r ?| ARRAY['progressSnapshot','preparationResults','receipt','payload']),
 'EX94C4 authenticated bounded progress proof');
END;
$positive$;
RESET ROLE;
DO $negative$
DECLARE s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 o constant uuid:='60000000-0000-4000-8000-000000000882';
 cmd jsonb:=public.ex88_command('ordinary-progress'); original jsonb; altered jsonb; scenario text; expected text;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 SELECT body INTO STRICT original FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 FOREACH scenario IN ARRAY ARRAY['snapshot','items','cursor','incidents','actor','timestamp','preparation','mirror','revision','lock','missing-event','extra-event','foreign','command'] LOOP
  BEGIN
   expected:='EX94_PROGRESS_SNAPSHOT_UNVERIFIED';
   IF scenario='mirror' THEN
    UPDATE public.session_executions SET summary=original||'{"drift":true}'::jsonb WHERE id=e;
    expected:='EX93_RECEIPT_UNVERIFIED';
   ELSIF scenario='revision' THEN
    altered:=jsonb_set(original,'{revision}','3'::jsonb);
    UPDATE public.domain_entities_v26 SET revision=3,body=altered WHERE entity_type='session_execution' AND entity_id=e;
    UPDATE public.session_executions SET revision=3,summary=altered WHERE id=e;
    expected:='EX94_PROGRESS_SUPERSEDED';
   ELSIF scenario='lock' THEN
    DELETE FROM public.active_execution_locks_v26 WHERE execution_id=e;
    expected:='EX94_PROGRESS_TRANSITION_UNVERIFIED';
   ELSIF scenario='missing-event' THEN
    DELETE FROM public.domain_events_v26 WHERE operation_id=o AND phase='applied';
    expected:='EX94_PROGRESS_TRANSITION_UNVERIFIED';
   ELSIF scenario='extra-event' THEN
    INSERT INTO public.domain_events_v26(operation_id,command_type,entity_type,entity_id,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details)
    SELECT operation_id,command_type,entity_type,'40000000-0000-4000-8000-000000000099'::uuid,client_id,actor_user_id,actor_role,phase,from_status,to_status,base_revision,remote_revision,reason,details FROM public.domain_events_v26 WHERE operation_id=o AND phase='applied';
    expected:='EX94_PROGRESS_TRANSITION_UNVERIFIED';
   ELSIF scenario='foreign' THEN
    PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
    expected:='CLIENT_ACCESS_DENIED';
   ELSIF scenario='command' THEN
    expected:='EX93_RECEIPT_UNVERIFIED';
   ELSE
    altered:=CASE scenario
      WHEN 'snapshot' THEN jsonb_set(original,'{progressSnapshot,results}','{"changed":true}'::jsonb)
      WHEN 'actor' THEN jsonb_set(original,'{progressSavedBy}','"50000000-0000-4000-8000-000000000084"'::jsonb)
      WHEN 'timestamp' THEN jsonb_set(original,'{progressSavedAt}','"2000-01-01T00:00:00Z"'::jsonb)
      WHEN 'preparation' THEN jsonb_set(original,'{preparationResults,0,reps}','9'::jsonb)
      ELSE jsonb_set(original,ARRAY[scenario],'{"changed":true}'::jsonb) END;
    IF scenario='preparation' THEN expected:='EX94_PROGRESS_PREPARATION_UNVERIFIED'; END IF;
    UPDATE public.domain_entities_v26 SET body=altered WHERE entity_type='session_execution' AND entity_id=e;
    UPDATE public.session_executions SET summary=altered WHERE id=e;
   END IF;
   BEGIN
    PERFORM public.iberfit_ordinary_progress_proof_v1(s,CASE WHEN scenario='command' THEN jsonb_set(cmd,'{payload,progressSnapshot,results}','{"changed":true}'::jsonb) ELSE cmd END,1);
    RAISE EXCEPTION 'EX94C4_NEGATIVE_ACCEPTED:%',scenario;
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM expected THEN RAISE; END IF; END;
   RAISE EXCEPTION 'EX94C4_RESTORE' USING errcode='P0094';
  EXCEPTION WHEN SQLSTATE 'P0094' THEN IF SQLERRM IS DISTINCT FROM 'EX94C4_RESTORE' THEN RAISE; END IF; END;
 END LOOP;
 PERFORM public.ex81_assert((SELECT body=original FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'EX94C4 rollback');
END;
$negative$;
SAVEPOINT ex94_progress_second;
SET LOCAL ROLE authenticated;
DO $second$
DECLARE s constant uuid:='20000000-0000-4000-8000-000000000081'; e constant uuid:='40000000-0000-4000-8000-000000000083';
 old_cmd jsonb:=public.ex88_command('ordinary-progress'); cmd jsonb; ack jsonb; proof jsonb; prev jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true); PERFORM set_config('ex81.service','true',true);
 PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 SELECT summary->'preparationResults' INTO STRICT prev FROM public.session_executions WHERE id=e;
 cmd:=old_cmd||jsonb_build_object('baseRevision',2,'operationId','60000000-0000-4000-8000-000000000897','payload',
 jsonb_build_object('progressSnapshot','{"results":{"b83:squat:1":{"reps":10,"load":"40 kg"}},"skippedSets":{},"items":[{"synthetic":1}],"cursor":{"index":1},"incidents":[]}'::jsonb));
 ack:=public.iberfit_execute_command_v26(cmd);
 PERFORM public.ex81_assert(ack->>'kind'='ack' AND ack->>'remoteRevision'='3','EX94C4 second progress writer');
 proof:=public.iberfit_ordinary_progress_proof_v1(s,cmd,1);
 PERFORM public.ex81_assert(proof->'submittedPreparationVerified'='false'::jsonb AND proof->'projectedFieldsVerified'='true'::jsonb,'EX94C4 omitted preparation distinction');
 PERFORM public.ex81_assert((SELECT summary->'preparationResults'=prev FROM public.session_executions WHERE id=e),'EX94C4 omitted preparation retained');
 BEGIN
  PERFORM public.iberfit_ordinary_progress_proof_v1(s,old_cmd,1);
  RAISE EXCEPTION 'EX94C4_STALE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94_PROGRESS_SUPERSEDED' THEN RAISE; END IF; END;
END;
$second$;
RESET ROLE;
ROLLBACK TO SAVEPOINT ex94_progress_second;
RELEASE SAVEPOINT ex94_progress_second;
DROP FUNCTION public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer);
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
