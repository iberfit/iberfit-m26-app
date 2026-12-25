-- IBERFIT Professional Excellence: aggregate, read-only preflight.
-- Run separately against the exact QA and PROD projects, never as a migration.
-- No identity, client identifier, token, row content or function body leaves the database.
with active_roles as (
  select user_id, lower(role::text) as role from public.user_profiles
  union
  select user_id, lower(role::text) as role from public.user_application_roles where active
), active_members as (
  select organization_id, user_id from public.iberfit_organization_memberships where status = 'active'
), team as (
  select distinct m.user_id from active_members m
  where exists (select 1 from active_roles r where r.user_id=m.user_id and r.role='coach')
    and not exists (select 1 from active_roles r where r.user_id=m.user_id and r.role='admin')
), business_current as (
  select distinct organization_id, coach_user_id, client_id
  from public.iberfit_coach_client_assignments
  where status='active' and starts_at<=current_date and (ends_at is null or ends_at>=current_date)
), legacy_current as (
  select distinct coach_user_id, client_id::text as client_id
  from public.client_assignments where active
), business_only as (
  select b.* from business_current b where not exists (
    select 1 from legacy_current l where l.coach_user_id=b.coach_user_id and l.client_id=b.client_id
  )
), legacy_only as (
  select l.* from legacy_current l where not exists (
    select 1 from business_current b where b.coach_user_id=l.coach_user_id and b.client_id=l.client_id
  )
), history_only as (
  select l.* from legacy_only l where exists (
    select 1 from public.iberfit_coach_client_assignments b
    where b.coach_user_id=l.coach_user_id and b.client_id=l.client_id and b.status='ended'
  )
), relations as (
  select c.oid, c.relrowsecurity from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
), guards as (
  select
    pg_catalog.pg_get_functiondef('private.is_assigned_coach(uuid)'::regprocedure) as assignment_guard,
    pg_catalog.pg_get_functiondef('public.iberfit_can_access_client_v26(uuid)'::regprocedure) as access_guard,
    pg_catalog.pg_get_functiondef('public.iberfit_application_context_v14()'::regprocedure) as context_guard
)
select jsonb_build_object(
  'schema', 'iberfit.professional-team-readiness.v1',
  'publicTables', (select count(*) from relations),
  'publicTablesWithoutRls', (select count(*) from relations where not relrowsecurity),
  'independentActiveCoaches', (select count(*) from team),
  'businessOnlyIndependentCoach', (select count(*) from business_only b where exists (select 1 from team t where t.user_id=b.coach_user_id)),
  'businessOnlyOtherRole', (select count(*) from business_only b where not exists (select 1 from team t where t.user_id=b.coach_user_id)),
  'legacyOnlyIndependentCoach', (select count(*) from legacy_only l where exists (select 1 from team t where t.user_id=l.coach_user_id)),
  'legacyOnlyOtherRole', (select count(*) from legacy_only l where not exists (select 1 from team t where t.user_id=l.coach_user_id)),
  'endedBusinessButLegacyActive', (select count(*) from history_only),
  'currentAssignmentsWithoutMembership', (select count(*) from business_current b where not exists (
    select 1 from active_members m where m.organization_id=b.organization_id and m.user_id=b.coach_user_id
  )),
  'assignmentHelperReferencesLegacy', (select position('public.client_assignments' in assignment_guard)>0 from guards),
  'accessHelperReferencesLegacy', (select position('public.client_assignments' in access_guard)>0 from guards),
  'contextReferencesBusinessAssignments', (select position('public.iberfit_coach_client_assignments' in context_guard)>0 from guards),
  'assignmentHelperReferencesTokenMetadata', (select position('app_metadata' in assignment_guard)>0 from guards)
) as evidence;
