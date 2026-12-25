-- Coordinate account decommission with the canonical training service lifecycle.
-- Preserve the original privileged command, receipt and confirmation checks.
begin;
alter function public.iberfit_admin_decommission_user_v1(jsonb,jsonb)
  rename to iberfit_admin_decommission_user_v1_pre_lifecycle;
revoke all on function public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)
  from public,anon,authenticated,service_role;

create function public.iberfit_admin_decommission_user_v1(p_command jsonb,p_context jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_result jsonb;
  v_service jsonb;
  v_org uuid;
  v_target uuid;
  v_client uuid;
  v_count integer:=0;
  v_operation text;
begin
  perform public.iberfit_require_privileged_assurance_v65d();
  v_org:=public.iberfit_admin_require_v14();
  v_result:=public.iberfit_admin_decommission_user_v1_pre_lifecycle(p_command,p_context);
  if v_result->>'kind'='duplicate' then return v_result; end if;
  if v_result->>'kind' is distinct from 'ack' then
    raise exception 'IBERFIT_DECOMMISSION_RECEIPT_INVALID';
  end if;
  v_target:=(v_result->>'targetUserId')::uuid;
  v_operation:=v_result->>'operationId';
  -- Only links revoked by this transaction, never unrelated historical links.
  for v_client in
    select distinct a.client_id from public.client_access_v26 a
    where a.auth_user_id=v_target and a.status='revocado' and a.updated_at=now()
    and not exists(select 1 from public.client_access_v26 b
      where b.client_id=a.client_id and b.status is distinct from 'revocado')
    order by a.client_id
  loop
    perform public.iberfit_assert_client_org_scope_v65e(v_org,v_client::text);
    perform 1 from public.clients where id=v_client for update;
    if not found then raise exception 'IBERFIT_DECOMMISSION_CLIENT_MISSING'; end if;
    v_service:=public.iberfit_admin_set_training_service_v1(
      jsonb_build_object('type','ADMIN_CLIENTE_CAMBIAR_SERVICIO',
        'operationId',v_operation||':end:'||v_client::text,
        'reason',left(btrim(p_command->>'reason'),500),
        'payload',jsonb_build_object('clientId',v_client,'status','ended')),
      public.iberfit_application_context_v14());
    if coalesce(v_service->>'kind','') not in ('ack','noop') then
      raise exception 'IBERFIT_DECOMMISSION_SERVICE_RECEIPT_INVALID';
    end if;
    v_count:=v_count+1;
  end loop;
  v_result:=v_result||jsonb_build_object('clientServicesEnded',v_count);
  update public.iberfit_admin_mutation_receipts set result=v_result
    where operation_id=v_operation and organization_id=v_org
      and actor_user_id=auth.uid() and command_type='ADMIN_USUARIO_ELIMINAR';
  if not found then raise exception 'IBERFIT_DECOMMISSION_RECEIPT_MISSING'; end if;
  return v_result;
end
$function$;
revoke all on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb)
  from public,anon,authenticated;
grant execute on function public.iberfit_admin_decommission_user_v1(jsonb,jsonb) to service_role;
commit;
