-- Disposable synthetic schema only: exercises exact candidate PL/pgSQL wrappers,
-- NOT the full deployed command chain, auth, RLS or Supabase schema.
CREATE SCHEMA auth;
CREATE TABLE public.clients(id uuid PRIMARY KEY);
CREATE TABLE public.domain_entities_v26(
  entity_type text NOT NULL, entity_id uuid NOT NULL, client_id uuid NOT NULL REFERENCES public.clients,
  status text NOT NULL, revision bigint NOT NULL, body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(entity_type,entity_id)
);
CREATE TABLE public.command_receipts_v26(
  operation_id uuid PRIMARY KEY, command_type text NOT NULL, entity_type text NOT NULL,
  entity_id uuid NOT NULL, client_id uuid NOT NULL, actor_user_id uuid NOT NULL,
  base_revision bigint NOT NULL, remote_revision bigint NOT NULL,
  response jsonb NOT NULL, processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.domain_command_registry_v26(command_type text PRIMARY KEY,entity_type text,enabled boolean,allowed_roles text[]);
INSERT INTO public.clients VALUES ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
INSERT INTO public.domain_command_registry_v26 VALUES
 ('ACCION_SEGUIMIENTO_REGISTRAR','action_outcome',true,ARRAY['coach','admin']),
 ('ACCION_RESULTADO_REGISTRAR','action_outcome',true,ARRAY['coach','admin']);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('ex65.actor',true),'')::uuid$$;
CREATE FUNCTION public.iberfit_current_role_v26() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('ex65.role',true)$$;
CREATE FUNCTION public.iberfit_can_access_client_v26(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT current_setting('ex65.access',true)='true'$$;
CREATE FUNCTION public.iberfit_canary_enabled_v26(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT current_setting('ex65.canary',true)='true'$$;
CREATE FUNCTION public.iberfit_require_privileged_assurance_v65d() RETURNS void LANGUAGE plpgsql AS $$BEGIN IF current_setting('ex65.assurance',true) IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'EX65_ASSURANCE_REQUIRED' USING ERRCODE='42501'; END IF; END$$;
-- Minimal delegates implement a controlled CAS/receipt contract. They are not deployed code.
CREATE FUNCTION public.iberfit_command_preflight_v26_pre_action_outcome(p_command jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('kind','ack','duplicate',false,'decision','apply')$$;
CREATE FUNCTION public.iberfit_execute_command_v26_pre_action_outcome(p_command jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r public.command_receipts_v26%rowtype; e public.domain_entities_v26%rowtype;
BEGIN
  SELECT * INTO r FROM public.command_receipts_v26 WHERE operation_id=(p_command->>'operationId')::uuid;
  IF FOUND THEN RETURN jsonb_build_object('kind','ack','receipt',to_jsonb(r),'remoteRevision',r.remote_revision,'duplicate',true); END IF;
  SELECT * INTO e FROM public.domain_entities_v26 WHERE entity_type='action_outcome' AND entity_id=(p_command->>'entityId')::uuid AND client_id=(p_command->>'clientId')::uuid FOR UPDATE;
  IF NOT FOUND OR e.revision<>(p_command->>'baseRevision')::bigint THEN RETURN jsonb_build_object('kind','conflict','reason','REVISION_MISMATCH'); END IF;
  UPDATE public.domain_entities_v26 SET revision=e.revision+1, status=CASE WHEN p_command->>'type'='ACCION_RESULTADO_REGISTRAR' THEN 'cerrado' ELSE 'abierto' END,
    body=e.body||(p_command->'payload'->'patch'),updated_at=now() WHERE entity_type=e.entity_type AND entity_id=e.entity_id;
  INSERT INTO public.command_receipts_v26(operation_id,command_type,entity_type,entity_id,client_id,actor_user_id,base_revision,remote_revision,response)
   VALUES((p_command->>'operationId')::uuid,p_command->>'type','action_outcome',e.entity_id,e.client_id,auth.uid(),e.revision,e.revision+1,'{}') RETURNING * INTO r;
  RETURN jsonb_build_object('kind','ack','receipt',to_jsonb(r),'remoteRevision',r.remote_revision,'duplicate',false);
END$$;
CREATE FUNCTION public.ex65_command(op uuid, entity uuid, revision bigint DEFAULT 0, client uuid DEFAULT '10000000-0000-4000-8000-000000000001', evidence text DEFAULT 'RPE 7', status text DEFAULT 'stable', day date DEFAULT (now() at time zone 'America/Santiago')::date) RETURNS jsonb LANGUAGE sql AS $$
SELECT jsonb_build_object('type',CASE WHEN revision=0 THEN 'ACCION_SEGUIMIENTO_REGISTRAR' ELSE 'ACCION_RESULTADO_REGISTRAR' END,'entityType','action_outcome','operationId',op,'entityId',entity,'clientId',client,'baseRevision',revision,
 'payload',jsonb_build_object('patch',CASE WHEN revision=0 THEN jsonb_build_object('id',entity,'clientId',client,'signalSummary','Synthetic signal','signalSource','session','decisionSummary','Synthetic decision','interventionType','technique','interventionSummary','Synthetic intervention','expectedOutcome','Synthetic observation','reviewAt',to_char(day,'YYYY-MM-DD'),'visibleToClient',false) ELSE jsonb_build_object('outcomeStatus',status,'outcomeSummary','Synthetic result','outcomeEvidence',evidence,'reviewedAt',to_char(day,'YYYY-MM-DD'),'visibleToClient',false) END))$$;
CREATE FUNCTION public.ex65_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'EX65_FAIL: %',label; END IF; RAISE NOTICE 'EX65_PASS: %',label; END$$;
