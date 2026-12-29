-- QA only. Synthetic actors, people and identities; no external Auth call.
-- Execute together with candidate migrations in one transaction and roll back.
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


do $test$
declare
 actor uuid:=gen_random_uuid();
 org uuid:='00000000-0000-4000-8000-000000000140';
 sess uuid:=gen_random_uuid();
 target uuid;
 person uuid;
 email text;
 op text;
 command jsonb;
 result jsonb;
 scenario text;
 expected text;
 actual text;
 history_before integer;
 events_before integer;
 revision_before integer;
 changed boolean;
begin
 insert into auth.users(id,email,aud,role) values(actor,'qa-lifecycle-'||actor||'@example.invalid','authenticated','authenticated');
 insert into public.user_profiles(user_id,role,display_name) values(actor,'admin','QA lifecycle synthetic admin');
 insert into public.iberfit_organization_memberships(organization_id,user_id,status) values(org,actor,'active');
 insert into public.user_application_roles(user_id,role,active,granted_by) values(actor,'admin',true,actor),(actor,'coach',true,actor);
 insert into auth.sessions(id,user_id) values(sess,actor);
 insert into public.iberfit_email_privileged_assurance_v1(user_id,session_id,otp_session_id,origin,verified_at,expires_at)
 values(actor,sess,gen_random_uuid(),'https://m26-canary.iberfit.cl',now(),now()+interval '5 minutes');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',sess,'aal','aal1')::text,true);
 perform set_config('request.headers','{"origin":"https://m26-canary.iberfit.cl"}',true);
 foreach scenario in array array['active'] loop
   target:=gen_random_uuid();
   email:='qa-lifecycle-'||target||'@example.invalid';
   op:='qa-lifecycle-create-'||target;
   insert into auth.users(id,email,aud,role) values(target,email,'authenticated','authenticated');
   result:=public.iberfit_admin_execute_v14(jsonb_build_object('operationId',op,'type','ADMIN_CLIENTE_CREAR',
     'payload',jsonb_build_object('name','QA lifecycle synthetic person','email',email,'entryIntent',case when scenario='iri_only' then 'iri' else 'training' end,
       'initialAssessmentMode','iri','accessMode','internal','coachUserId',actor,'modality','Presencial','frequency','Dos sesiones semanales','objective','Evaluación y entrenamiento')));
   person:=(result->>'clientId')::uuid;
   if person is null then raise exception 'QA_CREATE_PERSON_FAILED'; end if;
   update public.client_access_v26 set auth_user_id=target,status=case when scenario='already_revoked' then 'revocado' else 'activo' end,updated_at=now()
    where client_id=person;
   if not found then raise exception 'QA_ACCESS_FIXTURE_MISSING'; end if;
   insert into public.user_profiles(user_id,role,client_id,display_name) values(target,'client',person,'QA lifecycle synthetic client');
   insert into public.iberfit_organization_memberships(organization_id,user_id,status) values(org,target,'active');
   insert into public.user_application_roles(user_id,role,active,granted_by) values(target,'client',true,actor);
   if scenario in ('paused','ended') then
     result:=public.iberfit_admin_execute_v14(jsonb_build_object('operationId','qa-service-'||target,'type','ADMIN_CLIENTE_CAMBIAR_SERVICIO','reason','QA initial service state','payload',jsonb_build_object('clientId',person,'status',scenario)));
     if result->>'trainingServiceStatus' is distinct from scenario then raise exception 'QA_SERVICE_PRECONDITION'; end if;
   end if;
   select count(*) into history_before from public.iri_assessments where client_id=person;
   if history_before<1 then raise exception 'QA_IRI_FIXTURE_MISSING'; end if;
   select count(*) into events_before from public.iberfit_training_service_events_v1 where person_id=person;
   if scenario='iri_only' and events_before<>0 then raise exception 'QA_IRI_ONLY_PRECONDITION'; end if;
   select revision into revision_before from public.iberfit_organization_memberships where user_id=target and organization_id=org;
   op:='qa-lifecycle-delete-'||target;
   command:=jsonb_build_object('operationId',op,'type','ADMIN_USUARIO_ELIMINAR','reason','QA synthetic decommission test',
     'baseRevision',revision_before,'payload',jsonb_build_object('userId',target,'confirmUserId',target,'confirmPhrase','ELIMINAR','confirmValue',email,'confirmAcknowledged',true));
   changed:=false;
   begin
     perform public.iberfit_admin_execute_v14(jsonb_set(command,'{baseRevision}',to_jsonb(revision_before+1)));
   exception when serialization_failure then changed:=true; end;
   if not changed then raise exception 'QA_STALE_REVISION_NOT_DENIED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_execute_v14(jsonb_set(command,'{payload,confirmValue}','"invalid@example.invalid"'));
   exception when invalid_parameter_value then changed:=true; end;
   if not changed then raise exception 'QA_CONFIRMATION_NOT_DENIED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_execute_v14(jsonb_set(command,'{payload,confirmAcknowledged}','false'));
   exception when invalid_parameter_value then changed:=true; end;
   if not changed then raise exception 'QA_ACKNOWLEDGEMENT_NOT_DENIED'; end if;
   result:=public.iberfit_admin_execute_v14(command);
   if result->>'kind' is distinct from 'ack' or result->>'authSoftDeleteRequired' is distinct from 'true'
       or result->>'targetUserId' is distinct from target::text then raise exception 'QA_DECOMMISSION_ACK_FAILED'; end if;
   if (result->>'clientAccessRevoked')::integer is distinct from (case when scenario='already_revoked' then 0 else 1 end) then raise exception 'QA_EXACT_REVOCATION_FAILED'; end if;


   -- Reproduce the historical legacy assignment explicitly.
   insert into public.client_assignments(
     client_id,coach_user_id,active
   )
   values(person,actor,true)
   on conflict(client_id,coach_user_id)
   do update set active=true;

   if not exists(
     select 1 from public.client_assignments
     where client_id=person and active
   ) then
     raise exception 'QA_LEGACY_RESIDUAL_NOT_REPRODUCED';
   end if;

   if not exists(
     select 1 from public.iberfit_coach_client_assignments
     where client_id=person::text
       and organization_id=org and status='active'
   ) then
     raise exception 'QA_CURRENT_RESIDUAL_NOT_REPRODUCED';
   end if;

   update auth.users set deleted_at=now() where id=target;

   perform set_config('qa.synthetic_person',person::text,true);
   perform set_config('qa.synthetic_history',history_before::text,true);

   raise notice 'HISTORICAL_INCONSISTENCY_REPRODUCED';

   expected:=case when scenario='iri_only' then null when scenario='already_revoked' then 'active' else 'ended' end;
   select status into actual from public.iberfit_training_service_events_v1 where person_id=person and organization_id=org order by effective_at desc,created_at desc,id desc limit 1;
   if actual is distinct from expected then raise exception 'QA_SERVICE_POSTCONDITION: %',scenario; end if;
   if scenario<>'already_revoked' and (select status from public.iberfit_client_lifecycle_events where client_id=person::text and organization_id=org order by effective_at desc,created_at desc,id desc limit 1) is distinct from 'inactive' then raise exception 'QA_ARCHIVE_FAILED: %',scenario; end if;
   if not exists(select 1 from public.clients where id=person) or (select count(*) from public.iri_assessments where client_id=person)<>history_before then raise exception 'QA_HISTORY_LOST'; end if;
   if exists(select 1 from public.user_profiles where user_id=target) or exists(select 1 from public.user_application_roles where user_id=target and active) or not exists(select 1 from public.iberfit_organization_memberships where user_id=target and organization_id=org and status='inactive') then raise exception 'QA_ACCOUNT_NOT_RETIRED'; end if;
   if (select count(*) from public.iberfit_training_service_events_v1 where person_id=person)<>events_before+(case when scenario in ('active','paused') then 1 else 0 end) then raise exception 'QA_FALSE_SERVICE_EVENT'; end if;
   result:=public.iberfit_admin_execute_v14(command);
   if result->>'kind' is distinct from 'duplicate' then raise exception 'QA_REPLAY_FAILED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_execute_v14(jsonb_set(command,'{reason}','"Changed reason unexpectedly"'));
   exception when invalid_parameter_value then changed:=true; end;
   if not changed then raise exception 'QA_CHANGED_REPLAY_NOT_DENIED'; end if;
   if scenario in ('active','paused') then
     changed:=false;
     begin
       perform public.iberfit_admin_execute_v14(jsonb_build_object('operationId','qa-stale-service-'||target,'type','ADMIN_CLIENTE_CAMBIAR_SERVICIO','reason','QA stale service change','payload',jsonb_build_object('clientId',person,'status','active','expectedStatus',scenario)));
     exception when serialization_failure then changed:=true; end;
     if not changed then raise exception 'QA_STALE_SERVICE_NOT_DENIED'; end if;
   end if;
   if (select count(*) from public.iberfit_admin_mutation_receipts where operation_id=op)<>1 then raise exception 'QA_DUPLICATE_RECEIPT'; end if;
   if (select count(*) from public.iberfit_training_service_events_v1 where person_id=person)<>events_before+(case when scenario in ('active','paused') then 1 else 0 end) then raise exception 'QA_DUPLICATE_EVENT'; end if;
 end loop;
end
$test$;
select 'ACCOUNT_DECOMMISSION_CANONICAL_QA_PASS' as certification;

-- Candidate only: rollback-only rehearsal, never a production activation.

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


do $verify$
declare
  p uuid := current_setting('qa.synthetic_person')::uuid;
  h integer := current_setting('qa.synthetic_history')::integer;
begin
  if exists(
    select 1 from public.client_assignments
    where client_id=p and active
  ) then
    raise exception 'HISTORICAL_LEGACY_REPAIR_FAILED';
  end if;

  if exists(
    select 1 from public.iberfit_coach_client_assignments
    where client_id=p::text and status='active'
  ) then
    raise exception 'HISTORICAL_CURRENT_REPAIR_FAILED';
  end if;

  if not exists(
    select 1 from public.clients where id=p
  ) then
    raise exception 'HISTORICAL_CLIENT_LOST';
  end if;

  if (
    select count(*) from public.iri_assessments
    where client_id=p
  ) <> h then
    raise exception 'HISTORICAL_IRI_LOST';
  end if;
end
$verify$;

select 'HISTORICAL_REPAIR_PASS' as certification;

create temporary table qa_repair_snapshot as
select
  (
    select jsonb_agg(to_jsonb(x) order by x.id)
    from public.iberfit_coach_client_assignments x
    where x.client_id=current_setting('qa.synthetic_person')
  ) as modern,
  (
    select jsonb_agg(to_jsonb(x) order by x.coach_user_id)
    from public.client_assignments x
    where x.client_id=current_setting('qa.synthetic_person')::uuid
  ) as legacy;

-- Candidate only: rollback-only rehearsal, never a production activation.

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


do $verify$
declare
  p uuid := current_setting('qa.synthetic_person')::uuid;
  h integer := current_setting('qa.synthetic_history')::integer;
begin
  if exists(
    select 1 from public.client_assignments
    where client_id=p and active
  ) then
    raise exception 'HISTORICAL_LEGACY_REPAIR_FAILED';
  end if;

  if exists(
    select 1 from public.iberfit_coach_client_assignments
    where client_id=p::text and status='active'
  ) then
    raise exception 'HISTORICAL_CURRENT_REPAIR_FAILED';
  end if;

  if not exists(
    select 1 from public.clients where id=p
  ) then
    raise exception 'HISTORICAL_CLIENT_LOST';
  end if;

  if (
    select count(*) from public.iri_assessments
    where client_id=p
  ) <> h then
    raise exception 'HISTORICAL_IRI_LOST';
  end if;
end
$verify$;


do $verify$
begin
  if exists(
    select 1 from qa_repair_snapshot s
    where s.modern is distinct from (
      select jsonb_agg(to_jsonb(x) order by x.id)
      from public.iberfit_coach_client_assignments x
      where x.client_id=current_setting('qa.synthetic_person')
    )
    or s.legacy is distinct from (
      select jsonb_agg(to_jsonb(x) order by x.coach_user_id)
      from public.client_assignments x
      where x.client_id=current_setting('qa.synthetic_person')::uuid
    )
  ) then
    raise exception 'HISTORICAL_REPAIR_NOT_IDEMPOTENT';
  end if;
end
$verify$;

select 'HISTORICAL_IDEMPOTENCE_PASS' as certification;
select 'CLIENT_AND_IRI_PRESERVED' as certification;
rollback;