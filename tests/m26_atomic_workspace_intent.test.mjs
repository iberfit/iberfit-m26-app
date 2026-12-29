import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
test('combined workspace intent publishes one final scope and rejects invisible clients',()=>{
 const store=createCanonicalStore({identity:{id:'coach',role:'coach'},collections:{clients:[{id:'a'},{id:'b'}]},selectedClientId:'a',activeArea:'clientes'});
 const events=[];
 store.subscribeInvalidation(()=>events.push(store.getWorkspaceScopeSnapshot()));
 assert.equal(store.selectClientAndNavigateFast('b','expediente'),true);
 assert.equal(events.length,1);
 assert.equal(events[0].selectedClientId,'b');
 assert.equal(events[0].activeArea,'expediente');
 assert.equal(store.selectClientAndNavigateFast('b','expediente'),false);
 assert.throws(()=>store.selectClientAndNavigateFast('unknown','hoy'),/M26_CLIENT_NOT_VISIBLE/);
 assert.equal(events.length,1);
});
test('combined intent preserves client isolation',()=>{
 const store=createCanonicalStore({identity:{id:'owner',role:'client',clientId:'a'},collections:{clients:[{id:'a'},{id:'b'}]},selectedClientId:'a',activeArea:'hoy'});
 assert.throws(()=>store.selectClientAndNavigateFast('b','expediente'),/M26_CLIENT_SCOPE_FORBIDDEN/);
 assert.equal(store.getWorkspaceScopeSnapshot().selectedClientId,'a');
});

test('history concurrency snapshot preserves defensive revision and ACK evidence',()=>{
 const store=createCanonicalStore({remoteRevisions:{session:3},lastAck:{revision:2},collections:{clients:[]}});
 const lease=store.getHistoryConcurrencySnapshot();
 lease.remoteRevisions.session=99;
 lease.lastAck.revision=99;
 assert.deepEqual(store.getHistoryConcurrencySnapshot(),{remoteRevisions:{session:3},lastAck:{revision:2}});
});
