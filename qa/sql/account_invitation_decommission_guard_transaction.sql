-- QA only. Synthetic actors, people and identities; no external Auth call.
-- Execute together with candidate migrations in one transaction and roll back.
begin;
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
 foreach scenario in array array['active','paused','ended','iri_only','already_revoked'] loop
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
   -- Existing active/revoked behavior is preserved before a decommission receipt.
   if scenario<>'already_revoked' then
     result:=public.iberfit_admin_client_invitation_bind_v26(person,target);
     if result->>'ok' is distinct from 'true' then raise exception 'QA_NORMAL_BIND_FAILED'; end if;
     result:=public.iberfit_admin_client_invitation_prepare_v26(person,'qa-ordinary-invite-'||target);
     if result->>'reason' is distinct from 'already_active' then raise exception 'QA_NORMAL_PREPARE_FAILED'; end if;
   end if;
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
   expected:=case when scenario='iri_only' then null when scenario='already_revoked' then 'active' else 'ended' end;
   select status into actual from public.iberfit_training_service_events_v1 where person_id=person and organization_id=org order by effective_at desc,created_at desc,id desc limit 1;
   if actual is distinct from expected then raise exception 'QA_SERVICE_POSTCONDITION: %',scenario; end if;
   if scenario<>'already_revoked' and (select status from public.iberfit_client_lifecycle_events where client_id=person::text and organization_id=org order by effective_at desc,created_at desc,id desc limit 1) is distinct from 'inactive' then raise exception 'QA_ARCHIVE_FAILED: %',scenario; end if;
   if not exists(select 1 from public.clients where id=person) or (select count(*) from public.iri_assessments where client_id=person)<>history_before then raise exception 'QA_HISTORY_LOST'; end if;
   if exists(select 1 from public.user_profiles where user_id=target) or exists(select 1 from public.user_application_roles where user_id=target and active) or not exists(select 1 from public.iberfit_organization_memberships where user_id=target and organization_id=org and status='inactive') then raise exception 'QA_ACCOUNT_NOT_RETIRED'; end if;
   if (select count(*) from public.iberfit_training_service_events_v1 where person_id=person)<>events_before+(case when scenario in ('active','paused') then 1 else 0 end) then raise exception 'QA_FALSE_SERVICE_EVENT'; end if;
   -- SQL decommission is confirmed while Auth soft-delete has NOT yet happened.
   if exists(select 1 from auth.users where id=target and deleted_at is not null) then raise exception 'QA_AUTH_WAS_ALREADY_DELETED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_client_invitation_prepare_v26(person,'qa-stale-invite-'||target);
   exception when insufficient_privilege then
     if SQLERRM<>'V26_INVITE_ACCOUNT_RETIRED' then raise; end if; changed:=true;
   end;
   if not changed then raise exception 'QA_STALE_PREPARE_NOT_DENIED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_client_invitation_bind_v26(person,target);
   exception when insufficient_privilege then
     if SQLERRM<>'V26_INVITE_ACCOUNT_RETIRED' then raise; end if; changed:=true;
   end;
   if not changed then raise exception 'QA_STALE_BIND_NOT_DENIED'; end if;
   changed:=false;
   begin
     perform public.iberfit_admin_client_invitation_finalize_v26(person,'qa-stale-invite-'||target,'sent',null);
   exception when insufficient_privilege then
     if SQLERRM<>'V26_INVITE_ACCOUNT_RETIRED' then raise; end if; changed:=true;
   end;
   if not changed then raise exception 'QA_STALE_FINALIZE_NOT_DENIED'; end if;
   if not exists(select 1 from public.client_access_v26 where client_id=person and auth_user_id=target and status='revocado') then raise exception 'QA_STALE_INVITE_REOPENED_ACCESS'; end if;
   if exists(select 1 from public.user_profiles where user_id=target) or exists(select 1 from public.user_application_roles where user_id=target and active) then raise exception 'QA_STALE_INVITE_RESTORED_ROLES'; end if;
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
select 'ACCOUNT_INVITATION_DECOMMISSION_GUARD_QA_PASS' as certification;
rollback;
