import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createKeyValueOperationRepository
} from '../src/m26/platform/offline-command-repository.js';

import {
  createMemoryKeyValueStore
} from '../src/m26/platform/key-value-store.js';

test('P0: shared storage isolates owners with identical operation IDs',async()=>{
  const storage=createMemoryKeyValueStore();

  const a=createKeyValueOperationRepository({
    storage,ownerId:'synthetic-owner-a'
  });

  const b=createKeyValueOperationRepository({
    storage,ownerId:'synthetic-owner-b'
  });

  const operation={
    operationId:'shared-operation',
    status:'rejected',
    attempts:1
  };

  await a.put(operation);
  await b.put(operation);

  const snapshot=await a.get(operation.operationId);
  const other=await b.get(operation.operationId);

  assert.equal(await a.removeIfEqual(other),false);
  assert.equal(await a.removeIfEqual(snapshot),true);
  assert.equal(await a.get(operation.operationId),null);
  assert.equal((await b.get(operation.operationId)).status,'rejected');
  assert.equal((await b.list()).length,1);
});

test('P0: changed receipt survives conditional deletion',async()=>{
  const storage=createMemoryKeyValueStore();

  const repository=createKeyValueOperationRepository({
    storage,ownerId:'synthetic-owner'
  });

  await repository.put({
    operationId:'receipt-operation',
    status:'rejected',
    attempts:1
  });

  const previous=await repository.get('receipt-operation');

  await repository.put({
    ...previous,
    status:'ack',
    attempts:2
  });

  assert.equal(await repository.removeIfEqual(previous),false);
  assert.equal(
    (await repository.get('receipt-operation')).status,
    'ack'
  );
});