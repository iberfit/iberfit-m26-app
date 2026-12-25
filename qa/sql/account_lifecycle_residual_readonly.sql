-- Read-only aggregate evidence. Historical candidates require review, not automatic deletion.
with candidates as (
 select distinct c.id from public.clients c
 join public.client_access_v26 a on a.client_id=c.id
 join auth.users u on u.id=a.auth_user_id
 where a.status='revocado' and u.deleted_at is not null
 and not exists (select 1 from public.client_access_v26 b where b.client_id=c.id and b.status<>'revocado')
), states as (
 select c.id,l.status as lifecycle_status,s.status as service_status
 from candidates c
 left join lateral (select status from public.iberfit_client_lifecycle_events e where e.client_id=c.id::text order by effective_at desc,revision desc,id desc limit 1) l on true
 left join lateral (select status from public.iberfit_training_service_events_v1 e where e.person_id=c.id order by effective_at desc,created_at desc,id desc limit 1) s on true
)
select count(*) as residual_candidates,
 count(*) filter (where lifecycle_status is null) as missing_lifecycle,
 count(*) filter (where service_status='active') as active_service,
 count(*) filter (where service_status='paused') as paused_service
from states;
