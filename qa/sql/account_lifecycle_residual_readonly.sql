-- Read-only evidence; never deletes or exposes client identifiers.
-- A candidate is not necessarily an invalid historical record.
select count(distinct c.id) as residual_candidates
from public.clients c
join public.client_access_v26 a on a.client_id=c.id
join auth.users u on u.id=a.auth_user_id
where a.status='revocado' and u.deleted_at is not null
and not exists (select 1 from public.client_access_v26 b where b.client_id=c.id and b.status<>'revocado');
