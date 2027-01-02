-- Existing QA profiles only; no user identifiers, contents or token values are
-- returned. Role/JWT claims are transaction-local simulation, not HTTP sessions.
-- No write, DDL, network invocation, email or account changes.
BEGIN TRANSACTION READ ONLY;
DO $probe$
DECLARE
  a record; b record; coach record; admin record;
  assigned uuid; unassigned uuid; expected_a bigint; expected_b bigint;
  found_a bigint; found_b bigint; probe_client_cases integer:=0;
  probe_doc_positive_cases integer:=0;
BEGIN
  IF current_setting('transaction_read_only') IS DISTINCT FROM 'on'
     OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'QA'
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_READONLY_REQUIRED'; END IF;
  SELECT p.user_id,p.client_id INTO a FROM public.user_profiles p
    JOIN public.clients c ON c.id=p.client_id
    JOIN public.m26_canary_clients_v26 e ON e.client_id=p.client_id AND e.active
    WHERE p.role::text='client' ORDER BY p.user_id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_A_MISSING'; END IF;
  SELECT p.user_id,p.client_id INTO b FROM public.user_profiles p
    JOIN public.clients c ON c.id=p.client_id
    JOIN public.m26_canary_clients_v26 e ON e.client_id=p.client_id AND e.active
    WHERE p.role::text='client' AND p.user_id<>a.user_id AND p.client_id<>a.client_id
    ORDER BY p.user_id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_B_MISSING'; END IF;
  SELECT p.user_id INTO coach FROM public.user_profiles p WHERE p.role::text='coach'
    AND EXISTS(SELECT 1 FROM public.client_assignments ca JOIN public.m26_canary_clients_v26 e ON e.client_id=ca.client_id AND e.active WHERE ca.coach_user_id=p.user_id AND ca.active)
    AND EXISTS(SELECT 1 FROM public.m26_canary_clients_v26 e WHERE e.active AND NOT EXISTS(SELECT 1 FROM public.client_assignments ca WHERE ca.coach_user_id=p.user_id AND ca.client_id=e.client_id AND ca.active))
    ORDER BY p.user_id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_COACH_FIXTURE_MISSING'; END IF;
  SELECT ca.client_id INTO assigned FROM public.client_assignments ca JOIN public.m26_canary_clients_v26 e ON e.client_id=ca.client_id AND e.active
    WHERE ca.coach_user_id=coach.user_id AND ca.active ORDER BY ca.client_id LIMIT 1;
  SELECT e.client_id INTO unassigned FROM public.m26_canary_clients_v26 e
    WHERE e.active AND NOT EXISTS(SELECT 1 FROM public.client_assignments ca WHERE ca.coach_user_id=coach.user_id AND ca.client_id=e.client_id AND ca.active)
    ORDER BY e.client_id LIMIT 1;
  SELECT p.user_id INTO admin FROM public.user_profiles p WHERE p.role::text='admin' ORDER BY p.user_id LIMIT 1;
  IF NOT FOUND OR assigned IS NULL OR unassigned IS NULL OR assigned=unassigned
    THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_ROLE_FIXTURE_MISSING'; END IF;
  SELECT count(*) INTO expected_a FROM public.documents d WHERE d.client_id=a.client_id AND d.status::text='publicado' AND d.audience='cliente';
  SELECT count(*) INTO expected_b FROM public.documents d WHERE d.client_id=b.client_id AND d.status::text='publicado' AND d.audience='cliente';
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF current_user<>'authenticated' THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_EFFECTIVE_ROLE'; END IF;

  PERFORM set_config('request.jwt.claim.sub',a.user_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a.user_id,'role','authenticated','app_metadata',jsonb_build_object('iberfit_client_id',b.client_id))::text,true);
  IF public.iberfit_client_id() IS DISTINCT FROM a.client_id
     OR public.iberfit_current_role_v26() IS DISTINCT FROM 'cliente'
     OR public.iberfit_canary_enabled_v26(a.client_id) IS DISTINCT FROM true
     OR public.iberfit_canary_enabled_v26(b.client_id) IS DISTINCT FROM false
     OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=a.client_id)
     OR EXISTS(SELECT 1 FROM public.clients WHERE id=b.client_id)
     OR EXISTS(SELECT 1 FROM public.documents WHERE client_id<>a.client_id)
     OR EXISTS(SELECT 1 FROM public.coach_private_notes_v26)
     OR EXISTS(SELECT 1 FROM public.appointments WHERE client_id<>a.client_id)
     OR EXISTS(SELECT 1 FROM public.command_events_v26 WHERE client_id<>a.client_id OR entity_type IN('private_note','intelligence'))
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_A_DENIAL_OR_ACCESS'; END IF;
  SELECT count(*) INTO found_a FROM public.documents WHERE client_id=a.client_id;
  IF found_a<>expected_a THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_A_DOCUMENT_SCOPE'; END IF;
  probe_client_cases:=probe_client_cases+1;
  IF found_a>0 THEN probe_doc_positive_cases:=probe_doc_positive_cases+1; END IF;

  PERFORM set_config('request.jwt.claim.sub',b.user_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b.user_id,'role','authenticated','app_metadata',jsonb_build_object('iberfit_client_id',a.client_id))::text,true);
  IF public.iberfit_client_id() IS DISTINCT FROM b.client_id
     OR public.iberfit_canary_enabled_v26(b.client_id) IS DISTINCT FROM true
     OR public.iberfit_canary_enabled_v26(a.client_id) IS DISTINCT FROM false
     OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=b.client_id)
     OR EXISTS(SELECT 1 FROM public.clients WHERE id=a.client_id)
     OR EXISTS(SELECT 1 FROM public.documents WHERE client_id<>b.client_id)
     OR EXISTS(SELECT 1 FROM public.coach_private_notes_v26)
     OR EXISTS(SELECT 1 FROM public.appointments WHERE client_id<>b.client_id)
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_B_DENIAL_OR_ACCESS'; END IF;
  SELECT count(*) INTO found_b FROM public.documents WHERE client_id=b.client_id;
  IF found_b<>expected_b THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_CLIENT_B_DOCUMENT_SCOPE'; END IF;
  probe_client_cases:=probe_client_cases+1;
  IF found_b>0 THEN probe_doc_positive_cases:=probe_doc_positive_cases+1; END IF;

  PERFORM set_config('request.jwt.claim.sub',coach.user_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',coach.user_id,'role','authenticated','app_metadata',jsonb_build_object('iberfit_client_ids',jsonb_build_array(unassigned)))::text,true);
  IF public.iberfit_current_role_v26() IS DISTINCT FROM 'coach'
     OR public.is_assigned_coach(assigned) IS DISTINCT FROM true
     OR public.is_assigned_coach(unassigned) IS DISTINCT FROM false
     OR public.iberfit_canary_enabled_v26(assigned) IS DISTINCT FROM true
     OR public.iberfit_canary_enabled_v26(unassigned) IS DISTINCT FROM false
     OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=assigned)
     OR EXISTS(SELECT 1 FROM public.clients WHERE id=unassigned)
     OR EXISTS(SELECT 1 FROM public.documents WHERE client_id=unassigned)
     OR EXISTS(SELECT 1 FROM public.coach_private_notes_v26 WHERE client_id=unassigned)
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_COACH_SCOPE'; END IF;

  PERFORM set_config('request.jwt.claim.sub',admin.user_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin.user_id,'role','authenticated')::text,true);
  IF public.iberfit_current_role_v26() IS DISTINCT FROM 'admin'
     OR public.iberfit_canary_enabled_v26(a.client_id) IS DISTINCT FROM true
     OR public.iberfit_canary_enabled_v26(b.client_id) IS DISTINCT FROM true
     OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=a.client_id)
     OR NOT EXISTS(SELECT 1 FROM public.clients WHERE id=b.client_id)
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_ADMIN_SCOPE'; END IF;

  -- Empty actor and cached claims must not replace the live identity.
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','app_metadata',jsonb_build_object('iberfit_client_id',a.client_id,'iberfit_client_ids',jsonb_build_array(assigned)))::text,true);
  IF public.iberfit_client_id() IS NOT NULL OR public.is_assigned_coach(assigned) IS DISTINCT FROM false
     OR public.iberfit_canary_enabled_v26(a.client_id) IS DISTINCT FROM false
     OR EXISTS(SELECT 1 FROM public.documents) OR EXISTS(SELECT 1 FROM public.clients)
  THEN RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_NO_ACTOR_SCOPE'; END IF;

  EXECUTE 'RESET ROLE';
  EXECUTE 'SET LOCAL ROLE service_role';
  IF public.iberfit_canary_enabled_v26(a.client_id) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_SERVICE_NO_ACTOR'; END IF;
  EXECUTE 'RESET ROLE';
  IF has_function_privilege('anon','public.iberfit_canary_enabled_v26(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'FOUNDATION_QA_IDENTITY_ANON_EXECUTE'; END IF;
  PERFORM set_config('iberfit.foundation.qa_probe_summary',
    jsonb_build_object('version',1,'environment','QA','read_only',true,'client_cases',probe_client_cases,
      'document_positive_cases',probe_doc_positive_cases,'coach_scope',true,'admin_scope',true,'no_actor',true,
      'service_no_actor',true,'anon_execute_denied',true,'http_sessions_verified',false,'write_verified',false)::text,true);
END
$probe$;
SELECT current_setting('iberfit.foundation.qa_probe_summary')::jsonb AS inventory;
ROLLBACK;
