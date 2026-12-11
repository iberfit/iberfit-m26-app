import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createProductionState} from '../src/m26/production-state.js';
const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002';
test('store refuses historical data from stale auth/hydration',()=>{
 const base=createProductionState({identity:{id:owner,clientId:id,role:'client'},
  hydration:{status:'ready',confirmedAt:'2026-10-31T03:00:00Z'},
  collections:{clients:[{id}],sessions:[],sessionExecutions:[],trainingCycles:[],m26Entities:[]}});
 const store=createCanonicalStore(base);
 assert.throws(()=>store.incorporateClientCompletedHistory({
  ownerId:'foreign',clientId:id,confirmedAt:'2026-10-31T03:00:00Z',sections:{session:[]}}),
 /HYDRATION_OR_OWNER_CHANGED/);
 assert.equal(store.getState().collections.sessions.length,0);
});

test('EX94D client history context excludes archive and returns defensive ACK, owner and current hydration',()=>{
 const ack={kind:'ack',operationId:'synthetic-op',nested:{revision:7}};
 const base=createProductionState({identity:{id:owner,clientId:id,role:'client'},activeArea:'sesion',
 hydration:{status:'ready',confirmedAt:'2026-12-10T00:00:00Z'},lastAck:ack,
 collections:{clients:[{id}],sessions:Array.from({length:900},(_,i)=>({id:'synthetic-'+i,clientId:id})),sessionExecutions:[]}});
 const store=createCanonicalStore(base),ctx=store.getClientHistoryDemandSnapshot();
 assert.deepEqual(Object.keys(ctx).sort(),['activeArea','hydration','identity','lastAck']);
 assert.deepEqual(ctx.identity,{id:owner,clientId:id,role:'client'});assert.equal(ctx.hydration.status,'ready');
 assert.deepEqual(ctx.lastAck,ack);ctx.lastAck.nested.revision=100;assert.equal(store.getClientHistoryDemandSnapshot().lastAck.nested.revision,7);
 store.navigateFast('progreso');assert.equal(store.getClientHistoryDemandSnapshot().activeArea,'progreso');
 store.reset();assert.equal(store.getClientHistoryDemandSnapshot().identity,null);assert.equal(store.getClientHistoryDemandSnapshot().lastAck,null);
});

test('EX94D service snapshots preserve exact defensive sections, not training data',()=>{
 const source=createProductionState({identity:{id:owner,clientId:id,role:'client',name:'Synthetic'},communication:{threads:[{id:'synthetic-thread',unread:2}]},admin:{nested:{count:1}},collections:{clients:[{id}],sessions:Array.from({length:900},(_,i)=>({id:'synthetic-'+i,clientId:id}))}});
 const store=createCanonicalStore(source);
 const full=store.getState(),comm=store.getCommunicationSnapshot(),admin=store.getAdminSnapshot();
 assert.deepEqual(comm,full.communication);assert.deepEqual(admin,full.admin);
 comm.threads[0].unread=0;admin.nested.count=99;
 assert.equal(store.getCommunicationSnapshot().threads[0].unread,2);
 assert.equal(store.getAdminSnapshot().nested.count,1);
 assert.deepEqual(store.getSessionActorSnapshot().identity,{id:owner,clientId:id,role:'client'});
 store.reset();assert.deepEqual(store.getCommunicationSnapshot(),store.getState().communication);assert.deepEqual(store.getAdminSnapshot(),store.getState().admin);assert.equal(store.getSessionActorSnapshot().identity,null);
});
test('EX94D avatar, consent and communication scope use the actor projection, services read only their own state',()=>{
 const s=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
 assert.match(s,/getAdminState:\(\)=>store\.getAdminSnapshot\(\)/);
 assert.match(s,/getState:\(\)=>store\.getCommunicationSnapshot\(\),getIdentity:\(\)=>store\.getSessionActorSnapshot\(\)\.identity/);
 assert.match(s,/createClientAvatarController\(\{[^\n]+getIdentity:\(\)=>store\.getSessionActorSnapshot\(\)\.identity\|\|\{\}/);
 assert.match(s,/const documentConsentApi=createDocumentConsentApi\(\{[^\n]+getScope:\(\)=>\{\s*const identity=store\.getSessionActorSnapshot\(\)\.identity;/);
});
