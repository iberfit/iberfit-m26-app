-- After EX91 closure, using original exact outer writer, real auth/RLS predicates
-- and synthetic boundary functions. Grant only in the isolated transaction.
DO $acl$
BEGIN
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role) WHERE has_function_privilege(r.role,'public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)','EXECUTE')),'EX93 closed by default');
END;
$acl$;
GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer) TO authenticated;
-- Both reviewed writer chains must refuse the same operation when the
-- synthetic environment marker says PRODUCTION. Then test only QA.
SET LOCAL ROLE authenticated;
DO $environment$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 BEGIN
  PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1('20000000-0000-4000-8000-000000000081',public.ex88_command('ordinary-progress'),1);
  RAISE EXCEPTION 'EX93_PRODUCTION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_QA_ONLY' THEN RAISE; END IF; END;
END;
$environment$;
RESET ROLE;
UPDATE public.iberfit_system_settings SET value='"QA"'::jsonb WHERE key='environment';

SET LOCAL ROLE authenticated;
DO $lookup$
DECLARE
 s constant uuid:='20000000-0000-4000-8000-000000000081';
 e constant uuid:='40000000-0000-4000-8000-000000000083';
 cmd jsonb; reply jsonb; changed jsonb; trial jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt','{}',true);
 cmd:=public.ex88_command('ordinary-start');
 reply:=public.iberfit_ordinary_preparation_receipt_lookup_v1(s,cmd,1);
 PERFORM public.ex81_assert(reply->>'kind'='verified-ordinary-receipt-lookup' AND reply->>'executionId'=e::text AND reply->>'executionRevision'='1' AND reply->>'remoteRevision'='3' AND reply->>'currentExecutionRevision'='3','EX93 start distinguishes session and execution revision');
 cmd:=public.ex88_command('ordinary-progress');
 reply:=public.iberfit_ordinary_preparation_receipt_lookup_v1(s,cmd,1);
 PERFORM public.ex81_assert(reply->>'executionRevision'='2' AND reply->>'currentExecutionRevision'='3' AND reply->'fullExecutionVerified'='false'::jsonb AND NOT (reply ?| ARRAY['receipt','response','payload','command_hash','preparationResults']),'EX93 stale receipt minimal metadata only');
 FOR trial IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
  jsonb_set(cmd,'{payload,preparationResults,0,reps}','9'::jsonb),
  jsonb_set(cmd,'{payload,progressSnapshot,results}','{"synthetic":1}'::jsonb),
  jsonb_set(cmd,'{baseRevision}','2'::jsonb),
  jsonb_set(cmd,'{operationId}','"60000000-0000-4000-8000-000000000899"'::jsonb)
 )) LOOP
  BEGIN
   PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1(s,trial,1);
   RAISE EXCEPTION 'EX93_ALTERED_OR_UNKNOWN_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_RECEIPT_UNVERIFIED' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN
  PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1('20000000-0000-4000-8000-000000000082',cmd,1);
  RAISE EXCEPTION 'EX93_WRONG_SESSION_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_RECEIPT_UNVERIFIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 BEGIN
  PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1(s,cmd,1);
  RAISE EXCEPTION 'EX93_FOREIGN_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
END;
$lookup$;
RESET ROLE;
-- Assigned Coach can read the Client's preparation but cannot obtain the
-- Client's actor-bound receipt, even with the complete original command.
UPDATE public.client_assignments SET active=true WHERE client_id='10000000-0000-4000-8000-000000000083' AND coach_user_id='50000000-0000-4000-8000-000000000089';
SET LOCAL ROLE authenticated;
DO $coach$
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000089',true);
 BEGIN
  PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1('20000000-0000-4000-8000-000000000081',public.ex88_command('ordinary-progress'),1);
  RAISE EXCEPTION 'EX93_OTHER_ACTOR_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_RECEIPT_UNVERIFIED' THEN RAISE; END IF; END;
END;
$coach$;
RESET ROLE;
UPDATE public.client_assignments SET active=false WHERE client_id='10000000-0000-4000-8000-000000000083' AND coach_user_id='50000000-0000-4000-8000-000000000089';
DO $unchanged$
BEGIN
 PERFORM public.ex81_assert((SELECT count(*)=3 FROM public.command_receipts_v26 WHERE client_id='10000000-0000-4000-8000-000000000083'),'EX93 no receipt generated');
 PERFORM public.ex81_assert((SELECT count(*)=3 FROM public.command_operation_identities_v26 WHERE client_id='10000000-0000-4000-8000-000000000083'),'EX93 no identity generated');
 PERFORM public.ex81_assert((SELECT revision=3 FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083'),'EX93 no execution mutation');
 BEGIN
  DELETE FROM public.command_operation_identities_v26 WHERE operation_id='60000000-0000-4000-8000-000000000882';
  PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
  BEGIN
   PERFORM public.iberfit_ordinary_preparation_receipt_lookup_v1('20000000-0000-4000-8000-000000000081',public.ex88_command('ordinary-progress'),1);
   RAISE EXCEPTION 'EX93_LEGACY_RECEIPT_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX93_RECEIPT_UNVERIFIED' THEN RAISE; END IF; END;
  RAISE EXCEPTION 'EX93_RESTORE_FIXTURE' USING errcode='P0093';
 EXCEPTION WHEN SQLSTATE 'P0093' THEN IF SQLERRM IS DISTINCT FROM 'EX93_RESTORE_FIXTURE' THEN RAISE; END IF; END;
END;
$unchanged$;
REVOKE ALL ON FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);
UPDATE public.iberfit_system_settings SET value='"PRODUCTION"'::jsonb WHERE key='environment';
