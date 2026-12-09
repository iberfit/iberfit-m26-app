import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryKeyValueStore,createBrowserKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createExecutionRecoveryStore,createExecutionRecoveryCoordinator} from '../src/m26/workflows/session-recovery.js';
const session={id:'s',clientId:'c'},id='e',key='m26:execution:o:e';
const execution={id,sessionId:'s',clientId:'c',status:'completed',syncStatus:'clean',queue:[{blockId:'b',exerciseId:'x',sets:1}],index:1,setIndex:0,revision:4,accumulatedActiveMs:0,results:[{reps:8}],pendingOperationIds:[]};
const ctx=(reps=8,extra={})=>({session,execution:{...structuredClone(execution),results:[{reps}],...extra},dirty:false});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};};
function stores(){const storage=createMemoryKeyValueStore();let now=new Date('2026-01-01T00:00:00Z');const options={storage,ownerId:'o',now:()=>now,ttlDays:30};return {storage,a:createExecutionRecoveryStore(options),b:createExecutionRecoveryStore(options),clock:v=>now=new Date(v),options};}
test('conditional cleanup rejects a replacement with equal revision and timestamp but different results',async()=>{const f=stores();const old=await f.a.save(ctx());await f.b.save(ctx(12));assert.equal(await f.a.remove(id,old),false);assert.equal((await f.b.load(id)).execution.results[0].reps,12);});
test('conditional cleanup removes an unchanged checkpoint after read',async()=>{const f=stores();await f.a.save(ctx());const old=await f.a.load(id);assert.equal(await f.a.remove(id,old),true);assert.equal(await f.b.load(id),null);});
test('unobserved and foreign snapshots cannot authorize deletion',async()=>{const f=stores();const old=await f.a.save(ctx());assert.equal(await f.a.remove(id),false);assert.equal(await f.a.remove(id,structuredClone(old)),false);assert.equal(await f.b.remove(id,old),false);assert.ok(await f.a.load(id));});
for(const method of ['load','list','purgeExpired'])test(`${method} cannot delete a checkpoint refreshed after the expired read`,async()=>{
 const f=stores();await f.a.save(ctx());f.clock('2026-02-02T00:00:00Z');let wrote=false;
 const hook=async()=>{if(!wrote){wrote=true;await f.b.save(ctx(15));}};
 const storage={...f.storage,remove:async k=>{await hook();return f.storage.remove(k);},removeIfEqual:async(k,v)=>{await hook();return f.storage.removeIfEqual(k,v);}};
 const a=createExecutionRecoveryStore({...f.options,storage});const result=await a[method](method==='load'?id:method==='list'?{includeSettled:true}:undefined);
 if(method==='purgeExpired')assert.equal(result,0);else if(method==='load')assert.equal(result.execution.results[0].reps,15);else assert.equal(result[0].execution.results[0].reps,15);
 assert.equal((await f.b.load(id)).execution.results[0].reps,15);
});
test('settlement does not delete a newer independent checkpoint written while ACK cleanup waits',async()=>{
 const f=stores(),gate=deferred(),entered=deferred();await f.a.save(ctx());
 const c=createExecutionRecoveryCoordinator({store:f.a,commandBus:{settleExecutionCompletion:async()=>{entered.resolve();await gate.promise;return true;}}});
 const work=c.settle(ctx().execution);await entered.promise;await f.b.save(ctx(17,{syncStatus:'pending',pendingOperationIds:['other']}));gate.resolve();await work;
 assert.equal((await f.b.load(id)).execution.results[0].reps,17);
});
test('generic ACK cleanup cannot delete divergent pending evidence',async()=>{
 const f=stores();const context=ctx(8,{syncStatus:'pending',pendingOperationIds:['op']});await f.b.save(ctx(19,{syncStatus:'pending',pendingOperationIds:['op']}));
 const c=createExecutionRecoveryCoordinator({store:f.a,getActiveContext:()=>context,commandBus:{flushPending:async()=>({results:[{operationId:'op',kind:'ack',ok:true,response:{executionRevision:5}}]})}});
 await c.synchronize();assert.equal((await f.b.load(id)).execution.results[0].reps,19);assert.equal(context.execution.syncStatus,'pending');
});
function fakeStorage(){const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test('browser fallback refuses conditional deletion when IndexedDB availability is unknown',async()=>{
 const store=createBrowserKeyValueStore({sessionStorageImpl:fakeStorage(),indexedDBImpl:{open:()=>({})},primaryDeadlineMs:25});await store.set(key,{reps:8});assert.equal(await store.removeIfEqual(key,{reps:8}),false);assert.deepEqual(await store.get(key),{reps:8});
});
test('session-only browser storage compares and deletes without losing a replacement',async()=>{
 const store=createBrowserKeyValueStore({sessionStorageImpl:fakeStorage(),indexedDBImpl:{}});await store.set(key,{reps:8});await store.set(key,{reps:12});assert.equal(await store.removeIfEqual(key,{reps:8}),false);assert.deepEqual(await store.get(key),{reps:12});assert.equal(await store.removeIfEqual(key,{reps:12}),true);assert.equal(await store.get(key),undefined);
});

// Deterministic IDB transaction harness: requests queue inside one readwrite
// transaction; changes are published only when oncomplete fires.
function transactionalIndexedDb({abortDelete=false}={}){
 const records=new Map();let writes=0;const modes=[];
 const db={objectStoreNames:{contains:()=>true},close(){},transaction(name,mode){
  modes.push(mode);let pending=0,aborted=false,working=new Map(records);
  const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},objectStore(){return {get(k){return request(()=>working.get(k));},put(v,k){return request(()=>working.set(k,structuredClone(v)));},delete(k){return request(()=>{working.delete(k);writes++;if(abortDelete)tx.abort();});}};}};
  function request(action){pending++;const req={};queueMicrotask(()=>{if(aborted)return;req.result=action();req.onsuccess?.();pending--;if(!pending&&!aborted){if(mode==='readwrite'){records.clear();for(const [k,v] of working)records.set(k,v);}tx.oncomplete?.();}});return req;}
  return tx;
 }};
 return {records,modes,get writes(){return writes;},api:{open(){const req={result:db};queueMicrotask(()=>req.onsuccess?.());return req;}}};
}
test('IndexedDB compares and deletes within one readwrite transaction, returning only after commit',async()=>{
 const {createIndexedDbKeyValueStore}=await import('../src/m26/platform/key-value-store.js');const fake=transactionalIndexedDb(),store=createIndexedDbKeyValueStore({indexedDBImpl:fake.api});
 fake.records.set(key,{revision:4,reps:12});assert.equal(await store.removeIfEqual(key,{revision:4,reps:8}),false);assert.equal(fake.writes,0);assert.equal(await store.removeIfEqual(key,{revision:4,reps:12}),true);assert.equal(fake.records.has(key),false);assert.deepEqual(fake.modes,['readwrite','readwrite']);
});
test('aborted IndexedDB deletion rejects instead of falsely acknowledging cleanup',async()=>{
 const {createIndexedDbKeyValueStore}=await import('../src/m26/platform/key-value-store.js');const fake=transactionalIndexedDb({abortDelete:true}),store=createIndexedDbKeyValueStore({indexedDBImpl:fake.api});fake.records.set(key,{reps:8});await assert.rejects(store.removeIfEqual(key,{reps:8}),/TRANSACTION_ABORTED/);assert.deepEqual(fake.records.get(key),{reps:8});
});
