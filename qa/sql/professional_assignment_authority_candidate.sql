-- Candidate only: do not deploy as a migration.
-- Evaluate modern assignment authority using database state, not JWT role claims.
-- The caller supplies neither actor nor organization: both are resolved from
-- the existing single-organization application context contract.
-- Existing admin/client branches and legacy reconciliation remain separate gates.
select exists (
  select 1
  from public.iberfit_coach_client_assignments a
  join public.iberfit_organization_memberships m
    on m.organization_id=a.organization_id and m.user_id=a.coach_user_id
  join public.user_application_roles r
    on r.user_id=a.coach_user_id and r.role='coach' and r.active
  where a.coach_user_id=auth.uid()
    and a.organization_id='00000000-0000-4000-8000-000000000140'::uuid
    and a.client_id=$1::uuid::text
    and m.status='active'
    and a.status='active'
    and a.starts_at<=current_date
    and (a.ends_at is null or a.ends_at>=current_date)
) as candidate_coach_access;
