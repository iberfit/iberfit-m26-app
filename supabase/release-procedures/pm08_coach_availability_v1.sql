-- PM08B candidate. NOT applied. Reuse V26 table, admin assurance and receipt/audit.
-- Apply only after exact QA security and mutation tests plus M44/production approval.
BEGIN;
CREATE FUNCTION public.iberfit_admin_coach_availability_v1(p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
 v_actor uuid:=auth.uid();
 v_org uuid;
 v_coach uuid;
 v_slot uuid;
 v_payload jsonb:=p_command->'payload';
 v_action text:=v_payload->>'action';
 v_op text:=btrim(coalesce(p_command->>'operationId',''));
 v_type constant text:='ADMIN_COACH_DISPONIBILIDAD_GUARDAR';
 v_revision bigint;
 v_weekday integer;
 v_start integer;
 v_end integer;
 v_mode text;
 v_current public.coach_availability_v26%ROWTYPE;
 v_receipt public.iberfit_admin_mutation_receipts%ROWTYPE;
 v_result jsonb;
 v_audit uuid;
 v_signature jsonb;
BEGIN
 IF v_actor IS NULL OR public.iberfit_current_role_v26()<>'admin' THEN
   RAISE EXCEPTION 'PM08_AVAILABILITY_ADMIN_REQUIRED' USING ERRCODE='42501';
 END IF;
 PERFORM public.iberfit_require_privileged_assurance_v65d();
 v_org:=public.iberfit_admin_require_v14();
 IF p_command->>'type' IS DISTINCT FROM v_type OR p_command->>'entityType' IS DISTINCT FROM 'coach_availability'
 OR p_command->>'organizationId' IS DISTINCT FROM v_org::text
 OR jsonb_typeof(v_payload) IS DISTINCT FROM 'object'
 OR v_action IS NULL OR v_action NOT IN ('create','update','retire')
 OR length(v_op) NOT BETWEEN 1 AND 200
 OR length(coalesce(p_command->>'reason','')) NOT BETWEEN 3 AND 500
 OR coalesce(p_command->>'baseRevision','') !~ '^[0-9]{1,16}$'
 OR (v_payload->>'coachUserId') IS NULL
 THEN RAISE EXCEPTION 'PM08_AVAILABILITY_INVALID' USING ERRCODE='22023'; END IF;
 v_coach:=(v_payload->>'coachUserId')::uuid;
 v_slot:=nullif(v_payload->>'slotId','')::uuid;
 v_revision:=(p_command->>'baseRevision')::bigint;
 IF p_command->>'entityId' IS DISTINCT FROM v_coach::text
 OR (v_action='create' AND (v_slot IS NOT NULL OR v_revision<>0))
 OR (v_action<>'create' AND v_slot IS NULL)
 THEN RAISE EXCEPTION 'PM08_AVAILABILITY_INVALID' USING ERRCODE='22023'; END IF;
 -- Same global Coach identity as availability table; never edit shared organization scope.
 PERFORM public.iberfit_assert_org_user_scope_v65e(v_org,v_coach,true,'coach');
 PERFORM public.iberfit_assert_global_role_mutation_scope_v65e(v_org,v_coach);
 -- Serialize all writes for this Coach and operation id. No public DML grants.
 PERFORM pg_advisory_xact_lock(hashtextextended('PM08:coach:'||v_coach::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('PM08:op:'||v_op,0));
 PERFORM 1 FROM public.iberfit_organization_memberships WHERE organization_id=v_org AND user_id=v_coach AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PM08_AVAILABILITY_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.iberfit_assert_org_user_scope_v65e(v_org,v_coach,true,'coach');
 PERFORM public.iberfit_assert_global_role_mutation_scope_v65e(v_org,v_coach);
 v_signature:=jsonb_build_object('coachUserId',v_coach,'slotId',v_slot,'action',v_action,
  'baseRevision',v_revision,'weekday',v_payload->'weekday','startMinute',v_payload->'startMinute',
  'endMinute',v_payload->'endMinute','mode',v_payload->'mode');
 SELECT * INTO v_receipt FROM public.iberfit_admin_mutation_receipts WHERE operation_id=v_op;
 IF FOUND THEN
  IF v_receipt.actor_user_id IS DISTINCT FROM v_actor OR v_receipt.organization_id IS DISTINCT FROM v_org
  OR v_receipt.command_type IS DISTINCT FROM v_type OR v_receipt.result->'commandFingerprint' IS DISTINCT FROM v_signature
  THEN RAISE EXCEPTION 'V14_OPERATION_COLLISION' USING ERRCODE='23505'; END IF;
  RETURN v_receipt.result||jsonb_build_object('kind','duplicate');
 END IF;
 IF v_action<>'create' THEN
  SELECT * INTO v_current FROM public.coach_availability_v26
    WHERE id=v_slot AND coach_user_id=v_coach AND active FOR UPDATE;
  IF NOT FOUND OR v_current.revision<>v_revision THEN
   RAISE EXCEPTION 'PM08_AVAILABILITY_CONFLICT' USING ERRCODE='40001';
  END IF;
 END IF;
 IF v_action<>'retire' THEN
  IF coalesce(v_payload->>'weekday','') !~ '^[0-6]$'
   OR coalesce(v_payload->>'startMinute','') !~ '^[0-9]{1,4}$'
   OR coalesce(v_payload->>'endMinute','') !~ '^[0-9]{1,4}$'
   OR coalesce(v_payload->>'mode','') NOT IN ('presencial','guiada_en_app','videollamada')
  THEN RAISE EXCEPTION 'PM08_AVAILABILITY_INVALID' USING ERRCODE='22023'; END IF;
  v_weekday:=(v_payload->>'weekday')::integer;
  v_start:=(v_payload->>'startMinute')::integer;
  v_end:=(v_payload->>'endMinute')::integer;
  v_mode:=v_payload->>'mode';
  IF v_start<0 OR v_end>1440 OR v_start>=v_end THEN
   RAISE EXCEPTION 'PM08_AVAILABILITY_INVALID' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.coach_availability_v26 a
    WHERE a.coach_user_id=v_coach AND a.active AND a.weekday=v_weekday
    AND a.mode=v_mode AND (v_slot IS NULL OR a.id<>v_slot)
    AND a.start_minute<v_end AND a.end_minute>v_start)
  THEN RAISE EXCEPTION 'PM08_AVAILABILITY_OVERLAP' USING ERRCODE='22023'; END IF;
  IF v_action='create' THEN
   IF (SELECT count(*) FROM public.coach_availability_v26 WHERE coach_user_id=v_coach AND active)>=70
   THEN RAISE EXCEPTION 'PM08_AVAILABILITY_INVALID' USING ERRCODE='22023'; END IF;
   INSERT INTO public.coach_availability_v26(coach_user_id,weekday,start_minute,end_minute,mode)
   VALUES(v_coach,v_weekday,v_start,v_end,v_mode) RETURNING id,revision INTO v_slot,v_revision;
  ELSE
   UPDATE public.coach_availability_v26 SET weekday=v_weekday,start_minute=v_start,end_minute=v_end,mode=v_mode,
    revision=revision+1,updated_at=now() WHERE id=v_slot AND coach_user_id=v_coach AND active AND revision=v_revision
   RETURNING revision INTO v_revision;
   IF NOT FOUND THEN RAISE EXCEPTION 'PM08_AVAILABILITY_CONFLICT' USING ERRCODE='40001'; END IF;
  END IF;
 ELSE
  UPDATE public.coach_availability_v26 SET active=false,revision=revision+1,updated_at=now()
  WHERE id=v_slot AND coach_user_id=v_coach AND active AND revision=v_revision
  RETURNING revision INTO v_revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'PM08_AVAILABILITY_CONFLICT' USING ERRCODE='40001'; END IF;
 END IF;
 INSERT INTO public.iberfit_admin_audit_events(organization_id,event_type,actor_user_id,actor_application,entity_type,entity_id,summary,trace_id)
 VALUES(v_org,v_type,v_actor,'admin','coach_availability',v_slot::text,'Disponibilidad semanal actualizada: '||v_action,v_op)
 RETURNING id INTO v_audit;
 v_result:=jsonb_build_object('ok',true,'kind','ack','operationId',v_op,'commandType',v_type,'entityId',v_coach::text,
   'coachUserId',v_coach,'slotId',v_slot,'action',v_action,'revision',v_revision,'auditId',v_audit,'commandFingerprint',v_signature);
 INSERT INTO public.iberfit_admin_mutation_receipts(operation_id,organization_id,actor_user_id,command_type,result)
 VALUES(v_op,v_org,v_actor,v_type,v_result);
 RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.iberfit_admin_coach_availability_v1(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.iberfit_admin_coach_availability_v1(jsonb) TO authenticated;
COMMIT;
