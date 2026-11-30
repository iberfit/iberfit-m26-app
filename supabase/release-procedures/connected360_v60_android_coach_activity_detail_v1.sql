-- CANDIDATE ONLY. Explicit consent for individual Android workouts in the last
-- 30 civil dates. No report rights, biometrics, retained grants or direct CRUD.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $guard$ BEGIN
 IF to_regprocedure('private.m26_v49_project_recipients(uuid,uuid,jsonb,jsonb,boolean,date,text,text)') IS NULL
 OR to_regprocedure('private.m26_v53_apple_client_context()') IS NULL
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
CREATE FUNCTION private.m26_v60_android_coach_decision(
 p_purpose text,p_coach uuid,p_assignment uuid,p_expected_revision integer,p_allow boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $f$
DECLARE
 v_owner uuid:=auth.uid();
 v_client uuid:=private.m26_v53_apple_client_context();
 v_enabled boolean;
 v_a public.client_assignments%rowtype;
 v_b public.iberfit_coach_client_assignments%rowtype;
 v_old private.m26_wearable_coach_consent_v49%rowtype;
 v_auth jsonb;
 v_context jsonb;
 v_day date:=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date;
BEGIN
 IF p_purpose IS NULL OR p_purpose NOT IN ('coaching-health-connect-activity-detail-v1') THEN RAISE EXCEPTION 'M26_V60_PURPOSE_INVALID' USING ERRCODE='22023'; END IF;
 IF v_owner IS NULL OR v_client IS NULL OR p_coach IS NULL OR p_coach=v_owner
    OR p_allow IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0 OR p_expected_revision>=2147483647 OR (p_allow AND p_assignment IS NULL) OR (NOT p_allow AND p_assignment IS NOT NULL)
    OR NOT private.m26_v49_live_session()
    OR NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.user_id=v_owner AND p.client_id=v_client AND p.role::text='client') THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_CONSENT_FORBIDDEN';
 END IF;
 IF p_allow THEN
   SELECT enabled INTO v_enabled FROM public.m26_wearable_v46_release_control_prod WHERE id=true FOR SHARE;
   IF v_enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'M26_V60_ANDROID_DISABLED' USING ERRCODE='42501'; END IF;
 END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(
   'iberfit:wfence:v1:'||v_owner::text||':'||v_client::text,0::bigint)) THEN
   RAISE EXCEPTION USING ERRCODE='55P03',MESSAGE='M26_V60_RETRY';
 END IF;
 IF private.m26_v53_apple_client_context() IS DISTINCT FROM v_client THEN RAISE EXCEPTION 'M26_V60_CLIENT_CHANGED' USING ERRCODE='42501'; END IF;
 IF p_allow THEN
   v_context:=public.iberfit_application_context_v14();
   IF v_context->>'membershipStatus' IS DISTINCT FROM 'active'
      OR NOT EXISTS(SELECT 1 FROM private.m26_v49_eligible_assignments(v_client,(v_context->>'organizationId')::uuid,v_day) e
        WHERE e.coach_id=p_coach AND e.assignment_id=p_assignment) THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_ASSIGNMENT_REQUIRED';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND enabled=true)
      OR NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.user_id=p_coach AND p.role::text='coach') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_CONSENT_FORBIDDEN';
   END IF;
   SELECT * INTO v_a FROM public.client_assignments a
    WHERE a.client_id=v_client AND a.coach_user_id=p_coach AND a.active FOR SHARE;
   SELECT * INTO v_b FROM public.iberfit_coach_client_assignments b
    WHERE b.id=p_assignment AND b.client_id=v_client::text AND b.coach_user_id=p_coach
      AND b.organization_id=(v_context->>'organizationId')::uuid AND b.status='active' AND b.starts_at<=v_day AND (b.ends_at IS NULL OR b.ends_at>=v_day) FOR SHARE;
   IF v_a.client_id IS NULL OR v_b.id IS NULL OR NOT EXISTS(SELECT 1 FROM private.m26_v49_eligible_assignments(v_client,(v_context->>'organizationId')::uuid,v_day) e WHERE e.coach_id=p_coach AND e.assignment_id=v_b.id AND e.assignment_revision=v_b.revision AND e.legacy_created_at=v_a.created_at) THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_ASSIGNMENT_REQUIRED';
   END IF;
   v_auth:=private.m26_v60_android_exercise_source_state(v_owner,v_client,v_enabled);
   IF (v_auth->>'authorized') IS DISTINCT FROM 'true'
      OR NOT coalesce((v_auth->'scopes')?'exerciseSessions',false) THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_SOURCE_CONSENT_REQUIRED';
   END IF;
 END IF;
 SELECT * INTO v_old FROM private.m26_wearable_coach_consent_v49 g
   WHERE g.owner_user_id=v_owner AND g.client_id=v_client AND g.coach_user_id=p_coach AND g.provider='health_connect' AND g.purpose=p_purpose FOR UPDATE;
 IF coalesce(v_old.consent_revision,0)<>p_expected_revision THEN
   RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='M26_V60_CONSENT_STALE';
 END IF;
 IF NOT p_allow THEN
   IF v_old.consent_revision IS NULL OR v_old.revoked_at IS NOT NULL THEN
     RETURN pg_catalog.jsonb_build_object('ok',true,'provider','health_connect','shared',false,'revision',coalesce(v_old.consent_revision,0));
   END IF;
   UPDATE private.m26_wearable_coach_consent_v49 SET revoked_at=pg_catalog.now(),consent_revision=consent_revision+1
    WHERE owner_user_id=v_owner AND client_id=v_client AND coach_user_id=p_coach AND provider='health_connect' AND purpose=p_purpose;
 ELSE
   INSERT INTO private.m26_wearable_coach_consent_v49(owner_user_id,client_id,coach_user_id,assignment_id,
     assignment_revision,legacy_assignment_created_at,source_grant_id,source_cursor,consent_revision,provider,purpose)
   VALUES(v_owner,v_client,p_coach,v_b.id,v_b.revision,v_a.created_at,(v_auth->>'grantId')::uuid,
     (v_auth->>'revocationCursor')::bigint,p_expected_revision+1,'health_connect',p_purpose)
   ON CONFLICT(owner_user_id,client_id,coach_user_id,provider,purpose) DO UPDATE SET
     assignment_id=excluded.assignment_id,assignment_revision=excluded.assignment_revision,
     legacy_assignment_created_at=excluded.legacy_assignment_created_at,source_grant_id=excluded.source_grant_id,
     source_cursor=excluded.source_cursor,consent_revision=excluded.consent_revision,
     granted_at=pg_catalog.now(),revoked_at=NULL;
 END IF;
 RETURN pg_catalog.jsonb_build_object('ok',true,'provider','health_connect','shared',p_allow,'revision',p_expected_revision+1);
END;
$f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_decision(text,uuid,uuid,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.m26_v60_android_coach_recipient_projection(p_purpose text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $f$
DECLARE
 v_owner uuid:=auth.uid();
 v_client uuid:=private.m26_v53_apple_client_context();
 v_context jsonb;
 v_auth jsonb;
 v_enabled boolean;
 v_day date:=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date;
 v_rows jsonb;
BEGIN
 IF p_purpose IS NULL OR p_purpose NOT IN ('coaching-health-connect-activity-detail-v1') THEN RAISE EXCEPTION 'M26_V60_PURPOSE_INVALID' USING ERRCODE='22023'; END IF;
 IF v_owner IS NULL OR v_client IS NULL OR NOT private.m26_v49_live_session()
   OR NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.user_id=v_owner AND p.client_id=v_client AND p.role::text='client') THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_CONSENT_FORBIDDEN';
 END IF;
 SELECT enabled INTO v_enabled FROM public.m26_wearable_v46_release_control_prod WHERE id=true FOR SHARE;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('iberfit:wfence:v1:'||v_owner::text||':'||v_client::text,0::bigint)) THEN RAISE EXCEPTION 'M26_V60_RETRY' USING ERRCODE='55P03'; END IF;
 IF private.m26_v53_apple_client_context() IS DISTINCT FROM v_client THEN RAISE EXCEPTION 'M26_V60_CLIENT_CHANGED' USING ERRCODE='42501'; END IF;
 v_context:=public.iberfit_application_context_v14();
 v_auth:=private.m26_v60_android_exercise_source_state(v_owner,v_client,v_enabled);
 v_enabled:=coalesce(v_context->>'membershipStatus'='active',false)
   AND EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND enabled=true)
   AND coalesce(v_auth->>'authorized'='true',false)
   AND coalesce((v_auth->'scopes')?'exerciseSessions',false);
 v_rows:=private.m26_v49_project_recipients(v_owner,v_client,v_context,v_auth,v_enabled,v_day,'health_connect',p_purpose);
 IF pg_catalog.jsonb_array_length(v_rows)>20 THEN
   RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='M26_V60_RECIPIENT_LIMIT';
 END IF;
 RETURN pg_catalog.jsonb_build_object('ok',true,'schema','iberfit.connected360.android-coach-detail-recipients.v1','provider','health_connect',
   'clientId',v_client,'purpose',p_purpose,'recipients',v_rows);
END;
$f$;
REVOKE ALL ON FUNCTION private.m26_v60_android_coach_recipient_projection(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.m26_v60_android_coach_access(p_client uuid,p_purpose text)
RETURNS private.m26_wearable_coach_consent_v49 LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $f$
DECLARE
 v_coach uuid:=auth.uid();
 v_owner uuid;
 v_g private.m26_wearable_coach_consent_v49%rowtype;
 v_context jsonb; v_enabled boolean; v_auth jsonb;
 v_day date:=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date;
BEGIN
 IF p_purpose IS NULL OR p_purpose NOT IN ('coaching-health-connect-activity-detail-v1') THEN RAISE EXCEPTION 'M26_V60_PURPOSE_INVALID' USING ERRCODE='22023'; END IF;
 IF v_coach IS NULL OR p_client IS NULL OR NOT private.m26_v49_live_session()
    OR public.iberfit_current_role_v26() IS DISTINCT FROM 'coach' THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_COACH_FORBIDDEN';
 END IF;
 PERFORM public.iberfit_require_privileged_assurance_v65d();
 v_context:=public.iberfit_application_context_v14();
 IF v_context->>'membershipStatus' IS DISTINCT FROM 'active'
    OR NOT coalesce((v_context->'roles')?'coach',false)
    OR coalesce((v_context->'roles')?'admin',false)
    THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_COACH_FORBIDDEN';
 END IF;
 SELECT enabled INTO v_enabled FROM public.m26_wearable_v46_release_control_prod WHERE id=true FOR SHARE;
 IF v_enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'M26_V60_ANDROID_DISABLED' USING ERRCODE='42501'; END IF;
 -- Resolve the owner from the current profile, never a caller-provided ID.
 SELECT min(p.user_id::text)::uuid INTO v_owner FROM public.user_profiles p
  WHERE p.client_id=p_client AND p.role::text='client'
  HAVING count(*)=1;
 IF v_owner IS NULL OR NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(
   'iberfit:wfence:v1:'||v_owner::text||':'||p_client::text,0::bigint)) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_COACH_UNAVAILABLE';
 END IF;
 -- Recheck the actor and owner after the fence; mixed roles fail closed.
 IF NOT private.m26_v49_live_session() OR public.iberfit_current_role_v26() IS DISTINCT FROM 'coach'
 OR NOT EXISTS(SELECT 1 FROM public.user_profiles p WHERE p.user_id=v_owner AND p.client_id=p_client AND p.role::text='client')
 OR EXISTS(SELECT 1 FROM public.user_application_roles r WHERE r.user_id=v_owner AND r.active AND r.role::text IN ('coach','admin'))
 THEN RAISE EXCEPTION 'M26_V60_COACH_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 v_context:=public.iberfit_application_context_v14();
 IF v_context->>'membershipStatus' IS DISTINCT FROM 'active' OR NOT coalesce((v_context->'roles')?'coach',false) OR coalesce((v_context->'roles')?'admin',false)
 THEN RAISE EXCEPTION 'M26_V60_COACH_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 v_auth:=private.m26_v60_android_exercise_source_state(v_owner,p_client,v_enabled);
 IF v_auth->>'authorized' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'M26_V60_COACH_UNAVAILABLE' USING ERRCODE='42501'; END IF;
 -- Recheck both live assignment models and the exact source generation.
 SELECT g.* INTO v_g FROM private.m26_wearable_coach_consent_v49 g
 JOIN public.client_assignments a ON a.client_id=g.client_id AND a.coach_user_id=g.coach_user_id
   AND a.active AND a.created_at=g.legacy_assignment_created_at
 JOIN public.iberfit_coach_client_assignments b ON b.id=g.assignment_id AND b.revision=g.assignment_revision
   AND b.client_id=g.client_id::text AND b.coach_user_id=g.coach_user_id
   AND b.organization_id=(v_context->>'organizationId')::uuid AND b.status='active'
   AND b.starts_at<=v_day AND (b.ends_at IS NULL OR b.ends_at>=v_day)
 JOIN public.m26_wearable_authorization_sources_v3 s ON s.owner_user_id=g.owner_user_id AND s.client_id=g.client_id
   AND s.provider='health_connect' AND s.grant_id=g.source_grant_id AND s.revocation_cursor=g.source_cursor
   AND 'exerciseSessions'=ANY(s.scopes)
 WHERE g.owner_user_id=v_owner AND g.client_id=p_client AND g.coach_user_id=v_coach AND g.revoked_at IS NULL AND g.provider='health_connect' AND g.purpose=p_purpose
   AND g.source_grant_id=(v_auth->>'grantId')::uuid AND g.source_cursor=(v_auth->>'revocationCursor')::bigint
   AND EXISTS(SELECT 1 FROM private.m26_v49_eligible_assignments(p_client,(v_context->>'organizationId')::uuid,v_day) e WHERE e.coach_id=v_coach AND e.assignment_id=g.assignment_id)
   AND g.source_cursor>=coalesce((SELECT max(e.id) FROM public.m26_wearable_revocation_events_v2 e
       WHERE e.owner_user_id=g.owner_user_id AND e.client_id=g.client_id AND e.provider IN('health_connect','*')),0)
 FOR SHARE OF a,b,g,s;
 IF v_g.owner_user_id IS NULL THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='M26_V60_COACH_UNAVAILABLE';
 END IF;
 RETURN v_g;
END;
$f$;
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
