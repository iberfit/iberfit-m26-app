import test from 'node:test';
import assert from 'node:assert/strict';
import {unambiguousTrainingRecordOwner,canonicalTrainingRecordsForClient} from '../src/m26/domain/training-operational-truth.js';

test('NG04B accepts all consistent canonical aliases and legacy nested records',()=>{
  for(const record of [{clientId:'a'},{client_id:'a'},{clienteId:'a'},{cliente_id:'a'},{body:{clientId:'a'}},{clientId:'a',client_id:'a',body:{clienteId:'a',cliente_id:'a'}},{clientId:null,body:{client_id:'a'}},{clientId:' a '}])assert.equal(unambiguousTrainingRecordOwner(record),'a');
});
test('NG04B conflicting owner aliases or envelope cannot resolve to either person',()=>{
  for(const record of [{clientId:'a',client_id:'b'},{clientId:'a',body:{clientId:'b'}},{client_id:'b',body:{clientId:'a'}},{body:{clienteId:'a',cliente_id:'b'}}])assert.equal(unambiguousTrainingRecordOwner(record),null);
});
test('NG04B unowned and malformed identity are not evidence of ownership',()=>{
  for(const record of [null,undefined,[],{}, {clientId:''},{clientId:true},{clientId:[]},{clientId:{id:'a'}},{clientId:Infinity},{clientId:'a',body:{client_id:false}}])assert.equal(unambiguousTrainingRecordOwner(record),null);
});
test('NG04B keeps numeric legacy IDs explicit and rejects contradictory values',()=>{
  assert.equal(unambiguousTrainingRecordOwner({clientId:42,body:{client_id:'42'}}),'42');assert.equal(unambiguousTrainingRecordOwner({clientId:42,body:{clientId:43}}),null);assert.equal(unambiguousTrainingRecordOwner({clientId:1.5}),null);
});
test('NG04B does not mutate records or change existing legacy collection semantics',()=>{
  const record={clientId:'a',body:{clientId:'b'}};const state={collections:{sessions:[record]}};const before=structuredClone(state);
  assert.equal(unambiguousTrainingRecordOwner(record),null);assert.deepEqual(canonicalTrainingRecordsForClient(state,'sessions','a'),[record]);assert.deepEqual(state,before);
});
