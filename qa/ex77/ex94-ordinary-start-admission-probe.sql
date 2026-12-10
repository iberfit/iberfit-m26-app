-- Before EX88 writes. Each success is rolled back to preserve the existing fixtures.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role)
 WHERE has_function_privilege(r.role,'public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer)','EXECUTE')),'EX94A closed by default');
END;
$acl$;
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer) TO authenticated;
SET LOCAL ROLE authenticated;
DO $environment$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 BEGIN
  PERFORM public.iberfit_ordinary_start_admission_v1('20000000-0000-4000-8000-000000000081',public.ex88_command('ordinary-start'),1);
  RAISE EXCEPTION 'EX94A_PRODUCTION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94A_QA_ONLY' THEN RAISE; END IF; END;
END;
$environment$;
RESET ROLE;
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';
SET LOCAL ROLE authenticated;
DO $matrix$
DECLARE s constant uuid:='20000000-0000-4000-8000-000000000081'; cmd jsonb:=public.ex88_command('ordinary-start'); reply jsonb; trial jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 BEGIN
  PERFORM public.iberfit_ordinary_start_admission_v1(s,cmd,1);
  RAISE EXCEPTION 'EX94A_FOREIGN_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM set_config('ex81.service','true',true);
 PERFORM set_config('ex81.delivery','true',true);
 PERFORM set_config('ex81.assurance','true',true);
 BEGIN
  PERFORM public.iberfit_ordinary_start_admission_v1(s,jsonb_set(cmd,'{baseRevision}','1'::jsonb),1);
  RAISE EXCEPTION 'EX94A_STALE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94A_BASELINE_UNVERIFIED' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_ordinary_start_admission_v1(s,jsonb_set(cmd,'{payload,patch}','{"blocks":[]}'::jsonb),1);
  RAISE EXCEPTION 'EX94A_PATCH_ACCEPTED';
 EXCEPTION WHEN invalid_parameter_value THEN IF SQLERRM IS DISTINCT FROM 'EX94A_INVALID' THEN RAISE; END IF; END;
 BEGIN
  reply:=public.iberfit_ordinary_start_admission_v1(s,cmd,1);
  PERFORM public.ex81_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='3','EX94A actual first start');
  FOR trial IN SELECT value FROM jsonb_array_elements(jsonb_build_array(cmd,
    jsonb_set(jsonb_set(cmd,'{operationId}','"60000000-0000-4000-8000-000000000897"'::jsonb),'{payload,executionId}','"40000000-0000-4000-8000-000000000097"'::jsonb),
    jsonb_set(jsonb_set(jsonb_set(cmd,'{operationId}','"60000000-0000-4000-8000-000000000898"'::jsonb),'{baseRevision}','3'::jsonb),'{payload,executionId}','"40000000-0000-4000-8000-000000000098"'::jsonb)
  )) LOOP
   BEGIN
    PERFORM public.iberfit_ordinary_start_admission_v1(s,trial,1);
    RAISE EXCEPTION 'EX94A_DUPLICATE_ACCEPTED';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94A_RECOVERY_REQUIRED' THEN RAISE; END IF; END;
  END LOOP;
  RAISE EXCEPTION 'EX94A_RESTORE' USING errcode='P0094';
 EXCEPTION WHEN SQLSTATE 'P0094' THEN IF SQLERRM IS DISTINCT FROM 'EX94A_RESTORE' THEN RAISE; END IF; END;
END;
$matrix$;
RESET ROLE;
DO $unchanged$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000881','60000000-0000-4000-8000-000000000897','60000000-0000-4000-8000-000000000898')),'EX94A rollback no receipt');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000881','60000000-0000-4000-8000-000000000897','60000000-0000-4000-8000-000000000898')),'EX94A rollback no identity');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE session_id='20000000-0000-4000-8000-000000000081'),'EX94A rollback no lock');
END;
$unchanged$;
REVOKE ALL ON FUNCTION public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer);
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
