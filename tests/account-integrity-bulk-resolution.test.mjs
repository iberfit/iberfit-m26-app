import test from 'node:test';
import assert from 'node:assert/strict';

import {discardSelectedOperations as discard}
  from '../src/m26/engagement/bulk-operation-resolution.js';

import {createMemoryPersistentOperationRepository}
  from '../src/m26/platform/offline-command-repository.js';

async function fixture(){
  const repository=createMemoryPersistentOperationRepository({
    ownerId:'synthetic-bulk-coach'
  });

  for(const [operationId,status] of [
    ['r1','rejected'],
    ['r2','rejected'],
    ['c1','conflict'],
    ['p1','pending'],
    ['a1','ack']
  ]){
    await repository.put({
      operationId,status,
      type:'SYNTHETIC',
      attempts:1,
      updatedAt:'2026-12-29T10:00:00Z'
    });
  }

  return repository;
}

test('Bulk discard removes only explicitly selected reviewable records',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['r1','c1','p1','a1'],
    confirmSelection:async summary=>{
      assert.equal(summary.eligible,2);
      assert.equal(summary.excluded,2);
      return true;
    }
  });

  assert.equal(result.discarded,2);
  assert.equal(result.preserved,2);
  assert.equal(await repository.get('r1'),null);
  assert.equal(await repository.get('c1'),null);
  assert.ok(await repository.get('r2'));
  assert.ok(await repository.get('p1'));
  assert.ok(await repository.get('a1'));
});

test('Cancellation preserves every record',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['r1','r2','c1'],
    confirmSelection:()=>false
  });

  assert.equal(result.cancelled,true);
  assert.equal(result.discarded,0);
  assert.equal((await repository.list()).length,5);
});

test('Duplicate selections cannot delete twice',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['r1','r1','r1'],
    confirmSelection:()=>true
  });

  assert.equal(result.requested,1);
  assert.equal(result.discarded,1);
});

test('Concurrent confirmation preserves replaced records',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['r1','r2'],
    confirmSelection:async()=>{
      const record=await repository.get('r1');
      await repository.put({...record,status:'ack',attempts:2});
      return true;
    }
  });

  assert.equal(result.discarded,1);
  assert.equal(result.preserved,1);
  assert.equal((await repository.get('r1')).status,'ack');
  assert.equal(await repository.get('r2'),null);
});

test('Changed payload with unchanged metadata survives CAS',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['r1'],
    confirmSelection:async()=>{
      const record=await repository.get('r1');
      await repository.put({...record,payload:{newer:true}});
      return true;
    }
  });

  assert.equal(result.discarded,0);
  assert.equal((await repository.get('r1')).payload.newer,true);
});

test('Retired workspace cannot start deletion',async()=>{
  const repository=await fixture();
  let current=true;

  const result=await discard({
    repository,
    selectedIds:['r1','r2'],
    isCurrent:()=>current,
    confirmSelection:()=>{
      current=false;
      return true;
    }
  });

  assert.equal(result.retired,true);
  assert.equal(result.discarded,0);
  assert.equal((await repository.list()).length,5);
});

test('Workspace retirement stops subsequent mutations',async()=>{
  const repository=await fixture();
  let current=true;

  const adapter={
    ...repository,
    async removeIfEqual(record){
      const removed=await repository.removeIfEqual(record);
      current=false;
      return removed;
    }
  };

  const result=await discard({
    repository:adapter,
    selectedIds:['r1','r2','c1'],
    isCurrent:()=>current,
    confirmSelection:()=>true
  });

  assert.equal(result.retired,true);
  assert.equal(result.discarded,1);
  assert.ok(await repository.get('r2'));
  assert.ok(await repository.get('c1'));
});

test('Storage failure is reported without unconditional deletion',async()=>{
  const repository=await fixture();

  const adapter={
    ...repository,
    async remove(){
      throw new Error('UNCONDITIONAL_DELETE_FORBIDDEN');
    },
    async removeIfEqual(record){
      if(record.operationId==='r1')throw new Error('STORAGE_ERROR');
      return repository.removeIfEqual(record);
    }
  };

  const result=await discard({
    repository:adapter,
    selectedIds:['r1','r2'],
    confirmSelection:()=>true
  });

  assert.equal(result.failed,1);
  assert.equal(result.discarded,1);
  assert.ok(await repository.get('r1'));
  assert.equal(await repository.get('r2'),null);
});

test('Missing atomic storage contract fails closed',async()=>{
  const repository=await fixture();

  await assert.rejects(discard({
    repository:{list:repository.list},
    selectedIds:['r1'],
    confirmSelection:()=>true
  }),/DEPENDENCIES_REQUIRED/);

  assert.ok(await repository.get('r1'));
});

test('Missing and non-reviewable records never request confirmation',async()=>{
  const repository=await fixture();

  const result=await discard({
    repository,
    selectedIds:['missing','p1','a1'],
    confirmSelection:()=>assert.fail('Unexpected confirmation')
  });

  assert.equal(result.discarded,0);
  assert.equal(result.preserved,3);
});

test('Bulk resolution preserves another owner with identical IDs',async()=>{
  const repository=await fixture();

  const other=createMemoryPersistentOperationRepository({
    ownerId:'synthetic-other-owner'
  });

  await other.put({operationId:'r1',status:'rejected'});

  await discard({
    repository,
    selectedIds:['r1'],
    confirmSelection:()=>true
  });

  assert.equal(await repository.get('r1'),null);
  assert.ok(await other.get('r1'));
});