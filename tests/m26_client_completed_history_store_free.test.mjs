import test from 'node:test';
import assert from 'node:assert/strict';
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
