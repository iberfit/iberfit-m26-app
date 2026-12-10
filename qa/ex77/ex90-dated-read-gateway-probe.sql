-- Runs after EX88 closure and revocation, only in the disposable transaction.
DO $closed$
BEGIN
 PERFORM public.ex81_assert(NOT has_function_privilege('authenticated','public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer)','EXECUTE') AND NOT has_function_privilege('anon','public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer)','EXECUTE') AND NOT has_function_privilege('service_role','public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer)','EXECUTE'),'EX90 gateway closed by default');
 PERFORM public.ex81_assert(NOT has_function_privilege('authenticated','private.iberfit_u60_occurrence_preparation_detail_v1(uuid,uuid)','EXECUTE'),'EX90 private reader remains closed');
END;
$closed$;
GRANT EXECUTE ON FUNCTION public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer) TO authenticated;
SET LOCAL ROLE authenticated;
DO $owner$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000084'; o constant uuid:='30000000-0000-4000-8000-000000000083'; reply jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 PERFORM set_config('ex84.jwt','{}',true);
 reply:=public.iberfit_occurrence_preparation_read_v1(c,o,1);
 PERFORM public.ex81_assert(reply->>'kind'='private-occurrence' AND reply->'preparationContractVersion'='1'::jsonb AND reply#>>'{executionBody,preparationResults,0,reps}'='10' AND reply#>>'{executionBody,revision}'='3' AND reply#>>'{occurrence,id}'=o::text,'EX90 exact completed owner readback');
 BEGIN
  PERFORM public.iberfit_occurrence_preparation_read_v1(c,o,2);
  RAISE EXCEPTION 'EX90_WRONG_VERSION_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM IS DISTINCT FROM 'EX90_READ_CONTRACT_INVALID' THEN RAISE; END IF; END;
 BEGIN
  PERFORM private.iberfit_u60_occurrence_preparation_detail_v1(c,o);
  RAISE EXCEPTION 'EX90_DIRECT_PRIVATE_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 BEGIN
  PERFORM public.iberfit_occurrence_preparation_read_v1(c,o,1);
  RAISE EXCEPTION 'EX90_FOREIGN_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000088',true);
 PERFORM set_config('ex84.jwt','{"app_metadata":{"iberfit_client_ids":["10000000-0000-4000-8000-000000000084"]}}',true);
 BEGIN
  PERFORM public.iberfit_occurrence_preparation_read_v1(c,o,1);
  RAISE EXCEPTION 'EX90_REVOKED_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000090',true);
 PERFORM set_config('ex84.jwt','{}',true);
 BEGIN
  PERFORM public.iberfit_occurrence_preparation_read_v1(c,o,1);
  RAISE EXCEPTION 'EX90_ADMIN_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
END;
$owner$;
RESET ROLE;
UPDATE public.client_assignments SET active=true WHERE client_id='10000000-0000-4000-8000-000000000084' AND coach_user_id='50000000-0000-4000-8000-000000000088';
SET LOCAL ROLE authenticated;
DO $coach$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000088',true);
 PERFORM public.ex81_assert(public.iberfit_occurrence_preparation_read_v1('10000000-0000-4000-8000-000000000084','30000000-0000-4000-8000-000000000083',1)#>>'{executionBody,preparationResults,0,reps}'='10','EX90 restored assigned coach read');
END;
$coach$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $anon$
BEGIN
 BEGIN
  PERFORM public.iberfit_occurrence_preparation_read_v1('10000000-0000-4000-8000-000000000084','30000000-0000-4000-8000-000000000083',1);
  RAISE EXCEPTION 'EX90_ANON_READ_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
END;
$anon$;
RESET ROLE;
-- Legacy private reader remains unchanged; no version or preparation fields.
DO $legacy$
DECLARE result jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 PERFORM set_config('ex84.jwt','{}',true);
 result:=private.iberfit_u60_occurrence_detail_v1('10000000-0000-4000-8000-000000000084','30000000-0000-4000-8000-000000000083');
 PERFORM public.ex81_assert(NOT (result?'preparationContractVersion') AND NOT ((result->'executionBody')?'preparationResults'),'EX90 legacy response unchanged');
END;
$legacy$;
REVOKE ALL ON FUNCTION public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer);
