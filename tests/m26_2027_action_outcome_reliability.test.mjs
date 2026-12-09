import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createActionTrackingRetryGuard} from '../src/m26/engagement/engagement-controller.js';
import {createEngagementCommandService} from '../src/m26/engagement/command-service.js';
import {createCommandBus,createMemoryOperationRepository} from '../src/m26/command-bus.js';
import {M26_EXTENDED_COMMAND_REGISTRY} from '../src/m26/command-catalog.js';
import {stageActionOutcome,historicalActionOutcomeBody,REVIEWED_ACTION_OUTCOME_BODY_SHA256} from '../scripts/ex59_stage_action_outcome.mjs';
const clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d';
const another='fd7f2e99-5a3f-49d7-86df-e49e9cdb8f0b';
const tracking={signalSource:'session',signalSummary:'Mayor esfuerzo observado',decisionSummary:'Ajustar volumen',interventionType:'load_adjustment',interventionSummary:'Reducir una serie',expectedOutcome:'Esfuerzo comparable',reviewAt:'2026-12-12'};
const request={ownerId:'coach-a',role:'coach',clientId,tracking};
const sha256=s=>createHash('sha256').update(s).digest('hex');
test('retry identity persists on same normalized draft; distinct clients use distinct ids',()=>{
 const guard=createActionTrackingRetryGuard(); const a=guard.acquire(request);
 assert.equal(guard.acquire({...request,tracking:{...tracking,signalSummary:'  Mayor esfuerzo observado  '}}),a);
 assert.notEqual(guard.acquire({...request,clientId:another}).operationId,a.operationId);
 assert.notEqual(a.entityId,a.operationId);
});
test('editing unresolved create does not silently produce new decision',()=>{
 const g=createActionTrackingRetryGuard();const a=g.acquire(request);
 assert.throws(()=>g.acquire({...request,tracking:{...tracking,expectedOutcome:'Otro objetivo'}}),/RETRY_CHANGED/);
 assert.equal(g.acquire(request),a);
});
test('confirmed release and deliberate new identical decision get fresh identity',()=>{
 const g=createActionTrackingRetryGuard(),a=g.acquire(request);g.release(clientId,a);
 const b=g.acquire(request);assert.notEqual(a.operationId,b.operationId);g.release(clientId,a);assert.equal(g.acquire(request),b);
});
test('owner or role changes and disposal clear old retry identity',()=>{
 const g=createActionTrackingRetryGuard(),a=g.acquire(request);assert.notEqual(g.acquire({...request,ownerId:'coach-b'}).operationId,a.operationId);
 const b=g.acquire({...request,role:'admin'});assert.notEqual(b.operationId,a.operationId);g.clear();assert.notEqual(g.acquire({...request,role:'admin'}).operationId,b.operationId);
 assert.throws(()=>g.acquire({...request,role:'client'}),/ROLE_FORBIDDEN/);
});
test('invalid draft never reserves a slot; unresolved limit does not evict',()=>{
 const g=createActionTrackingRetryGuard({maxPending:1});assert.throws(()=>g.acquire({...request,tracking:{}}),/INVALID/);
 const a=g.acquire(request);assert.throws(()=>g.acquire({...request,clientId:another}),/RETRY_LIMIT/);assert.equal(g.acquire(request),a);
});
function serviceWith(bus){return createEngagementCommandService({commandBus:bus,installedRegistry:M26_EXTENDED_COMMAND_REGISTRY,getRole:()=> 'coach'});}
test('same operation passes pending guard; different operation is blocked without transport',async()=>{
 const intent=createActionTrackingRetryGuard().acquire(request);let sends=0;
 const bus={pending:async()=>[{type:'ACCION_SEGUIMIENTO_REGISTRAR',entityType:'action_outcome',clientId,status:'pending',operationId:intent.operationId}],enqueue(){throw Error('unexpected enqueue');},execute:async c=>{sends++;return c;}};
 const service=serviceWith(bus);
 await assert.rejects(service.recordActionTracking({clientId,tracking}),/ACTION_TRACKING_PENDING/);assert.equal(sends,0);
 const sent=await service.recordActionTracking({clientId,tracking,...intent});assert.equal(sent.operationId,intent.operationId);assert.equal(sent.entityId,intent.entityId);assert.equal(sends,1);
 await service.recordActionTracking({clientId:another,tracking});assert.equal(sends,2);
});
test('real command bus lost ACK keeps operation pending; retry same intent applies exactly once in model',async()=>{
 const intent=createActionTrackingRetryGuard().acquire(request);const applied=new Map();let attempts=0;
 const bus=createCommandBus({repository:createMemoryOperationRepository(),registry:M26_EXTENDED_COMMAND_REGISTRY,getToken:async()=> 'synthetic',getRole:()=> 'coach',transport:{preflight:async()=>({kind:'ready'}),execute:async(_token,c)=>{attempts++;if(!applied.has(c.operationId)){applied.set(c.operationId,c);throw new Error('lost ACK');}return {kind:'ack',operationId:c.operationId,remoteRevision:1,duplicate:true,entityId:c.entityId,clientId:c.clientId};}}});
 const svc=serviceWith(bus);await assert.rejects(svc.recordActionTracking({clientId,tracking,...intent}),/lost ACK/);
 assert.equal((await bus.pending()).length,1);await assert.rejects(svc.recordActionTracking({clientId,tracking}),/ACTION_TRACKING_PENDING/);
 const result=await svc.recordActionTracking({clientId,tracking,...intent});assert.equal(result.ok,true);assert.equal(result.command.entityId,intent.entityId);assert.equal(result.command.operationId,intent.operationId);assert.equal(applied.size,1);assert.equal(attempts,2);assert.equal((await bus.pending()).length,0);
});
test('staged SQL source fingerprint and exact rollback match reviewed QA',()=>{
 const body=historicalActionOutcomeBody(),staged=stageActionOutcome(body);assert.equal(sha256(body),REVIEWED_ACTION_OUTCOME_BODY_SHA256);assert.equal(sha256(staged.rollback),'40af6979e4b38183dc4cf9e46fb42a18d3953d4188023ed3ab5d0752dc675d6c');assert.equal(staged.activation,'NO_GO');assert.throws(()=>stageActionOutcome(body+' '),/UNREVIEWED/);
});
test('candidate preserves permission checks before guarded private lookup; no grants or migration',()=>{
 const staged=stageActionOutcome(historicalActionOutcomeBody());const sql=staged.definition;
 assert.match(sql,/STABLE SECURITY DEFINER\n SET search_path TO ''/);assert.ok(sql.indexOf('CLIENT_ACCESS_DENIED')<sql.indexOf('e.created_at'));assert.ok(sql.indexOf('M26_CANARY_NOT_ENABLED')<sql.indexOf('e.created_at'));
 assert.match(sql,/e\.entity_type='action_outcome' and e\.entity_id=v_entity_id and e\.client_id=v_client_id/);assert.doesNotMatch(sql,/\b(?:GRANT|ALTER TABLE|INSERT INTO|DELETE FROM)\b/i);
});
test('candidate rejects missing patches and requires evidence/date only in closure branch',()=>{
 const sql=stageActionOutcome(historicalActionOutcomeBody()).definition;
 assert.match(sql,/jsonb_typeof\(v_patch\) is distinct from 'object'/);assert.match(sql,/outcomeStatus' <> 'not_assessable'/);assert.match(sql,/char_length\(regexp_replace\(regexp_replace/);assert.match(sql,/v_value::date > \(now\(\) at time zone 'America\/Santiago'\)::date/);assert.match(sql,/v_created_day is null or v_value::date < v_created_day/);
});
