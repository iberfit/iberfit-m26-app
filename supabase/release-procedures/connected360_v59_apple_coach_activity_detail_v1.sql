-- CANDIDATE ONLY. Explicit consent for individual Apple workouts in the last
-- 30 civil dates. No report rights, biometrics, retained grants or direct CRUD.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$ BEGIN
 IF to_regprocedure('private.m26_v56_apple_coach_decision(text,uuid,uuid,integer,boolean)') IS NULL
 OR to_regprocedure('private.m26_v56_apple_coach_recipient_projection(text)') IS NULL
 OR to_regprocedure('private.m26_v56_apple_coach_access(uuid,text)') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='private.m26_wearable_coach_consent_v49'::regclass AND conname='m26_v49_consent_provider_purpose_check' AND convalidated AND pg_get_constraintdef(oid) LIKE '%coaching-apple-activity-detail-v1%')
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='private.m26_wearable_coach_consent_v49'::regclass AND relrowsecurity AND relforcerowsecurity)
 OR NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND apple_exercise_enabled=false)
 THEN RAISE EXCEPTION 'M26_V59_PREREQUISITES_REQUIRED'; END IF;
END $guard$;
CREATE FUNCTION private.m26_v59_set_apple_coach_detail_consent(p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $f$ SELECT private.m26_v56_apple_coach_decision('coaching-apple-activity-detail-v1',p_coach,p_assignment,p_expected_revision,p_allow)||pg_catalog.jsonb_build_object('purpose','coaching-apple-activity-detail-v1') $f$;
CREATE FUNCTION private.m26_v59_my_apple_coach_detail_recipients() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $f$ SELECT private.m26_v56_apple_coach_recipient_projection('coaching-apple-activity-detail-v1') $f$;
CREATE FUNCTION private.m26_v59_apple_coach_activity_page(p_client uuid,p_before_started_at timestamptz,p_before_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE
 v_g private.m26_wearable_coach_consent_v49%rowtype;
 v_day date:=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date;
 v_result jsonb;
BEGIN
 IF ((p_before_started_at IS NULL)<>(p_before_id IS NULL))
 OR (p_before_started_at IS NOT NULL AND NOT pg_catalog.isfinite(p_before_started_at))
 THEN RAISE EXCEPTION 'M26_V59_CURSOR_INVALID' USING ERRCODE='22023'; END IF;
 v_g:=private.m26_v56_apple_coach_access(p_client,'coaching-apple-activity-detail-v1');
 WITH candidates AS (
  SELECT w.id,w.sport,w.observed_started_at,w.observed_ended_at,w.active_seconds,w.distance_meters
  FROM public.m26_wearable_exercise_evidence_v46 w
  WHERE w.owner_user_id=v_g.owner_user_id AND w.client_id=p_client AND w.provider='apple_health'
    AND w.grant_id=v_g.source_grant_id AND w.revocation_cursor=v_g.source_cursor AND w.link_status='unlinked'
    AND w.observed_started_at>=((v_day-29)::timestamp AT TIME ZONE 'America/Santiago')
    AND w.observed_started_at<((v_day+1)::timestamp AT TIME ZONE 'America/Santiago')
    AND w.observed_ended_at<=pg_catalog.now()
    AND (p_before_started_at IS NULL OR (w.observed_started_at,w.id)<(p_before_started_at,p_before_id))
  ORDER BY w.observed_started_at DESC,w.id DESC LIMIT 21
 ), page AS (
  SELECT * FROM candidates ORDER BY observed_started_at DESC,id DESC LIMIT 20
 ), last_row AS (
  SELECT * FROM page ORDER BY observed_started_at ASC,id ASC LIMIT 1
 )
 SELECT pg_catalog.jsonb_build_object('ok',true,'schema','iberfit.connected360.apple-coach-activity-page.v1',
  'provider','apple_health','clientId',p_client,'purpose','coaching-apple-activity-detail-v1','coverage','partial',
  'periodStart',v_day-29,'periodEnd',v_day,
  'exerciseEvidence',coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'id',id,'sport',sport,
   'startedAt',pg_catalog.to_char(observed_started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'endedAt',pg_catalog.to_char(observed_ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'activeSeconds',active_seconds,'distanceMeters',distance_meters) ORDER BY observed_started_at DESC,id DESC) FROM page),'[]'::jsonb),
  'nextCursor',CASE WHEN (SELECT count(*) FROM candidates)>20 THEN
   (SELECT pg_catalog.jsonb_build_object('id',id,'startedAt',pg_catalog.to_char(observed_started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) FROM last_row)
   ELSE NULL END) INTO v_result;
 RETURN v_result;
END;
$f$;
REVOKE ALL ON FUNCTION private.m26_v59_set_apple_coach_detail_consent(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v59_set_apple_coach_detail_consent(uuid,uuid,integer,boolean) TO authenticated;
CREATE FUNCTION public.m26_wearable_v59_set_apple_coach_detail_consent_v1(p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v59_set_apple_coach_detail_consent(p_coach,p_assignment,p_expected_revision,p_allow) $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v59_set_apple_coach_detail_consent_v1(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v59_set_apple_coach_detail_consent_v1(uuid,uuid,integer,boolean) TO authenticated;
REVOKE ALL ON FUNCTION private.m26_v59_my_apple_coach_detail_recipients() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v59_my_apple_coach_detail_recipients() TO authenticated;
CREATE FUNCTION public.m26_wearable_v59_my_apple_coach_detail_recipients_v1() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v59_my_apple_coach_detail_recipients() $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v59_my_apple_coach_detail_recipients_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v59_my_apple_coach_detail_recipients_v1() TO authenticated;
REVOKE ALL ON FUNCTION private.m26_v59_apple_coach_activity_page(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v59_apple_coach_activity_page(uuid,timestamptz,uuid) TO authenticated;
CREATE FUNCTION public.m26_wearable_v59_apple_coach_activity_page_v1(p_client uuid,p_before_started_at timestamptz,p_before_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v59_apple_coach_activity_page(p_client,p_before_started_at,p_before_id) $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v59_apple_coach_activity_page_v1(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v59_apple_coach_activity_page_v1(uuid,timestamptz,uuid) TO authenticated;
COMMIT;
