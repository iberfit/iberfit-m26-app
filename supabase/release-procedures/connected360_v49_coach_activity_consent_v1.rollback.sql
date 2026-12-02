-- Disable all new public/private callable surfaces; retain consent records
-- and invalidation triggers. No deletion of user data or prior consent state.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.proname IN ('m26_wearable_v60_set_android_coach_detail_consent_v1','m26_v60_set_android_coach_detail_consent','m26_wearable_v60_my_android_coach_detail_recipients_v1','m26_v60_my_android_coach_detail_recipients','m26_wearable_v60_android_coach_activity_page_v1','m26_v60_android_coach_activity_page') AND has_function_privilege('authenticated',p.oid,'EXECUTE')) THEN RAISE EXCEPTION 'M26_V49_DISABLE_V60_FIRST'; END IF;
END $guard$;
REVOKE ALL ON FUNCTION public.m26_wearable_v49_set_coach_consent_v1(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.m26_wearable_v49_my_coach_consent_status_v1(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.m26_wearable_v49_coach_exercise_days_v1(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.m26_v49_set_coach_consent(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.m26_v49_my_coach_consent_status(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.m26_v49_coach_exercise_days(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.m26_wearable_v49_my_coach_recipients_v1() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.m26_v49_my_coach_recipients() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
