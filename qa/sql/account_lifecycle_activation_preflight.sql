-- Run separately in QA and PROD; no mutations or customer identifiers.
begin transaction read only;
select current_database() as database_name,
       current_setting('server_version_num') as server_version;
select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       md5(pg_get_functiondef(p.oid)) as definition_fingerprint,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in (
 'iberfit_admin_decommission_user_v1',
 'iberfit_admin_decommission_user_v1_pre_lifecycle',
 'iberfit_admin_set_training_service_v1',
 'iberfit_reconcile_confirmed_account_decommission_v1',
 'iberfit_admin_execute_v14')
order by p.proname,arguments;
-- Exact candidate predicate of the existing historical reconciliation routine.
select count(*) as candidate_count from (
 select distinct s.organization_id,s.person_id
 from public.iberfit_training_service_events_v1 s
 join public.client_access_v26 a on a.client_id=s.person_id
 join auth.users u on u.id=a.auth_user_id
 join public.iberfit_admin_mutation_receipts m on m.organization_id=s.organization_id
   and m.command_type='ADMIN_USUARIO_ELIMINAR'
   and m.result->>'targetUserId'=u.id::text and m.result->>'kind'='ack'
 where a.status='revocado' and u.deleted_at is not null
 and not exists(select 1 from public.client_access_v26 b where b.client_id=s.person_id and b.status is distinct from 'revocado')
 and not exists(select 1 from public.iberfit_client_lifecycle_events l where l.client_id=s.person_id::text)
 and s.status='active'
 and s.id=(select e.id from public.iberfit_training_service_events_v1 e where e.organization_id=s.organization_id and e.person_id=s.person_id order by e.effective_at desc,e.created_at desc,e.id desc limit 1)
 and s.effective_at<u.deleted_at
 and not exists(select 1 from public.iberfit_training_service_events_v1 e where e.person_id=s.person_id and e.organization_id<>s.organization_id)
) candidate;
select exists(select 1 from pg_catalog.pg_attribute where attrelid='public.client_intake_profiles'::regclass
 and attname='auth_user_id' and not attisdropped and atttypid='uuid'::regtype) as legacy_intake_identity_column;
rollback;
