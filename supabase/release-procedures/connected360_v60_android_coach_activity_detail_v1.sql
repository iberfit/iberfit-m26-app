-- CANDIDATE ONLY. Explicit consent for individual Android workouts in the last
-- 30 civil dates. No report rights, biometrics, retained grants or direct CRUD.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$ BEGIN
 IF to_regprocedure('private.m26_v49_project_recipients(uuid,uuid,jsonb,jsonb,boolean,date,text,text)') IS NULL
 OR to_regprocedure('private.m26_v53_apple_client_context()') IS NULL
 OR to_regprocedure('private.m26_v56_coach_decision_core(text,text,uuid,uuid,integer,boolean)') IS NULL
 OR to_regprocedure('private.m26_v56_coach_recipient_projection_core(text,text)') IS NULL
 OR to_regprocedure('private.m26_v56_coach_access_core(text,uuid,text)') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='private.m26_wearable_coach_consent_v49'::regclass AND conname='m26_v49_consent_provider_purpose_check' AND convalidated AND pg_get_constraintdef(oid) LIKE '%coaching-health-connect-activity-detail-v1%')
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='private.m26_wearable_coach_consent_v49'::regclass AND relrowsecurity AND relforcerowsecurity)
 OR NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND enabled=false)
 THEN RAISE EXCEPTION 'M26_V60_PREREQUISITES_REQUIRED'; END IF;
END $guard$;
-- Provider-specific source proof and assignment checks; shared recipient projection and ledger.
CREATE FUNCTION private.m26_v60_android_exercise_source_state(p_owner uuid,p_client uuid,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $f$
DECLARE
 v_cursor bigint; v_old_grant uuid; v_old_cursor bigint; v_old_scopes text[];
 v_blocked boolean; v_ledger boolean; v_reason text;
BEGIN
 IF p_owner IS NULL OR p_client IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_SOURCE_SCOPE_REQUIRED'; END IF;
 SELECT coalesce(max(e.id),0) INTO v_cursor FROM public.m26_wearable_revocation_events_v2 e
 WHERE e.owner_user_id=p_owner AND e.client_id=p_client AND e.provider IN ('health_connect','*');
 SELECT a.grant_id,a.revocation_cursor,a.scopes INTO v_old_grant,v_old_cursor,v_old_scopes
 FROM public.m26_wearable_authorization_sources_v3 a
 WHERE a.owner_user_id=p_owner AND a.client_id=p_client AND a.provider='health_connect';
 SELECT EXISTS(SELECT 1 FROM public.m26_wearable_connections_v44 c
 WHERE c.owner_user_id=p_owner AND c.client_id=p_client AND c.provider='health_connect'
 AND (c.status IN ('paused','revoked','disconnected') OR c.sync_enabled=false)) INTO v_blocked;
 SELECT EXISTS(SELECT 1 FROM public.m26_wearable_v46_consents_prod l
 WHERE l.owner_user_id=p_owner AND l.client_id=p_client AND l.provider='health_connect'
 AND l.grant_id=v_old_grant AND l.revocation_cursor=v_cursor AND 'exerciseSessions'=ANY(l.scopes)) INTO v_ledger;
 v_reason:= CASE WHEN NOT coalesce(p_enabled,false) THEN 'release-disabled'
 WHEN coalesce(v_blocked,false) THEN 'connection-blocked'
 WHEN v_old_grant IS NOT NULL AND NOT coalesce('exerciseSessions'=ANY(v_old_scopes),false) THEN 'scope-conflict'
 WHEN v_old_grant IS NOT NULL AND v_old_cursor=v_cursor AND coalesce(v_ledger,false) THEN 'authorized'
 ELSE 'consent-required' END;
 RETURN jsonb_build_object('ok',true,'provider','health_connect','serverEnabled',coalesce(p_enabled,false),
 'authorized',v_reason='authorized','reason',v_reason,'grantId',v_old_grant,'revocationCursor',v_cursor,
 'scopes',CASE WHEN v_reason='authorized' THEN pg_catalog.to_jsonb(v_old_scopes) ELSE '[]'::jsonb END);
END;
$f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_exercise_source_state(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.m26_v60_android_coach_decision(p_purpose text,p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v56_coach_decision_core('health_connect',p_purpose,p_coach,p_assignment,p_expected_revision,p_allow) $f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_decision(text,uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.m26_v60_android_coach_recipient_projection(p_purpose text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v56_coach_recipient_projection_core('health_connect',p_purpose) $f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_recipient_projection(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.m26_v60_android_coach_access(p_client uuid,p_purpose text) RETURNS private.m26_wearable_coach_consent_v49 LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v56_coach_access_core('health_connect',p_client,p_purpose) $f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_access(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.m26_v60_set_android_coach_detail_consent(p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $f$ SELECT private.m26_v60_android_coach_decision('coaching-health-connect-activity-detail-v1',p_coach,p_assignment,p_expected_revision,p_allow)||pg_catalog.jsonb_build_object('purpose','coaching-health-connect-activity-detail-v1') $f$;
CREATE FUNCTION private.m26_v60_my_android_coach_detail_recipients() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $f$ SELECT private.m26_v60_android_coach_recipient_projection('coaching-health-connect-activity-detail-v1') $f$;
CREATE FUNCTION private.m26_v60_android_coach_activity_page(p_client uuid,p_before_started_at timestamptz,p_before_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE
 v_g private.m26_wearable_coach_consent_v49%rowtype;
 v_day date:=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date;
 v_result jsonb;
BEGIN
 IF ((p_before_started_at IS NULL)<>(p_before_id IS NULL))
 OR (p_before_started_at IS NOT NULL AND NOT pg_catalog.isfinite(p_before_started_at))
 THEN RAISE EXCEPTION 'M26_V60_CURSOR_INVALID' USING ERRCODE='22023'; END IF;
 v_g:=private.m26_v60_android_coach_access(p_client,'coaching-health-connect-activity-detail-v1');
 WITH candidates AS (
  SELECT w.id,w.sport,w.observed_started_at,w.observed_ended_at,w.distance_meters
  FROM public.m26_wearable_exercise_evidence_v46 w
  WHERE w.owner_user_id=v_g.owner_user_id AND w.client_id=p_client AND w.provider='health_connect'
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
 SELECT pg_catalog.jsonb_build_object('ok',true,'schema','iberfit.connected360.android-coach-activity-page.v1',
  'provider','health_connect','clientId',p_client,'purpose','coaching-health-connect-activity-detail-v1','coverage','partial',
  'periodStart',v_day-29,'periodEnd',v_day,
  'exerciseEvidence',coalesce((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'id',id,'sport',sport,
   'startedAt',pg_catalog.to_char(observed_started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'endedAt',pg_catalog.to_char(observed_ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'distanceMeters',distance_meters) ORDER BY observed_started_at DESC,id DESC) FROM page),'[]'::jsonb),
  'nextCursor',CASE WHEN (SELECT count(*) FROM candidates)>20 THEN
   (SELECT pg_catalog.jsonb_build_object('id',id,'startedAt',pg_catalog.to_char(observed_started_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) FROM last_row)
   ELSE NULL END) INTO v_result;
 RETURN v_result;
END;
$f$;
REVOKE ALL ON FUNCTION private.m26_v60_set_android_coach_detail_consent(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v60_set_android_coach_detail_consent(uuid,uuid,integer,boolean) TO authenticated;
CREATE FUNCTION public.m26_wearable_v60_set_android_coach_detail_consent_v1(p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v60_set_android_coach_detail_consent(p_coach,p_assignment,p_expected_revision,p_allow) $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v60_set_android_coach_detail_consent_v1(uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v60_set_android_coach_detail_consent_v1(uuid,uuid,integer,boolean) TO authenticated;
REVOKE ALL ON FUNCTION private.m26_v60_my_android_coach_detail_recipients() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v60_my_android_coach_detail_recipients() TO authenticated;
CREATE FUNCTION public.m26_wearable_v60_my_android_coach_detail_recipients_v1() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v60_my_android_coach_detail_recipients() $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v60_my_android_coach_detail_recipients_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v60_my_android_coach_detail_recipients_v1() TO authenticated;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_activity_page(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.m26_v60_android_coach_activity_page(uuid,timestamptz,uuid) TO authenticated;
CREATE FUNCTION public.m26_wearable_v60_android_coach_activity_page_v1(p_client uuid,p_before_started_at timestamptz,p_before_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $f$ SELECT private.m26_v60_android_coach_activity_page(p_client,p_before_started_at,p_before_id) $f$;
REVOKE ALL ON FUNCTION public.m26_wearable_v60_android_coach_activity_page_v1(uuid,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.m26_wearable_v60_android_coach_activity_page_v1(uuid,timestamptz,uuid) TO authenticated;
COMMIT;
