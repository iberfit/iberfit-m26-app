begin;

set local lock_timeout='5s';

lock table
 public.client_access_v26,
 public.clients,
 public.client_assignments,
 public.iberfit_coach_client_assignments,
 public.iberfit_client_lifecycle_events,
 public.iberfit_training_service_events_v1,
 public.iberfit_organization_memberships,
 public.iberfit_conversation_threads,
 public.iberfit_operational_tasks,
 public.iberfit_admin_mutation_receipts
in share row exclusive mode;

do $$
declare
 r record;
 n integer;
 m integer;
 identity_id uuid;
begin
 for r in
 select distinct on (c.id)
 c.id,
 receipt.organization_id,
 receipt.actor_user_id,
 receipt.operation_id,
 u.id as auth_user_id
 from public.clients c
 join public.client_access_v26 a on a.client_id=c.id
 join auth.users u on u.id=a.auth_user_id
 join public.iberfit_admin_mutation_receipts receipt on receipt.command_type='ADMIN_USUARIO_ELIMINAR' and receipt.result->>'targetUserId'=u.id::text and receipt.result->>'kind'='ack'
 where a.status='revocado' and u.deleted_at is not null
 and not exists(select 1 from public.client_access_v26 b where b.client_id=c.id and b.status is distinct from 'revocado')
 and (select l.status from public.iberfit_client_lifecycle_events l where l.client_id=c.id::text and l.organization_id=receipt.organization_id order by l.effective_at desc,l.created_at desc,l.id desc limit 1)='inactive'
 and (select s.status from public.iberfit_training_service_events_v1 s where s.person_id=c.id and s.organization_id=receipt.organization_id order by s.effective_at desc,s.created_at desc,s.id desc limit 1)='ended'
 order by c.id,receipt.created_at desc,receipt.operation_id
 loop

 -- Serialize against account binding and decommission.
 for identity_id in
   select distinct a.auth_user_id
   from public.client_access_v26 a
   where a.client_id=r.id
     and a.auth_user_id is not null
   order by a.auth_user_id
 loop
   perform pg_catalog.pg_advisory_xact_lock(
     1781042603,
     pg_catalog.hashtext(identity_id::text)
   );
 end loop;

 perform 1
 from public.client_access_v26
 where client_id=r.id
 order by id
 for update;

 perform 1 from public.clients
 where id=r.id for update;

 if not found then
   raise exception 'HISTORICAL_CLIENT_CHANGED';
 end if;

 -- Revalidate the exact deletion receipt and retired identity.
 if not exists(
   select 1
   from public.client_access_v26 a
   join auth.users u on u.id=a.auth_user_id
   join public.iberfit_admin_mutation_receipts receipt
     on receipt.operation_id=r.operation_id
   where a.client_id=r.id
     and a.status='revocado'
     and u.id=r.auth_user_id
     and u.deleted_at is not null
     and receipt.organization_id=r.organization_id
     and receipt.actor_user_id=r.actor_user_id
     and receipt.command_type='ADMIN_USUARIO_ELIMINAR'
     and receipt.result->>'kind'='ack'
     and receipt.result->>'targetUserId'=u.id::text
 ) then
   raise exception 'HISTORICAL_RECEIPT_CHANGED'
     using errcode='40001';
 end if;

 if (
   select l.status
   from public.iberfit_client_lifecycle_events l
   where l.client_id=r.id::text
     and l.organization_id=r.organization_id
   order by l.effective_at desc,l.created_at desc,l.id desc
   limit 1
 ) is distinct from 'inactive' then
   raise exception 'HISTORICAL_LIFECYCLE_CHANGED'
     using errcode='40001';
 end if;

 if (
   select s.status
   from public.iberfit_training_service_events_v1 s
   where s.person_id=r.id
     and s.organization_id=r.organization_id
   order by s.effective_at desc,s.created_at desc,s.id desc
   limit 1
 ) is distinct from 'ended' then
   raise exception 'HISTORICAL_SERVICE_CHANGED'
     using errcode='40001';
 end if;

 if exists(
   select 1
   from public.iberfit_training_service_events_v1 s
   where s.person_id=r.id
     and s.organization_id<>r.organization_id
 ) then
   raise exception 'HISTORICAL_SERVICE_MULTI_ORG'
     using errcode='42501';
 end if;
 if exists(select 1 from public.client_access_v26 b where b.client_id=r.id and b.status is distinct from 'revocado') then raise exception 'ACCESS_CHANGED'; end if;
 if exists(select 1 from public.iberfit_coach_client_assignments x where x.client_id::text=r.id::text and x.organization_id<>r.organization_id) then raise exception 'MULTI_ORG_REVIEW_REQUIRED'; end if;
 update public.iberfit_coach_client_assignments set status='ended',ends_at=greatest(current_date,starts_at),ended_by=r.actor_user_id,reason='Confirmed account decommission reconciliation',revision=revision+1,updated_at=now() where client_id::text=r.id::text and organization_id=r.organization_id and status='active';
 get diagnostics n=row_count;

    -- Fail closed when a legacy assignment has ambiguous scope.
    if exists(
      select 1
      from public.client_assignments a
      where a.client_id=r.id
        and a.active
        and (
          not exists(
            select 1
            from public.iberfit_organization_memberships m
            where m.user_id=a.coach_user_id
              and m.organization_id=r.organization_id
          )
          or exists(
            select 1
            from public.iberfit_organization_memberships m
            where m.user_id=a.coach_user_id
              and m.organization_id<>r.organization_id
          )
        )
    ) then
      raise exception 'IBERFIT_LEGACY_ASSIGNMENT_SCOPE_AMBIGUOUS'
        using errcode='42501';
    end if;

    if exists(
      select 1 from public.iberfit_conversation_threads t
      where t.client_id=r.id::text
        and t.organization_id<>r.organization_id
      union all
      select 1 from public.iberfit_client_lifecycle_events e
      where e.client_id=r.id::text
        and e.organization_id<>r.organization_id
      union all
      select 1 from public.iberfit_operational_tasks o
      where o.client_id=r.id::text
        and o.organization_id<>r.organization_id
    ) then
      raise exception 'IBERFIT_CLIENT_MULTI_ORG_REVIEW_REQUIRED'
        using errcode='42501';
    end if;

update public.client_assignments set active=false where client_id=r.id and active;
 get diagnostics m=row_count;
 if n>0 or m>0 then
   raise notice 'HISTORICAL_RECONCILIATION current=% legacy=%',n,m;
 else
   raise notice 'HISTORICAL_RECONCILIATION_NOOP';
 end if;
 end loop;
end $$;
rollback;
