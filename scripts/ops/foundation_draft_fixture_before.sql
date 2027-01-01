SET LOCAL ROLE authenticated;
DO $before$ DECLARE other_client uuid:='00000000-0000-4000-8000-000000000102';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
 PERFORM set_config('iberfit.fixture_assurance','verified',true);
 IF public.iberfit_client_id() IS NOT NULL OR public.is_assigned_coach(other_client) IS DISTINCT FROM false THEN
  RAISE EXCEPTION 'FOUNDATION_DRAFT_PRECONDITION'; END IF;
 -- Legacy RPC skipped its NULL denial, while RLS still hid the rows.
 IF (public.m26_draft_get_v431(other_client)->>'found')::boolean IS DISTINCT FROM false
 OR (public.m26_draft_delete_v431(other_client)->>'deleted')::boolean IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_LEGACY_CONTRACT_UNEXPECTED'; END IF;
 BEGIN
  PERFORM public.m26_draft_upsert_v431(jsonb_build_object('clientId',other_client,'draft','{}'::jsonb));
  RAISE EXCEPTION 'FOUNDATION_DRAFT_LEGACY_RLS_NOT_DENIED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $before$;
