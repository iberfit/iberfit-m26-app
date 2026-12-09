// Offline candidate only. Reuses the frozen server queue and EX42 admission.
// Does not connect, install or enable any new runtime transport.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const sha256=text=>createHash('sha256').update(text).digest('hex');
export const REVIEWED_RC29_SHA256='ffb2e135e357acebfc7ebe8265c7b3f0bfe7e9aef7204c556224b2c88b9abac7';
export const REVIEWED_U32_SHA256='43cdff03bcca4926c7452f37b2b02e0d536934b50a30e2ecfdead1c8fa7b9536';
const guard=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
const core=guard.split('-- EX42 CORE BEGIN\n')[1].split('-- EX42 CORE END')[0].trimEnd();
function replaceExact(s,a,b){if(s.split(a).length!==2)throw new Error('EX45_ANCHOR_DRIFT:'+a);return s.replace(a,()=>b);}
const admit=`  -- EX45: explicit negotiation, never trust the local plan or progress queue.
  if v_entity_type='session_execution' then
    if (v_payload->'patch') ?| array['preparationSourceV1','preparationResults']
      or (v_payload->'progressSnapshot') ?| array['preparationSourceV1','preparationResults'] then
      raise exception 'EX45_RESERVED_PREPARATION_FIELD' using errcode='22023';
    end if;
    if v_body ? 'preparationSourceV1' or v_body ? 'preparationResults'
      or v_payload ? 'preparationResults' or v_payload ? 'preparationWriteVersion' then
      if v_role not in ('coach','cliente')
        or not v_conflict_sensitive or v_base_revision is distinct from v_revision
        or v_body->>'id' is distinct from v_entity_id::text
        or v_body->>'clientId' is distinct from v_client_id::text
        or v_body->>'occurrenceId' is not null
        or jsonb_typeof(v_body->'preparationSourceV1') is distinct from 'object'
        or v_body#>'{preparationSourceV1,version}' is distinct from '1'::jsonb
        or v_body#>>'{preparationSourceV1,executionId}' is distinct from v_entity_id::text
        or v_body#>>'{preparationSourceV1,clientId}' is distinct from v_client_id::text
        or nullif(v_body->>'sessionId','') is null
        or v_body#>>'{preparationSourceV1,sessionId}' is distinct from v_body->>'sessionId'
        or jsonb_typeof(v_body->'sourceRevision') is distinct from 'number'
        or v_body#>'{preparationSourceV1,sourceRevision}' is distinct from v_body->'sourceRevision'
        or jsonb_typeof(v_body#>'{preparationSourceV1,queue}') is distinct from 'array'
        or (v_payload ? 'preparationWriteVersion' and (v_payload->'preparationWriteVersion' is distinct from '1'::jsonb
          or v_command_type not in ('EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR')))
        or (v_payload ? 'preparationResults' and (v_payload->'preparationWriteVersion' is distinct from '1'::jsonb
          or v_command_type not in ('EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR'))) then
        raise exception 'EX45_PREPARATION_SCOPE_INVALID' using errcode='42501';
      end if;
      -- The generic patch must not change the source or the execution identity.
      if exists (select 1 from unnest(array['id','clientId','sessionId','appointmentId','occurrenceId','sourceRevision','sourceSnapshot']) k(key)
        where (v_payload->'patch') ? k.key and (v_payload->'patch'->k.key) is distinct from v_body->k.key) then
        raise exception 'EX45_FROZEN_SOURCE_DRIFT' using errcode='42501';
      end if;
      SELECT admitted.accepted, admitted.preparation_results
        INTO v_preparation_accepted, v_preparation_results
      FROM (WITH input(case_id, stored, submitted, trusted_queue) AS (
        SELECT 1,v_body->'preparationResults',v_payload->'preparationResults',v_body#>'{preparationSourceV1,queue}'
      )
${core}
      ) admitted;
      if v_preparation_accepted is not true then
        raise exception 'EX45_PREPARATION_CONTENT_INVALID' using errcode='22023';
      end if;
      if v_preparation_results is distinct from v_body->'preparationResults' then
        -- Reject changes after effective work has already been persisted. Both
        -- old ordinary shapes may contain effective results. Never use the new
        -- caller payload to establish prior work or the original prescription.
        if v_status is distinct from 'en_curso'
          or (v_body ? 'results' and jsonb_typeof(v_body->'results') is distinct from 'object')
          or (v_body ? 'skippedSets' and jsonb_typeof(v_body->'skippedSets') is distinct from 'object')
          or (v_body ? 'progressSnapshot' and (jsonb_typeof(v_body->'progressSnapshot') is distinct from 'object'
            or jsonb_typeof(v_body#>'{progressSnapshot,results}') is distinct from 'object'
            or (v_body->'progressSnapshot' ? 'skippedSets' and jsonb_typeof(v_body#>'{progressSnapshot,skippedSets}') is distinct from 'object'))) then
          raise exception 'EX45_PREPARATION_POSITION_INVALID' using errcode='22023';
        end if;
        if exists (
          select 1 from jsonb_array_elements(v_preparation_results) n(row)
          where not exists (select 1 from jsonb_array_elements(coalesce(v_body->'preparationResults','[]'::jsonb)) o(row) where o.row=n.row)
          and exists (select 1 from jsonb_object_keys(coalesce(v_body->'results','{}'::jsonb)||coalesce(v_body->'skippedSets','{}'::jsonb)
            ||coalesce(v_body#>'{progressSnapshot,results}','{}'::jsonb)||coalesce(v_body#>'{progressSnapshot,skippedSets}','{}'::jsonb)) k(key)
            where starts_with(k.key,(n.row->>'exerciseId')||':') or starts_with(k.key,(n.row->>'blockId')||':'||(n.row->>'exerciseId')||':'))
        ) then raise exception 'EX45_PREPARATION_WORK_ALREADY_RECORDED' using errcode='22023'; end if;
      end if;
      if v_preparation_results is not null then
        v_preparation_patch:=jsonb_build_object('preparationResults',v_preparation_results);
      end if;
    end if;
  elsif v_payload ? 'preparationResults' or (v_payload ? 'preparationWriteVersion' and v_command_type<>'SESION_INICIAR') then
    raise exception 'EX45_PREPARATION_TRANSITION_INVALID' using errcode='22023';
  end if;
`;
const freeze=`    -- EX45: opt in only at start, freeze from the authorized server row.
    -- Legacy starts do not acquire a new field or new validation.
    if v_payload ? 'preparationWriteVersion' then
      if v_payload->'preparationWriteVersion' is distinct from '1'::jsonb
        or v_role not in ('coach','cliente') or not v_conflict_sensitive
        or v_base_revision is distinct from v_revision
        or v_body->>'id' is distinct from v_entity_id::text
        or v_body->>'clientId' is distinct from v_client_id::text
        or v_status is distinct from 'disponible'
        or jsonb_typeof(v_body->'blocks') is distinct from 'array' then
        raise exception 'EX45_PREPARATION_START_INVALID' using errcode='42501';
      end if;
      -- Only recognized published snapshots matching canonical blocks may
      -- opt in. Never infer historical source or trust client planSnapshot.
      if (case jsonb_typeof(v_body->'publishedSnapshot')
        when 'array' then v_body->'publishedSnapshot' is distinct from v_body->'blocks'
        when 'object' then v_body#>'{publishedSnapshot,blocks}' is distinct from v_body->'blocks'
        else true end) then
        raise exception 'EX45_PUBLISHED_SOURCE_DRIFT' using errcode='42501';
      end if;
      v_preparation_queue:=private.iberfit_u32_build_execution_queue_v1(v_body->'blocks');
      if octet_length(v_preparation_queue::text)>524288 then
        raise exception 'EX45_PREPARATION_QUEUE_LIMIT' using errcode='54000';
      end if;
      v_related:=v_related||jsonb_build_object('preparationSourceV1',jsonb_build_object(
        'version',1,'executionId',v_execution_id,'clientId',v_client_id,'sessionId',v_entity_id,
        'sourceRevision',v_revision,'queue',v_preparation_queue));
    end if;
`;
export function stageOrdinaryPreparation(definition,{queueDefinition}={}){
 if(sha256(definition)!==REVIEWED_RC29_SHA256||typeof queueDefinition!=='string'||sha256(queueDefinition)!==REVIEWED_U32_SHA256)throw new Error('EX45_UNREVIEWED_SERVER_DEFINITION');
 let s=definition;
 s=replaceExact(s,'  v_appointment jsonb; v_execution_id uuid; v_appointment_id uuid; v_plan_id uuid; v_plan jsonb;',`  v_appointment jsonb; v_execution_id uuid; v_appointment_id uuid; v_plan_id uuid; v_plan jsonb;\n  v_preparation_queue jsonb; v_preparation_accepted boolean; v_preparation_results jsonb;\n  v_preparation_patch jsonb := '{}'::jsonb;`);
 s=replaceExact(s,'  v_next_revision:=v_revision+1;\n  v_next_body:=v_body ||',admit+'  v_next_revision:=v_revision+1;\n  v_next_body:=v_body ||');
 s=replaceExact(s,"    perform public.iberfit_persist_entity_v26('session_execution',v_execution_id,v_client_id,'en_curso',1,v_related);",freeze+"    perform public.iberfit_persist_entity_v26('session_execution',v_execution_id,v_client_id,'en_curso',1,v_related);");
 s=replaceExact(s,"  if v_command_type='SESION_INICIAR' then\n    v_execution_id",`  -- Apply the independent field before any completion side effects.\n  if v_entity_type='session_execution' then\n    v_next_body:=v_next_body||v_preparation_patch;\n    if v_preparation_patch<>'{}'::jsonb and octet_length(v_next_body::text)>1048576 then\n      raise exception 'EX45_PREPARATION_BODY_LIMIT' using errcode='54000';\n    end if;\n  end if;\n\n  if v_command_type='SESION_INICIAR' then\n    v_execution_id`);
 return Object.freeze({definition:s,rollback:definition,sourceSha256:sha256(definition),queueSha256:sha256(queueDefinition),activation:'NO_GO'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==4)throw new Error('Usage: node scripts/ex45_stage_ordinary_preparation.mjs <reviewed-definition> <exact-queue-definition>');
 process.stdout.write(JSON.stringify(stageOrdinaryPreparation(readFileSync(process.argv[2],'utf8'),{queueDefinition:readFileSync(process.argv[3],'utf8')}),null,2)+'\n');
}
