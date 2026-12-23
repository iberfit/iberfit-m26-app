import test from 'node:test';
import assert from 'node:assert/strict';
import {clientHealthSummary,recordsForClient} from '../src/m26/modules/domain-selectors.js';
import {augmentRc39ShellViewModel} from '../src/m26/rc39/view-model.js';

test('client dossier counts history without reading execution payloads, preserving defensive public rows',()=>{
 let payloadReads=0;
 const execution={id:'e',clientId:'c',get results(){payloadReads++;return [{reps:8}]}};
 const state={selectedClientId:'c',collections:{
  clients:[{id:'c',name:'Cliente'}],sessionExecutions:[execution,{id:'other',clientId:'other'}],
  sessions:[],appointments:[],trainingCycles:[],
 }};
 const summary=clientHealthSummary(state,'c',new Date('2026-12-23T12:00:00Z'));
 assert.equal(summary.counts.executions,1);
 assert.equal(payloadReads,0);
 summary.client.name='changed';
 assert.equal(state.collections.clients[0].name,'Cliente');
 const rows=recordsForClient(state,'sessionExecutions','c');
 assert.equal(payloadReads,1);
 rows[0].results[0].reps=99;
 assert.equal(execution.results[0].reps,8);
});

test('Coach onboarding evidence is evaluated only on Hoy, not the dossier',()=>{
 let reads=0;
 const identity={id:'coach',role:'coach',name:'Coach',email:'coach@example.invalid'};
 const state={identity,collections:{clients:[],sessions:[],get sessionExecutions(){reads++;return []}}};
 const vm={mode:'authenticated',activeArea:'expediente',identity};
 assert.equal(augmentRc39ShellViewModel(vm,state).coachLaunchJourney,null);
 assert.equal(reads,0);
 const home=augmentRc39ShellViewModel({...vm,activeArea:'hoy'},state);
 assert.equal(home.coachLaunchJourney.coachId,'coach');
 assert.equal(reads,1);
});
