import test from 'node:test';
import assert from 'node:assert/strict';
import {createBrowserKeyValueStore} from '../src/m26/platform/key-value-store.js';

function sessionStorage(){const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};}
// Deterministic IDB adapter double: held open and reads can resolve later;
// readwrite operations commit only after all requests complete.
function fixture(){
  let now=0,opening,holdRead=false,reads=0,writes=0;
  const records=new Map(),pending=[];
  const db={objectStoreNames:{contains:()=>true},close(){},transaction(name,mode){
    let count=0,aborted=false;const working=new Map(records);
    const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.());},objectStore(){return {
      get:k=>request(()=>{reads++;return structuredClone(working.get(k));},holdRead),
      put:(v,k)=>request(()=>{writes++;working.set(k,structuredClone(v));}),
      delete:k=>request(()=>working.delete(k)),
    };}};
    function request(fn,held=false){const req={};count++;const run=()=>{if(aborted)return;req.result=fn();req.onsuccess?.();if(--count===0&&!aborted){if(mode==='readwrite'){records.clear();for(const [k,v] of working)records.set(k,v);}tx.oncomplete?.();}};if(held)pending.push(run);else queueMicrotask(run);return req;}
    return tx;
  }};
  const indexedDBImpl={open(){opening={result:db};return opening;}};
  const store=createBrowserKeyValueStore({dbName:'ae360-retry-test',indexedDBImpl,sessionStorageImpl:sessionStorage(),primaryDeadlineMs:25,primaryRetryClock:()=>now});
  return {store,records,releaseOpen(){opening.onsuccess();},advance(){now+=30_000;},hold(){holdRead=true;},releaseReads(){holdRead=false;for(const run of pending.splice(0))run();},get reads(){return reads;},get writes(){return writes;},get pending(){return pending.length;}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('a timed-out open recovers on demand after cooldown without replaying a timed-out write',async()=>{
  const f=fixture();await f.store.set('draft',{revision:1});
  f.records.set('draft',{revision:2});f.records.set('other',{revision:5});f.releaseOpen();await tick();
  assert.equal(f.writes,0);assert.deepEqual(await f.store.get('draft'),{revision:1});
  assert.equal(await f.store.get('other'),undefined);assert.equal(f.reads,0);
  f.advance();assert.deepEqual(await f.store.get('other'),{revision:5});
  assert.equal(f.writes,0);assert.deepEqual(await f.store.get('draft'),{revision:1});
  assert.equal(await f.store.setIfEqual('draft',{revision:1},{revision:3},{allowIndependentFallback:true}),false);
  assert.deepEqual(f.records.get('draft'),{revision:2});assert.deepEqual(await f.store.get('draft'),{revision:1});
});
test('once recovered, explicit conditional updates work again on the observed canonical revision',async()=>{
  const f=fixture();assert.equal(await f.store.get('draft'),undefined);f.records.set('draft',{revision:1});f.releaseOpen();f.advance();
  assert.deepEqual(await f.store.get('draft'),{revision:1});
  assert.equal(await f.store.setIfEqual('draft',{revision:1},{revision:2}),true);
  assert.deepEqual(f.records.get('draft'),{revision:2});
});
test('only one recovery probe runs while concurrent callers await the bounded result',async()=>{
  const f=fixture();await f.store.get('missing');f.releaseOpen();f.records.set('a',{revision:1});f.records.set('b',{revision:2});f.advance();f.hold();
  const a=f.store.get('a'),b=f.store.get('b');await tick();assert.equal(f.pending,1);
  f.releaseReads();assert.deepEqual(await Promise.all([a,b]),[{revision:1},{revision:2}]);assert.equal(f.reads,2);
});
test('a failed recovery probe re-enters cooldown, preserving the fallback and allowing a later retry',async()=>{
  const f=fixture();await f.store.get('missing');f.releaseOpen();f.advance();f.records.set('a',{revision:1});f.hold();
  assert.equal(await f.store.get('a'),undefined);assert.equal(f.pending,1);
  f.releaseReads();assert.equal(await f.store.get('a'),undefined);assert.equal(f.reads,0);
  f.advance();assert.deepEqual(await f.store.get('a'),{revision:1});assert.equal(f.reads,1);
});
