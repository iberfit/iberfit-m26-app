import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createKeyValueOperationRepository} from '../src/m26/platform/offline-command-repository.js';
const ownerId='coach-synthetic',operationId='op-1',key=`m26:operation:${ownerId}:${operationId}`;
const old={operationId,status:'pending',schemaVersion:1};
const ack={operationId,ownerId,schemaVersion:2,status:'ack',attempts:2,response:{kind:'ack',operationId,remoteRevision:1}};
const invalid={operationId:'wrong-key',status:'pending'};
function setup(raw,wrap=x=>x){const base=createMemoryKeyValueStore({[key]:raw});const storage=wrap(base);return {base,repo:createKeyValueOperationRepository({ownerId,storage})};}
test('legacy migration cannot overwrite a receipt confirmed after snapshot',async()=>{const {base,repo}=setup(old,s=>({...s,setIfEqual:async(...args)=>{await s.set(key,ack);return s.setIfEqual(...args);}}));assert.deepEqual(await repo.list(),[ack]);assert.deepEqual(await base.get(key),ack);});
test('list cleanup cannot remove a replacement valid operation',async()=>{const {base,repo}=setup(invalid,s=>({...s,removeIfEqual:async(...args)=>{await s.set(key,ack);return s.removeIfEqual(...args);}}));assert.deepEqual(await repo.list(),[ack]);assert.deepEqual(await base.get(key),ack);});
test('get cleanup cannot remove a replacement valid operation',async()=>{const {base,repo}=setup(invalid,s=>({...s,removeIfEqual:async(...args)=>{await s.set(key,ack);return s.removeIfEqual(...args);}}));assert.deepEqual(await repo.get(operationId),ack);assert.deepEqual(await base.get(key),ack);});
test('legacy record is normalized with CAS if unchanged',async()=>{const {base,repo}=setup(old);const expected={...old,ownerId,schemaVersion:2};assert.deepEqual(await repo.list(),[expected]);assert.deepEqual(await base.get(key),expected);});
test('unchanged invalid record can be conditionally cleaned',async()=>{const {base,repo}=setup(invalid);assert.deepEqual(await repo.list(),[]);assert.equal(await base.get(key),undefined);});
test('without CAS legacy and invalid snapshots never cause unconditional housekeeping writes',async()=>{const wrap=s=>({...s,setIfEqual:undefined,removeIfEqual:undefined,set:async()=>{throw Error('unexpected write');},remove:async()=>{throw Error('unexpected delete');}});const a=setup(old,wrap),b=setup(invalid,wrap);assert.equal((await a.repo.list())[0].schemaVersion,2);assert.deepEqual(await a.base.get(key),old);assert.equal(await b.repo.get(operationId),null);assert.deepEqual(await b.repo.list(),[]);assert.deepEqual(await b.base.get(key),invalid);});
test('a failed conditional migration does not suppress a recoverable legacy record',async()=>{const {base,repo}=setup(old,s=>({...s,setIfEqual:async()=>{throw Error('quota');}}));assert.equal((await repo.list())[0].operationId,operationId);assert.deepEqual(await base.get(key),old);});
test('a vanished receipt requires a fresh scan instead of being recreated or assumed absent',async()=>{const {base,repo}=setup(old,s=>({...s,setIfEqual:async(...args)=>{await s.remove(key);return s.setIfEqual(...args);}}));await assert.rejects(repo.list(),/M26_OPERATION_SNAPSHOT_CHANGED/);assert.equal(await base.get(key),undefined);assert.deepEqual(await repo.list(),[]);});
test('an ambiguous primary read after failed migration does not authorize a new write',async()=>{const {base,repo}=setup(old,s=>({...s,setIfEqual:async()=>false,get:async()=>undefined}));await assert.rejects(repo.list(),/M26_OPERATION_SNAPSHOT_CHANGED/);assert.deepEqual(await base.get(key),old);});

test('non-boolean CAS results cannot certify stale housekeeping',async()=>{
 for(const invalidResult of [1,'true',{},null,undefined]){
  const {base,repo}=setup(old,s=>({...s,setIfEqual:async()=>{await s.set(key,ack);return invalidResult;}}));
  assert.deepEqual(await repo.list(),[ack]);assert.deepEqual(await base.get(key),ack);
 }
});
