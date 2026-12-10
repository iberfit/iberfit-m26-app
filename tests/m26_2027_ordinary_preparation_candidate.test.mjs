import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {stageOrdinaryPreparation,REVIEWED_RC29_SHA256,REVIEWED_U32_SHA256} from '../scripts/ex45_stage_ordinary_preparation.mjs';
const history=readFileSync(new URL('../supabase/migrations/20261013162700_m37_start_patch_integrity.sql',import.meta.url),'utf8');
const definition=history.slice(history.indexOf('CREATE OR REPLACE FUNCTION '));
const queueMigration=readFileSync(new URL('../supabase/migrations/20261025203500_signature_u32_private_coach_occurrence_batch_v1.sql',import.meta.url),'utf8');
const queueBody=queueMigration.split('AS $queue$')[1].split('$queue$;')[0];
const queueDefinition="CREATE OR REPLACE FUNCTION private.iberfit_u32_build_execution_queue_v1(p_blocks jsonb)\n RETURNS jsonb\n LANGUAGE plpgsql\n IMMUTABLE\n SET search_path TO ''\nAS $function$"+queueBody+'$function$\n';
const options={queueDefinition};
const {definition:sql,rollback,activation}=stageOrdinaryPreparation(definition,options);
const count=(s,a)=>s.split(a).length-1;
const before=(a,b)=>{assert.ok(sql.indexOf(a)>=0,a);assert.ok(sql.indexOf(b)>sql.indexOf(a),`${a} before ${b}`);};
test('exact catalog identity and rollback, no migration or activation',()=>{
 assert.equal(createHash('sha256').update(definition).digest('hex'),REVIEWED_RC29_SHA256);
 assert.equal(createHash('sha256').update(queueDefinition).digest('hex'),REVIEWED_U32_SHA256);
 assert.equal(rollback,definition);assert.equal(activation,'NO_GO');assert.equal(count(sql,'CREATE OR REPLACE FUNCTION'),1);assert.doesNotMatch(sql,/GRANT\s+EXECUTE/i);
});
test('refuses drifted executor and queue identity',()=>{
 assert.throws(()=>stageOrdinaryPreparation(definition+'\n',options),/UNREVIEWED/);
 assert.throws(()=>stageOrdinaryPreparation(definition,{queueDefinition:'bad'}),/UNREVIEWED/);
 assert.throws(()=>stageOrdinaryPreparation(definition,{queueDefinition:queueDefinition+'\n'}),/UNREVIEWED/);
 assert.throws(()=>stageOrdinaryPreparation(definition,{queueSha256:REVIEWED_U32_SHA256}),/UNREVIEWED/);
 assert.throws(()=>stageOrdinaryPreparation(definition),/UNREVIEWED/);
 assert.throws(()=>stageOrdinaryPreparation(sql,options),/UNREVIEWED/);
});
test('freeze occurs only after original authorization, transition, start patch and locks',()=>{
 for(const a of ['CLIENT_ACCESS_DENIED','ROLE_NOT_ALLOWED','REVISION_MISMATCH','INVALID_TRANSITION','M37_START_PATCH_FORBIDDEN','ACTIVE_EXECUTION_EXISTS','CONFIRMED_APPOINTMENT_REQUIRED'])before(a,'-- EX45: opt in only at start');
 before('-- EX45: opt in only at start',"perform public.iberfit_persist_entity_v26('session_execution',v_execution_id");
});
test('freeze uses canonical server blocks and supported published snapshot shapes',()=>{
 assert.match(sql,/if \(case jsonb_typeof\(v_body->'publishedSnapshot'\)[\s\S]*?else true end\) then/);
 assert.match(sql,/when 'array' then v_body->'publishedSnapshot' is distinct from v_body->'blocks'/);
 assert.match(sql,/when 'object' then v_body#>'\{publishedSnapshot,blocks\}' is distinct from v_body->'blocks'/);
 assert.match(sql,/v_preparation_queue:=private\.iberfit_u32_build_execution_queue_v1\(v_body->'blocks'\)/);
 assert.doesNotMatch(sql,/iberfit_u32_build_execution_queue_v1\(v_payload/);
});
test('ordinary observations are explicitly versioned and excluded from generic patch',()=>{
 assert.match(sql,/\(v_payload->'patch'\) \?\| array\['preparationSourceV1','preparationResults'\]/);
 assert.match(sql,/\(v_payload->'progressSnapshot'\) \?\| array\['preparationSourceV1','preparationResults'\]/);
 assert.match(sql,/v_payload->'preparationWriteVersion' is distinct from '1'::jsonb/);
 assert.match(sql,/v_command_type not in \('EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR'\)/);
});
test('enrolled writer checks revision even if caller tries to disable conflict handling',()=>{
 assert.match(sql,/or not v_conflict_sensitive or v_base_revision is distinct from v_revision/);
 assert.match(sql,/v_body#>>'\{preparationSourceV1,executionId\}' is distinct from v_entity_id::text/);
 assert.match(sql,/v_body#>>'\{preparationSourceV1,clientId\}' is distinct from v_client_id::text/);
 assert.match(sql,/v_body#>>'\{preparationSourceV1,sessionId\}' is distinct from v_body->>'sessionId'/);
 assert.match(sql,/v_body->>'occurrenceId' is not null/);
});
test('generic completion patch cannot replace protected source identity',()=>{
 assert.match(sql,/unnest\(array\['id','clientId','sessionId','appointmentId','occurrenceId','sourceRevision','sourceSnapshot'\]\)/);
 before('EX45_FROZEN_SOURCE_DRIFT','v_next_body:=v_body ||');
});
test('EX42 admission is identical and receives the server-frozen queue',()=>{
 const core=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8').split('-- EX42 CORE BEGIN\n')[1].split('-- EX42 CORE END')[0].trimEnd();
 assert.equal(count(sql,core),1);
 assert.match(sql,/SELECT 1,v_body->'preparationResults',v_payload->'preparationResults',v_body#>'\{preparationSourceV1,queue\}'/);
 before('EX45_PREPARATION_CONTENT_INVALID','v_next_body:=v_body ||');
});
test('ordinary old and new effective work shapes are checked before accepting changed observations',()=>{
 for(const field of ["v_body->'results'","v_body->'skippedSets'","v_body#>'{progressSnapshot,results}'","v_body#>'{progressSnapshot,skippedSets}'"])assert.ok(sql.includes(field));
 assert.match(sql,/v_status is distinct from 'en_curso'/);
 before('EX45_PREPARATION_WORK_ALREADY_RECORDED','v_next_body:=v_body ||');
});
test('preparation merge and size check precede completion side effects',()=>{
 before('v_next_body:=v_next_body||v_preparation_patch;',"delete from public.active_execution_locks_v26");
 before('EX45_PREPARATION_BODY_LIMIT',"delete from public.active_execution_locks_v26");
 assert.match(sql,/if v_preparation_results is not null then/);
});
test('legacy starts and no-field writes leave the existing flow intact',()=>{
 assert.match(sql,/if v_payload \? 'preparationWriteVersion' then/);
 assert.match(sql,/v_preparation_patch jsonb := '\{\}'::jsonb/);
 for(const a of ['pg_advisory_xact_lock(','insert into public.command_receipts_v26','perform public.iberfit_persist_entity_v26(','M37_LEGACY_ID_SCOPE_CONFLICT','EJECUCION_COMPLETAR\' then','SECURITY DEFINER','SET search_path TO'])assert.equal(count(sql,a),count(definition,a),a);
});
test('runtime transport barrier remains unchanged and no staged generator imported by player',()=>{
 const engine=readFileSync(new URL('../src/m26/workflows/strength-preparation.js',import.meta.url),'utf8');
 assert.match(engine,/M26_PREPARATION_TRANSPORT_NOT_CERTIFIED/);
 const player=readFileSync(new URL('../src/m26/workflows/session-execution.js',import.meta.url),'utf8');
 assert.match(player,/assertPreparationTransportReady\(execution\)/);assert.doesNotMatch(player,/ex45_stage_ordinary_preparation|preparationWriteVersion/);
});
