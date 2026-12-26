-- Account Lifecycle 360: exact revocation provenance and serialized canonical service transition.
-- No data repair or activation occurs while installing this migration.
begin;
-- Refuse to replace a drifted privileged implementation.
do $guard$
begin
  if md5(replace(pg_get_functiondef('public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)'::regprocedure),
      'FUNCTION public.iberfit_admin_decommission_user_v1_pre_lifecycle(', 'FUNCTION public.iberfit_admin_decommission_user_v1('))
      <> '5f9ccab68639f062d14e16b24de8b083'
     or md5(pg_get_functiondef('public.iberfit_admin_set_training_service_v1(jsonb,jsonb)'::regprocedure))
      <> '158b20c28a8043a34d1abd91c2e5e2f1' then
    raise exception 'ACCOUNT_LIFECYCLE_SOURCE_DRIFT';
  end if;
end
$guard$;
CREATE OR REPLACE FUNCTION public.iberfit_admin_decommission_user_v1_pre_lifecycle(p_command jsonb, p_context jsonb DEFAULT NULL::jsonb)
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
  v_revoked_clients jsonb:='[]'::jsonb;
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

  with revoked as (
    update public.client_access_v26
    set status='revocado',
        closed_at=coalesce(closed_at,now()),
        close_reason=left(v_reason,500),
        revision=revision+1,
        updated_at=now()
    where auth_user_id=v_target and status<>'revocado'
    returning client_id
  )
  select count(*)::integer,coalesce(jsonb_agg(client_id order by client_id),'[]'::jsonb)
  into v_access_revoked,v_revoked_clients from revoked;

  -- Legacy hosted PROD still has this column; current QA stores the identity
  -- exclusively in client_access_v26. Never add or synthesize the legacy link.
  if exists(select 1 from pg_catalog.pg_attribute
    where attrelid='public.client_intake_profiles'::regclass and attname='auth_user_id'
      and not attisdropped and atttypid='uuid'::regtype) then
    update public.client_intake_profiles set auth_user_id=null where auth_user_id=v_target;
    get diagnostics v_intake_detached=row_count;
  end if;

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
    '_revokedClientIds',v_revoked_clients,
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
  -- Serialize identical operation IDs and all canonical transitions for this person.
  perform pg_catalog.pg_advisory_xact_lock(1781042602,pg_catalog.hashtext(v_op));
  perform 1 from public.clients where id=v_person for update;
  if not found then raise exception 'V65E_CLIENT_NOT_FOUND' using errcode='P0002'; end if;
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

  -- New clients of the API can supply the status displayed when they confirmed.
  -- Legacy callers remain compatible; stale interactive commands fail closed.
  if v_payload ? 'expectedStatus' and coalesce(v_current,'none') is distinct from v_payload->>'expectedStatus' then
    raise exception 'V1_TRAINING_SERVICE_REVISION_CONFLICT' using errcode='40001';
  end if;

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
  for v_client in
    select a.client_id from public.client_access_v26 a
    where a.auth_user_id=v_target and a.status<>'revocado'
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

revoke all on function public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb) from public,anon,authenticated,service_role;
revoke all on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) to service_role;
revoke all on function public.iberfit_admin_set_training_service_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.iberfit_admin_set_training_service_v1(jsonb,jsonb) to service_role;
commit;
