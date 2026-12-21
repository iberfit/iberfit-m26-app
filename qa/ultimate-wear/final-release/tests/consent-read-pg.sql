\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('cl360.actor',public.test_guided_id(1)::text,true),set_config('cl360.jwt',jsonb_build_object('session_id',public.test_guided_id(21))::text,true);
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id=public.test_guided_id(10) WHERE singleton;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE q jsonb:=jsonb_build_object('clientId',public.test_guided_id(10),'purpose','free-activity-owner-sync-v1'); g jsonb;
BEGIN
 g:=public.iberfit_wear_consent_read_v1('grant',q);
 IF g->'allowed' IS DISTINCT FROM 'false'::jsonb OR g->>'revision' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'WEAR_CONSENT_INITIAL'; END IF;
 g:=public.iberfit_wear_consent_read_v1('set-grant',q||'{"expectedRevision":1,"allowed":true}'::jsonb);
 IF g->'allowed' IS DISTINCT FROM 'true'::jsonb OR g->>'revision' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'WEAR_CONSENT_SET'; END IF;
 g:=public.iberfit_wear_consent_read_v1('set-grant',q||'{"expectedRevision":2,"allowed":false}'::jsonb);
 IF g->'allowed' IS DISTINCT FROM 'false'::jsonb OR g->>'revision' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'WEAR_CONSENT_REVOKE'; END IF;
 BEGIN PERFORM public.iberfit_wear_consent_read_v1('commit',q); RAISE EXCEPTION 'WEAR_LEGACY_COMMIT_OPEN'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.iberfit_wear_consent_read_v1('native-binding-authority',q); RAISE EXCEPTION 'WEAR_IDENTITY_ROUTE_OPEN'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF has_function_privilege(current_user,'public.iberfit_free_activity_v1(text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'WEAR_BROAD_GATEWAY_OPEN'; END IF;
END $test$;
RESET ROLE;
SELECT set_config('cl360.actor',public.test_guided_id(2)::text,true),set_config('cl360.jwt',jsonb_build_object('session_id',public.test_guided_id(22))::text,true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.iberfit_wear_consent_read_v1('grant',jsonb_build_object('clientId',public.test_guided_id(10),'purpose','free-activity-owner-sync-v1')); RAISE EXCEPTION 'WEAR_CROSS_OWNER_OPEN'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_function_privilege('anon','public.iberfit_wear_consent_read_v1(text,jsonb)','EXECUTE') OR has_function_privilege('service_role','public.iberfit_wear_consent_read_v1(text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'WEAR_CONSENT_ACL_DRIFT'; END IF;
END $test$;
ROLLBACK;
SELECT 'WEAR_CONSENT_READ_PG17_PASS' AS result;
