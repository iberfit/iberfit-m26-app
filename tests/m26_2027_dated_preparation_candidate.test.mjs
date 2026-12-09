import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformReviewedU31,stageDatedPreparation,REVIEWED_U31_SHA256} from '../scripts/ex43_stage_dated_preparation.mjs';
const historical=readFileSync(new URL('../supabase/migrations/20261025194000_signature_u31_private_occurrence_executor_v1.sql',import.meta.url),'utf8');
const definition=historical.slice(historical.indexOf('CREATE FUNCTION private.iberfit_u31'),historical.indexOf('\n$u31$;',historical.indexOf('CREATE FUNCTION private.iberfit_u31'))+7);
const staged=transformReviewedU31(definition);
const count=(s,a)=>s.split(a).length-1;
test('rejects historical or edited definitions in real staging entry point',()=>{assert.equal(REVIEWED_U31_SHA256,'d1cbf1da5f941a9b0a41185cdd8551aed11cd7e5b64299d12317dc6dfc22a24a');assert.throws(()=>stageDatedPreparation(definition),/UNREVIEWED/);assert.throws(()=>stageDatedPreparation(staged),/UNREVIEWED/);});
test('rejects missing or duplicate anchors and unexpected definitions',()=>{assert.throws(()=>transformReviewedU31(definition.replace('  v_results jsonb;','  v_other jsonb;')),/ANCHOR_DRIFT/);assert.throws(()=>transformReviewedU31(definition+'\n  v_results jsonb;'),/ANCHOR_DRIFT/);assert.throws(()=>transformReviewedU31(staged),/DEFINITION_INVALID/);assert.throws(()=>transformReviewedU31('SELECT 1'),/DEFINITION_INVALID/);});
test('admission happens twice, after execution revision and identity checks',()=>{assert.equal(count(staged,'EX43_FROZEN_SOURCE_DRIFT'),2);for(const phase of ["ELSIF v_type='OCURRENCIA_GUARDAR_PROGRESO' THEN","ELSE -- OCURRENCIA_COMPLETAR:"]){const part=staged.slice(staged.indexOf(phase));assert.ok(part.indexOf('EXECUTION_REVISION_MISMATCH')<part.indexOf('EX43_FROZEN_SOURCE_DRIFT'));assert.ok(part.indexOf('U31_EXECUTION_OWNER_MISMATCH')<part.indexOf('EX43_FROZEN_SOURCE_DRIFT'));assert.ok(part.indexOf('PREPARATION_CONTENT_INVALID')<part.indexOf('UPDATE public.domain_entities_v26'));}});
test('uses canonical stored queue rather than payload plan',()=>{assert.equal(count(staged,"v_occ.prescription_snapshot->'queue'"),5);assert.equal(count(staged,"v_execution_state.body->'sourceSnapshot' IS DISTINCT FROM v_occ.prescription_snapshot"),2);assert.doesNotMatch(staged,/payload,planSnapshot/);});
test('both writes merge same patch before authoritative body and mirror writes',()=>{assert.equal(count(staged,'v_execution_body:=v_execution_body || v_preparation_patch;'),2);assert.equal(count(staged,'PREPARATION_BODY_SIZE_LIMIT'),2);assert.ok(staged.indexOf('v_execution_body:=v_execution_body || v_preparation_patch;')<staged.indexOf('U31_PROGRESS_CAS_LOST'));const last=staged.lastIndexOf('v_execution_body:=v_execution_body || v_preparation_patch;');assert.ok(last<staged.indexOf('v_validation:=public.iberfit_validate_execution_completion_v26(v_execution_body);'));assert.equal(count(staged,'summary=v_execution_body'),count(definition,'summary=v_execution_body'));});
test('legacy omission does not initialize an empty field; rejection does not write',()=>{assert.match(staged,/v_preparation_patch jsonb := '\{\}'::jsonb/);assert.equal(count(staged,"IF v_execution_state.body ? 'preparationResults' OR (p_command->'payload') ? 'preparationResults' THEN"),2);assert.equal(count(staged,"IF v_preparation_results IS NOT NULL THEN"),2);assert.equal(count(staged,"'reason','PREPARATION_CONTENT_INVALID'"),2);});
test('existing lock, receipt, CAS and permissions boundary unchanged',()=>{for(const fragment of ['pg_advisory_xact_lock(','OPERATION_ID_REUSED','U31_PROGRESS_CAS_LOST','U31_PROGRESS_MIRROR_CAS_LOST','requestHash','SECURITY DEFINER','SET search_path TO'])assert.equal(count(staged,fragment),count(definition,fragment));assert.doesNotMatch(staged,/GRANT\s+EXECUTE/i);});
test('changed observations conservatively reject already persisted work or paused state',()=>{assert.equal(count(staged,'PREPARATION_POSITION_INVALID'),2);assert.equal(count(staged,'PREPARATION_WORK_ALREADY_RECORDED'),2);assert.equal(count(staged,"jsonb_object_keys((v_execution_state.body->'results')||(v_execution_state.body->'skippedSets'))"),2);});
test('SQL core inserted literally without replacement-string interpolation',()=>{
 const guard=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
 const core=guard.split('-- EX42 CORE BEGIN\n')[1].split('-- EX42 CORE END')[0].trimEnd();
 assert.equal(count(staged,core),2);
});
test('unsupported transitions cannot acknowledge a submitted preparation field',()=>{
 assert.equal(count(staged,'PREPARATION_TRANSITION_INVALID'),1);
 assert.ok(staged.indexOf('ROLE_NOT_ALLOWED')<staged.indexOf('PREPARATION_TRANSITION_INVALID'));
 assert.ok(staged.indexOf('PREPARATION_TRANSITION_INVALID')<staged.indexOf('pg_advisory_xact_lock('));
});
test('exact live QA/PROD definition stages successfully, preserves autonomous date guard and rollback',()=>{
 const live=readFileSync(new URL('../docs/product/ex43/u31-reviewed-definition.sql.txt',import.meta.url),'utf8');
 const candidate=stageDatedPreparation(live);
 assert.equal(candidate.activation,'NO_GO');assert.equal(candidate.rollback,live);
 assert.equal(candidate.sourceSha256,REVIEWED_U31_SHA256);
 assert.match(candidate.definition,/IBERFIT_M1_AUTONOMOUS_DATES_V1/);
 assert.equal(count(candidate.definition,'EX43_FROZEN_SOURCE_DRIFT'),2);
 assert.throws(()=>stageDatedPreparation(live+'\n'),/UNREVIEWED/);
});
