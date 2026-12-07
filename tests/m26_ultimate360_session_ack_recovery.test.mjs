import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionRecoveryCoordinator} from '../src/m26/workflows/session-recovery.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const context=()=>({session:{id:'session-a',revision:1},execution:{id:'execution-a',status:'active',revision:1,syncStatus:'pending',pendingOperationIds:['operation-a'],results:[{reps:10}],events:[]}});
const ack=(kind='ack')=>({online:true,attempted:1,results:[{operationId:'operation-a',kind,ok:true,response:{executionRevision:2}}]});
function harness({initial=context(),flush=async()=>ack(),saveGate=null,isOnline=()=>true}={}){
 let active=initial;const saved=[],removed=[],entered=deferred(),errors=[];
 const store={load:async()=>null,list:async()=>[],remove:async id=>removed.push(id),save:async input=>{const snapshot=structuredClone(input);saved.push(snapshot);if(saved.length===1){entered.resolve();if(saveGate)await saveGate.promise;}return snapshot;}};
 const recovery=createExecutionRecoveryCoordinator({store,commandBus:{flushPending:flush},getActiveContext:()=>active,isOnline,onReconcileError:e=>errors.push(e)});
 return {recovery,initial,saved,removed,entered,errors,setActive:x=>{active=x;}};
}
test('a late ACK does not project into a replacement workspace',async()=>{
 const gate=deferred(),h=harness({flush:()=>gate.promise}),replacement=context();const pending=h.recovery.synchronize();h.setActive(replacement);gate.resolve(ack());await pending;assert.equal(replacement.execution.syncStatus,'pending');assert.equal(h.saved.length,0);
});
test('a new active execution after flush started is not reconciled using old results',async()=>{
 const gate=deferred(),h=harness({initial:null,flush:()=>gate.promise}),replacement=context();const pending=h.recovery.synchronize();h.setActive(replacement);gate.resolve(ack());await pending;assert.deepEqual(replacement.execution.pendingOperationIds,['operation-a']);assert.equal(h.saved.length,0);
});
test('same workspace with a replacement execution object rejects a late ACK',async()=>{
 const gate=deferred(),h=harness({flush:()=>gate.promise});const pending=h.recovery.synchronize();h.initial.execution=context().execution;gate.resolve(ack());await pending;assert.equal(h.initial.execution.syncStatus,'pending');assert.equal(h.saved.length,0);
});
test('workspace retirement during persistence prevents stale mutation',async()=>{
 const gate=deferred(),h=harness({saveGate:gate});const pending=h.recovery.synchronize();await h.entered.promise;h.setActive(null);gate.resolve();await pending;assert.equal(h.initial.execution.syncStatus,'pending');
});
test('ACK during a second recorded set preserves new results, events and pending operation',async()=>{
 const gate=deferred(),h=harness({saveGate:gate});const pending=h.recovery.synchronize();await h.entered.promise;const e=h.initial.execution;e.results.push({reps:12});e.events.push({type:'SET_RECORDED'});e.pendingOperationIds.push('operation-b');e.revision=3;e.activeSetDraft={reps:9};gate.resolve();await pending;assert.deepEqual(e.results,[{reps:10},{reps:12}]);assert.deepEqual(e.events,[{type:'SET_RECORDED'}]);assert.deepEqual(e.pendingOperationIds,['operation-b']);assert.equal(e.revision,3);assert.equal(e.syncStatus,'pending');assert.deepEqual(e.activeSetDraft,{reps:9});assert.deepEqual(h.saved.at(-1).execution,e);
});
test('normal ACK does not cause an extra write',async()=>{
 const h=harness();const result=await h.recovery.synchronize();assert.deepEqual(result,ack());assert.equal(h.initial.execution.syncStatus,'clean');assert.equal(h.initial.execution.revision,2);assert.equal(h.saved.length,1);
});
test('duplicate server ACK uses the same reconciliation without re-recording data',async()=>{
 const h=harness({flush:async()=>ack('duplicate')});await h.recovery.synchronize();assert.equal(h.initial.execution.syncStatus,'clean');assert.equal(h.initial.execution.results.length,1);assert.equal(h.saved.length,1);
});
test('already applied ACK is ignored and does not cause storage writes',async()=>{
 const h=harness();await h.recovery.synchronize();await h.recovery.synchronize();assert.equal(h.saved.length,1);
});
test('new local conflict survives unrelated earlier successful ACK',async()=>{
 const gate=deferred(),h=harness({saveGate:gate});const pending=h.recovery.synchronize();await h.entered.promise;h.initial.execution.syncStatus='conflict';h.initial.execution.lastSyncError='NEW_CONFLICT';gate.resolve();await pending;assert.equal(h.initial.execution.syncStatus,'conflict');assert.equal(h.initial.execution.lastSyncError,'NEW_CONFLICT');assert.equal(h.saved.at(-1).execution.syncStatus,'conflict');
});
test('offline mode leaves active workout and storage untouched',async()=>{
 let called=false;const h=harness({isOnline:()=>false,flush:()=>{called=true;}});assert.equal((await h.recovery.synchronize()).online,false);assert.equal(called,false);assert.equal(h.saved.length,0);
});
test('terminal clean execution retains existing cleanup behavior',async()=>{
 const initial=context();initial.execution.status='completed';const h=harness({initial});await h.recovery.synchronize();assert.deepEqual(h.removed,['execution-a']);assert.equal(initial.execution.syncStatus,'clean');
});
