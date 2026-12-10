-- Actual ordinary writer and real authorization predicates already installed by EX88.
DO $closed$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role) WHERE has_function_privilege(r.role,'public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer)','EXECUTE')),'EX91 closed by default');
END;
$closed$;
GRANT EXECUTE ON FUNCTION public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer) TO authenticated;
SET LOCAL ROLE authenticated;
DO $read$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083'; s constant uuid:='20000000-0000-4000-8000-000000000081'; e constant uuid:='40000000-0000-4000-8000-000000000083'; reply jsonb; actor text;
BEGIN
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 reply:=public.iberfit_execution_preparation_read_v1(c,s,e,1);
 PERFORM public.ex81_assert(reply->>'kind'='private-ordinary-preparation' AND reply->'preparationContractVersion'='1'::jsonb AND reply#>>'{executionBody,id}'=e::text AND reply#>>'{executionBody,revision}'='2' AND reply#>>'{executionBody,preparationResults,0,reps}'='10' AND NOT ((reply->'executionBody')?'preparationSourceV1'),'EX91 actual ordinary progress readback');
 BEGIN
  PERFORM public.iberfit_execution_preparation_read_v1(c,s,e,2);
  RAISE EXCEPTION 'EX91_VERSION_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM IS DISTINCT FROM 'EX91_READ_CONTRACT_INVALID' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_execution_preparation_read_v1(c,'20000000-0000-4000-8000-000000000082',e,1);
  RAISE EXCEPTION 'EX91_WRONG_SESSION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX91_READ_INTEGRITY' THEN RAISE; END IF; END;
 FOREACH actor IN ARRAY ARRAY['50000000-0000-4000-8000-000000000084','50000000-0000-4000-8000-000000000089','50000000-0000-4000-8000-000000000090'] LOOP
  PERFORM set_config('ex77.actor',actor,true);
  BEGIN
   PERFORM public.iberfit_execution_preparation_read_v1(c,s,e,1);
   RAISE EXCEPTION 'EX91_FOREIGN_ACTOR_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 END LOOP;
END;
$read$;
RESET ROLE;
INSERT INTO public.client_assignments VALUES('10000000-0000-4000-8000-000000000083','50000000-0000-4000-8000-000000000089',true);
SET LOCAL ROLE authenticated;
DO $coach$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000089',true);
 PERFORM public.ex81_assert(public.iberfit_execution_preparation_read_v1('10000000-0000-4000-8000-000000000083','20000000-0000-4000-8000-000000000081','40000000-0000-4000-8000-000000000083',1)#>>'{executionBody,preparationResults,0,reps}'='10','EX91 assigned coach ordinary read');
END;
$coach$;
RESET ROLE;
UPDATE public.client_assignments SET active=false WHERE client_id='10000000-0000-4000-8000-000000000083' AND coach_user_id='50000000-0000-4000-8000-000000000089';
SET LOCAL ROLE authenticated;
DO $revoked$
BEGIN
 PERFORM set_config('ex84.jwt','{"app_metadata":{"iberfit_client_ids":["10000000-0000-4000-8000-000000000083"]}}',true);
 BEGIN
  PERFORM public.iberfit_execution_preparation_read_v1('10000000-0000-4000-8000-000000000083','20000000-0000-4000-8000-000000000081','40000000-0000-4000-8000-000000000083',1);
  RAISE EXCEPTION 'EX91_REVOKED_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
END;
$revoked$;
RESET ROLE;
