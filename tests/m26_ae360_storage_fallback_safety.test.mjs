import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserKeyValueStore,createIndexedDbKeyValueStore,createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createEngagementDraftRepository} from '../src/m26/engagement/activity-drafts.js';

function sessionStorage(){
  const map=new Map();
  return {get length(){return map.size;},key:i=>[...map.keys()][i]??null,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
}
// Deterministic adapter double. In particular, a failed put never commits;
// another independent adapter can still read/write the shared records.
function sharedIndexedDb(){
  const records=new Map();let failNextPut=false,onPutFailure=null,deletes=0;
  const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
    const tx={abort(){queueMicrotask(()=>tx.onabort?.());}};
    const request=(action,fail=false)=>{const req={};queueMicrotask(()=>{
      if(fail){onPutFailure?.();req.error=new Error('IDB put failed');tx.error=req.error;req.onerror?.();tx.onerror?.();return;}
      req.result=action();req.onsuccess?.();tx.oncomplete?.();
    });return req;};
    tx.objectStore=()=>({get:k=>request(()=>structuredClone(records.get(k))),put:(v,k)=>{const fail=failNextPut;failNextPut=false;return request(()=>records.set(k,structuredClone(v)),fail);},delete:k=>request(()=>{deletes++;records.delete(k);}),
      openCursor(){const req={},keys=[...records.keys()].sort();let i=0;const next=()=>queueMicrotask(()=>{if(i>=keys.length){req.result=null;req.onsuccess?.();tx.oncomplete?.();return;}const key=keys[i++];req.result={key,value:structuredClone(records.get(key)),continue:next};req.onsuccess?.();});next();return req;}});
    return tx;
  }};
  return {api:{open(){const req={result:db};queueMicrotask(()=>req.onsuccess?.());return req;}},records,failPut(fn){onPutFailure=fn;failNextPut=true;},get deletes(){return deletes;}};
}
function fixture(){const f=sharedIndexedDb(),opts={indexedDBImpl:f.api,dbName:'ae360-storage-fallback',primaryDeadlineMs:100},ss=sessionStorage();return {f,ss,opts,a:createBrowserKeyValueStore({...opts,sessionStorageImpl:ss}),b:createBrowserKeyValueStore({...opts,sessionStorageImpl:sessionStorage()}),primary:createIndexedDbKeyValueStore(opts)};}

test('failed durable write never deletes the previous persistent record',async()=>{
  const {f,a,b,primary,opts,ss}=fixture();await a.set('draft',{revision:1});f.failPut();
  await a.set('draft',{revision:2});
  assert.deepEqual(await primary.get('draft'),{revision:1});
  assert.equal(f.deletes,0);assert.deepEqual(await a.get('draft'),{revision:2});assert.deepEqual(await b.get('draft'),{revision:1});
  assert.deepEqual(await createBrowserKeyValueStore({...opts,sessionStorageImpl:ss}).get('draft'),{revision:2});
});
test('failed write cannot erase a newer record committed by another tab',async()=>{
  const {f,a,b,primary}=fixture();await a.set('draft',{revision:1});f.failPut(()=>f.records.set('draft',{revision:3}));
  await a.set('draft',{revision:2});
  assert.equal(f.deletes,0);assert.deepEqual(await primary.get('draft'),{revision:3});assert.deepEqual(await b.get('draft'),{revision:3});assert.deepEqual(await a.get('draft'),{revision:2});
});
test('successful subsequent persistence still replaces the same-tab fallback and restores mirror semantics',async()=>{
  const {f,a,b,primary}=fixture();await a.set('draft',{revision:1});f.failPut();await a.set('draft',{revision:2});
  await a.set('draft',{revision:4});assert.deepEqual(await primary.get('draft'),{revision:4});
  await b.set('draft',{revision:5});assert.deepEqual(await a.get('draft'),{revision:5});
  await b.remove('draft');assert.equal(await a.get('draft'),undefined);
});
test('mismatched draft identity is hidden without deleting a record from its backing storage',async()=>{
  const storage=createMemoryKeyValueStore(),repo=createEngagementDraftRepository({ownerId:'actor',storage});
  const key='m26:engagement-draft:actor:client:planning-cycle-c1';
  const foreign={ownerId:'other',clientId:'client',scope:'planning-cycle-c1',value:{goal:'other'}};
  await storage.set(key,foreign);assert.equal(await repo.load('client','planning-cycle-c1'),undefined);assert.deepEqual(await storage.get(key),foreign);
});
test('invalid observed draft cannot trigger deletion of a replacement record',async()=>{
  const base=createMemoryKeyValueStore(),key='m26:engagement-draft:actor:client:report-approval-r1';
  const replacement={ownerId:'actor',clientId:'client',scope:'report-approval-r1',value:{summary:'new'}};
  await base.set(key,{...replacement,ownerId:'other'});
  let drops=0;
  const storage={...base,async get(k){const old=await base.get(k);await base.set(k,replacement);return old;},async remove(k){drops++;return base.remove(k);}};
  const repo=createEngagementDraftRepository({ownerId:'actor',storage});assert.equal(await repo.load('client','report-approval-r1'),undefined);
  assert.equal(drops,0);assert.deepEqual(await base.get(key),replacement);
});
