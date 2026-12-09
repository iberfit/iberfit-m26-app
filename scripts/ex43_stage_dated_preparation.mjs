// OFFLINE candidate generator. Never connects, installs, or emits a migration.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const sha256=text=>createHash('sha256').update(text).digest('hex');
export const REVIEWED_U31_SHA256='d1cbf1da5f941a9b0a41185cdd8551aed11cd7e5b64299d12317dc6dfc22a24a';
const guard=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
const core=guard.split('-- EX42 CORE BEGIN\n')[1].split('-- EX42 CORE END')[0];
const count=(s,a)=>s.split(a).length-1;
function replaceExact(s,a,b,n=1){if(count(s,a)!==n)throw new Error('EX43_ANCHOR_DRIFT:'+a);return s.replaceAll(a,()=>b);}
const admission=`    -- EX43: use ONLY the locked occurrence's immutable prescription.
    IF v_execution_state.body ? 'preparationResults' OR (p_command->'payload') ? 'preparationResults' THEN
      IF v_execution_state.body->>'id' IS DISTINCT FROM v_execution::text
        OR v_execution_state.body->>'clientId' IS DISTINCT FROM v_client::text
        OR v_execution_state.body->'sourceRevision' IS DISTINCT FROM to_jsonb(v_occ.prescription_revision)
        OR v_execution_state.body->'sourceSnapshot' IS DISTINCT FROM v_occ.prescription_snapshot
        OR v_execution_state.body->'queue' IS DISTINCT FROM v_occ.prescription_snapshot->'queue'
        OR v_occ.prescription_snapshot->>'clientId' IS DISTINCT FROM v_client::text
        OR v_occ.prescription_snapshot->>'sessionId' IS DISTINCT FROM v_occ.session_id::text THEN
        RAISE EXCEPTION 'EX43_FROZEN_SOURCE_DRIFT' USING errcode='42501';
      END IF;
      SELECT admitted.accepted, admitted.preparation_results
        INTO v_preparation_accepted, v_preparation_results
      FROM (WITH input(case_id, stored, submitted, trusted_queue) AS (
        SELECT 1, v_execution_state.body->'preparationResults', p_command#>'{payload,preparationResults}', v_occ.prescription_snapshot->'queue'
      )
${core.trimEnd()}
      ) admitted;
      IF v_preparation_accepted IS NOT TRUE THEN
        RETURN jsonb_build_object('kind','rejected','reason','PREPARATION_CONTENT_INVALID',
          'operationId',v_operation,'serverAt',v_now);
      END IF;
      IF v_preparation_results IS DISTINCT FROM v_execution_state.body->'preparationResults' THEN
        -- Conservatively forbid new/edited observations for a target with already
        -- persisted effective work. The current position still needs certification.
        IF v_execution_state.status IS DISTINCT FROM 'en_curso'
          OR jsonb_typeof(v_execution_state.body->'results') IS DISTINCT FROM 'object'
          OR jsonb_typeof(v_execution_state.body->'skippedSets') IS DISTINCT FROM 'object' THEN
          RETURN jsonb_build_object('kind','rejected','reason','PREPARATION_POSITION_INVALID',
            'operationId',v_operation,'serverAt',v_now);
        END IF;
        IF EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_preparation_results) n(row)
          WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(v_execution_state.body->'preparationResults','[]'::jsonb)) o(row) WHERE o.row=n.row)
          AND EXISTS (SELECT 1 FROM jsonb_object_keys((v_execution_state.body->'results')||(v_execution_state.body->'skippedSets')) k(key)
            WHERE starts_with(k.key,(n.row->>'exerciseId')||':') OR starts_with(k.key,(n.row->>'blockId')||':'||(n.row->>'exerciseId')||':'))
        ) THEN
          RETURN jsonb_build_object('kind','rejected','reason','PREPARATION_WORK_ALREADY_RECORDED',
            'operationId',v_operation,'serverAt',v_now);
        END IF;
      END IF;
      IF v_preparation_results IS NOT NULL THEN
        v_preparation_patch:=jsonb_build_object('preparationResults',v_preparation_results);
      END IF;
    END IF;
`;
const merge=`    v_execution_body:=v_execution_body || v_preparation_patch;
    IF v_preparation_patch<>'{}'::jsonb AND octet_length(v_execution_body::text)>1048576 THEN
      RETURN jsonb_build_object('kind','rejected','reason','PREPARATION_BODY_SIZE_LIMIT',
        'operationId',v_operation,'serverAt',v_now);
    END IF;
`;
// Pure transform of a reviewed definition; exported for structural tests only.
export function transformReviewedU31(definition){
 if(typeof definition!=='string'||!/^CREATE (?:OR REPLACE )?FUNCTION private\.iberfit_u31_occurrence_transition_v1\(p_command jsonb\)/i.test(definition)||definition.includes('EX43_FROZEN_SOURCE_DRIFT'))throw new Error('EX43_DEFINITION_INVALID');
 let s=definition;
 s=replaceExact(s,'  v_results jsonb;',`  v_results jsonb;\n  v_preparation_accepted boolean;\n  v_preparation_results jsonb;\n  v_preparation_patch jsonb := '{}'::jsonb;`);
 s=replaceExact(s,"  -- Same advisory key as the LIVE v26 executor",`  IF (p_command->'payload') ? 'preparationResults' AND v_type NOT IN ('OCURRENCIA_GUARDAR_PROGRESO','OCURRENCIA_COMPLETAR') THEN\n    RETURN jsonb_build_object('kind','rejected','reason','PREPARATION_TRANSITION_INVALID',\n      'operationId',v_operation,'serverAt',v_now);\n  END IF;\n\n  -- Same advisory key as the LIVE v26 executor`);
 s=replaceExact(s,"    v_results:=p_command#>'{payload,results}';",admission+"    v_results:=p_command#>'{payload,results}';",2);
 s=replaceExact(s,"      'skippedSets',v_skipped,'updatedAt',v_now);","      'skippedSets',v_skipped,'updatedAt',v_now);\n"+merge.trimEnd());
 s=replaceExact(s,"    v_validation:=public.iberfit_validate_execution_completion_v26(v_execution_body);",merge+"    v_validation:=public.iberfit_validate_execution_completion_v26(v_execution_body);");
 return s;
}
export function stageDatedPreparation(definition){
 if(sha256(definition)!==REVIEWED_U31_SHA256)throw new Error('EX43_UNREVIEWED_SERVER_DEFINITION');
 return Object.freeze({definition:transformReviewedU31(definition),rollback:definition,sourceSha256:sha256(definition),activation:'NO_GO'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3)throw new Error('Usage: node scripts/ex43_stage_dated_preparation.mjs <exact pg_get_functiondef capture>');
 // JSON only; not a runnable migration or SQL command stream.
 process.stdout.write(JSON.stringify(stageDatedPreparation(readFileSync(process.argv[2],'utf8')),null,2)+'\n');
}
