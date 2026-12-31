-- Exact observed legacy routines, real selected policies: demonstrate behavior
-- with deliberately synthetic stale-claim scenarios, not live exploitation.
SET LOCAL ROLE authenticated;
DO $before$
DECLARE a uuid:='00000000-0000-4000-8000-000000000101'; b uuid:='00000000-0000-4000-8000-000000000102';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',b))::text,true);
 IF public.iberfit_client_id() IS DISTINCT FROM b OR NOT public.iberfit_canary_enabled_v26(a)
    OR NOT EXISTS(SELECT 1 FROM public.documents WHERE id=2) OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE id=2) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_LEGACY_CLIENT_SCENARIO_NOT_REPRODUCED';
 END IF;
 -- With current identity (no stale claim), the direct Canary RPC still discloses unrelated enrollment.
 PERFORM set_config('request.jwt.claims','{}',true);
 IF public.iberfit_can_access_client_v26(b) IS DISTINCT FROM false OR public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_LEGACY_CANARY_SCENARIO_NOT_REPRODUCED';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(b)))::text,true);
 IF public.is_assigned_coach(b) IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.documents WHERE id=2) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_LEGACY_COACH_SCENARIO_NOT_REPRODUCED';
 END IF;
END
$before$;
RESET ROLE;
