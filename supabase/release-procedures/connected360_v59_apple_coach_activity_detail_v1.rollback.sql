-- Disable detail API, retaining independent decisions and assignment invalidation.
BEGIN;
SET LOCAL lock_timeout='3s';
REVOKE ALL ON FUNCTION public.m26_wearable_v59_set_apple_coach_detail_consent_v1(uuid,uuid,integer,boolean),private.m26_v59_set_apple_coach_detail_consent(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.m26_wearable_v59_my_apple_coach_detail_recipients_v1(),private.m26_v59_my_apple_coach_detail_recipients() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.m26_wearable_v59_apple_coach_activity_page_v1(uuid,timestamptz,uuid),private.m26_v59_apple_coach_activity_page(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
