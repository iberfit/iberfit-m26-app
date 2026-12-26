-- QA ONLY: run on gjztkdwfmunnzhtvxrsu. Database-role certification,
-- not an HTTP login. Every fixture, role and assurance change rolls back.
begin;
do $test$
declare
  actor uuid;
  org uuid;
  coach uuid;
  session uuid:=gen_random_uuid();
  operation text:='qa-account-lifecycle-'||gen_random_uuid()::text;
  command jsonb;
  result jsonb;
  client text;
  snapshot jsonb;
  iri_before jsonb;
  denied boolean;
  coach_before integer;
begin
  select m.user_id,m.organization_id into actor,org
  from public.iberfit_organization_memberships m
  join public.user_profiles p on p.user_id=m.user_id
  where m.status='active' and lower(p.role::text) in ('admin','coach') order by m.user_id limit 1;
  if actor is null then raise exception 'QA_ACTIVE_MEMBER_REQUIRED'; end if;
  select m.user_id into coach from public.iberfit_organization_memberships m
  join public.user_profiles p on p.user_id=m.user_id
  where m.organization_id=org and m.status='active' and lower(p.role::text) in ('coach','entrenador') limit 1;
  insert into public.user_application_roles(user_id,role,active,granted_by)
  values(actor,'admin',true,actor) on conflict(user_id,role) do update set active=true;
  if coach is not null then
    insert into public.user_application_roles(user_id,role,active,granted_by)
    values(coach,'coach',true,actor) on conflict(user_id,role) do update set active=true;
  end if;
  insert into auth.sessions(id,user_id) values(session,actor);
  insert into public.iberfit_email_privileged_assurance_v1(user_id,session_id,otp_session_id,origin,verified_at,expires_at)
  values(actor,session,gen_random_uuid(),'https://m26-canary.iberfit.cl',now(),now()+interval '5 minutes');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',session,'aal','aal1')::text,true);
  perform set_config('request.headers','{"origin":"https://m26-canary.iberfit.cl"}',true);
  command:=jsonb_build_object('operationId',operation,'type','ADMIN_CLIENTE_CREAR','payload',jsonb_build_object(
    'name','QA Account lifecycle transaction','email',operation||'@example.invalid',
    'initialLifecycleStatus','iri_only','initialAssessmentMode','iri','accessMode','internal',
    'coachUserId',coach,'modality','Presencial','frequency','IRI puntual','objective','Evaluación independiente'));
  result:=public.iberfit_admin_execute_v14(command);
  client:=result->>'clientId';
  if client is null then raise exception 'QA_CREATE_FAILED'; end if;
  foreach operation in array array['active','paused','ended','active'] loop
    command:=jsonb_build_object('operationId','qa-service-'||gen_random_uuid()::text,'type','ADMIN_CLIENTE_CAMBIAR_SERVICIO','reason','QA lifecycle transition','payload',jsonb_build_object('clientId',client,'status',operation));
    result:=public.iberfit_admin_execute_v14(command);
    if result->>'trainingServiceStatus' is distinct from operation then raise exception 'QA_SERVICE_TRANSITION_FAILED'; end if;
    if public.iberfit_admin_execute_v14(command)->>'kind' is distinct from 'duplicate' then raise exception 'QA_SERVICE_REPLAY_FAILED'; end if;
    if (select count(*) from public.clients where id=client::uuid)<>1 then raise exception 'QA_PERSON_INTEGRITY_FAILED'; end if;
  end loop;
end
$test$;
select 'QA service transitions and replay: PASS' as certification;
rollback;
