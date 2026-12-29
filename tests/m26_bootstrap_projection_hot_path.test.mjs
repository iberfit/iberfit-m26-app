import test from 'node:test';
import assert from 'node:assert/strict';
import {assertProductionSnapshot,stateFromBootstrap} from '../src/m26/production-state.js';
import {assertClientProjectionSafe,projectCollectionsForRole} from '../src/m26/security/role-projection.js';

const user={id:'actor-a',role:'client',clientId:'client-a'};
const snapshot=(mode,scope='allowlist')=>({user,environment:{mode},canary:{active:true,scope},data:{clients:[{id:'client-a',name:'fixture name'}]}});

test('synthetic scanning is only dispensable for an explicitly permitted QA envelope',()=>{
  for(const mode of ['QA','SYNTHETIC_ONLY'])assert.doesNotThrow(()=>assertProductionSnapshot(snapshot(mode)));
  for(const mode of ['PRODUCTION',''])assert.throws(()=>assertProductionSnapshot(snapshot(mode)),/M26_SYNTHETIC_DATA_REJECTED/);
  assert.throws(()=>assertProductionSnapshot(snapshot('QA','other')),/M26_SYNTHETIC_DATA_REJECTED/);
  const inactive=snapshot('QA');inactive.canary.active=false;
  assert.throws(()=>assertProductionSnapshot(inactive),/M26_SYNTHETIC_DATA_REJECTED/);
  const missing=snapshot('QA');missing.user={id:'actor-a',role:'client'};
  assert.throws(()=>assertProductionSnapshot(missing),/M26_CLIENT_IDENTITY_REQUIRED/);
  const oversized=snapshot('QA');oversized.data.clients=Array(50001).fill({id:'client-a'});
  assert.throws(()=>assertProductionSnapshot(oversized),/M26_COLLECTION_TOO_LARGE:clients/);
});

test('repeated field validation retains nested privacy, depth, and client ownership checks',()=>{
  const events=Array.from({length:300},(_,i)=>({id:'event-'+i,clientId:'client-a',results:[{exerciseId:'exercise-a',reps:i,load:10}]}));
  const collections={sessionExecutions:events};
  assert.equal(assertClientProjectionSafe(collections,user),true);
  events.at(-1).results[0]['private_notes']='hidden';
  assert.throws(()=>assertClientProjectionSafe(collections,user),/M26_CLIENT_SENSITIVE_FIELD_EXPOSED:sessionExecutions.results.0.private_notes/);
  delete events.at(-1).results[0].private_notes;
  events.at(-1).results[0].nested={a:{b:{c:{d:{e:{}}}}}};
  assert.throws(()=>assertClientProjectionSafe(collections,user),/M26_CLIENT_NESTED_DEPTH_EXCEEDED/);
  delete events.at(-1).results[0].nested;
  events.at(-1).clientId='client-b';
  assert.throws(()=>assertClientProjectionSafe(collections,user),/M26_CLIENT_CROSS_SCOPE_EXPOSED/);
  assert.equal(projectCollectionsForRole(collections,user).sessionExecutions.length,299);
});

test('field cache exhaustion never skips unknown sensitive names and different hydration never reuses decisions',()=>{
  const fields=Object.fromEntries(Array.from({length:600},(_,i)=>['custom'+i,i]));
  const collections={clientProfiles:[{id:'client-a',clientId:'client-a',fields}]};
  assert.equal(assertClientProjectionSafe(collections,user),true);
  fields['access_token']='deny';
  assert.throws(()=>assertClientProjectionSafe(collections,user),/M26_CLIENT_SENSITIVE_FIELD_EXPOSED/);
  const raw=snapshot('QA');
  raw.data.sessionExecutions=[{id:'e1',clientId:'client-a',results:[{exerciseId:'x',reps:5,privateNotes:'deny'}]}];
  assert.equal(stateFromBootstrap(raw).collections.sessionExecutions[0].results[0].reps,5);
  assert.ok(!JSON.stringify(stateFromBootstrap(raw)).includes('deny'));
});
