import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryKeyValueStore,createBrowserKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createExecutionRecoveryStore,createExecutionRecoveryCoordinator} from '../src/m26/workflows/session-recovery.js';
const id='e',session={id:'s',clientId:'c',revision:4};
const now=()=>new Date('2026-01-01T00:00:00Z');
const context=(reps=8)=>({session:structuredClone(session),sessionRevision:4,execution:{id,sessionId:'s',clientId:'c',status:'active',syncStatus:'pending',queue:[{blockId:'b',exerciseId:'x',sets:2}],index:0,setIndex:1,revision:4,accumulatedActiveMs:0,activeSince:'2026-01-01T00:00:00Z',restUntil:null,results:[{reps}],pendingOperationIds:['op']}});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};};
function fixture(storage=createMemoryKeyValueStore()){
 const a=createExecutionRecoveryStore({storage,ownerId:'o',now}),b=createExecutionRecoveryStore({storage,ownerId:'o',now});
 const ca=createExecutionRecoveryCoordinator({store:a}),cb=createExecutionRecoveryCoordinator({store:b});return {a,b,ca,cb,storage};
}
test('independent ordinary save at the same revision cannot overwrite another draft',async()=>{
 const f=fixture();await f.ca.persist(context());const second=context(15);await assert.rejects(f.cb.persist(second),/WRITE_CONFLICT/);assert.equal((await f.a.load(id)).execution.results[0].reps,8);assert.equal(second.execution.results[0].reps,15);
});
test('recovered lineage can edit, but a concurrent branch cannot rebase silently',async()=>{
 const f=fixture();await f.ca.persist(context());const a=await f.ca.recover(id),b=await f.cb.recover(id);a.execution.results[0].reps=12;b.execution.results[0].reps=16;await f.ca.persist(a);await assert.rejects(f.cb.persist(b),/WRITE_CONFLICT/);assert.equal((await f.b.load(id)).execution.results[0].reps,12);assert.equal(b.execution.results[0].reps,16);
});
test('ordinary save does not adopt the same ID with a different session prescription',async()=>{
 const f=fixture();await f.ca.persist(context());const b=context();b.session.notes='different';await assert.rejects(f.cb.persist(b),/WRITE_CONFLICT/);assert.equal((await f.a.load(id)).session.notes,undefined);
});
test('ordinary initial insertion compares absence atomically across coordinators',async()=>{
 const f=fixture();const results=await Promise.allSettled([f.ca.persist(context(8)),f.cb.persist(context(16))]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);const winning=results.find(r=>r.status==='fulfilled').value;assert.equal((await f.a.load(id)).execution.results[0].reps,winning.execution.results[0].reps);
});
test('ordinary repeated edits of same live object succeed and retain latest results',async()=>{
 const f=fixture(),a=context();await f.ca.persist(a);a.execution.results[0].reps=12;await f.ca.persist(a);a.execution.results[0].reps=13;await f.ca.persist(a);assert.equal((await f.b.load(id)).execution.results[0].reps,13);
});
test('lineage rejects a lower confirmed revision even on same live object',async()=>{
 const f=fixture(),a=context();await f.ca.persist(a);a.execution.revision=3;await assert.rejects(f.ca.persist(a),/WRITE_CONFLICT/);assert.equal((await f.b.load(id)).execution.revision,4);
});
test('overlapping lifecycle autosave calls on same object retain later changes',async()=>{
 const f=fixture(),a=context(),entered=deferred(),release=deferred();let first=true;
 const store={...f.a,save:async(...args)=>{if(first){first=false;entered.resolve();await release.promise;}return f.a.save(...args);}};
 const c=createExecutionRecoveryCoordinator({store});const one=c.persist(a);await entered.promise;a.execution.results[0].reps=14;const two=c.persist(a);release.resolve();await Promise.all([one,two]);assert.equal((await f.b.load(id)).execution.results[0].reps,14);
});
test('generic ACK cannot overwrite a different branch of ordinary results',async()=>{
 const f=fixture(),a=context(),errors=[];await f.ca.persist(a);const recovered=await f.cb.recover(id);recovered.execution.results[0].reps=19;await f.cb.persist(recovered);
 const c=createExecutionRecoveryCoordinator({store:f.a,getActiveContext:()=>a,commandBus:{flushPending:async()=>({results:[{operationId:'op',kind:'ack',ok:true,response:{executionRevision:5}}]})},onReconcileError:e=>errors.push(e.message)});
 await c.synchronize();assert.equal((await f.b.load(id)).execution.results[0].reps,19);assert.equal(a.execution.syncStatus,'pending');assert.deepEqual(errors,['M26_RECOVERY_WRITE_CONFLICT']);
});
test('recovered execution continues saving after list and timer normalization',async()=>{
 const f=fixture();await f.ca.persist(context());const a=(await f.cb.list())[0];a.execution.results[0].reps=10;await f.cb.persist(a);a.execution.results[0].reps=12;await f.cb.persist(a);assert.equal((await f.a.load(id)).execution.results[0].reps,12);
});
function fakeStorage(){const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
test('unavailable IndexedDB retains ordinary same-tab fallback and reload',async()=>{
 const ss=fakeStorage(),options={sessionStorageImpl:ss,indexedDBImpl:{open:()=>({})},primaryDeadlineMs:25};
 const a=createExecutionRecoveryStore({storage:createBrowserKeyValueStore(options),ownerId:'o',now});const c=createExecutionRecoveryCoordinator({store:a}),ctx=context();await c.persist(ctx);ctx.execution.results[0].reps=13;await c.persist(ctx);
 const b=createExecutionRecoveryStore({storage:createBrowserKeyValueStore(options),ownerId:'o',now});const recovered=await b.load(id);assert.equal(recovered.execution.results[0].reps,13);
});
test('unavailable primary never replaces independently changed same-tab fallback',async()=>{
 const ss=fakeStorage(),s=createBrowserKeyValueStore({sessionStorageImpl:ss,indexedDBImpl:{open:()=>({})},primaryDeadlineMs:25});await s.set('k',{x:1});assert.equal(await s.setIfEqual('k',{x:0},{x:2},{allowIndependentFallback:true}),false);assert.deepEqual(await s.get('k'),{x:1});
});
test('ordinary conditional fallback does not turn a definitive primary mismatch into a local save',async()=>{
 const records=new Map([['k',{x:2}]]);
 const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
   const tx={objectStore(){return {get:k=>{const r={};queueMicrotask(()=>{r.result=records.get(k);r.onsuccess?.();tx.oncomplete?.();});return r;},put:()=>assert.fail('mismatch must not put')};}};
   return tx;
 }};
 const api={open(){const request={result:db};queueMicrotask(()=>request.onsuccess?.());return request;}};
 const s=createBrowserKeyValueStore({sessionStorageImpl:fakeStorage(),indexedDBImpl:api});assert.equal(await s.setIfEqual('k',undefined,{x:3},{allowIndependentFallback:true}),false);assert.deepEqual(records.get('k'),{x:2});
});
test('retired owner cannot insert a checkpoint after initial observation returns',async()=>{
 const f=fixture(),entered=deferred(),release=deferred();let current=true;
 const store={...f.a,load:async id=>{entered.resolve();await release.promise;return f.a.load(id);}};const c=createExecutionRecoveryCoordinator({store,isCurrentOwner:()=>current});
 const work=c.persist(context());assert.equal(await Promise.race([entered.promise.then(()=>true),work.then(()=>false,()=>false)]),true);current=false;release.resolve();await assert.rejects(work,/OWNER_RETIRED/);assert.equal(await f.b.load(id),null);
});
test('live identity rotation during initial read cannot save the original object as current',async()=>{
 const f=fixture(),entered=deferred(),release=deferred(),a=context();const store={...f.a,load:async id=>{entered.resolve();await release.promise;return f.a.load(id);}};const c=createExecutionRecoveryCoordinator({store});
 const work=c.persist(a);assert.equal(await Promise.race([entered.promise.then(()=>true),work.then(()=>false,()=>false)]),true);a.execution.clientId='other';release.resolve();await assert.rejects(work,/WRITE_CONFLICT/);assert.equal(await f.b.load(id),null);
});
test('own confirmed cleanup does not prevent subsequent ordinary terminal save',async()=>{
 const f=fixture(),a=context();a.execution.status='completed';a.execution.index=1;a.execution.setIndex=0;a.execution.syncStatus='clean';a.execution.pendingOperationIds=[];await f.ca.persist(a);await f.ca.settle(a.execution);assert.equal(await f.b.load(id),null);await f.ca.persist(a);assert.equal((await f.b.load(id)).execution.status,'completed');
});
