import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as journey from '../src/m26/experience/journey-continuity.js';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createProductionState} from '../src/m26/production-state.js';

function fixture(role='coach'){
 const initial=createProductionState();
 return {...initial,identity:{id:'actor-a',role},hydration:{status:'ready'},activeArea:role==='coach'?'iri':'admin-clientes',selectedClientId:'person-a',collections:{...initial.collections,clients:[{id:'person-a',trainingServiceStatus:'active'},{id:'person-b',trainingServiceStatus:'active'}]},conflicts:[],rejectedOperations:[]};
}
const intent={actorId:'actor-a',role:'coach',origin:'iri',personId:'person-a',key:'prepare_plan',area:'planificacion',source:'health-summary'};
const matches=(state,action=intent)=>journey.workContinuationIntentMatches(createCanonicalStore(state).getRouteAuthorizationSnapshot(),action);

test('NG16: same account, person, service and canonical route permit navigation',()=>assert.equal(matches(fixture()),true));
test('NG16: stale action cannot cross account, role, route, or selected person',()=>{
 for(const patch of [{identity:{id:'actor-b',role:'coach'}},{identity:{id:'actor-a',role:'admin'}},{activeArea:'progreso'},{selectedClientId:'person-b'},{selectedClientId:'missing'},{hydration:{status:'loading'}}])assert.equal(matches({...fixture(),...patch}),false,JSON.stringify(patch));
});
test('NG16: delayed intent loses validity when service pauses, ends or is absent',()=>{
 for(const status of ['paused','ended','none']){
  const state=fixture();state.collections.clients[0].trainingServiceStatus=status;
  assert.equal(matches(state),false,status);
  assert.equal(matches(state,{...intent,key:'review_paused_service',area:'expediente'}),status==='paused');
 }
});
test('NG16: forged or incomplete destination, origin and actor cannot be accepted',()=>{
 for(const patch of [{actorId:''},{personId:''},{key:'constructor'},{area:'sesion'},{source:'operations'},{origin:'planificacion'}])assert.equal(matches(fixture(),{...intent,...patch}),false,JSON.stringify(patch));
});
test('NG16: operations suggestions require current attention, with no extra historical payload',()=>{
 const state=fixture('admin');
 const action={actorId:'actor-a',role:'admin',origin:'admin-clientes',personId:null,key:'sync_attention_admin',area:'admin-operaciones',source:'operations'};
 assert.equal(matches(state,action),false);
 state.rejectedOperations=[{operationId:'synthetic',secret:'synthetic-should-not-be-copied'}];
 assert.equal(matches(state,action),true);
 const snapshot=createCanonicalStore(state).getRouteAuthorizationSnapshot();
 assert.equal(snapshot.operationAttentionCount,1);
 assert.equal(snapshot.rejectedOperations,undefined);
 assert.doesNotMatch(JSON.stringify(snapshot),/synthetic-should-not-be-copied/);
 assert.equal(matches(state,{...action,personId:'person-a'}),false);
});
test('NG16: rendered recommendation carries the exact navigation intent; normal journey steps do not',()=>{
 const state=fixture();
 const vm={mode:'authenticated',activeArea:'iri',identity:state.identity,selectedClient:state.collections.clients[0],navigation:{primary:['iri','planificacion','expediente'].map(key=>({key}))}};
 const action=journey.projectSafeWorkAction({vm,state,action:intent});
 const html=journey.renderJourneyContinuity({...vm,workContinuation:action});
 const button=html.match(/<button[^>]*data-m26-work-continuation[^>]*>/)?.[0]||'';
 for(const [key,value] of Object.entries({'key':'prepare_plan','actor':'actor-a','role':'coach','origin':'iri','person':'person-a'}))assert.match(button,new RegExp(`data-m26-work-${key}="${value}"`));
 assert.doesNotMatch(html.match(/<nav[\s\S]*?<\/nav>/)?.[0]||'',/data-m26-work-/);
});
test('NG16: real shell checks the captured intent at click and deferred commit',()=>{
 const source=readFileSync(new URL('../src/m26/shell/shell-controller.js',import.meta.url),'utf8');
 assert.match(source,/continuationIntent&&!workContinuationIntentMatches\(current,continuationIntent\)/);
 assert.match(source,/const latest=store\.getRouteAuthorizationSnapshot\?\.\(\)\?\?store\.getState\(\);\s*const freshDecision=resolveM26Route\(latest,roleScopedArea\(latest,rawNextArea\)\);[\s\S]*?if\(continuationIntent&&!workContinuationIntentMatches\(latest,continuationIntent\)\)return;/);
 assert.ok(source.indexOf('workContinuationIntentMatches(latest,continuationIntent)')<source.indexOf("markQaShellStage('route-commit',decision.area)"));
 assert.ok(source.indexOf('workContinuationIntentMatches(current,continuationIntent)')<source.indexOf('const nextArea=roleScopedArea(current,rawNextArea)'));
});
