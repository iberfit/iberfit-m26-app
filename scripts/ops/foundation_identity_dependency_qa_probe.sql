-- QA-only, read-only existing profiles. Never return identifiers, tokens,
-- drafts, session contents or other personal data. No HTTP session claim.
BEGIN TRANSACTION READ ONLY;
DO $probe$
DECLARE
 a record; b record; coach record; administrator record;
 assigned uuid; unassigned uuid; draft jsonb; expected_draft boolean;
 client_cases integer:=0; positive_drafts integer:=0; blocked_cross_drafts integer:=0;
 telemetry_assigned boolean; candidate record; peer uuid; result_state text;
BEGIN
 IF current_setting('transaction_read_only') IS DISTINCT FROM 'on'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'QA'
 THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_READONLY_REQUIRED'; END IF;
 SELECT p.user_id,p.client_id INTO a FROM public.user_profiles p JOIN public.clients c ON c.id=p.client_id
 WHERE p.role::text='client' ORDER BY p.user_id LIMIT 1;
 SELECT p.user_id,p.client_id INTO b FROM public.user_profiles p JOIN public.clients c ON c.id=p.client_id
 WHERE p.role::text='client' AND p.user_id<>a.user_id AND p.client_id<>a.client_id
 ORDER BY p.user_id LIMIT 1;
 SELECT p.user_id INTO coach FROM public.user_profiles p WHERE p.role::text='coach'
 AND EXISTS(SELECT 1 FROM public.client_assignments ca WHERE ca.coach_user_id=p.user_id AND ca.active)
 AND EXISTS(SELECT 1 FROM public.clients c WHERE NOT EXISTS(
  SELECT 1 FROM public.client_assignments ca WHERE ca.coach_user_id=p.user_id AND ca.client_id=c.id AND ca.active)
  AND NOT EXISTS(SELECT 1 FROM public.iberfit_coach_client_assignments ca
   WHERE ca.coach_user_id=p.user_id AND ca.client_id=c.id::text AND ca.status='active'
   AND ca.starts_at<=current_date AND (ca.ends_at IS NULL OR ca.ends_at>=current_date)))
 ORDER BY p.user_id LIMIT 1;
 SELECT p.user_id INTO administrator FROM public.user_profiles p WHERE p.role::text='admin' ORDER BY p.user_id LIMIT 1;
 IF a.user_id IS NULL OR b.user_id IS NULL OR coach.user_id IS NULL OR administrator.user_id IS NULL THEN
  RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_FIXTURES_REQUIRED'; END IF;
 SELECT c.id INTO assigned FROM public.clients c JOIN public.client_assignments ca ON ca.client_id=c.id
 WHERE ca.coach_user_id=coach.user_id AND ca.active ORDER BY c.id LIMIT 1;
 SELECT c.id INTO unassigned FROM public.clients c
 WHERE NOT EXISTS(SELECT 1 FROM public.client_assignments ca WHERE ca.coach_user_id=coach.user_id AND ca.client_id=c.id AND ca.active)
 AND NOT EXISTS(SELECT 1 FROM public.iberfit_coach_client_assignments ca
  WHERE ca.coach_user_id=coach.user_id AND ca.client_id=c.id::text AND ca.status='active'
  AND ca.starts_at<=current_date AND (ca.ends_at IS NULL OR ca.ends_at>=current_date))
 ORDER BY c.id LIMIT 1;
 IF assigned IS NULL OR unassigned IS NULL THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_ASSIGNMENTS_REQUIRED'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.iberfit_coach_client_assignments ca
 JOIN public.iberfit_organization_memberships m ON m.organization_id=ca.organization_id AND m.user_id=ca.coach_user_id AND m.status='active'
 WHERE ca.coach_user_id=coach.user_id AND ca.client_id=assigned::text AND ca.status='active'
 AND ca.starts_at<=current_date AND (ca.ends_at IS NULL OR ca.ends_at>=current_date)) INTO telemetry_assigned;
 FOR candidate IN SELECT a.user_id AS user_id,a.client_id AS client_id,b.client_id AS other_id
                  UNION ALL SELECT b.user_id,b.client_id,a.client_id LOOP
  SELECT EXISTS(SELECT 1 FROM public.m26_session_drafts_v431 WHERE owner_user_id=candidate.user_id
   AND client_id=candidate.client_id AND scope='session-builder') INTO expected_draft;
  peer:=candidate.other_id;
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claim.sub',candidate.user_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',candidate.user_id,'role','authenticated',
    'app_metadata',jsonb_build_object('iberfit_client_id',peer))::text,true);
  IF public.iberfit_can_read_iri_external_report_v12(candidate.client_id) IS DISTINCT FROM true
     OR public.iberfit_can_read_iri_external_report_v12(peer) IS DISTINCT FROM false
     OR public.m26_telemetry_can_access_client_v59(candidate.client_id) IS DISTINCT FROM true
     OR public.m26_telemetry_can_access_client_v59(peer) IS TRUE
  THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_CLIENT_SCOPE'; END IF;
  draft:=public.m26_draft_get_v431(candidate.client_id,'session-builder');
  IF (draft->>'ok')::boolean IS DISTINCT FROM true OR (draft->>'found')::boolean IS DISTINCT FROM expected_draft
     OR draft->>'clientId' IS DISTINCT FROM candidate.client_id::text
  THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_DRAFT_OWN_SCOPE'; END IF;
  IF expected_draft THEN positive_drafts:=positive_drafts+1; END IF;
  BEGIN
    PERFORM public.m26_draft_get_v431(peer,'session-builder');
    RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_DRAFT_CROSS_NOT_DENIED';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM IS DISTINCT FROM 'M26_RC431_CLIENT_SCOPE_FORBIDDEN' THEN RAISE; END IF;
    blocked_cross_drafts:=blocked_cross_drafts+1;
  END;
  EXECUTE 'RESET ROLE';
  client_cases:=client_cases+1;
 END LOOP;
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claim.sub',coach.user_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',coach.user_id,'role','authenticated',
   'app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(unassigned)))::text,true);
 IF public.iberfit_can_read_iri_external_report_v12(assigned) IS DISTINCT FROM true
 OR public.iberfit_can_read_iri_external_report_v12(unassigned) IS DISTINCT FROM false
 OR (public.m26_telemetry_can_access_client_v59(assigned) IS TRUE) IS DISTINCT FROM telemetry_assigned
 OR public.m26_telemetry_can_access_client_v59(unassigned) IS TRUE
 THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_COACH_SCOPE'; END IF;
 -- No privileged WebAuthn evidence is simulated or bypassed.
 BEGIN
   PERFORM public.m26_draft_get_v431(assigned,'session-builder');
   RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_PRIVILEGED_ASSURANCE_NOT_DENIED';
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM IS DISTINCT FROM 'IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED' THEN RAISE; END IF;
 END;
 PERFORM set_config('request.jwt.claim.sub',administrator.user_id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',administrator.user_id,'role','authenticated')::text,true);
 IF public.iberfit_can_read_iri_external_report_v12(a.client_id) IS DISTINCT FROM true
 OR public.iberfit_can_read_iri_external_report_v12(b.client_id) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_ADMIN_SCOPE'; END IF;
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','app_metadata',jsonb_build_object('iberfit_client_id',a.client_id))::text,true);
 IF public.iberfit_can_read_iri_external_report_v12(a.client_id) IS TRUE
 OR public.m26_telemetry_can_access_client_v59(a.client_id) IS TRUE
 THEN RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_NO_ACTOR'; END IF;
 BEGIN
  PERFORM public.m26_draft_get_v431(a.client_id,'session-builder');
  RAISE EXCEPTION 'FOUNDATION_DEPENDENCY_QA_NO_ACTOR_DRAFT_NOT_DENIED';
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS result_state=RETURNED_SQLSTATE;
  IF result_state IS DISTINCT FROM '42501' OR SQLERRM IS DISTINCT FROM 'AUTH_REQUIRED' THEN RAISE; END IF;
 END;
 EXECUTE 'RESET ROLE';
 PERFORM set_config('iberfit.foundation.dependency_probe_summary',jsonb_build_object(
 'version',1,'environment','QA','read_only',true,'client_cases',client_cases,
 'positive_drafts',positive_drafts,'blocked_cross_drafts',blocked_cross_drafts,
 'coach_iri_scope',true,'coach_telemetry_scope',true,'coach_telemetry_positive',telemetry_assigned,
 'admin_iri_scope',true,'privileged_assurance_denied',true,'no_actor_denied',true,
 'http_sessions_verified',false,'writes_verified',false)::text,true);
END
$probe$;
SELECT current_setting('iberfit.foundation.dependency_probe_summary')::jsonb AS inventory;
ROLLBACK;
