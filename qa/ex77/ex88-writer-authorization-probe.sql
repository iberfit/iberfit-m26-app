-- Real RPC EXECUTE ACL and actual RLS/authorization predicates; modeled JWT and service/assurance boundaries.
SET LOCAL ROLE authenticated;
DO $client$
DECLARE reply jsonb; c2 constant uuid:='10000000-0000-4000-8000-000000000084';
BEGIN
 PERFORM public.ex81_assert(current_user='authenticated' AND NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user),'EX88 authenticated role not bypass');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000083',true);
 PERFORM set_config('ex84.jwt',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',c2))::text,true);
 PERFORM set_config('ex81.service','true',true); PERFORM set_config('ex81.delivery','true',true); PERFORM set_config('ex81.assurance','true',true);
 BEGIN
  PERFORM public.iberfit_execute_command_v26(public.ex88_command('ordinary-foreign'));
  RAISE EXCEPTION 'EX88_STALE_CLIENT_WRITE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-start'));
  RAISE EXCEPTION 'EX88_STALE_CLIENT_DATED_WRITE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 reply:=public.iberfit_execute_command_v26(public.ex88_command('ordinary-start'));
 PERFORM public.ex81_assert(reply->>'kind'='ack','EX88 ordinary start own client');
 reply:=public.iberfit_execute_command_v26(public.ex88_command('ordinary-progress'));
 PERFORM public.ex81_assert(reply->>'kind'='ack' AND reply->>'remoteRevision'='2','EX88 ordinary progress own client');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000083' AND revision=2 AND summary#>>'{preparationResults,0,reps}'='10'),'EX88 own typed RLS read');
 PERFORM public.ex81_assert((SELECT count(*)=0 FROM public.session_executions WHERE client_id=c2),'EX88 no foreign typed reads');
 BEGIN
  PERFORM private.iberfit_u31_occurrence_transition_v1(public.ex88_command('dated-start'));
  RAISE EXCEPTION 'EX88_PRIVATE_WRITER_EXPOSED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_execute_command_v26_rc29(public.ex88_command('ordinary-progress'));
  RAISE EXCEPTION 'EX88_INNER_WRITER_EXPOSED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
END;
$client$;
DO $coach$
DECLARE reply jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000089',true);
 PERFORM set_config('ex84.jwt','{"app_metadata":{"iberfit_client_ids":["10000000-0000-4000-8000-000000000084"]}}',true);
 BEGIN
  PERFORM public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-start'));
  RAISE EXCEPTION 'EX88_UNASSIGNED_COACH_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000088',true);
 reply:=public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-start'));
 PERFORM public.ex81_assert(reply->>'kind'='ack','EX88 assigned coach dated start');
 reply:=public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-progress'));
 PERFORM public.ex81_assert(reply->>'kind'='ack','EX88 assigned coach dated progress');
 PERFORM public.ex81_assert((SELECT count(*)=1 FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000084' AND revision=2 AND summary#>>'{preparationResults,0,reps}'='10'),'EX88 assigned coach typed read');
END;
$coach$;
RESET ROLE;
UPDATE public.client_assignments SET active=false WHERE client_id='10000000-0000-4000-8000-000000000084' AND coach_user_id='50000000-0000-4000-8000-000000000088';
SET LOCAL ROLE authenticated;
DO $revoked$
BEGIN
 -- Keep the previous signed claim in the modeled JWT across revocation.
 PERFORM public.ex81_assert((SELECT count(*)=0 FROM public.session_executions WHERE client_id='10000000-0000-4000-8000-000000000084'),'EX88 revoked coach typed read denied');
 BEGIN
  PERFORM public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-progress'));
  RAISE EXCEPTION 'EX88_REVOKED_RECEIPT_REPLAY_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-close'));
  RAISE EXCEPTION 'EX88_REVOKED_CLOSE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_execute_command_v26(public.ex88_command('ordinary-foreign'));
  RAISE EXCEPTION 'EX88_REVOKED_ORDINARY_WRITE_ACCEPTED';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'CLIENT_ACCESS_DENIED' THEN RAISE; END IF; END;
END;
$revoked$;
RESET ROLE;
DO $before_close$
BEGIN
 PERFORM public.ex81_assert((SELECT revision=2 AND execution_status IS NOT NULL FROM public.session_executions WHERE id='40000000-0000-4000-8000-000000000084'),'EX88 revoked close leaves execution unchanged');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id IN ('60000000-0000-4000-8000-000000000883','60000000-0000-4000-8000-000000000886')),'EX88 denied requests no receipts');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.command_operation_identities_v26 WHERE operation_id='60000000-0000-4000-8000-000000000883'),'EX88 denied ordinary no identity');
END;
$before_close$;
SET LOCAL ROLE authenticated;
DO $owner_close$
DECLARE reply jsonb;
BEGIN
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 PERFORM set_config('ex84.jwt','{}',true);
 reply:=public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-close'));
 PERFORM public.ex81_assert(reply->>'kind'='ack','EX88 client can finish after coach revoked');
 reply:=public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-close'));
 PERFORM public.ex81_assert(reply->>'duplicate'='true','EX88 owner retry');
END;
$owner_close$;
RESET ROLE;
DO $verify$
BEGIN
 PERFORM public.ex81_assert((SELECT t.revision=3 AND d.revision=3 AND t.summary=d.body AND d.body#>>'{preparationResults,0,reps}'='10' FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_type='session_execution' AND d.entity_id=t.id WHERE t.id='40000000-0000-4000-8000-000000000084'),'EX88 final mirror');
 PERFORM public.ex81_assert(NOT EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id='10000000-0000-4000-8000-000000000084'),'EX88 final lock released');
 PERFORM public.ex81_assert(private.iberfit_u60_occurrence_preparation_detail_v1('10000000-0000-4000-8000-000000000084','30000000-0000-4000-8000-000000000083')#>>'{executionBody,preparationResults,0,reps}'='10','EX88 private reader actual ownership');
END;
$verify$;
SET LOCAL ROLE anon;
DO $anon$
BEGIN
 BEGIN
  PERFORM public.iberfit_execute_command_v26(public.ex88_command('ordinary-progress'));
  RAISE EXCEPTION 'EX88_ANON_ORDINARY_RPC';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.iberfit_occurrence_api_u60_v1('TRANSICION',public.ex88_command('dated-progress'));
  RAISE EXCEPTION 'EX88_ANON_DATED_RPC';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'permission denied for function%' THEN RAISE; END IF; END;
END;
$anon$;
RESET ROLE;
