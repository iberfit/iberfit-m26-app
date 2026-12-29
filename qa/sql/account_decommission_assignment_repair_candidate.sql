-- Candidate only: rollback-only rehearsal, never a production activation.
begin;
do $$
declare r record; n integer; m integer;
begin
 for r in
 select distinct c.id, a.organization_id, receipt.actor_user_id
 from public.clients c
 join public.client_access_v26 a on a.client_id=c.id
 join auth.users u on u.id=a.auth_user_id
 join public.iberfit_admin_mutation_receipts receipt on receipt.organization_id=a.organization_id and receipt.command_type='ADMIN_USUARIO_ELIMINAR' and receipt.result->>'targetUserId'=u.id::text and receipt.result->>'kind'='ack'
 where a.status='revocado' and u.deleted_at is not null
 and not exists(select 1 from public.client_access_v26 b where b.client_id=c.id and b.status is distinct from 'revocado')
 and (select l.status from public.iberfit_client_lifecycle_events l where l.client_id=c.id::text and l.organization_id=a.organization_id order by l.effective_at desc,l.created_at desc,l.id desc limit 1)='inactive'
 and (select s.status from public.iberfit_training_service_events_v1 s where s.person_id=c.id and s.organization_id=a.organization_id order by s.effective_at desc,s.created_at desc,s.id desc limit 1)='ended'
 loop
 perform 1 from public.clients where id=r.id for update;
 if exists(select 1 from public.client_access_v26 b where b.client_id=r.id and b.status is distinct from 'revocado') then raise exception 'ACCESS_CHANGED'; end if;
 if exists(select 1 from public.iberfit_coach_client_assignments x where x.client_id::text=r.id::text and x.organization_id<>r.organization_id) then raise exception 'MULTI_ORG_REVIEW_REQUIRED'; end if;
 update public.iberfit_coach_client_assignments set status='ended',ends_at=greatest(current_date,starts_at),ended_by=r.actor_user_id,reason='Confirmed account decommission reconciliation',revision=revision+1,updated_at=now() where client_id::text=r.id::text and organization_id=r.organization_id and status='active';
 get diagnostics n=row_count;
 update public.client_assignments set active=false where client_id=r.id and active;
 get diagnostics m=row_count;
 raise notice 'candidate current=% legacy=%',n,m;
 end loop;
end $$;
rollback;
