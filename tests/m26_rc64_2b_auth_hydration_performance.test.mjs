import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  filterSnapshotForAssignmentScope,
} from '../src/m26/shared/integration-context.js';
import {
  stateFromBootstrap,
} from '../src/m26/production-state.js';

const read=(path)=>fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');

function coachSnapshot(){
  return {
    user:{id:'usr-coach',role:'coach',name:'Coach QA'},
    canary:{active:true,scope:'allowlist',version:'26.0.0'},
    environment:{name:'PRODUCTION'},
    serverTime:'2026-08-20T16:00:00.000Z',
    data:{
      clients:[
        {id:'client-a',name:'A'},
        {id:'client-b',name:'B'},
      ],
      clientProfiles:[
        {id:'client-a',clientId:'client-a',objective:'A'},
        {id:'client-b',clientId:'client-b',objective:'B'},
      ],
      appointments:[
        {id:'appt-a',clientId:'client-a',status:'confirmed'},
        {id:'appt-b',clientId:'client-b',status:'confirmed'},
      ],
      metrics:{progress:null},
    },
    remoteRevisions:{},
  };
}

test('RC64.2B coach assignment projection filters without cloning the entire remote snapshot',()=>{
  const source=coachSnapshot();
  const projected=filterSnapshotForAssignmentScope(
    source,
    {
      available:true,
      membershipStatus:'active',
      assignmentScopeEnforced:true,
      assignedClientIds:['client-a'],
      revision:2,
    },
    'coach',
  );

  assert.notEqual(projected,source);
  assert.notEqual(projected.data,source.data);
  assert.deepEqual(projected.data.clients.map((item)=>item.id),['client-a']);
  assert.deepEqual(projected.data.clientProfiles.map((item)=>item.clientId),['client-a']);
  assert.deepEqual(projected.data.appointments.map((item)=>item.clientId),['client-a']);

  assert.deepEqual(source.data.clients.map((item)=>item.id),['client-a','client-b']);
  assert.deepEqual(source.data.clientProfiles.map((item)=>item.clientId),['client-a','client-b']);
  assert.deepEqual(source.data.appointments.map((item)=>item.clientId),['client-a','client-b']);

  const integration=read('src/m26/shared/integration-context.js');
  const fnStart=integration.indexOf('export function filterSnapshotForAssignmentScope');
  assert.ok(fnStart>=0);
  const block=integration.slice(fnStart);
  assert.doesNotMatch(block,/structuredClone\(snapshot\)/u);
});

test('RC64.2B coach state keeps defensive collection isolation without a redundant second collection clone',()=>{
  const source=coachSnapshot();
  const state=stateFromBootstrap(source);

  assert.equal(state.identity.role,'coach');
  assert.notEqual(state.collections.clients,source.data.clients);
  assert.notEqual(state.collections.clients[0],source.data.clients[0]);

  state.collections.clients[0].name='Changed only in canonical state';
  assert.equal(source.data.clients[0].name,'A');

  const production=read('src/m26/production-state.js');
  assert.match(
    production,
    /identity\.role==='client'\?restrictCollectionsForIdentity\(rawCollections,identity\):rawCollections/u,
  );
});

test('RC64.2B first hydration skips full-state JSON equality work but rehydration retains dedupe guard',()=>{
  const store=read('src/m26/canonical-store.js');
  assert.match(store,/const initialHydration=!state\?\.identity\|\|state\?\.hydration\?\.status!=='ready';/u);
  assert.match(store,/if\(!initialHydration&&sameJson\(next,state\)\)return returnSnapshot\?getState\(\):false;/u);
  assert.match(store,/function sameJson\(a,b\)/u);
});

test('Client bootstrap projection owns nested data independently and never retains private raw collections',()=>{
  const source=coachSnapshot();
  source.user={id:'usr-client',role:'cliente',clientId:'client-a'};
  source.data.iriAssessments=[
    {id:'assessment-a',clientId:'client-a',bodyComposition:{weight:75},strengthPatterns:[{name:'squat',value:12}]},
    {id:'assessment-b',clientId:'client-b',bodyComposition:{weight:88}},
  ];
  source.data.privateNotes=[{id:'note-a',clientId:'client-a',notes:'PRIVATE_NEVER_PROJECT'}];
  source.data.sessions=[
    {id:'session-a',clientId:'client-a',status:'published',visibleToClient:true,title:'A'},
    {id:'session-b',clientId:'client-a',status:'draft',visibleToClient:false,title:'PRIVATE_DRAFT'},
  ];
  const before=structuredClone(source);
  const state=stateFromBootstrap(source);
  assert.deepEqual(source,before);
  assert.deepEqual(state.collections.clients.map(r=>r.id),['client-a']);
  assert.deepEqual(state.collections.iriAssessments.map(r=>r.id),['assessment-a']);
  assert.equal(state.collections.privateNotes.length,0);
  assert.ok(!JSON.stringify(state).includes('PRIVATE_'));
  const record=state.collections.iriAssessments[0];
  assert.equal(record.bodyComposition.weight,75);
  assert.equal(record.strengthPatterns[0].value,12);
  source.data.iriAssessments[0].bodyComposition.weight=99;
  assert.equal(record.bodyComposition.weight,75);
  record.strengthPatterns[0].value=20;
  assert.equal(source.data.iriAssessments[0].strengthPatterns[0].value,12);
});

test('Client canonical entity reconciliation preserves the newest published session without modifying the source',()=>{
  const source=coachSnapshot();
  const client='11111111-1111-4111-8111-111111111111';
  const session='22222222-2222-4222-8222-222222222222';
  source.user={id:'usr-client',role:'client',clientId:client};
  source.data.clients=[{id:client,name:'A'}];
  source.data.sessions=[{id:session,clientId:client,status:'published',visibleToClient:true,title:'Previous',revision:1}];
  source.data.m26Entities=[{entityType:'session',entityId:session,clientId:client,status:'published',revision:2,
    body:{id:session,clientId:client,title:'Newest',visibleToClient:true,privateNotes:'PRIVATE_NEVER_PROJECT'}}];
  const before=structuredClone(source);
  const freeze=value=>{
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){
      Object.values(value).forEach(freeze);Object.freeze(value);
    }
    return value;
  };
  const state=stateFromBootstrap(freeze(source));
  assert.deepEqual(source,before);
  assert.equal(state.collections.sessions.length,1);
  assert.equal(state.collections.sessions[0].title,'Newest');
  assert.ok(!JSON.stringify(state).includes('PRIVATE_NEVER_PROJECT'));
});
