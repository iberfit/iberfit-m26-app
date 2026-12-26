-- Protected activation candidate. Do not deploy outside the certified account lifecycle activation lane.
-- Verified identical invitation definitions in hosted QA and PROD, 2026-12-25.
begin;
create function public.iberfit_account_invitation_v4_preflight() returns void language plpgsql security invoker set search_path='' as $guard$
begin
  if (select encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex') from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_bind_v26(uuid,uuid)')) is distinct from '7ece6f80b497eef250bf12f68ead58016b9472ab4d7f129f477388f18fbf1681' then
    raise exception 'ACCOUNT_INVITATION_BASELINE_DRIFT:iberfit_admin_client_invitation_bind_v26';
  end if;
  if (select encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex') from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_finalize_v26(uuid,text,text,text)')) is distinct from '32d829229b0530f580482447fa06fb8b9cb4c8545459840df5f31a557fabff83' then
    raise exception 'ACCOUNT_INVITATION_BASELINE_DRIFT:iberfit_admin_client_invitation_finalize_v26';
  end if;
  if (select encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex') from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_prepare_v26(uuid,text)')) is distinct from '97e96bde0ced4901b92563b0171a96603289e85f9e40e598059b74635291089b' then
    raise exception 'ACCOUNT_INVITATION_BASELINE_DRIFT:iberfit_admin_client_invitation_prepare_v26';
  end if;
end
$guard$;
revoke all on function public.iberfit_account_invitation_v4_preflight() from public,anon,authenticated,service_role;
select public.iberfit_account_invitation_v4_preflight();
-- Retain the owner-only preflight for catalog evidence; no API role has EXECUTE.

create function public.iberfit_account_invitation_identity_retired_v1(p_identity uuid)
returns boolean language sql stable security invoker set search_path='' as $retired$
  select p_identity is not null and (
    exists(select 1 from auth.users u where u.id=p_identity and u.deleted_at is not null)
    or exists(select 1 from public.iberfit_admin_mutation_receipts r
      where r.command_type='ADMIN_USUARIO_ELIMINAR'
        and r.result->>'targetUserId'=p_identity::text
        and r.result->>'membershipStatus'='inactive'
        and r.result->>'ok'='true')
  );
$retired$;
revoke all on function public.iberfit_account_invitation_identity_retired_v1(uuid) from public,anon,authenticated,service_role;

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
    v_archived:=v_archived+1;
  end loop;
  v_result:=(v_result-'_revokedClientIds')||jsonb_build_object('clientServicesEnded',v_count,'clientLifecyclesArchived',v_archived);
  update public.iberfit_admin_mutation_receipts set result=v_result||jsonb_build_object('accountLifecycleCommandHash',v_hash)
    where operation_id=v_operation and organization_id=v_org
      and actor_user_id=v_actor and command_type='ADMIN_USUARIO_ELIMINAR';
  if not found then raise exception 'IBERFIT_DECOMMISSION_RECEIPT_MISSING'; end if;
  return v_result;
end
$function$;


CREATE OR REPLACE FUNCTION public.iberfit_admin_client_invitation_bind_v26(p_client_id uuid, p_auth_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_context jsonb;
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_access public.client_access_v26%rowtype;
  v_auth_email text;
  v_role text;
  v_profile_client uuid;
  v_name text;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_context:=public.iberfit_application_context_v14();
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if not (
    coalesce(v_context->'roles','[]'::jsonb)?'admin'
    or (
      coalesce(v_context->'roles','[]'::jsonb)?'coach'
      and v_actor is not null and v_org is not null
      and exists (
        select 1 from public.iberfit_organization_memberships m
        where m.user_id=v_actor and m.organization_id=v_org and m.status='active'
      )
      and (
        exists (
          select 1 from public.client_assignments a
          where a.client_id=p_client_id and a.coach_user_id=v_actor and a.active=true
        ) or exists (
          select 1 from public.iberfit_coach_client_assignments a
          where a.client_id=p_client_id::text and a.coach_user_id=v_actor
            and a.organization_id=v_org and a.status='active'
            and a.starts_at<=current_date
            and (a.ends_at is null or a.ends_at>=current_date)
        )
      )
    )
  ) then raise exception 'V26_INVITE_ROLE_OR_CLIENT_SCOPE_FORBIDDEN' using errcode='42501'; end if;
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if v_org is null or v_actor is null or p_client_id is null or p_auth_user_id is null then raise exception 'V26_INVITE_BIND_CONTEXT_REQUIRED' using errcode='42501'; end if;
  perform public.iberfit_assert_client_org_scope_v65e(v_org,p_client_id::text);

  perform pg_catalog.pg_advisory_xact_lock(1781042603,pg_catalog.hashtext(p_auth_user_id::text));
  select * into v_access from public.client_access_v26 a where a.client_id=p_client_id for update;
  if not found then raise exception 'V26_INVITE_ACCESS_NOT_FOUND' using errcode='P0002'; end if;
  if public.iberfit_account_invitation_identity_retired_v1(v_access.auth_user_id) then
    raise exception 'V26_INVITE_ACCOUNT_RETIRED' using errcode='42501';
  end if;
  if public.iberfit_account_invitation_identity_retired_v1(p_auth_user_id) then
    raise exception 'V26_INVITE_ACCOUNT_RETIRED' using errcode='42501';
  end if;
  -- An invitation cannot silently replace an already linked Auth identity.
  if v_access.auth_user_id is not null and v_access.auth_user_id<>p_auth_user_id then
    raise exception 'V26_INVITE_IDENTITY_CONFLICT' using errcode='42501';
  end if;
  -- Scope and lifecycle can change between the prepare and bind RPCs.
  if coalesce(v_context->'roles','[]'::jsonb)?'coach'
    and not coalesce(v_context->'roles','[]'::jsonb)?'admin' then
    if v_access.status in ('suspendido','revocado') then
      raise exception 'V26_COACH_INVITE_ACCESS_REVOKED' using errcode='42501';
    end if;
    if nullif(lower(btrim(v_access.email)),'') is distinct from (
      select nullif(lower(btrim(i.email)),'')
      from public.client_intake_profiles i where i.client_id=p_client_id
    ) then
      raise exception 'V26_COACH_INVITE_CONTACT_DRIFT' using errcode='42501';
    end if;
  end if;
  select lower(btrim(u.email)) into v_auth_email from auth.users u where u.id=p_auth_user_id;
  if v_auth_email is null then raise exception 'V26_INVITE_AUTH_USER_NOT_FOUND' using errcode='P0002'; end if;
  if lower(btrim(coalesce(v_access.email,'')))<>v_auth_email then raise exception 'V26_INVITE_IDENTITY_EMAIL_MISMATCH' using errcode='42501'; end if;
  if exists(select 1 from public.client_access_v26 a where a.auth_user_id=p_auth_user_id and a.client_id<>p_client_id) then raise exception 'V26_INVITE_IDENTITY_ALREADY_LINKED' using errcode='42501'; end if;

  select lower(up.role::text),up.client_id into v_role,v_profile_client
  from public.user_profiles up where up.user_id=p_auth_user_id;
  if found then
    if v_role<>'client' or (v_profile_client is not null and v_profile_client<>p_client_id) then
      raise exception 'V26_INVITE_IDENTITY_CONFLICT' using errcode='42501';
    end if;
    update public.user_profiles set client_id=p_client_id where user_id=p_auth_user_id and client_id is distinct from p_client_id;
  else
    select c.name into v_name from public.clients c where c.id=p_client_id;
    insert into public.user_profiles(user_id,role,client_id,display_name)
    values(p_auth_user_id,'client'::public.iberfit_role,p_client_id,coalesce(nullif(btrim(v_name),''),v_auth_email));
  end if;

  insert into public.user_application_roles(user_id,role,active,granted_by)
  values(p_auth_user_id,'client',true,v_actor)
  on conflict(user_id,role) do update set active=true,granted_at=now(),granted_by=v_actor;

  insert into public.iberfit_organization_memberships(organization_id,user_id,status)
  values(v_org,p_auth_user_id,'active')
  on conflict(organization_id,user_id) do update set status='active',revision=public.iberfit_organization_memberships.revision+1,updated_at=now();

  update public.client_access_v26 set
    auth_user_id=p_auth_user_id,
    status=case when status='activo' then 'activo' else 'invitacion_pendiente' end,
    updated_at=now(),revision=revision+1
  where client_id=p_client_id returning * into v_access;

  return jsonb_build_object('ok',true,'clientId',p_client_id,'authUserId',p_auth_user_id,'email',v_auth_email,'accessStatus',v_access.status);
end
$function$;

CREATE OR REPLACE FUNCTION public.iberfit_admin_client_invitation_prepare_v26(p_client_id uuid, p_operation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_context jsonb;
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_op text:=btrim(coalesce(p_operation_id,''));
  v_access public.client_access_v26%rowtype;
  v_name text;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_context:=public.iberfit_application_context_v14();
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if not (
    coalesce(v_context->'roles','[]'::jsonb)?'admin'
    or (
      coalesce(v_context->'roles','[]'::jsonb)?'coach'
      and v_actor is not null and v_org is not null
      and exists (
        select 1 from public.iberfit_organization_memberships m
        where m.user_id=v_actor and m.organization_id=v_org and m.status='active'
      )
      and (
        exists (
          select 1 from public.client_assignments a
          where a.client_id=p_client_id and a.coach_user_id=v_actor and a.active=true
        ) or exists (
          select 1 from public.iberfit_coach_client_assignments a
          where a.client_id=p_client_id::text and a.coach_user_id=v_actor
            and a.organization_id=v_org and a.status='active'
            and a.starts_at<=current_date
            and (a.ends_at is null or a.ends_at>=current_date)
        )
      )
    )
  ) then raise exception 'V26_INVITE_ROLE_OR_CLIENT_SCOPE_FORBIDDEN' using errcode='42501'; end if;
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if v_org is null or v_actor is null then raise exception 'V26_INVITE_CONTEXT_REQUIRED' using errcode='42501'; end if;
  if p_client_id is null or v_op='' then raise exception 'V26_INVITE_PREPARE_INVALID' using errcode='22023'; end if;
  perform public.iberfit_assert_client_org_scope_v65e(v_org,p_client_id::text);

  select * into v_access from public.client_access_v26 a where a.client_id=p_client_id for update;
  if not found and coalesce(v_context->'roles','[]'::jsonb)?'coach' then
    insert into public.client_access_v26(client_id,email,status)
    select c.id,lower(btrim(i.email)),'invitacion_pendiente'
    from public.clients c join public.client_intake_profiles i on i.client_id=c.id
    where c.id=p_client_id and length(btrim(coalesce(i.email,'')))>=5
    on conflict(client_id) do nothing;
    select * into v_access from public.client_access_v26 a where a.client_id=p_client_id for update;
  end if;
  if not found then raise exception 'V26_INVITE_ACCESS_NOT_FOUND' using errcode='P0002'; end if;
  if public.iberfit_account_invitation_identity_retired_v1(v_access.auth_user_id) then
    raise exception 'V26_INVITE_ACCOUNT_RETIRED' using errcode='42501';
  end if;
  if coalesce(v_context->'roles','[]'::jsonb)?'coach'
    and not coalesce(v_context->'roles','[]'::jsonb)?'admin' then
    if v_access.status in ('suspendido','revocado') then
      raise exception 'V26_COACH_INVITE_ACCESS_REVOKED' using errcode='42501';
    end if;
    if nullif(lower(btrim(v_access.email)),'') is distinct from (
      select nullif(lower(btrim(i.email)),'')
      from public.client_intake_profiles i where i.client_id=p_client_id
    ) then
      raise exception 'V26_COACH_INVITE_CONTACT_DRIFT' using errcode='42501';
    end if;
  end if;
  select c.name into v_name from public.clients c where c.id=p_client_id;

  if v_access.status='activo' then
    return jsonb_build_object('ok',true,'shouldSend',false,'reason','already_active','clientId',p_client_id,'email',v_access.email,'name',v_name,'accessStatus',v_access.status,'deliveryStatus',v_access.invitation_delivery_status);
  end if;
  if v_access.last_invitation_operation_id=v_op and v_access.invitation_delivery_status in ('pending','sent') then
    return jsonb_build_object('ok',true,'shouldSend',false,'reason','operation_already_prepared','clientId',p_client_id,'email',v_access.email,'name',v_name,'accessStatus',v_access.status,'deliveryStatus',v_access.invitation_delivery_status);
  end if;
  if v_access.invitation_delivery_status='sent' and v_access.invitation_sent_at is not null then
    return jsonb_build_object('ok',true,'shouldSend',false,'reason','already_sent','clientId',p_client_id,'email',v_access.email,'name',v_name,'accessStatus',v_access.status,'deliveryStatus','sent');
  end if;

  if v_access.invitation_delivery_status='pending'
     and v_access.last_invitation_attempt_at>now()-interval '3 minutes'
     and v_access.last_invitation_operation_id is distinct from v_op then
    raise exception 'V26_INVITATION_RATE_LIMITED' using errcode='P0001';
  end if;
  update public.client_access_v26 set
    status='invitacion_pendiente',
    invitation_attempt_count=invitation_attempt_count+1,
    last_invitation_attempt_at=now(),
    invitation_delivery_status='pending',
    invitation_error_code=null,
    last_invitation_operation_id=v_op,
    updated_at=now(),revision=revision+1
  where client_id=p_client_id returning * into v_access;

  insert into public.iberfit_admin_audit_events(
    organization_id,event_type,actor_user_id,actor_application,entity_type,entity_id,summary,trace_id,revision
  ) values(v_org,'ADMIN_CLIENT_INVITATION_ATTEMPT',v_actor,case when coalesce(v_context->'roles','[]'::jsonb)?'admin' then 'admin' else 'coach' end,'client_access',p_client_id::text,'Intento de invitación alojada iniciado.',v_op,v_access.revision::integer);

  return jsonb_build_object('ok',true,'shouldSend',true,'clientId',p_client_id,'email',v_access.email,'name',v_name,'accessStatus',v_access.status,'deliveryStatus','pending','attemptCount',v_access.invitation_attempt_count);
end
$function$;

CREATE OR REPLACE FUNCTION public.iberfit_admin_client_invitation_finalize_v26(p_client_id uuid, p_operation_id text, p_delivery_status text, p_error_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_context jsonb;
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_status text:=lower(btrim(coalesce(p_delivery_status,'')));
  v_op text:=btrim(coalesce(p_operation_id,''));
  v_code text:=upper(regexp_replace(btrim(coalesce(p_error_code,'')),'[^A-Za-z0-9_:-]+','','g'));
  v_access public.client_access_v26%rowtype;
  v_summary text;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_context:=public.iberfit_application_context_v14();
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if not (
    coalesce(v_context->'roles','[]'::jsonb)?'admin'
    or (
      coalesce(v_context->'roles','[]'::jsonb)?'coach'
      and v_actor is not null and v_org is not null
      and exists (
        select 1 from public.iberfit_organization_memberships m
        where m.user_id=v_actor and m.organization_id=v_org and m.status='active'
      )
      and (
        exists (
          select 1 from public.client_assignments a
          where a.client_id=p_client_id and a.coach_user_id=v_actor and a.active=true
        ) or exists (
          select 1 from public.iberfit_coach_client_assignments a
          where a.client_id=p_client_id::text and a.coach_user_id=v_actor
            and a.organization_id=v_org and a.status='active'
            and a.starts_at<=current_date
            and (a.ends_at is null or a.ends_at>=current_date)
        )
      )
    )
  ) then raise exception 'V26_INVITE_ROLE_OR_CLIENT_SCOPE_FORBIDDEN' using errcode='42501'; end if;
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if v_org is null or v_actor is null then raise exception 'V26_INVITE_FINALIZE_CONTEXT_REQUIRED' using errcode='42501'; end if;
  if v_status not in ('sent','error') then raise exception 'V26_INVITE_DELIVERY_STATUS_INVALID' using errcode='22023'; end if;
  if v_op='' or length(v_op)>200 then
    raise exception 'V26_INVITATION_OPERATION_INVALID' using errcode='22023';
  end if;
  perform public.iberfit_assert_client_org_scope_v65e(v_org,p_client_id::text);

  -- Serialize all completions, including Admin. Reject stale operations
  -- and never downgrade a provider-accepted invitation to error.
  select * into v_access from public.client_access_v26 a
    where a.client_id=p_client_id for update;
  if not found then raise exception 'V26_INVITE_ACCESS_NOT_FOUND' using errcode='P0002'; end if;
  if public.iberfit_account_invitation_identity_retired_v1(v_access.auth_user_id) then
    raise exception 'V26_INVITE_ACCOUNT_RETIRED' using errcode='42501';
  end if;
  if v_access.last_invitation_operation_id is distinct from v_op then
    raise exception 'V26_INVITATION_OPERATION_STALE' using errcode='42501';
  end if;
  if v_access.invitation_delivery_status is distinct from 'pending' then
    if v_access.invitation_delivery_status = v_status then
      return jsonb_build_object('ok',true,'clientId',p_client_id,
        'accessStatus',v_access.status,'deliveryStatus',v_status,
        'attemptCount',v_access.invitation_attempt_count,
        'lastAttemptAt',v_access.last_invitation_attempt_at,
        'sentAt',v_access.invitation_sent_at,'errorCode',v_access.invitation_error_code,
        'activatedAt',v_access.activated_at);
    end if;
    raise exception 'V26_INVITATION_DELIVERY_TRANSITION_DENIED' using errcode='42501';
  end if;
  -- Recheck lifecycle at final delivery; an Admin may revoke while email is sent.
  if coalesce(v_context->'roles','[]'::jsonb)?'coach'
     and not coalesce(v_context->'roles','[]'::jsonb)?'admin' then
    if v_access.status in ('suspendido','revocado') then
      raise exception 'V26_COACH_INVITE_ACCESS_REVOKED' using errcode='42501';
    end if;
  end if;
  update public.client_access_v26 set
    invitation_delivery_status=v_status,
    invitation_sent_at=case when v_status='sent' then coalesce(invitation_sent_at,now()) else invitation_sent_at end,
    invitation_error_code=case when v_status='error' then left(coalesce(nullif(v_code,''),'INVITATION_SEND_FAILED'),100) else null end,
    updated_at=now(),revision=revision+1
  where client_id=p_client_id
    and last_invitation_operation_id=v_op
    and invitation_delivery_status='pending'
  returning * into v_access;
  if not found then raise exception 'V26_INVITE_ACCESS_NOT_FOUND' using errcode='P0002'; end if;

  v_summary:=case when v_status='sent' then 'Invitación alojada aceptada por el proveedor de autenticación.' else 'La invitación no pudo entregarse; el cliente permanece creado y pendiente.' end;
  insert into public.iberfit_admin_audit_events(
    organization_id,event_type,actor_user_id,actor_application,entity_type,entity_id,summary,trace_id,revision
  ) values(v_org,case when v_status='sent' then 'ADMIN_CLIENT_INVITATION_SENT' else 'ADMIN_CLIENT_INVITATION_ERROR' end,v_actor,case when coalesce(v_context->'roles','[]'::jsonb)?'admin' then 'admin' else 'coach' end,'client_access',p_client_id::text,v_summary,btrim(coalesce(p_operation_id,'')),v_access.revision::integer);

  return jsonb_build_object('ok',true,'clientId',p_client_id,'accessStatus',v_access.status,'deliveryStatus',v_status,'attemptCount',v_access.invitation_attempt_count,'lastAttemptAt',v_access.last_invitation_attempt_at,'sentAt',v_access.invitation_sent_at,'errorCode',v_access.invitation_error_code,'activatedAt',v_access.activated_at);
end
$function$;

commit;
