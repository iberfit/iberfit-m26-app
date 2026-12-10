-- The session runs as the real database role, not the table owner.
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c constant uuid:='10000000-0000-4000-8000-000000000084'; other constant uuid:='10000000-0000-4000-8000-000000000085'; legacy boolean:=current_setting('ex84.variant',true)='prod';
BEGIN
 PERFORM public.ex84_assert(current_user='authenticated' AND NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user),'non-bypass role');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000084',true);
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM public.ex84_assert((SELECT count(*)=1 FROM public.session_executions WHERE client_id=c),'client own summary');
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.session_executions WHERE client_id=other),'client foreign summary denied');
 PERFORM public.ex84_assert((SELECT count(*)=1 FROM public.command_receipts_v26 WHERE client_id=c),'client own receipt');
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.command_receipts_v26 WHERE client_id=other),'client foreign receipt denied');
 PERFORM public.ex84_assert(public.iberfit_canary_enabled_v26(other) IS NOT DISTINCT FROM legacy,'canary membership oracle differential');
 PERFORM set_config('ex84.jwt',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',other))::text,true);
 PERFORM public.ex84_assert((SELECT count(*)=(CASE WHEN legacy THEN 1 ELSE 0 END) FROM public.session_executions WHERE client_id=other),'stale signed client claim differential');
 PERFORM public.ex84_assert((SELECT count(*)=(CASE WHEN legacy THEN 1 ELSE 0 END) FROM public.command_receipts_v26 WHERE client_id=other),'stale client receipt differential');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000085',true);
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM public.ex84_assert((SELECT count(*)=1 FROM public.session_executions WHERE client_id=c),'assigned coach');
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.session_executions WHERE client_id=other),'inactive assignment without claim');
 PERFORM set_config('ex84.jwt',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(other)))::text,true);
 PERFORM public.ex84_assert((SELECT count(*)=(CASE WHEN legacy THEN 1 ELSE 0 END) FROM public.session_executions WHERE client_id=other),'revoked coach signed claim differential');
 PERFORM public.ex84_assert((SELECT count(*)=(CASE WHEN legacy THEN 1 ELSE 0 END) FROM public.sessions WHERE client_id=other),'revoked coach prescription differential');
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.command_receipts_v26 WHERE client_id=other),'canonical coach receipts use live assignments');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000087',true);
 PERFORM set_config('ex84.jwt','{}',true);
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.session_executions),'unassigned coach denied');
 PERFORM set_config('ex77.actor','50000000-0000-4000-8000-000000000086',true);
 PERFORM public.ex84_assert((SELECT count(*)=2 FROM public.session_executions),'admin existing read access preserved');
 BEGIN
  PERFORM body FROM public.domain_entities_v26;
  RAISE EXCEPTION 'EX84_CANONICAL_DIRECT_ACCESS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.session_executions SET summary='{}';
  RAISE EXCEPTION 'EX84_DIRECT_WRITE_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM operation_id FROM public.command_operation_identities_v26;
  RAISE EXCEPTION 'EX84_IDENTITY_DIRECT_ACCESS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$test$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $anon$
BEGIN
 BEGIN
  PERFORM summary FROM public.session_executions;
  RAISE EXCEPTION 'EX84_ANON_SUMMARY_ACCESS';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.ex84_assert((SELECT count(*)=0 FROM public.appointments),'anonymous appointments denied by RLS');
END;
$anon$;
RESET ROLE;
