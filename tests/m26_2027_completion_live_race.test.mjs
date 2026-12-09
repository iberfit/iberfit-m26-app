import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecution,startExecution,recordSet,advanceExecution,finishExecution,buildExecutionCommand} from '../src/m26/workflows/session-execution.js';
import {createExecutionRecoveryCoordinator,createMemoryExecutionRecoveryStore} from '../src/m26/workflows/session-recovery.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const id='execution-a',conflict='REMOTE_SETTLED_LOCAL_EVIDENCE_CONFLICT';
function fixture(stage,status='ack'){
 const session={id:'session-a',clientId:'client-a',revision:4,blocks:[{id:'block-a',type:'exercise',exerciseId:'exercise-a',sets:1,reps:'8',restSeconds:60}]};
 const execution=createExecution({session,clientId:session.clientId,executionId:id});
 startExecution(execution);recordSet(execution,session,{reps:8,load:'40 kg',rpe:8,rir:2});advanceExecution(execution);
 execution.syncStatus='pending';execution.pendingOperationIds=[id];
 const completed=structuredClone(execution);finishExecution(completed,{sessionRpe:8,comment:'Original',pain:false});
 const patch=buildExecutionCommand(completed,execution.revision).payload.patch;
 const original=createMemoryExecutionRecoveryStore({ownerId:'owner-a'}),entered=deferred(),release=deferred();
 const context={execution,session,sessionRevision:4};let active=context,saves=0,ownerCurrent=true;const settled=[];
 const pause=async(name)=>{if(stage===name){entered.resolve();await release.promise;}};
 const store={...original,save:async (input,expected)=>{const saved=await original.save(input,expected);if(++saves===1)await pause('initial-save');if(saves===2)await pause('overlay-save');return saved;},remove:async (id,expected)=>{await pause('remove');return original.remove(id,expected);}};
 const bus={recoverExecutionCompletion:async()=>{await pause('lookup');return {operation:{operationId:id,status},patch};},settleExecutionCompletion:async id=>{settled.push(id);await pause('settle');return true;},flushPending:async()=>({results:[{operationId:id,kind:'ack',ok:true,response:{executionRevision:9}}]})};
 const coordinator=createExecutionRecoveryCoordinator({store,commandBus:bus,getActiveContext:()=>active,isCurrentOwner:()=>ownerCurrent});
 return {execution,context,store,coordinator,entered,release,settled,retire:()=>{active=null;},retireOwner:()=>{ownerCurrent=false;},replace:()=>{context.execution=structuredClone(execution);}};
}
for(const stage of ['initial-save','lookup','overlay-save','settle','remove'])test(`completion preserves live repetitions changed during ${stage}`,async()=>{
 const f=fixture(stage),work=f.coordinator.persist(f.context);await f.entered.promise;
 const key=Object.keys(f.execution.results)[0];f.execution.results[key].reps=12;
 f.release.resolve();await work;
 assert.equal(f.execution.results[key].reps,12);assert.equal(f.execution.syncStatus,'conflict');assert.equal(f.execution.lastSyncError,conflict);
 const stored=await f.store.load(id);assert.equal(stored.execution.results[key].reps,12);assert.equal(stored.execution.syncStatus,'conflict');
 if(!['settle','remove'].includes(stage))assert.deepEqual(f.settled,[]);
});
test('pending completion never discards feedback draft edited during lookup',async()=>{
 const f=fixture('lookup','pending'),work=f.coordinator.persist(f.context);await f.entered.promise;
 f.execution.finalFeedbackDraft={executionId:id,comment:'Edited during lookup'};f.release.resolve();await work;
 assert.equal(f.execution.finalFeedbackDraft.comment,'Edited during lookup');assert.equal(f.execution.syncStatus,'conflict');assert.equal((await f.store.load(id)).execution.finalFeedbackDraft.comment,'Edited during lookup');
});
test('synchronize preserves concurrent results instead of applying old durable ACK',async()=>{
 const f=fixture('lookup'),work=f.coordinator.synchronize();await f.entered.promise;
 const key=Object.keys(f.execution.results)[0];f.execution.results[key].reps=13;f.release.resolve();await work;
 assert.equal(f.execution.results[key].reps,13);assert.equal(f.execution.syncStatus,'conflict');assert.equal((await f.store.load(id)).execution.results[key].reps,13);assert.deepEqual(f.settled,[]);
});
for(const action of ['retire','replace'])test(`persist does not settle or project after workspace ${action}`,async()=>{
 const f=fixture('lookup'),work=f.coordinator.persist(f.context);await f.entered.promise;f[action]();f.release.resolve();await work;
 assert.equal(f.execution.status,'awaiting_feedback');assert.equal(f.context.execution.status,'awaiting_feedback');assert.deepEqual(f.settled,[]);assert.equal((await f.store.load(id)).execution.status,'awaiting_feedback');
});
test('settlement does not delete a checkpoint after execution becomes dirty while awaiting ACK cleanup',async()=>{
 const f=fixture('settle');f.execution.status='completed';f.execution.syncStatus='clean';f.execution.pendingOperationIds=[];
 await f.store.save({...f.context,dirty:false});const work=f.coordinator.settle(f.execution);await f.entered.promise;
 f.execution.syncStatus='pending';await f.store.save({...f.context,dirty:true});f.release.resolve();await work;
 assert.equal((await f.store.load(id)).execution.syncStatus,'pending');
});
test('clean execution cannot retire a dirty checkpoint from another recovery copy',async()=>{
 const f=fixture();f.execution.status='completed';f.execution.syncStatus='clean';f.execution.pendingOperationIds=[];
 const divergent=structuredClone(f.execution);divergent.syncStatus='pending';const key=Object.keys(divergent.results)[0];divergent.results[key].reps=15;
 await f.store.save({...f.context,execution:divergent,dirty:true});await f.coordinator.settle(f.execution);
 assert.equal((await f.store.load(id)).execution.results[key].reps,15);assert.deepEqual(f.settled,[]);
});
test('owner retirement during durable lookup prevents projection and cleanup',async()=>{
 const f=fixture('lookup'),work=f.coordinator.persist(f.context);await f.entered.promise;f.retireOwner();f.release.resolve();await work;
 assert.equal(f.execution.status,'awaiting_feedback');assert.deepEqual(f.settled,[]);assert.equal((await f.store.load(id)).execution.status,'awaiting_feedback');
});
test('owner retired before persistence rejects writes and does not flush',async()=>{
 const f=fixture();f.retireOwner();await assert.rejects(f.coordinator.persist(f.context),/OWNER_RETIRED/);
 assert.equal(await f.store.load(id),null);assert.deepEqual(await f.coordinator.synchronize(),{online:true,attempted:0,results:[]});
});
test('settlement restores evidence edited while checkpoint deletion was in flight',async()=>{
 const f=fixture('remove');f.execution.status='completed';f.execution.syncStatus='clean';f.execution.pendingOperationIds=[];
 await f.store.save({...f.context,dirty:false});const work=f.coordinator.settle(f.execution);await f.entered.promise;
 const key=Object.keys(f.execution.results)[0];f.execution.results[key].reps=16;f.release.resolve();await work;
 assert.equal((await f.store.load(id)).execution.results[key].reps,16);assert.equal(f.execution.syncStatus,'conflict');
});
