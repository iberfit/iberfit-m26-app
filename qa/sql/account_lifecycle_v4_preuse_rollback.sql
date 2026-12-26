-- PRE-USE ONLY. Never run after accepting business mutations. No historical
-- rows are restored or removed by this schema rollback. Protected approval required.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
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

  select * into v_access from public.client_access_v26 a where a.client_id=p_client_id for update;
  if not found then raise exception 'V26_INVITE_ACCESS_NOT_FOUND' using errcode='P0002'; end if;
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
drop function public.iberfit_account_invitation_v4_preflight() restrict;
drop function public.iberfit_account_invitation_identity_retired_v1(uuid) restrict;
-- PRE-USE ONLY: restore exact hosted originals after the exact-capture migration.
-- Do not run if candidate operations were accepted. Operator must validate the
-- protected release's usage/receipt boundary before starting this transaction.

set local lock_timeout='5s';
set local statement_timeout='30s';
drop function public.iberfit_reconcile_confirmed_account_decommission_v1() restrict;
drop function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) restrict;
alter function public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)
 rename to iberfit_admin_decommission_user_v1;
CREATE OR REPLACE FUNCTION public.iberfit_admin_decommission_user_v1(p_command jsonb, p_context jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_operation text:=btrim(coalesce(p_command->>'operationId',''));
  v_type text:=upper(btrim(coalesce(p_command->>'type','')));
  v_reason text:=btrim(coalesce(p_command->>'reason',''));
  v_payload jsonb:=coalesce(p_command->'payload','{}'::jsonb);
  v_existing jsonb;
  v_target uuid;
  v_confirm_target uuid;
  v_confirm_value text:=btrim(coalesce(v_payload->>'confirmValue',''));
  v_confirm_phrase text:=upper(btrim(coalesce(v_payload->>'confirmPhrase','')));
  v_email text;
  v_expected text;
  v_base integer:=coalesce((p_command->>'baseRevision')::integer,0);
  v_current_revision integer;
  v_current_status text;
  v_is_admin boolean:=false;
  v_rows integer:=0;
  v_assignments_ended integer:=0;
  v_legacy_assignments_disabled integer:=0;
  v_threads_closed integer:=0;
  v_availability_disabled integer:=0;
  v_access_revoked integer:=0;
  v_intake_detached integer:=0;
  v_roles_revoked integer:=0;
  v_webauthn_revoked integer:=0;
  v_assurance_revoked integer:=0;
  v_preview_removed integer:=0;
  v_audit_id uuid;
  v_result jsonb;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_org:=public.iberfit_admin_require_v14();

  if v_actor is null then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_AUTH_REQUIRED' using errcode='42501';
  end if;
  if v_type<>'ADMIN_USUARIO_ELIMINAR' then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_COMMAND_INVALID' using errcode='22023';
  end if;
  if v_operation='' then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_OPERATION_INVALID' using errcode='22023';
  end if;
  if char_length(v_reason)<8 then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_REASON_REQUIRED' using errcode='22023';
  end if;

  select result
    into v_existing
  from public.iberfit_admin_mutation_receipts
  where operation_id=v_operation
    and actor_user_id=v_actor
    and command_type=v_type;
  if v_existing is not null then
    return v_existing||jsonb_build_object('kind','duplicate');
  end if;
  if exists(select 1 from public.iberfit_admin_mutation_receipts where operation_id=v_operation) then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_OPERATION_COLLISION' using errcode='23505';
  end if;

  begin
    v_target:=(v_payload->>'userId')::uuid;
    v_confirm_target:=(v_payload->>'confirmUserId')::uuid;
  exception when others then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_TARGET_INVALID' using errcode='22023';
  end;

  if v_target is null
     or v_confirm_target is distinct from v_target
     or v_confirm_phrase<>'ELIMINAR' then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_CONFIRMATION_INVALID' using errcode='22023';
  end if;
  if v_target=v_actor then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_SELF_FORBIDDEN' using errcode='42501';
  end if;

  perform public.iberfit_assert_org_user_scope_v65e(v_org,v_target,false,null);
  perform public.iberfit_assert_global_role_mutation_scope_v65e(v_org,v_target);

  select m.revision,m.status
    into v_current_revision,v_current_status
  from public.iberfit_organization_memberships m
  where m.organization_id=v_org and m.user_id=v_target
  for update;
  if not found then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_NOT_FOUND' using errcode='P0002';
  end if;
  if v_base<1 or v_current_revision<>v_base then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_REVISION_CONFLICT' using errcode='40001';
  end if;

  select nullif(lower(btrim(u.email)),'')
    into v_email
  from auth.users u
  where u.id=v_target;
  if not found then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_AUTH_NOT_FOUND' using errcode='P0002';
  end if;

  v_expected:=coalesce(v_email,v_target::text);
  if lower(v_confirm_value)<>lower(v_expected) then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_CONFIRMATION_INVALID' using errcode='22023';
  end if;

  select exists(
    select 1 from public.user_application_roles r
    where r.user_id=v_target and r.role='admin' and r.active=true
  ) into v_is_admin;

  if v_is_admin and (
    select count(*)
    from public.user_application_roles r
    join public.iberfit_organization_memberships m on m.user_id=r.user_id
    where r.role='admin'
      and r.active=true
      and m.organization_id=v_org
      and m.status='active'
  )<=1 then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_LAST_ADMIN_PROTECTED' using errcode='42501';
  end if;

  update public.iberfit_coach_client_assignments
  set status='ended',
      ends_at=greatest(current_date,starts_at),
      ended_by=v_actor,
      reason=left(concat('Baja de cuenta: ',v_reason),500),
      revision=revision+1,
      updated_at=now()
  where organization_id=v_org
    and coach_user_id=v_target
    and status='active';
  get diagnostics v_assignments_ended=row_count;

  update public.client_assignments
  set active=false
  where coach_user_id=v_target and active=true;
  get diagnostics v_legacy_assignments_disabled=row_count;

  update public.iberfit_conversation_threads
  set status='closed',revision=revision+1,updated_at=now()
  where organization_id=v_org
    and coach_user_id=v_target
    and status='active';
  get diagnostics v_threads_closed=row_count;

  update public.coach_availability_v26
  set active=false,revision=revision+1,updated_at=now()
  where coach_user_id=v_target and active=true;
  get diagnostics v_availability_disabled=row_count;

  update public.client_access_v26
  set status='revocado',
      closed_at=coalesce(closed_at,now()),
      close_reason=left(v_reason,500),
      revision=revision+1,
      updated_at=now()
  where auth_user_id=v_target
    and status<>'revocado';
  get diagnostics v_access_revoked=row_count;

  update public.client_intake_profiles
  set auth_user_id=null
  where auth_user_id=v_target;
  get diagnostics v_intake_detached=row_count;

  delete from public.preview_sessions where user_id=v_target;
  get diagnostics v_rows=row_count;
  v_preview_removed:=v_preview_removed+coalesce(v_rows,0);

  delete from public.preview_access where user_id=v_target;
  get diagnostics v_rows=row_count;
  v_preview_removed:=v_preview_removed+coalesce(v_rows,0);

  delete from public.iberfit_webauthn_challenges_v1 where user_id=v_target;

  update public.iberfit_webauthn_credentials_v1
  set revoked_at=coalesce(revoked_at,now())
  where user_id=v_target and revoked_at is null;
  get diagnostics v_webauthn_revoked=row_count;

  update public.iberfit_privileged_assurance_v1
  set revoked_at=coalesce(revoked_at,now())
  where user_id=v_target and revoked_at is null;
  get diagnostics v_rows=row_count;
  v_assurance_revoked:=v_assurance_revoked+coalesce(v_rows,0);

  update public.iberfit_email_privileged_assurance_v1
  set revoked_at=coalesce(revoked_at,now())
  where user_id=v_target and revoked_at is null;
  get diagnostics v_rows=row_count;
  v_assurance_revoked:=v_assurance_revoked+coalesce(v_rows,0);

  update public.user_application_roles
  set active=false,granted_at=now(),granted_by=v_actor
  where user_id=v_target and active=true;
  get diagnostics v_roles_revoked=row_count;

  delete from public.user_profiles where user_id=v_target;

  update public.iberfit_organization_memberships
  set status='inactive',revision=revision+1,updated_at=now()
  where organization_id=v_org and user_id=v_target and revision=v_current_revision
  returning revision into v_current_revision;
  if not found then
    raise exception 'IBERFIT_ADMIN_USER_DELETE_REVISION_CONFLICT' using errcode='40001';
  end if;

  insert into public.iberfit_admin_audit_events(
    organization_id,event_type,actor_user_id,actor_application,
    entity_type,entity_id,summary,trace_id,revision
  )
  values(
    v_org,v_type,v_actor,'admin','auth_user',v_target::text,
    concat(
      'Cuenta dada de baja por ADMIN. Motivo: ',left(v_reason,240),
      '. Asignaciones finalizadas: ',v_assignments_ended,
      '. Asignaciones legacy desactivadas: ',v_legacy_assignments_disabled,
      '. Conversaciones cerradas: ',v_threads_closed,
      '. Disponibilidades desactivadas: ',v_availability_disabled,
      '. Accesos Cliente revocados: ',v_access_revoked,
      '. Roles revocados: ',v_roles_revoked,
      '. Credenciales WebAuthn revocadas: ',v_webauthn_revoked,
      '. Assurance revocadas: ',v_assurance_revoked,
      '. La identidad Auth queda pendiente de soft-delete server-side.'
    ),
    v_operation,v_current_revision
  )
  returning id into v_audit_id;

  v_result:=jsonb_build_object(
    'ok',true,
    'kind','ack',
    'operationId',v_operation,
    'commandType',v_type,
    'entityId',v_target::text,
    'targetUserId',v_target::text,
    'targetEmail',v_email,
    'revision',v_current_revision,
    'membershipStatus','inactive',
    'assignmentsEnded',v_assignments_ended,
    'legacyAssignmentsDisabled',v_legacy_assignments_disabled,
    'threadsClosed',v_threads_closed,
    'availabilityDisabled',v_availability_disabled,
    'clientAccessRevoked',v_access_revoked,
    'intakeLinksDetached',v_intake_detached,
    'rolesRevoked',v_roles_revoked,
    'webauthnRevoked',v_webauthn_revoked,
    'assuranceRevoked',v_assurance_revoked,
    'previewRowsRemoved',v_preview_removed,
    'authSoftDeleteRequired',true,
    'auditId',v_audit_id,
    'serverTime',now()
  );

  insert into public.iberfit_admin_mutation_receipts(
    operation_id,organization_id,actor_user_id,command_type,result
  )
  values(v_operation,v_org,v_actor,v_type,v_result);

  return v_result;
end
$function$;
CREATE OR REPLACE FUNCTION public.iberfit_admin_set_training_service_v1(p_command jsonb, p_context jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_context jsonb:=coalesce(p_context,public.iberfit_application_context_v14());
  v_org uuid;
  v_actor uuid:=auth.uid();
  v_op text:=btrim(coalesce(p_command->>'operationId',''));
  v_type text:=upper(btrim(coalesce(p_command->>'type','')));
  v_payload jsonb:=coalesce(p_command->'payload','{}'::jsonb);
  v_person uuid;
  v_status text:=lower(btrim(coalesce(v_payload->>'status','')));
  v_reason text:=btrim(coalesce(p_command->>'reason',''));
  v_existing jsonb;
  v_current text;
  v_event uuid;
  v_audit uuid;
  v_lifecycle text;
  v_result jsonb;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  if v_actor is null then raise exception 'V1_TRAINING_SERVICE_AUTH_REQUIRED' using errcode='28000'; end if;
  if not coalesce(v_context->'roles','[]'::jsonb)?'admin' then raise exception 'V1_TRAINING_SERVICE_ADMIN_REQUIRED' using errcode='42501'; end if;
  v_org:=nullif(v_context->>'organizationId','')::uuid;
  if v_org is null then raise exception 'V1_TRAINING_SERVICE_ORGANIZATION_REQUIRED' using errcode='42501'; end if;
  if v_type<>'ADMIN_CLIENTE_CAMBIAR_SERVICIO' then raise exception 'V1_TRAINING_SERVICE_COMMAND_INVALID' using errcode='22023'; end if;
  if v_op='' then raise exception 'V14_OPERATION_ID_INVALID' using errcode='22023'; end if;
  if char_length(v_reason)<3 or char_length(v_reason)>500 then raise exception 'V14_REASON_REQUIRED' using errcode='22023'; end if;
  if v_status not in ('active','paused','ended') then raise exception 'V1_TRAINING_SERVICE_STATUS_INVALID' using errcode='22023'; end if;
  begin v_person:=(v_payload->>'clientId')::uuid;
  exception when others then raise exception 'V1_TRAINING_SERVICE_PERSON_INVALID' using errcode='22023'; end;
  perform public.iberfit_assert_client_org_scope_v65e(v_org,v_person::text);

  select r.result into v_existing
  from public.iberfit_admin_mutation_receipts r
  where r.operation_id=v_op and r.actor_user_id=v_actor and r.command_type=v_type;
  if v_existing is not null then return v_existing||jsonb_build_object('kind','duplicate'); end if;
  if exists(select 1 from public.iberfit_admin_mutation_receipts r where r.operation_id=v_op) then
    raise exception 'V14_OPERATION_COLLISION' using errcode='23505';
  end if;

  select s.status into v_current
  from public.iberfit_training_service_events_v1 s
  where s.organization_id=v_org and s.person_id=v_person
  order by s.effective_at desc,s.created_at desc,s.id desc
  limit 1;

  if v_current is distinct from v_status then
    insert into public.iberfit_training_service_events_v1(
      organization_id,person_id,status,reason,changed_by
    ) values(v_org,v_person,v_status,v_reason,v_actor)
    returning id into v_event;
  end if;

  -- Compatibility projection only. Training service remains the canonical source.
  v_lifecycle:=case
    when v_status='active' and v_current='ended' then 'reactivation'
    when v_status='active' then 'active'
    when v_status='paused' then 'paused'
    else 'inactive'
  end;
  if coalesce((
    select e.status
    from public.iberfit_client_lifecycle_events e
    where e.organization_id=v_org and e.client_id=v_person::text
    order by e.effective_at desc,e.created_at desc,e.id desc
    limit 1
  ),'')<>v_lifecycle then
    insert into public.iberfit_client_lifecycle_events(
      organization_id,client_id,status,reason,changed_by
    ) values(v_org,v_person::text,v_lifecycle,v_reason,v_actor);
  end if;

  insert into public.iberfit_admin_audit_events(
    organization_id,event_type,actor_user_id,actor_application,
    entity_type,entity_id,summary,trace_id,revision
  ) values(
    v_org,'ADMIN_CLIENTE_CAMBIAR_SERVICIO',v_actor,'admin','client',v_person::text,
    concat('Servicio de entrenamiento actualizado a ',v_status,'.'),v_op,1
  ) returning id into v_audit;

  v_result:=jsonb_build_object(
    'ok',true,'kind',case when v_event is null then 'noop' else 'ack' end,
    'operationId',v_op,'commandType',v_type,
    'entityId',v_person::text,'clientId',v_person::text,
    'trainingServiceStatus',v_status,
    'trainingServiceEventId',v_event,
    'auditId',v_audit,'serverTime',now()
  );
  insert into public.iberfit_admin_mutation_receipts(
    operation_id,organization_id,actor_user_id,command_type,result
  ) values(v_op,v_org,v_actor,v_type,v_result);
  return v_result;
end
$function$;
revoke all on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) to service_role;
revoke all on function public.iberfit_admin_set_training_service_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.iberfit_admin_set_training_service_v1(jsonb,jsonb) to service_role;
do $guard$
begin
 if md5(pg_get_functiondef('public.iberfit_admin_decommission_user_v1(jsonb,jsonb)'::regprocedure)) <> '5f9ccab68639f062d14e16b24de8b083'
 or md5(pg_get_functiondef('public.iberfit_admin_set_training_service_v1(jsonb,jsonb)'::regprocedure)) <> '158b20c28a8043a34d1abd91c2e5e2f1' then
   raise exception 'ACCOUNT_LIFECYCLE_ROLLBACK_FINGERPRINT_MISMATCH';
 end if;
end
$guard$;

do $verify$
begin
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_bind_v26(uuid,uuid)')) is distinct from 'c8bbd63ace0634a4b1ad5f444fdd0d98' or (select p.proacl::text from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_bind_v26(uuid,uuid)')) is distinct from '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' then raise exception 'ACCOUNT_ROLLBACK_BASELINE_MISMATCH:iberfit_admin_client_invitation_bind_v26(uuid,uuid)'; end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_finalize_v26(uuid,text,text,text)')) is distinct from '168dc6bd262169a58a6d9ff12558078d' or (select p.proacl::text from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_finalize_v26(uuid,text,text,text)')) is distinct from '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' then raise exception 'ACCOUNT_ROLLBACK_BASELINE_MISMATCH:iberfit_admin_client_invitation_finalize_v26(uuid,text,text,text)'; end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_prepare_v26(uuid,text)')) is distinct from 'c6ce72f2333fbc369b66792b735dc8ef' or (select p.proacl::text from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_client_invitation_prepare_v26(uuid,text)')) is distinct from '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' then raise exception 'ACCOUNT_ROLLBACK_BASELINE_MISMATCH:iberfit_admin_client_invitation_prepare_v26(uuid,text)'; end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_decommission_user_v1(jsonb,jsonb)')) is distinct from '5f9ccab68639f062d14e16b24de8b083' or (select p.proacl::text from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_decommission_user_v1(jsonb,jsonb)')) is distinct from '{postgres=X/postgres,service_role=X/postgres}' then raise exception 'ACCOUNT_ROLLBACK_BASELINE_MISMATCH:iberfit_admin_decommission_user_v1(jsonb,jsonb)'; end if;
 if (select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_set_training_service_v1(jsonb,jsonb)')) is distinct from '158b20c28a8043a34d1abd91c2e5e2f1' or (select p.proacl::text from pg_proc p where p.oid=to_regprocedure('public.iberfit_admin_set_training_service_v1(jsonb,jsonb)')) is distinct from '{postgres=X/postgres,service_role=X/postgres}' then raise exception 'ACCOUNT_ROLLBACK_BASELINE_MISMATCH:iberfit_admin_set_training_service_v1(jsonb,jsonb)'; end if;
 if to_regprocedure('public.iberfit_account_invitation_v4_preflight()') is not null or to_regprocedure('public.iberfit_account_invitation_identity_retired_v1(uuid)') is not null or to_regprocedure('public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)') is not null or to_regprocedure('public.iberfit_reconcile_confirmed_account_decommission_v1()') is not null then raise exception 'ACCOUNT_ROLLBACK_HELPER_REMAINS'; end if;
end
$verify$;
select 'ACCOUNT_V4_PREUSE_ROLLBACK_PASS' as certification;
commit;
