-- Read-only prerequisite inventory. No user rows, secrets, grants or DDL.
-- Run against the explicitly selected QA project only; this does not certify RLS.
SELECT public.iberfit_environment()->>'environment' AS environment,
  to_regnamespace('private') IS NOT NULL AS private_schema,
  to_regclass('auth.sessions') IS NOT NULL AS auth_sessions,
  to_regclass('public.clients') IS NOT NULL AS clients,
  to_regclass('public.user_profiles') IS NOT NULL AS user_profiles,
  to_regclass('public.client_access_v26') IS NOT NULL AS client_access,
  to_regclass('public.m26_canary_clients_v26') IS NOT NULL AS canary_clients,
  to_regclass('public.iberfit_coach_client_assignments') IS NOT NULL AS coach_assignments,
  to_regclass('public.client_assignments') IS NOT NULL AS client_assignments,
  to_regprocedure('public.iberfit_client_id()') IS NOT NULL AS client_id_fn,
  to_regprocedure('public.iberfit_require_privileged_assurance_v65d()') IS NOT NULL AS assurance_fn,
  to_regprocedure('public.is_assigned_coach(uuid)') IS NOT NULL AS coach_fn,
  to_regprocedure('public.iberfit_free_activity_v1(text,jsonb)') IS NOT NULL AS free_activity_rpc,
  to_regclass('private.cl360_release_v1') IS NOT NULL AS release_gate,
  to_regclass('private.cl360_grant_v1') IS NOT NULL AS consent_table,
  to_regclass('private.cl360_history_v1') IS NOT NULL AS history_table;
