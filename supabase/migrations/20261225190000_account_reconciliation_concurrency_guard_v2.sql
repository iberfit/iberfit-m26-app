-- Repair only confirmed historical account decommissions with an orphaned active service.
-- Preserve all client records, historical events and shared access.
begin;
-- Explicit maintenance routine; deployment does not execute it.
create or replace function public.iberfit_reconcile_confirmed_account_decommission_v1()
returns integer language plpgsql security invoker set search_path='' as $repair$
declare r record; v_count integer:=0;
begin
 for r in
 select distinct on (s.organization_id,s.person_id) s.organization_id,s.person_id,m.actor_user_id,m.operation_id,s.id as service_event_id
 from public.iberfit_training_service_events_v1 s
 join public.client_access_v26 a on a.client_id=s.person_id
 join auth.users u on u.id=a.auth_user_id
 join public.iberfit_admin_mutation_receipts m
   on m.organization_id=s.organization_id
   and m.command_type='ADMIN_USUARIO_ELIMINAR'
   and m.result->>'targetUserId'=u.id::text
   and m.result->>'kind'='ack'
 where a.status='revocado' and u.deleted_at is not null
 and not exists(select 1 from public.client_access_v26 b where b.client_id=s.person_id and b.status is distinct from 'revocado')
 and not exists(select 1 from public.iberfit_client_lifecycle_events l where l.client_id=s.person_id::text)
 and s.status='active'
 and s.id=(select e.id from public.iberfit_training_service_events_v1 e where e.organization_id=s.organization_id and e.person_id=s.person_id order by e.effective_at desc,e.created_at desc,e.id desc limit 1)
 and s.effective_at < u.deleted_at
 and not exists(select 1 from public.iberfit_training_service_events_v1 e where e.person_id=s.person_id and e.organization_id<>s.organization_id)
 order by s.organization_id,s.person_id,m.operation_id
 loop
   perform 1 from public.clients where id=r.person_id for update;
   if not found then continue; end if;
   if exists(select 1 from public.client_access_v26 b where b.client_id=r.person_id and b.status is distinct from 'revocado') then continue; end if;
   if exists(select 1 from public.iberfit_client_lifecycle_events l where l.client_id=r.person_id::text) then continue; end if;
   -- Revalidate the exact service event after acquiring the client lock.
   if r.service_event_id is distinct from (
     select e.id
     from public.iberfit_training_service_events_v1 e
     where e.organization_id=r.organization_id
       and e.person_id=r.person_id
     order by e.effective_at desc,e.created_at desc,e.id desc
     limit 1
   ) then continue; end if;
   if exists(
     select 1
     from public.iberfit_training_service_events_v1 e
     where e.person_id=r.person_id
       and e.organization_id<>r.organization_id
   ) then continue; end if;
   insert into public.iberfit_training_service_events_v1(organization_id,person_id,status,reason,changed_by)
   values(r.organization_id,r.person_id,'ended','Reconciliación de baja de cuenta previamente confirmada',r.actor_user_id);
   insert into public.iberfit_client_lifecycle_events(organization_id,client_id,status,reason,changed_by)
   values(r.organization_id,r.person_id::text,'inactive','Reconciliación de baja de cuenta previamente confirmada',r.actor_user_id);
   v_count:=v_count+1;
 end loop;
 return v_count;
end
$repair$;
revoke all on function public.iberfit_reconcile_confirmed_account_decommission_v1() from public,anon,authenticated,service_role;
commit;
