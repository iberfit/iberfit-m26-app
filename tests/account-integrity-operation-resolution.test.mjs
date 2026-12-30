import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyOperationResolution as classify}
  from '../src/m26/engagement/operation-resolution.js';

test('Superseded execution is a candidate, never an automatic deletion',()=>{
  const result=classify({
    status:'rejected',
    errorCode:'M26_EXECUTION_SUPERSEDED_BY_COMPLETION'
  });
  assert.equal(result.category,'superseded');
  assert.equal(result.obsoleteCandidate,true);
  assert.equal(result.automaticDiscardAllowed,false);
  assert.equal(result.bulkDiscardAllowed,false);
});

test('Old contract is not proof of obsolete data',()=>{
  const result=classify({
    status:'conflict',
    errorCode:'M26_OPERATION_CONTRACT_STALE'
  });
  assert.equal(result.category,'stale_contract');
  assert.equal(result.obsoleteCandidate,false);
});

test('Revision conflict requires confirmation',()=>{
  const result=classify({
    status:'conflict',
    errorCode:'REVISION_CONFLICT'
  });
  assert.equal(result.category,'conflict');
  assert.equal(result.requiresConfirmation,true);
  assert.equal(result.retryAllowed,false);
});

test('Authentication failure preserves the operation',()=>{
  const result=classify({
    status:'pending',
    errorCode:'M26_AUTH_REQUIRED',
    retryable:true
  });
  assert.equal(result.category,'authentication');
  assert.equal(result.retryAllowed,true);
  assert.equal(result.automaticDiscardAllowed,false);
});

test('Unknown errors never authorize bulk deletion',()=>{
  const result=classify({
    status:'rejected',
    errorCode:'UNKNOWN_SERVER_ERROR'
  });
  assert.equal(result.category,'unknown');
  assert.equal(result.bulkDiscardAllowed,false);
  assert.equal(result.obsoleteCandidate,false);
});

test('Confirmed records are never replayed or discarded by classifier',()=>{
  const result=classify({
    status:'ack',
    errorCode:'M26_EXECUTION_SUPERSEDED_BY_COMPLETION'
  });
  assert.equal(result.category,'confirmed');
  assert.equal(result.reviewable,false);
  assert.equal(result.retryAllowed,false);
  assert.equal(result.obsoleteCandidate,false);
});

test('Non-retryable pending operations remain protected',()=>{
  assert.equal(classify({
    status:'pending',
    retryable:false
  }).retryAllowed,false);
});

test('Missing operation is handled safely',()=>{
  assert.equal(classify(null).category,'unknown');
  assert.equal(classify(null).automaticDiscardAllowed,false);
});

test('Prototype properties are not recognized error codes',()=>{
  for(const code of ['constructor','toString','__proto__']){
    assert.equal(classify({
      status:'rejected',errorCode:code
    }).category,'unknown');
  }
});

test('Classification does not mutate input or expose payloads',()=>{
  const operation=Object.freeze({
    status:'rejected',
    errorCode:'REJECTED',
    payload:{private:'synthetic-private-value'}
  });
  const result=classify(operation);
  assert.ok(Object.isFrozen(result));
  assert.doesNotMatch(JSON.stringify(result),/synthetic-private-value/);
});