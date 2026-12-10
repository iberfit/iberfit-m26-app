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
-- Negative persistence variants are deliberately rolled back by a sentinel
-- exception. They never affect the actual execution used for final closure.
DO $matrix$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000083';
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 original jsonb; altered jsonb; scenario record; reply jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true);
 SELECT body INTO STRICT original FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e;
 FOR scenario IN SELECT * FROM (VALUES
  ('empty','',false),('paused','',false),
  ('legacy','EX91_READ_NOT_ENROLLED',true),('mirror','EX91_READ_INTEGRITY',true),
  ('invalid-observation','EX91_READ_OBSERVATIONS_INVALID',true),('empty-source','EX91_READ_NOT_ENROLLED',true)
 ) AS cases(name,expected,denied) LOOP
  BEGIN
   altered:=CASE scenario.name
    WHEN 'empty' THEN original-'preparationResults'
    WHEN 'paused' THEN jsonb_set(original,'{status}','"pausada"'::jsonb)
    WHEN 'legacy' THEN original-ARRAY['preparationSourceV1','preparationResults']
    WHEN 'invalid-observation' THEN jsonb_set(original,'{preparationResults,0,reps}','101'::jsonb)
    WHEN 'empty-source' THEN jsonb_set(original,'{preparationSourceV1,queue}','[]'::jsonb)
    ELSE original END;
   UPDATE public.domain_entities_v26 SET body=altered,status=CASE WHEN scenario.name='paused' THEN 'pausada' ELSE 'en_curso' END WHERE entity_type='session_execution' AND entity_id=e;
   UPDATE public.session_executions SET summary=CASE WHEN scenario.name='mirror' THEN original||'{"drift":true}'::jsonb ELSE altered END,execution_status=CASE WHEN scenario.name='paused' THEN 'pausada' ELSE 'activa' END WHERE id=e;
   BEGIN
    reply:=public.iberfit_execution_preparation_read_v1(c,s,e,1);
    IF scenario.denied THEN RAISE EXCEPTION 'EX91_INVALID_VARIANT_ACCEPTED:%',scenario.name; END IF;
    PERFORM public.ex81_assert(reply#>'{executionBody,preparationResults}'=CASE WHEN scenario.name='empty' THEN '[]'::jsonb ELSE original->'preparationResults' END,'EX91 positive variant '||scenario.name);
   EXCEPTION WHEN insufficient_privilege THEN
    IF NOT scenario.denied OR SQLERRM IS DISTINCT FROM scenario.expected THEN RAISE; END IF;
   END;
   RAISE EXCEPTION 'EX91_RESTORE_FIXTURE' USING errcode='P0091';
  EXCEPTION WHEN SQLSTATE 'P0091' THEN
   IF SQLERRM IS DISTINCT FROM 'EX91_RESTORE_FIXTURE' THEN RAISE; END IF;
  END;
 END LOOP;
 PERFORM public.ex81_assert((SELECT body=original AND revision=2 FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=e),'EX91 matrix restored actual writer state');
END;
$matrix$;
SET LOCAL ROLE anon;
DO $anon$
BEGIN
 BEGIN
  PERFORM public.iberfit_execution_preparation_read_v1('10000000-0000-4000-8000-000000000083','20000000-0000-4000-8000-000000000081','40000000-0000-4000-8000-000000000083',1);
  RAISE EXCEPTION 'EX91_ANON_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
END;
$anon$;
RESET ROLE;
