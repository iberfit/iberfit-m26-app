import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryKeyValueStore,createBrowserKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createExecutionRecoveryStore,createExecutionRecoveryCoordinator} from '../src/m26/workflows/session-recovery.js';
import {inspectOwnerDeviceData} from '../src/m26/privacy/device-data.js';
const day=86400000,initial=Date.parse('2026-01-01T00:00:00Z');
const context=(reps=8)=>({session:{id:'s',clientId:'c',revision:4},sessionRevision:4,execution:{id:'e',sessionId:'s',clientId:'c',status:'active',syncStatus:'pending',queue:[{blockId:'b',exerciseId:'x',sets:2}],index:0,setIndex:1,revision:4,accumulatedActiveMs:0,activeSince:'2026-01-01T00:00:00Z',restUntil:null,results:[{reps}],pendingOperationIds:['op']}});
function fixture(storage=createMemoryKeyValueStore()){
 let time=initial;const now=()=>new Date(time);const a=createExecutionRecoveryStore({ownerId:'o',storage,now}),b=createExecutionRecoveryStore({ownerId:'o',storage,now});
 const ca=createExecutionRecoveryCoordinator({store:a}),cb=createExecutionRecoveryCoordinator({store:b});return {a,b,ca,cb,storage,advance:n=>{time+=n*day;},now};
}
async function rejected(p,preserved=true){await assert.rejects(p,e=>e.message==='M26_RECOVERY_WRITE_CONFLICT'&&e.conflictPreserved===preserved);}
const reps=record=>record.snapshot.execution.results[0].reps;
test('independent divergent ordinary save preserves both copies without projecting a success',async()=>{
 const f=fixture();await f.ca.persist(context());await rejected(f.cb.persist(context(15)));assert.equal((await f.a.load('e')).execution.results[0].reps,8);const copies=await f.a.listConflicts({clientId:'c',executionId:'e'});assert.equal(copies.length,1);assert.equal(reps(copies[0]),15);assert.equal(copies[0].snapshot.dirty,true);assert.deepEqual(copies[0].snapshot.execution.pendingOperationIds,['op']);assert.equal((await f.ca.list()).length,1);
});
test('reloaded repository and coordinator can inspect exact archived evidence without automatic replay',async()=>{
 const f=fixture();await f.ca.persist(context());const b=context(15);b.execution.feedback={notes:'original'};await rejected(f.cb.persist(b));const store=createExecutionRecoveryStore({ownerId:'o',storage:f.storage,now:f.now});const c=createExecutionRecoveryCoordinator({store,commandBus:{recoverExecutionCompletion:async()=>assert.fail('archive inspection must not query command bus')}});const copies=await c.listConflicts({clientId:'c',sessionId:'s'});assert.equal(copies.length,1);assert.deepEqual(copies[0].snapshot.execution.feedback,{notes:'original'});copies[0].snapshot.execution.feedback.notes='changed';assert.equal((await c.listConflicts({clientId:'c'}))[0].snapshot.execution.feedback.notes,'original');
});
test('repeated autosaves update only the same writer branch, independent writers get separate copies',async()=>{
 const f=fixture(),b=context(15);await f.ca.persist(context());await rejected(f.cb.persist(b));const first=(await f.a.listConflicts())[0];b.execution.results[0].reps=16;await rejected(f.cb.persist(b));await rejected(f.cb.persist(context(17)));const copies=await f.a.listConflicts();assert.equal(copies.length,2);assert.equal(reps(copies.find(x=>x.branchId===first.branchId)),16);assert.deepEqual(copies.map(reps).sort(),[16,17]);assert.equal((await f.a.load('e')).execution.results[0].reps,8);
});
test('a quarantined writer never silently becomes canonical after the canonical copy disappears',async()=>{
 const f=fixture(),b=context(15);await f.ca.persist(context());await rejected(f.cb.persist(b));assert.equal(await f.a.remove('e',await f.a.load('e')),true);b.execution.results[0].reps=19;await rejected(f.cb.persist(b));assert.equal(await f.a.load('e'),null);assert.equal(await f.cb.latest({clientId:'c'}),null);assert.equal(reps((await f.a.listConflicts())[0]),19);
});
test('concurrent initial insertion archives the losing writer',async()=>{
 const f=fixture();const results=await Promise.allSettled([f.ca.persist(context(8)),f.cb.persist(context(15))]);const accepted=results.find(x=>x.status==='fulfilled'),denied=results.find(x=>x.status==='rejected');assert.ok(accepted&&denied);assert.equal(denied.reason.conflictPreserved,true);const copies=await f.a.listConflicts();assert.equal(copies.length,1);assert.notEqual(reps(copies[0]),accepted.value.execution.results[0].reps);
});
test('owner, client, session and execution scopes isolate archive inspection',async()=>{
 const f=fixture();await f.ca.persist(context());await rejected(f.cb.persist(context(15)));const other=createExecutionRecoveryStore({ownerId:'other',storage:f.storage,now:f.now});assert.deepEqual(await other.listConflicts(),[]);assert.deepEqual(await f.ca.listConflicts({clientId:'other'}),[]);assert.deepEqual(await f.ca.listConflicts({clientId:'c',sessionId:'other'}),[]);assert.deepEqual(await f.ca.listConflicts({clientId:'c',executionId:'other'}),[]);assert.deepEqual(await f.ca.listConflicts(),[]);
});
test('unrelated client or session sharing execution ID cannot create a branch against the observed canonical scope',async()=>{
 const f=fixture();await f.ca.persist(context());const b=context(15);b.session.clientId='other';b.execution.clientId='other';await assert.rejects(f.cb.persist(b),/WRITE_CONFLICT/);assert.equal((await f.a.listConflicts()).length,0);
});
test('owner retirement while reading blocks archive writes and retired reads',async()=>{
 const f=fixture();await f.ca.persist(context());let current=true;const c=createExecutionRecoveryCoordinator({store:{...f.b,load:async id=>{const result=await f.b.load(id);current=false;return result;}},isCurrentOwner:()=>current});await assert.rejects(c.persist(context(15)),/OWNER_RETIRED/);assert.deepEqual(await f.a.listConflicts(),[]);assert.deepEqual(await c.listConflicts({clientId:'c'}),[]);
});
test('retirement during archive listing never exposes old owner evidence',async()=>{
 const f=fixture();await f.ca.persist(context());await rejected(f.cb.persist(context(15)));let current=true;const c=createExecutionRecoveryCoordinator({store:{...f.b,listConflicts:async options=>{const rows=await f.b.listConflicts(options);current=false;return rows;}},isCurrentOwner:()=>current});assert.deepEqual(await c.listConflicts({clientId:'c'}),[]);
});
test('failed archive writes still reject and cannot claim recoverable data',async()=>{
 const f=fixture();await f.ca.persist(context());const c=createExecutionRecoveryCoordinator({store:{...f.b,saveConflict:async()=>{throw new Error('QUOTA');}}});await rejected(c.persist(context(15)),false);assert.deepEqual(await f.a.listConflicts(),[]);assert.equal((await f.a.load('e')).execution.results[0].reps,8);
});
test('archive CAS requires an observation issued by the same store and rejects revision rollback',async()=>{
 const f=fixture(),record=await f.a.saveConflict(context(15));await assert.rejects(f.a.saveConflict(context(16),structuredClone(record)),/WRITE_CONFLICT/);await assert.rejects(f.b.saveConflict(context(16),record),/WRITE_CONFLICT/);const b=context(16);b.execution.revision=3;await assert.rejects(f.a.saveConflict(b,record),/WRITE_CONFLICT/);assert.equal(reps((await f.b.listConflicts())[0]),15);
});
test('expiry cleanup and explicit owner clearing include branches without touching other owners',async()=>{
 const f=fixture();await f.ca.persist(context());await rejected(f.cb.persist(context(15)));const other=createExecutionRecoveryStore({ownerId:'other',storage:f.storage,now:f.now});await other.saveConflict(context(22));f.advance(31);assert.equal(await f.a.purgeExpired(),2);assert.deepEqual(await f.a.listConflicts(),[]);await f.a.saveConflict(context(17));await other.saveConflict(context(23));await f.a.clearOwner();assert.deepEqual(await f.a.listConflicts(),[]);assert.equal(reps((await other.listConflicts())[0]),23);
});
test('device privacy inspection counts archived copies as potentially unsynchronized',async()=>{
 const f=fixture();await f.ca.persist(context());await rejected(f.cb.persist(context(15)));const summary=await inspectOwnerDeviceData({operations:{list:async()=>[]},drafts:{list:async()=>[]},recovery:f.a,telemetry:{summary:async()=>({totalCount:0})},wearables:{pendingCount:async()=>0},sessionTemplates:{list:()=>[]}});assert.equal(summary.inspectionComplete,true);assert.equal(summary.recoveryCount,2);assert.equal(summary.atRiskCount,2);
});
test('quarantined settled copy cannot consume the canonical completion ACK',async()=>{
 const f=fixture();const a=context();a.execution.status='completed';a.execution.index=1;a.execution.setIndex=0;a.execution.syncStatus='clean';a.execution.pendingOperationIds=[];await f.ca.persist(a);const b=structuredClone(a);b.execution.results[0].reps=15;let settled=0;const c=createExecutionRecoveryCoordinator({store:f.b,commandBus:{settleExecutionCompletion:async()=>{settled++;return true;}}});await rejected(c.persist(b));await c.settle(b.execution);assert.equal(settled,0);assert.equal((await f.a.load('e')).execution.results[0].reps,8);
});
test('sessionStorage fallback can reload a separate conflict copy without replacing the canonical draft',async()=>{
 const m=new Map(),ss={get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};const options={sessionStorageImpl:ss,indexedDBImpl:{open:()=>({})},primaryDeadlineMs:25};const f=fixture(createBrowserKeyValueStore(options));await f.ca.persist(context());await rejected(f.cb.persist(context(15)));const store=createExecutionRecoveryStore({ownerId:'o',storage:createBrowserKeyValueStore(options),now:f.now});assert.equal((await store.load('e')).execution.results[0].reps,8);assert.equal(reps((await store.listConflicts())[0]),15);
});
test('concurrent initial insertions with different client scope cannot archive the unrelated loser',async()=>{
 const f=fixture(),b=context(15);b.execution.clientId='other';b.session.clientId='other';const results=await Promise.allSettled([f.ca.persist(context()),f.cb.persist(b)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected').length,1);assert.deepEqual(await f.a.listConflicts(),[]);
});
