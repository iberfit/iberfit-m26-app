// Offline candidate only; never installs or grants a hosted RPC.
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
const core=source.split('-- EX42 CORE BEGIN\n')[1]?.split('-- EX42 CORE END')[0];
if(!core?.includes('AS preparation_results'))throw Error('EX91_CORE_DRIFT');
export const ordinaryReadSignature='public.iberfit_execution_preparation_read_v1(uuid,uuid,uuid,integer)';
export function stageOrdinaryReadback(){
 const definition=`CREATE FUNCTION public.iberfit_execution_preparation_read_v1(
 p_client_id uuid,p_session_id uuid,p_execution_id uuid,p_version integer
 ) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
 AS $ex91$
 DECLARE d public.domain_entities_v26%rowtype; t public.session_executions%rowtype;
  frozen jsonb; accepted boolean; observations jsonb; role_name text; reply jsonb;
 BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING errcode='42501'; END IF;
  IF p_version IS DISTINCT FROM 1 OR p_client_id IS NULL OR p_session_id IS NULL OR p_execution_id IS NULL
   THEN RAISE EXCEPTION 'EX91_READ_CONTRACT_INVALID' USING errcode='22023'; END IF;
  role_name:=public.iberfit_current_role_v26();
  IF role_name IS NULL OR role_name NOT IN ('cliente','coach')
   OR public.iberfit_can_access_client_v26(p_client_id) IS NOT TRUE
   OR public.iberfit_canary_enabled_v26(p_client_id) IS NOT TRUE
   THEN RAISE EXCEPTION 'CLIENT_ACCESS_DENIED' USING errcode='42501'; END IF;
  SELECT * INTO d FROM public.domain_entities_v26 WHERE entity_type='session_execution' AND entity_id=p_execution_id AND client_id=p_client_id;
  SELECT * INTO t FROM public.session_executions WHERE id=p_execution_id AND client_id=p_client_id AND session_id=p_session_id AND occurrence_id IS NULL;
  IF d.entity_id IS NULL OR t.id IS NULL OR d.revision IS NULL OR d.revision<1
   OR d.revision IS DISTINCT FROM t.revision OR d.body IS DISTINCT FROM t.summary
   OR d.body->>'id' IS DISTINCT FROM p_execution_id::text
   OR d.body->>'clientId' IS DISTINCT FROM p_client_id::text
   OR d.body->>'sessionId' IS DISTINCT FROM p_session_id::text
   OR d.body->>'occurrenceId' IS NOT NULL
   OR d.body->'revision' IS DISTINCT FROM to_jsonb(d.revision)
   OR d.body->>'status' IS DISTINCT FROM d.status::text
   OR (CASE d.status::text WHEN 'en_curso' THEN 'activa' WHEN 'pausada' THEN 'pausada' WHEN 'completada' THEN 'cerrada_confirmada' END) IS DISTINCT FROM t.execution_status::text
   OR d.status::text NOT IN ('en_curso','pausada','completada')
   THEN RAISE EXCEPTION 'EX91_READ_INTEGRITY' USING errcode='42501'; END IF;
  -- Only a genuinely enrolled execution is eligible, never infer historic observations.
  frozen:=d.body->'preparationSourceV1';
  IF jsonb_typeof(frozen) IS DISTINCT FROM 'object' OR frozen->'version' IS DISTINCT FROM '1'::jsonb
   OR frozen->>'executionId' IS DISTINCT FROM p_execution_id::text OR frozen->>'clientId' IS DISTINCT FROM p_client_id::text
   OR frozen->>'sessionId' IS DISTINCT FROM p_session_id::text
   OR jsonb_typeof(d.body->'sourceRevision') IS DISTINCT FROM 'number'
   OR frozen->'sourceRevision' IS DISTINCT FROM d.body->'sourceRevision'
   OR jsonb_typeof(frozen->'queue') IS DISTINCT FROM 'array'
   OR octet_length(frozen::text)>524288
   THEN RAISE EXCEPTION 'EX91_READ_NOT_ENROLLED' USING errcode='42501'; END IF;
  SELECT admitted.accepted,admitted.preparation_results INTO accepted,observations
  FROM (WITH input(case_id,stored,submitted,trusted_queue) AS (
    SELECT 1,d.body->'preparationResults',NULL::jsonb,frozen->'queue'
  )
${core.trimEnd()}
  ) admitted;
  IF accepted IS NOT TRUE THEN RAISE EXCEPTION 'EX91_READ_OBSERVATIONS_INVALID' USING errcode='42501'; END IF;
  reply:=jsonb_build_object('kind','private-ordinary-preparation','preparationContractVersion',1,
    'executionBody',jsonb_build_object('id',p_execution_id,'clientId',p_client_id,'sessionId',p_session_id,
    'revision',d.revision,'preparationResults',coalesce(observations,'[]'::jsonb)));
  IF octet_length(reply::text)>524288 THEN RAISE EXCEPTION 'EX91_READ_SIZE_LIMIT' USING errcode='54000'; END IF;
  RETURN reply;
 END;
 $ex91$;`;
 return Object.freeze({definition,requiredRevocation:'REVOKE ALL ON FUNCTION '+ordinaryReadSignature+' FROM PUBLIC,anon,authenticated,service_role;',rollback:'DROP FUNCTION '+ordinaryReadSignature+';',activation:'NO_GO'});
}
