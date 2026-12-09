// Offline candidate generator. The existing reader and its grants stay intact.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const sha256=text=>createHash('sha256').update(text).digest('hex');
export const REVIEWED_U60_SHA256='9cbfe7e2281131ec83679dea64fe13aa5da4c2bac75a7cbaaa2e69ce086af772';
const source=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
const core=source.split('-- EX42 CORE BEGIN\n')[1].split('-- EX42 CORE END')[0];
function replaceExact(s,a,b){if(s.split(a).length!==2)throw new Error('EX44_ANCHOR_DRIFT:'+a);return s.replace(a,()=>b);}
const original='private.iberfit_u60_occurrence_detail_v1(p_client_id uuid, p_occurrence_id uuid)';
const next='private.iberfit_u60_occurrence_preparation_detail_v1(p_client_id uuid, p_occurrence_id uuid)';
export function transformReviewedReader(definition){
 if(!definition.startsWith('CREATE OR REPLACE FUNCTION '+original+'\n')||definition.includes('preparationContractVersion'))throw new Error('EX44_DEFINITION_INVALID');
 let s=replaceExact(definition,'CREATE OR REPLACE FUNCTION '+original,'CREATE FUNCTION '+next);
 s=replaceExact(s,'  v_execution_body jsonb;','  v_execution_body jsonb;\n  v_preparation_accepted boolean;\n  v_preparation_results jsonb;');
 const anchor="      'feedback',v_execution.body->'feedback'\n    );";
 s=replaceExact(s,anchor,anchor+`
    -- EX44: reached only after the original authorization and mirror checks.
    SELECT admitted.accepted, admitted.preparation_results
      INTO v_preparation_accepted, v_preparation_results
    FROM (WITH input(case_id, stored, submitted, trusted_queue) AS (
      SELECT 1, v_execution.body->'preparationResults', NULL::jsonb, v_occ.prescription_snapshot->'queue'
    )
${core.trimEnd()}
    ) admitted;
    IF v_preparation_accepted IS NOT TRUE THEN
      RAISE EXCEPTION 'EX44_PREPARATION_READ_INTEGRITY' USING errcode='42501';
    END IF;
    v_execution_body:=v_execution_body || jsonb_build_object('preparationResults',coalesce(v_preparation_results,'[]'::jsonb));`);
 s=replaceExact(s,"    'kind','private-occurrence',","    'kind','private-occurrence','preparationContractVersion',1,");
 return s;
}
export function stagePreparationReader(definition){
 if(sha256(definition)!==REVIEWED_U60_SHA256)throw new Error('EX44_UNREVIEWED_SERVER_DEFINITION');
 // This is a proposed definition and separate grants instruction, not migration SQL.
 return Object.freeze({definition:transformReviewedReader(definition),sourceSha256:sha256(definition),legacyUnchanged:true,activation:'NO_GO',requiredRevocation:'REVOKE ALL ON FUNCTION private.iberfit_u60_occurrence_preparation_detail_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;',rollback:'DROP FUNCTION private.iberfit_u60_occurrence_preparation_detail_v1(uuid,uuid);'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3)throw new Error('Usage: node scripts/ex44_stage_preparation_reader.mjs <exact pg_get_functiondef capture>');
 process.stdout.write(JSON.stringify(stagePreparationReader(readFileSync(process.argv[2],'utf8')),null,2)+'\n');
}
