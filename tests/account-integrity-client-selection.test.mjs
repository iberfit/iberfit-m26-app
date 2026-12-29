import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProductionState,
  stateFromBootstrap
} from '../src/m26/production-state.js';

const coach={id:'COACH-A',role:'coach',name:'Coach'};
const other={id:'COACH-B',role:'coach',name:'Other'};
const client={id:'USER-C1',role:'client',clientId:'C1',name:'Client'};
const admin={id:'ADMIN-A',role:'admin',name:'Admin'};

function hydrate(user,previous,ids=['C1','C2']){
  return stateFromBootstrap({
    user,
    canary:{active:true},
    data:{clients:ids.map(id=>({id,name:id}))}
  },previous);
}

test('first Coach hydration never opens an arbitrary client',()=>{
  assert.equal(hydrate(coach,createProductionState()).selectedClientId,null);
});

test('single visible client is not selected implicitly',()=>{
  assert.equal(hydrate(coach,createProductionState(),['C1']).selectedClientId,null);
});

test('unauthenticated previous selection is not trusted',()=>{
  const previous=createProductionState({selectedClientId:'C1'});
  assert.equal(hydrate(coach,previous).selectedClientId,null);
});

test('same authenticated Coach preserves visible selection',()=>{
  const previous=createProductionState({identity:coach,selectedClientId:'C2'});
  assert.equal(hydrate(coach,previous).selectedClientId,'C2');
});

test('removed client selection is cleared without replacement',()=>{
  const previous=createProductionState({identity:coach,selectedClientId:'C2'});
  assert.equal(hydrate(coach,previous,['C1']).selectedClientId,null);
});

test('different Coach cannot inherit previous selection',()=>{
  const previous=createProductionState({identity:coach,selectedClientId:'C1'});
  assert.equal(hydrate(other,previous).selectedClientId,null);
});

test('Client is restricted to own visible identity',()=>{
  const previous=createProductionState({identity:coach,selectedClientId:'C2'});
  assert.equal(hydrate(client,previous).selectedClientId,'C1');
});

test('Admin never inherits Coach client selection',()=>{
  const previous=createProductionState({identity:coach,selectedClientId:'C1'});
  assert.equal(hydrate(admin,previous).selectedClientId,null);
});

test('empty Coach collection has no selected client',()=>{
  assert.equal(hydrate(coach,createProductionState(),[]).selectedClientId,null);
});
