-- Read-only regression guard; no personal identifiers in output.
begin read only;
select count(*) filter(where legacy_active or current_active) as inconsistent_confirmed_deletions,count(*) as confirmed_deleted_clients
from (
 select c.id,
 exists(select 1 from public.client_assignments x where x.client_id=c.id and x.active) legacy_active,
 exists(select 1 from public.iberfit_coach_client_assignments x where x.client_id::text=c.id::text and x.status='active') current_active
 from public.clients c
 where exists(select 1 from public.client_access_v26 a join auth.users u on u.id=a.auth_user_id where a.client_id=c.id and a.status='revocado' and u.deleted_at is not null)
 and not exists(select 1 from public.client_access_v26 a where a.client_id=c.id and a.status is distinct from 'revocado')
) s;
rollback;
