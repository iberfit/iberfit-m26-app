-- DISPOSABLE QA COMPATIBILITY REHEARSAL ONLY. Not an installer or rollback.
-- Called inside one outer transaction before exact historical V46/V47 bodies.
DO $guard$
BEGIN
 IF current_database() NOT IN ('postgres','gx_qa_bridge') OR to_regnamespace('gx_test') IS NULL
 OR to_regclass('pg_temp.gx_bridge_before') IS NULL
 OR to_regclass('public.m26_wearable_v46_release_control_prod') IS NOT NULL
 OR md5(pg_get_functiondef('public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure)) IS DISTINCT FROM '024494d9c2e9ba98e72cc1623b089480'
 OR md5(pg_get_functiondef('public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])'::regprocedure)) IS DISTINCT FROM 'd9565a3f385fc5e52882fe0fb18b121b'
 OR md5(pg_get_functiondef('public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)'::regprocedure)) IS DISTINCT FROM '693072671ff3162dcd57756f2eb2a0e7'
 OR NOT has_function_privilege('authenticated','public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)','EXECUTE')
 OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'm26_wearable_v46_cleanup%')<>2
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_consents_v44'::regclass AND tgname='m26_wearable_v46_cleanup_on_delete_consent_qa_v1' AND tgfoid='public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure AND tgenabled='O')
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_revocation_events_v2'::regclass AND tgname='m26_wearable_v46_cleanup_on_erase_all_qa_v1' AND tgfoid='public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure AND tgenabled='O')
 THEN RAISE EXCEPTION 'CONNECTED360_QA_BRIDGE_REHEARSAL_DRIFT'; END IF;
END $guard$;
SET LOCAL lock_timeout='3s';
LOCK TABLE public.m26_wearable_consents_v44,public.m26_wearable_revocation_events_v2 IN SHARE ROW EXCLUSIVE MODE;
-- The old QA cleanup removes all workout providers on a Health Connect delete.
-- Keep the function definitions; switch trigger routing and temporarily suspend
-- both legacy write surfaces, including service_role. No permission widening.
REVOKE EXECUTE ON FUNCTION public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[]),public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER m26_wearable_v46_cleanup_on_delete_consent_qa_v1 ON public.m26_wearable_consents_v44;
DROP TRIGGER m26_wearable_v46_cleanup_on_erase_all_qa_v1 ON public.m26_wearable_revocation_events_v2;
