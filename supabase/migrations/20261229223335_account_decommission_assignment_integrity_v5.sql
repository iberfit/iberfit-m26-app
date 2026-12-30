begin;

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

commit;
