-- Hosted QA synthetic-only readiness report. Read-only; no IDs, emails or health rows returned.
-- Run only with the explicitly selected QA project. Does not authorize activation.
WITH env AS (
  SELECT public.iberfit_environment()->>'environment' = 'QA' AS qa
), owner_scope AS (
  SELECT a.client_id,a.auth_user_id
  FROM public.client_access_v26 a
  JOIN auth.users u ON u.id=a.auth_user_id
  JOIN public.user_profiles p ON p.user_id=u.id AND p.client_id=a.client_id AND p.role::text='client'
  JOIN public.m26_canary_clients_v26 q ON q.client_id=a.client_id AND q.active
  WHERE (SELECT qa FROM env) AND lower(u.email)='qa.rc74.client-a@iberfit.cl' AND a.status='activo'
), coach_scope AS (
  SELECT p.user_id FROM public.user_profiles p JOIN auth.users u ON u.id=p.user_id
  WHERE (SELECT qa FROM env) AND lower(u.email)='qa.rc74.coach@iberfit.cl' AND p.role::text='coach'
), services AS (
  SELECT DISTINCT ON(e.organization_id) e.organization_id,e.status
  FROM public.iberfit_training_service_events_v1 e JOIN owner_scope o ON o.client_id=e.person_id
  WHERE e.effective_at<=now()
  ORDER BY e.organization_id,e.effective_at DESC,e.created_at DESC,e.id DESC
), metrics AS (
  SELECT (SELECT qa FROM env) AS qa,
    (SELECT count(*) FROM owner_scope) AS owners,
    (SELECT count(*) FROM coach_scope) AS coaches,
    (SELECT count(*) FROM services) AS service_organizations,
    (SELECT count(*) FROM services WHERE status='active') AS active_services,
    (SELECT count(*) FROM public.client_assignments a JOIN owner_scope o ON a.client_id=o.client_id
      JOIN coach_scope c ON c.user_id=a.coach_user_id WHERE a.active) AS legacy_pair,
    (SELECT count(*) FROM public.client_assignments a JOIN owner_scope o ON a.client_id=o.client_id
      WHERE a.active AND NOT EXISTS(SELECT 1 FROM coach_scope c WHERE c.user_id=a.coach_user_id)) AS other_legacy,
    (SELECT count(*) FROM public.iberfit_coach_client_assignments a JOIN owner_scope o ON a.client_id=o.client_id::text
      WHERE a.status='active') AS canonical_active_total,
    (SELECT count(*) FROM public.iberfit_coach_client_assignments a JOIN owner_scope o ON a.client_id=o.client_id::text
      JOIN coach_scope c ON c.user_id=a.coach_user_id JOIN services s ON s.organization_id=a.organization_id AND s.status='active'
      WHERE a.status='active' AND a.revision>0 AND a.starts_at<=(now() AT TIME ZONE 'America/Santiago')::date
      AND (a.ends_at IS NULL OR a.ends_at>=(now() AT TIME ZONE 'America/Santiago')::date)) AS canonical_current_pair,
    (SELECT count(*)=1 AND coalesce(bool_and(NOT enabled AND qa_client_id IS NULL AND project_ref='gjztkdwfmunnzhtvxrsu'),false)
      FROM private.cl360_release_v1) AS release_closed,
    (SELECT count(*)=3 AND coalesce(bool_and(relrowsecurity AND relforcerowsecurity),false) FROM pg_class
      WHERE relnamespace='private'::regnamespace AND relname IN ('cl360_release_v1','cl360_grant_v1','cl360_history_v1')) AS forced_rls,
    NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
      CROSS JOIN unnest(ARRAY['private.cl360_release_v1','private.cl360_grant_v1','private.cl360_history_v1']) t(table_name)
      WHERE has_table_privilege(r.role_name,t.table_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS private_tables_closed,
    NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)
      CROSS JOIN unnest(ARRAY['private.cl360_gateway_v1(text,jsonb)','public.iberfit_free_activity_v1(text,jsonb)']) f(fn)
      WHERE has_function_privilege(r.role_name,f.fn,'EXECUTE')) AS rpc_closed,
    (SELECT count(*) FROM private.cl360_grant_v1) AS consent_rows,
    (SELECT count(*) FROM private.cl360_history_v1) AS history_rows
)
SELECT *, coalesce(qa AND owners=1 AND coaches=1 AND service_organizations=1 AND active_services=1
  AND legacy_pair=1 AND other_legacy=0 AND canonical_active_total=1 AND canonical_current_pair=1
  AND release_closed AND forced_rls AND private_tables_closed AND rpc_closed AND consent_rows=0 AND history_rows=0,false)
  AS initial_pilot_preconditions_met
FROM metrics;
