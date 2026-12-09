import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createActionOutcomeRetryGuard} from '../src/m26/engagement/engagement-controller.js';
import {createEngagementCommandService} from '../src/m26/engagement/command-service.js';
import {createCommandBus,createMemoryOperationRepository} from '../src/m26/command-bus.js';
import {M26_EXTENDED_COMMAND_REGISTRY} from '../src/m26/command-catalog.js';
import {stageActionReceiptBundle,stageActionReceiptWrapper,historicalActionWrapper} from '../scripts/ex60_stage_action_receipts.mjs';
const clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d',trackingId='fd7f2e99-5a3f-49d7-86df-e49e9cdb8f0b',other='fd7f2e99-5a3f-49d7-86df-e49e9cdb8f0c';
const outcome={outcomeStatus:'stable',outcomeSummary:'Esfuerzo estable',outcomeEvidence:'RPE 7',reviewedAt:'2026-12-08'};
const request={ownerId:'coach-a',role:'coach',clientId,trackingId,baseRevision:1,outcome};
const sha256=s=>createHash('sha256').update(s).digest('hex');
const svc=bus=>createEngagementCommandService({commandBus:bus,installedRegistry:M26_EXTENDED_COMMAND_REGISTRY,getRole:()=> 'coach'});
test('closing retry preserves same identity across normalized input and rejects changed results or revision',()=>{
 const g=createActionOutcomeRetryGuard(),i=g.acquire(request);
 assert.equal(g.acquire({...request,outcome:{...outcome,outcomeSummary:' Esfuerzo estable '}}),i);
 assert.throws(()=>g.acquire({...request,outcome:{...outcome,outcomeEvidence:'RPE 8'}}),/RETRY_CHANGED/);
 assert.throws(()=>g.acquire({...request,baseRevision:2}),/RETRY_CHANGED/);
 assert.equal(g.acquire(request),i);
});
test('closing intents remain isolated by client and entity and owner',()=>{
 const g=createActionOutcomeRetryGuard(),i=g.acquire(request);
 assert.notEqual(g.acquire({...request,trackingId:other}).operationId,i.operationId);
 assert.notEqual(g.acquire({...request,clientId:other}).operationId,i.operationId);
 const j=g.acquire({...request,ownerId:'coach-b'});assert.notEqual(j.operationId,i.operationId);
 const k=g.acquire({...request,ownerId:'coach-b',role:'admin'});assert.notEqual(k.operationId,j.operationId);
 assert.throws(()=>g.acquire({...request,role:'client'}),/ROLE_FORBIDDEN/);
});
test('retry guard rejects invalid result before reserving, never evicts unresolved intent',()=>{
 const g=createActionOutcomeRetryGuard({maxPending:1});
 assert.throws(()=>g.acquire({...request,outcome:{...outcome,outcomeEvidence:''}}),/REVIEW_INVALID/);
 assert.throws(()=>g.acquire({...request,baseRevision:0}),/REVIEW_INVALID/);
 const i=g.acquire(request);assert.throws(()=>g.acquire({...request,trackingId:other}),/RETRY_LIMIT/);
 g.release(clientId,trackingId,{});assert.equal(g.acquire(request),i);
 g.release(clientId,trackingId,i);assert.notEqual(g.acquire(request).operationId,i.operationId);
});
test('close cannot dispatch while a different create or close of the same entity remains pending',async()=>{
 const intent=createActionOutcomeRetryGuard().acquire(request);let sends=0;
 const record={type:'ACCION_RESULTADO_REGISTRAR',entityType:'action_outcome',clientId,entityId:trackingId,status:'pending',operationId:other};
 const bus={pending:async()=>[record],enqueue(){throw Error('unexpected enqueue');},execute:async c=>{sends++;return c;}};
 await assert.rejects(svc(bus).recordActionOutcome({...request,...intent}),/OUTCOME_PENDING/);
 record.type='ACCION_SEGUIMIENTO_REGISTRAR';await assert.rejects(svc(bus).recordActionOutcome({...request,...intent}),/OUTCOME_PENDING/);
 assert.equal(sends,0);
 record.entityId=other;await svc(bus).recordActionOutcome({...request,...intent});assert.equal(sends,1);
 record.entityId=trackingId;record.operationId=intent.operationId;await svc(bus).recordActionOutcome({...request,...intent});assert.equal(sends,2);
});
test('lost close ACK and repeated operation produce one modeled commit using real command bus',async()=>{
 const intent=createActionOutcomeRetryGuard().acquire(request),repo=createMemoryOperationRepository(),applied=new Map();let sends=0;
 const bus=createCommandBus({repository:repo,registry:M26_EXTENDED_COMMAND_REGISTRY,getToken:async()=> 'synthetic',getRole:()=> 'coach',transport:{preflight:async()=>({kind:'ready'}),execute:async(_token,c)=>{sends++;if(!applied.has(c.operationId)){applied.set(c.operationId,c);throw new Error('lost close ACK');}return {kind:'ack',operationId:c.operationId,remoteRevision:2,duplicate:true,entityId:c.entityId,clientId:c.clientId};}}});
 await assert.rejects(svc(bus).recordActionOutcome({...request,...intent}),/lost close ACK/);
 assert.equal((await bus.pending()).length,1);
 await assert.rejects(svc(bus).recordActionOutcome(request),/OUTCOME_PENDING/);
 await assert.rejects(svc(bus).recordActionOutcome({...request,...intent,outcome:{...outcome,outcomeEvidence:'RPE 8'}}),/OPERATION_ID_COLLISION/);
 const r=await svc(bus).recordActionOutcome({...request,...intent});assert.equal(r.ok,true);assert.equal(r.command.operationId,intent.operationId);assert.equal(r.command.entityId,trackingId);assert.equal(applied.size,1);assert.equal(sends,2);assert.equal((await bus.pending()).length,0);
});
test('new command bus with same durable repository blocks new close after lost ACK',async()=>{
 const repo=createMemoryOperationRepository(),i=createActionOutcomeRetryGuard().acquire(request);
 let sends=0;const make=()=>createCommandBus({repository:repo,registry:M26_EXTENDED_COMMAND_REGISTRY,getToken:async()=> 'synthetic',getRole:()=> 'coach',transport:{preflight:async()=>({kind:'ready'}),execute:async()=>{sends++;throw Error('network loss');}}});
 const first=make();await assert.rejects(svc(first).recordActionOutcome({...request,...i}),/network loss/);first.dispose();
 const second=make();await assert.rejects(svc(second).recordActionOutcome({...request,...createActionOutcomeRetryGuard().acquire(request)}),/OUTCOME_PENDING/);assert.equal(sends,1);
});
test('stage exact rollback fingerprints for all three reviewed QA definitions; refuse drift',()=>{
 const b=stageActionReceiptBundle();assert.equal(b.activation,'NO_GO');
 assert.equal(sha256(b.validator.rollback),'40af6979e4b38183dc4cf9e46fb42a18d3953d4188023ed3ab5d0752dc675d6c');assert.equal(sha256(b.preflight.rollback),'9035d05e1e5f51628e93b694037ac7a6a89c00cfc2e2fd2926581ee64fafc0ce');assert.equal(sha256(b.execute.rollback),'4cf3cc4625f720a8d93469f2b59012e927587a603f8e7c19b38a912ff5d7e870');
 for(const kind of ['preflight','execute'])assert.throws(()=>stageActionReceiptWrapper(kind,historicalActionWrapper(kind)+' '),/UNREVIEWED/);
});
test('both wrappers authenticate and authorize before looking up receipts; legacy replay before strict text validation',()=>{
 const b=stageActionReceiptBundle();for(const k of ['preflight','execute']){
 const sql=b[k].definition;const lookup=sql.indexOf('select * into v_receipt from public.command_receipts_v26');
 for(const check of ['iberfit_require_privileged_assurance_v65d','auth.uid() is null','iberfit_can_access_client_v26','iberfit_canary_enabled_v26','d.enabled=true','pg_advisory_xact_lock'])assert.ok(sql.indexOf(check)>=0&&sql.indexOf(check)<lookup,`${k}: ${check}`);
 assert.ok(lookup<sql.indexOf('iberfit_validate_action_outcome_v26'));assert.match(sql,/duplicate',true,'receipt',to_jsonb\(v_receipt\)/);
 for(const field of ['actor_user_id','command_type','entity_type','entity_id','client_id','base_revision'])assert.match(sql,new RegExp(`v_receipt\\.${field}`));
 assert.match(sql,/SECURITY DEFINER\n SET search_path TO ''/);assert.doesNotMatch(sql,/\bGRANT\b/i);
 }
});
test('fresh executor intercepts unexpected ACK before returning it and preflight cannot leak colliding receipt',()=>{
 const b=stageActionReceiptBundle();assert.ok(b.execute.definition.indexOf('ACTION_OUTCOME_OPERATION_COLLISION')<b.execute.definition.indexOf('insert into public.domain_entities_v26'));
 assert.match(b.execute.definition,/if v_response->'receipt' is distinct from to_jsonb\(v_receipt\) then\s+raise exception/);
 assert.match(b.preflight.definition,/v_replay_id is not null and v_response->>'kind'='ack'/);
 assert.match(b.preflight.definition,/or v_response->'receipt' is distinct from to_jsonb\(v_receipt\) then/);
});
