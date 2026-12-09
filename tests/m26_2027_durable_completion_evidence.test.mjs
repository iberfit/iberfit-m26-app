import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecution,startExecution,recordSet,advanceExecution,finishExecution,buildExecutionCommand} from '../src/m26/workflows/session-execution.js';
import {createExecutionRecoveryCoordinator,createMemoryExecutionRecoveryStore} from '../src/m26/workflows/session-recovery.js';

const session={id:'session-a',clientId:'client-a',revision:4,blocks:[{id:'block-a',type:'exercise',exerciseId:'exercise-a',sets:1,reps:'8',restSeconds:60,targetRpe:7,targetRir:3}]};
const id='execution-a',conflict='REMOTE_SETTLED_LOCAL_EVIDENCE_CONFLICT';
function fixture(status='ack'){
  const execution=createExecution({session,clientId:session.clientId,executionId:id});
  startExecution(execution);recordSet(execution,session,{reps:8,load:'40 kg',rpe:8,rir:2,notes:'OK'});advanceExecution(execution);
  const completed=structuredClone(execution);finishExecution(completed,{sessionRpe:8,comment:'Cierre original',pain:false});
  const patch=buildExecutionCommand(completed,execution.revision).payload.patch;
  const store=createMemoryExecutionRecoveryStore({ownerId:'owner-a'}),settled=[],errors=[];
  const context={execution,session,sessionRevision:session.revision};
  const commandBus={recoverExecutionCompletion:async()=>({operation:{operationId:id,status},patch}),settleExecutionCompletion:async x=>{settled.push(x);return true;},flushPending:async()=>({online:true,attempted:1,results:[{operationId:id,kind:'ack',ok:true,response:{executionRevision:9}}]})};
  const coordinator=createExecutionRecoveryCoordinator({store,commandBus,getActiveContext:()=>context,onReconcileError:e=>errors.push(e)});
  return {execution,completed,patch,context,store,coordinator,settled,errors};
}
function changeResult(execution){const key=Object.keys(execution.results)[0];execution.results[key].reps=11;execution.syncStatus='pending';execution.pendingOperationIds=[id];return structuredClone(execution.results);}
for(const status of ['pending','ack'])test(`durable ${status} cannot overwrite divergent recorded repetitions or retire their checkpoint`,async()=>{
  const f=fixture(status),results=changeResult(f.execution);
  await f.store.save({...f.context,dirty:true});
  const recovered=await f.coordinator.recover(id);
  assert.equal(recovered.execution.syncStatus,'conflict');assert.equal(recovered.execution.lastSyncError,conflict);
  assert.deepEqual(recovered.execution.results,results);assert.deepEqual((await f.store.load(id)).execution.results,results);
  assert.deepEqual(f.settled,[]);assert.equal(f.patch.results[Object.keys(results)[0]].reps,8);
});
test('persist preserves divergent completed feedback and does not advertise confirmed completion',async()=>{
  const f=fixture();Object.assign(f.execution,f.completed,{syncStatus:'pending',pendingOperationIds:[id]});f.execution.feedback={...f.execution.feedback,comment:'Comentario posterior'};
  await f.coordinator.persist(f.context);await f.coordinator.settle(f.execution);
  assert.equal(f.execution.syncStatus,'conflict');assert.equal(f.execution.feedback.comment,'Comentario posterior');
  assert.equal((await f.store.load(id)).execution.feedback.comment,'Comentario posterior');assert.deepEqual(f.settled,[]);
});
test('flush ACK cannot clean or retire an execution with conflicting durable completion evidence',async()=>{
  const f=fixture(),results=changeResult(f.execution);
  await f.coordinator.synchronize();
  assert.equal(f.execution.syncStatus,'conflict');assert.equal(f.execution.lastSyncError,conflict);assert.deepEqual(f.execution.results,results);
  assert.deepEqual((await f.store.load(id)).execution.results,results);assert.deepEqual(f.settled,[]);
});
test('matching completed evidence restores the terminal snapshot and preserves the higher known revision',async()=>{
  const f=fixture();f.execution.revision=12;
  const recovered=await f.coordinator.persist(f.context);
  assert.equal(recovered.execution.status,'completed');assert.equal(f.execution.revision,12);assert.equal(f.execution.syncStatus,'clean');assert.deepEqual(f.settled,[id]);
});
test('matching durable completion intentionally clears pre-completion draft fields',async()=>{
  const f=fixture('pending');f.execution.finalFeedbackDraft={comment:'Cierre original',sessionRpe:8};
  const recovered=await f.coordinator.persist(f.context);
  assert.equal(recovered.execution.status,'completed');assert.equal(recovered.execution.syncStatus,'pending');assert.deepEqual(f.execution.feedback,f.completed.feedback);
});
test('a failed conflict-marker write never consumes the ACK or erases the previously saved evidence',async()=>{
  const f=fixture(),results=changeResult(f.execution);
  await f.store.save({...f.context,dirty:true});
  const store={...f.store,save:async()=>{throw Error('synthetic-storage-failure');}};
  const coordinator=createExecutionRecoveryCoordinator({store,commandBus:{recoverExecutionCompletion:async()=>({operation:{operationId:id,status:'ack'},patch:f.patch}),settleExecutionCompletion:async x=>{f.settled.push(x);return true;}},onReconcileError:e=>f.errors.push(e)});
  const recovered=await coordinator.recover(id);
  assert.equal(recovered.execution.syncStatus,'conflict');assert.deepEqual(recovered.execution.results,results);
  assert.deepEqual((await f.store.load(id)).execution.results,results);assert.deepEqual(f.settled,[]);assert.equal(f.errors.length,1);
});
