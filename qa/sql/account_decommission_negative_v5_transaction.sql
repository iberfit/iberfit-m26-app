begin;

create temporary table qa_function_acl_before as
select proacl,proowner,prosecdef,proconfig
from pg_proc
where oid='public.iberfit_admin_decommission_user_v1(jsonb,jsonb)'::regprocedure;
-- Account Lifecycle Integrity V5.
-- Preserve existing privileged command and organization scope.
-- Close residual assignments without deleting people or IRI history.
create or replace function public.iberfit_admin_decommission_user_v1(p_command jsonb,p_context jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_result jsonb;
  v_service jsonb;
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_target uuid;
  v_client uuid;
  v_status text;
  v_count integer:=0;
  v_archived integer:=0;
  v_modern_closed integer:=0;
  v_legacy_closed integer:=0;
  v_rows integer:=0;
  v_operation text:=btrim(coalesce(p_command->>'operationId',''));
  v_hash text;
  v_receipt public.iberfit_admin_mutation_receipts%rowtype;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_org:=public.iberfit_admin_require_v14();
  if upper(btrim(coalesce(p_command->>'type',''))) is distinct from 'ADMIN_USUARIO_ELIMINAR'
     or p_command#>'{payload,confirmAcknowledged}' is distinct from 'true'::jsonb then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_ACK_REQUIRED' using errcode='22023';
  end if;
  if v_operation='' or char_length(v_operation)>200 then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_OPERATION_INVALID' using errcode='22023';
  end if;
  begin v_target:=(p_command->'payload'->>'userId')::uuid;
  exception when others then raise exception 'IBERFIT_ADMIN_USER_DELETE_TARGET_INVALID' using errcode='22023'; end;
  if v_target is null then raise exception 'IBERFIT_ADMIN_USER_DELETE_TARGET_INVALID' using errcode='22023'; end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to((p_command-'createdAt')::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(1781042602,pg_catalog.hashtext(v_operation));
  -- Bind and decommission serialize by Auth identity BEFORE either locks access.
  perform pg_catalog.pg_advisory_xact_lock(1781042603,pg_catalog.hashtext(v_target::text));
  select * into v_receipt from public.iberfit_admin_mutation_receipts where operation_id=v_operation;
  if found then
    if v_receipt.actor_user_id is distinct from v_actor
       or v_receipt.organization_id is distinct from v_org
       or v_receipt.command_type is distinct from 'ADMIN_USUARIO_ELIMINAR'
       or v_receipt.result->>'targetUserId' is distinct from v_target::text then
      raise exception 'IBERFIT_ADMIN_USER_DELETE_OPERATION_COLLISION' using errcode='23505';
    end if;
    if v_receipt.result ? 'accountLifecycleCommandHash'
       and v_receipt.result->>'accountLifecycleCommandHash' is distinct from v_hash then
      raise exception 'IBERFIT_ADMIN_USER_DELETE_OPERATION_PAYLOAD_CHANGED' using errcode='22023';
    end if;
    return (v_receipt.result-'accountLifecycleCommandHash'-'_revokedClientIds')||jsonb_build_object('kind','duplicate');
  end if;
  perform public.iberfit_assert_org_user_scope_v65e(v_org,v_target,false,null);
  perform public.iberfit_assert_global_role_mutation_scope_v65e(v_org,v_target);
  -- The binding RPC locks access before membership. Take the same access lock
  -- before the original command and validate scope before any revocation.
  -- Include already-revoked rows: a concurrent Admin prepare may otherwise
  -- reopen an invitation while the decommission receipt is being committed.
  for v_client in
    select a.client_id from public.client_access_v26 a
    where a.auth_user_id=v_target
    order by a.client_id for update
  loop
    perform public.iberfit_assert_client_org_scope_v65e(v_org,v_client::text);
  end loop;
  v_result:=public.iberfit_admin_decommission_user_v1_pre_lifecycle(p_command,p_context);
  if v_result->>'kind' is distinct from 'ack' then
    raise exception 'IBERFIT_DECOMMISSION_RECEIPT_INVALID';
  end if;
  if jsonb_typeof(v_result->'_revokedClientIds') is distinct from 'array'
     or jsonb_array_length(v_result->'_revokedClientIds') is distinct from (v_result->>'clientAccessRevoked')::integer then
    raise exception 'IBERFIT_DECOMMISSION_ACCESS_CAPTURE_INVALID';
  end if;
  for v_client in select value::uuid from jsonb_array_elements_text(v_result->'_revokedClientIds') order by value loop
    perform 1 from public.clients where id=v_client for update;
    if not found then raise exception 'IBERFIT_DECOMMISSION_CLIENT_MISSING'; end if;
    perform public.iberfit_assert_client_org_scope_v65e(v_org,v_client::text);
    if exists(select 1 from public.client_access_v26 b where b.client_id=v_client and b.status is distinct from 'revocado') then
      raise exception 'IBERFIT_DECOMMISSION_ACCESS_CHANGED' using errcode='40001';
    end if;
    if exists(select 1 from public.iberfit_training_service_events_v1 e where e.person_id=v_client and e.organization_id<>v_org) then
      raise exception 'IBERFIT_DECOMMISSION_CLIENT_MULTI_ORG' using errcode='42501';
    end if;
    select s.status into v_status from public.iberfit_training_service_events_v1 s
    where s.organization_id=v_org and s.person_id=v_client
    order by s.effective_at desc,s.created_at desc,s.id desc limit 1;
    if found then
      v_service:=public.iberfit_admin_set_training_service_v1(
        jsonb_build_object('type','ADMIN_CLIENTE_CAMBIAR_SERVICIO',
          'operationId','account-decommission:'||pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_operation||':'||v_client::text,'UTF8')),'hex'),
          'reason',left(btrim(p_command->>'reason'),500),
          'payload',jsonb_build_object('clientId',v_client,'status','ended')),
        public.iberfit_application_context_v14());
      if coalesce(v_service->>'kind','') not in ('ack','noop') then
        raise exception 'IBERFIT_DECOMMISSION_SERVICE_RECEIPT_INVALID';
      end if;
      if v_service->>'kind'='ack' then v_count:=v_count+1; end if;
    else
      -- IRI-only/lead: archive the operational lifecycle, never invent a training service.
      if (select e.status from public.iberfit_client_lifecycle_events e
          where e.organization_id=v_org and e.client_id=v_client::text
          order by e.effective_at desc,e.created_at desc,e.id desc limit 1) is distinct from 'inactive' then
        insert into public.iberfit_client_lifecycle_events(organization_id,client_id,status,reason,changed_by)
        values(v_org,v_client::text,'inactive',left(btrim(p_command->>'reason'),500),v_actor);
      end if;
    end if;
    if exists(select 1 from public.iberfit_coach_client_assignments x where x.client_id::text=v_client::text and x.organization_id<>v_org) then raise exception 'IBERFIT_DECOMMISSION_ASSIGNMENT_MULTI_ORG' using errcode='42501'; end if;
    update public.iberfit_coach_client_assignments set status='ended',ends_at=greatest(current_date,starts_at),ended_by=v_actor,reason='Account decommission',revision=revision+1,updated_at=now() where client_id::text=v_client::text and organization_id=v_org and status='active';
    get diagnostics v_rows=row_count;
    v_modern_closed:=v_modern_closed+v_rows;

    -- Fail closed when a legacy assignment has ambiguous scope.
    if exists(
      select 1
      from public.client_assignments a
      where a.client_id=v_client
        and a.active
        and (
          not exists(
            select 1
            from public.iberfit_organization_memberships m
            where m.user_id=a.coach_user_id
              and m.organization_id=v_org
          )
          or exists(
            select 1
            from public.iberfit_organization_memberships m
            where m.user_id=a.coach_user_id
              and m.organization_id<>v_org
          )
        )
    ) then
      raise exception 'IBERFIT_LEGACY_ASSIGNMENT_SCOPE_AMBIGUOUS'
        using errcode='42501';
    end if;

    if exists(
      select 1 from public.iberfit_conversation_threads t
      where t.client_id=v_client::text
        and t.organization_id<>v_org
      union all
      select 1 from public.iberfit_client_lifecycle_events e
      where e.client_id=v_client::text
        and e.organization_id<>v_org
      union all
      select 1 from public.iberfit_operational_tasks o
      where o.client_id=v_client::text
        and o.organization_id<>v_org
    ) then
      raise exception 'IBERFIT_CLIENT_MULTI_ORG_REVIEW_REQUIRED'
        using errcode='42501';
    end if;

    update public.client_assignments
    set active=false
    where client_id=v_client and active;
    get diagnostics v_rows=row_count;
    v_legacy_closed:=v_legacy_closed+v_rows;
    v_archived:=v_archived+1;
  end loop;
  v_result:=(v_result-'_revokedClientIds')||jsonb_build_object('clientServicesEnded',v_count,'clientLifecyclesArchived',v_archived,
      'clientModernAssignmentsClosed',v_modern_closed,
      'clientLegacyAssignmentsClosed',v_legacy_closed);
  update public.iberfit_admin_mutation_receipts set result=v_result||jsonb_build_object('accountLifecycleCommandHash',v_hash)
    where operation_id=v_operation and organization_id=v_org
      and actor_user_id=v_actor and command_type='ADMIN_USUARIO_ELIMINAR';
  if not found then raise exception 'IBERFIT_DECOMMISSION_RECEIPT_MISSING'; end if;
  return v_result;
end
$function$;


do $acl$
begin
  if exists(
    select 1 from qa_function_acl_before b
    cross join pg_proc p
    where p.oid='public.iberfit_admin_decommission_user_v1(jsonb,jsonb)'::regprocedure
      and (
        b.proacl is distinct from p.proacl
        or b.proowner is distinct from p.proowner
        or b.prosecdef is distinct from p.prosecdef
        or b.proconfig is distinct from p.proconfig
      )
  ) then
    raise exception 'QA_FUNCTION_SECURITY_CONTRACT_CHANGED';
  end if;
end
$acl$;

select 'FUNCTION_SECURITY_CONTRACT_PRESERVED' as certification;

-- QA only. Synthetic actors, people and identities; no external Auth call.
-- Execute together with candidate migrations in one transaction and roll back.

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
 ambiguous_coach uuid:=gen_random_uuid();
 before_state jsonb;
 after_state jsonb;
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
 insert into auth.users(id,email,aud,role)
 values(
   ambiguous_coach,
   'qa-ambiguous-'||ambiguous_coach||'@example.invalid',
   'authenticated',
   'authenticated'
 );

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
   -- Exercise both assignment generations before decommission.
   if scenario in ('active','paused','ended') then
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
       raise exception 'QA_LEGACY_PRECONDITION_FAILED';
     end if;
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

   -- Synthetic legacy assignment without verified organization.
   insert into public.client_assignments(
     client_id,coach_user_id,active
   )
   values(person,ambiguous_coach,true);

   select
 jsonb_build_object(
   'access',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.client_access_v26 a
     where a.client_id=person
   ),
   'legacy',(
     select jsonb_agg(to_jsonb(a) order by a.coach_user_id)
     from public.client_assignments a
     where a.client_id=person
   ),
   'modern',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_coach_client_assignments a
     where a.client_id=person::text
   ),
   'lifecycle',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_client_lifecycle_events a
     where a.client_id=person::text
   ),
   'service',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_training_service_events_v1 a
     where a.person_id=person
   ),
   'membership',(
     select jsonb_agg(to_jsonb(a) order by a.organization_id)
     from public.iberfit_organization_memberships a
     where a.user_id=target
   ),
   'roles',(
     select jsonb_agg(to_jsonb(a) order by a.role)
     from public.user_application_roles a
     where a.user_id=target
   ),
   'profile',(
     select jsonb_agg(to_jsonb(a))
     from public.user_profiles a
     where a.user_id=target
   ),
   'iri',(
     select count(*)
     from public.iri_assessments
     where client_id=person
   ),
   'receipt',(
     select jsonb_agg(to_jsonb(a))
     from public.iberfit_admin_mutation_receipts a
     where a.operation_id=op
   )
 )
 into before_state;

   changed:=false;

   begin
     perform public.iberfit_admin_execute_v14(command);
   exception when insufficient_privilege then
     if sqlerrm is distinct from
       'IBERFIT_LEGACY_ASSIGNMENT_SCOPE_AMBIGUOUS'
     then
       raise;
     end if;
     changed:=true;
   end;

   if not changed then
     raise exception 'QA_AMBIGUOUS_ASSIGNMENT_NOT_DENIED';
   end if;

   select
 jsonb_build_object(
   'access',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.client_access_v26 a
     where a.client_id=person
   ),
   'legacy',(
     select jsonb_agg(to_jsonb(a) order by a.coach_user_id)
     from public.client_assignments a
     where a.client_id=person
   ),
   'modern',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_coach_client_assignments a
     where a.client_id=person::text
   ),
   'lifecycle',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_client_lifecycle_events a
     where a.client_id=person::text
   ),
   'service',(
     select jsonb_agg(to_jsonb(a) order by a.id)
     from public.iberfit_training_service_events_v1 a
     where a.person_id=person
   ),
   'membership',(
     select jsonb_agg(to_jsonb(a) order by a.organization_id)
     from public.iberfit_organization_memberships a
     where a.user_id=target
   ),
   'roles',(
     select jsonb_agg(to_jsonb(a) order by a.role)
     from public.user_application_roles a
     where a.user_id=target
   ),
   'profile',(
     select jsonb_agg(to_jsonb(a))
     from public.user_profiles a
     where a.user_id=target
   ),
   'iri',(
     select count(*)
     from public.iri_assessments
     where client_id=person
   ),
   'receipt',(
     select jsonb_agg(to_jsonb(a))
     from public.iberfit_admin_mutation_receipts a
     where a.operation_id=op
   )
 )
 into after_state;

   if before_state is distinct from after_state then
     raise exception 'QA_PARTIAL_DECOMMISSION_DETECTED';
   end if;

   raise notice 'AMBIGUOUS_ASSIGNMENT_DENIED';
   raise notice 'ATOMIC_REJECTION_PRESERVED_STATE';

   -- Remove only the synthetic ambiguity.
   delete from public.client_assignments
   where client_id=person
     and coach_user_id=ambiguous_coach;

   result:=public.iberfit_admin_execute_v14(command);

   raise notice 'VALID_DECOMMISSION_AFTER_REJECTION';

   if result->>'kind' is distinct from 'ack' or result->>'authSoftDeleteRequired' is distinct from 'true'
       or result->>'targetUserId' is distinct from target::text then raise exception 'QA_DECOMMISSION_ACK_FAILED'; end if;
   if (result->>'clientAccessRevoked')::integer is distinct from (case when scenario='already_revoked' then 0 else 1 end) then raise exception 'QA_EXACT_REVOCATION_FAILED'; end if;
   if scenario in ('active','paused','ended') and (exists(select 1 from public.client_assignments where client_id=person and active) or exists(select 1 from public.iberfit_coach_client_assignments where client_id::text=person::text and organization_id=org and status='active')) then raise exception 'QA_DECOMMISSION_RESIDUAL_ASSIGNMENT: %',scenario; end if;
   if scenario in ('active','paused','ended') then
     if (result->>'clientLegacyAssignmentsClosed')::integer
          is distinct from 1 then
       raise exception 'QA_LEGACY_RECEIPT_INVALID: %',scenario;
     end if;

     if (result->>'clientModernAssignmentsClosed')::integer
          is null then
       raise exception 'QA_MODERN_RECEIPT_MISSING';
     end if;
   end if;

   if scenario='iri_only' and (
     exists(
       select 1 from public.client_assignments
       where client_id=person and active
     )
     or exists(
       select 1 from public.iberfit_coach_client_assignments
       where client_id=person::text
         and organization_id=org and status='active'
     )
   ) then
     raise exception 'QA_IRI_RESIDUAL_ASSIGNMENT';
   end if;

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
select 'ACCOUNT_DECOMMISSION_NEGATIVE_QA_PASS' as certification;
rollback;
