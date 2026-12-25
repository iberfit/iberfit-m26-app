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
select count(*) as candidate_count
from public.clients c
where exists (
 select 1 from public.client_access_v26 a join auth.users u on u.id=a.auth_user_id
 where a.client_id=c.id and a.status='revocado' and u.deleted_at is not null
)
and not exists(select 1 from public.client_access_v26 a where a.client_id=c.id and a.status is distinct from 'revocado')
and not exists(select 1 from public.iberfit_client_lifecycle_events l where l.client_id=c.id::text);
rollback;
