SET LOCAL ROLE authenticated;
DO $after$
DECLARE a uuid:='00000000-0000-4000-8000-000000000101'; b uuid:='00000000-0000-4000-8000-000000000102'; c uuid:='00000000-0000-4000-8000-000000000103'; affected integer;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',b))::text,true);
 IF public.iberfit_client_id() IS DISTINCT FROM a
 OR public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM true
 OR public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM false
 OR public.iberfit_canary_enabled_v26(NULL) IS DISTINCT FROM false
 OR (SELECT array_agg(id ORDER BY id) FROM public.clients) IS DISTINCT FROM ARRAY[a]
 OR (SELECT array_agg(id ORDER BY id) FROM public.client_app_profiles) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM public.documents) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM storage.objects) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM public.m26_training_sessions_v43) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM public.appointments) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM public.command_events_v26) IS DISTINCT FROM ARRAY[1]
 OR EXISTS(SELECT 1 FROM public.coach_private_notes_v26) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_CLIENT_MATRIX_FAILED';
 END IF;
 -- User-editable metadata and malformed stale application claim are ignored.
 PERFORM set_config('request.jwt.claims','{"app_metadata":{"iberfit_client_id":"malformed"},"user_metadata":{"iberfit_client_id":"00000000-0000-4000-8000-000000000102"}}',true);
 IF public.iberfit_client_id() IS DISTINCT FROM a THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_MALFORMED_CLAIM'; END IF;
 UPDATE public.m26_training_sessions_v43 SET status='started' WHERE id=1;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>1 THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_OWN_WRITE_LOST'; END IF;
 UPDATE public.m26_training_sessions_v43 SET status='started' WHERE id=2;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>0 THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_CROSS_WRITE'; END IF;
 BEGIN
   UPDATE public.m26_training_sessions_v43 SET client_id=b WHERE id=1;
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_REASSIGNMENT_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',a))::text,true);
 IF public.iberfit_client_id() IS DISTINCT FROM b OR (SELECT array_agg(id ORDER BY id) FROM public.documents) IS DISTINCT FROM ARRAY[2]
 OR (SELECT array_agg(id ORDER BY id) FROM storage.objects) IS DISTINCT FROM ARRAY[2] THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_REVERSE_CLIENT_MATRIX_FAILED';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(b)))::text,true);
 IF public.is_assigned_coach(a) IS DISTINCT FROM true OR public.is_assigned_coach(b) IS DISTINCT FROM false
 OR public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM true OR public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM false
 OR (SELECT array_agg(id ORDER BY id) FROM public.clients) IS DISTINCT FROM ARRAY[a]
 OR (SELECT array_agg(id ORDER BY id) FROM public.client_app_profiles) IS DISTINCT FROM ARRAY[1,3]
 OR (SELECT array_agg(id ORDER BY id) FROM public.documents) IS DISTINCT FROM ARRAY[1,3,4]
 OR (SELECT array_agg(id ORDER BY id) FROM storage.objects) IS DISTINCT FROM ARRAY[1,3,4]
 OR (SELECT array_agg(id ORDER BY id) FROM public.m26_training_sessions_v43) IS DISTINCT FROM ARRAY[1,3]
 OR (SELECT array_agg(id ORDER BY id) FROM public.coach_private_notes_v26) IS DISTINCT FROM ARRAY[1]
 OR (SELECT array_agg(id ORDER BY id) FROM public.command_events_v26) IS DISTINCT FROM ARRAY[1,3,4] THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_COACH_MATRIX_FAILED';
 END IF;
 UPDATE public.documents SET audience='cliente' WHERE id=3;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>1 THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_COACH_WRITE_LOST'; END IF;
 UPDATE public.documents SET audience='coach' WHERE id=2;
 GET DIAGNOSTICS affected=ROW_COUNT;
 IF affected<>0 THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_COACH_CROSS_WRITE'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000031',true);
 PERFORM set_config('request.jwt.claims','{}',true);
 IF public.is_assigned_coach(a) IS DISTINCT FROM true OR public.is_assigned_coach(b) IS DISTINCT FROM true
 OR public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM true OR public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM true
 OR public.iberfit_canary_enabled_v26(c) IS DISTINCT FROM false OR public.iberfit_canary_enabled_v26(NULL) IS DISTINCT FROM false
 OR (SELECT count(*) FROM public.clients)<>3 OR (SELECT count(*) FROM public.documents)<>4
 OR (SELECT count(*) FROM public.appointments)<>2 OR (SELECT count(*) FROM public.coach_private_notes_v26)<>2 THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_ADMIN_MATRIX_FAILED';
 END IF;
 -- An absent profile cannot be replaced by a cached claim.
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000099',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',b,'iberfit_client_ids',jsonb_build_array(a,b)))::text,true);
 IF public.iberfit_client_id() IS NOT NULL OR public.is_assigned_coach(a) IS DISTINCT FROM false OR
 public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM false OR EXISTS(SELECT 1 FROM public.documents) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_MISSING_PROFILE_SCOPE';
 END IF;
END
$after$;
RESET ROLE;
-- Revoke active assignment and remove current profile while retaining old claims.
SET LOCAL ROLE postgres;
UPDATE public.client_assignments SET active=false WHERE coach_user_id='00000000-0000-4000-8000-000000000021';
DELETE FROM public.user_profiles WHERE user_id='00000000-0000-4000-8000-000000000011';
SET LOCAL ROLE authenticated;
DO $revocation$
DECLARE a uuid:='00000000-0000-4000-8000-000000000101';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(a)))::text,true);
 IF public.is_assigned_coach(a) IS DISTINCT FROM false OR public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM false
 OR EXISTS(SELECT 1 FROM public.documents) OR EXISTS(SELECT 1 FROM storage.objects) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_REVOKED_ASSIGNMENT';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',a))::text,true);
 IF public.iberfit_client_id() IS NOT NULL OR EXISTS(SELECT 1 FROM public.documents) OR EXISTS(SELECT 1 FROM public.appointments) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_DELETED_PROFILE';
 END IF;
END
$revocation$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $anonymous$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{}',true);
 BEGIN
   PERFORM public.iberfit_canary_enabled_v26('00000000-0000-4000-8000-000000000101');
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_ANON_RPC_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF EXISTS(SELECT 1 FROM public.documents) OR EXISTS(SELECT 1 FROM public.appointments) THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_ANON_READ';
 END IF;
END
$anonymous$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $service$
DECLARE b uuid:='00000000-0000-4000-8000-000000000102'; a uuid:='00000000-0000-4000-8000-000000000101';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 IF public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM false THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_SERVICE_NO_ACTOR';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',true);
 IF public.iberfit_canary_enabled_v26(b) IS DISTINCT FROM true OR public.iberfit_canary_enabled_v26(a) IS DISTINCT FROM false THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_SERVICE_SCOPED_ACTOR';
 END IF;
END
$service$;
RESET ROLE;
