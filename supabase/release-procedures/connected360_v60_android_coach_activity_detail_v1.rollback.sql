-- Disable callable detail surfaces; retain consent decisions and history.
BEGIN;
SET LOCAL lock_timeout='3s';
REVOKE ALL ON FUNCTION public.m26_wearable_v60_set_android_coach_detail_consent_v1(uuid,uuid,integer,boolean),private.m26_v60_set_android_coach_detail_consent(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.m26_wearable_v60_my_android_coach_detail_recipients_v1(),private.m26_v60_my_android_coach_detail_recipients() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.m26_wearable_v60_android_coach_activity_page_v1(uuid,timestamptz,uuid),private.m26_v60_android_coach_activity_page(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
