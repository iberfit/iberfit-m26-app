import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSessionVault} from '../src/m26/app/session-vault.js';
import {createKeyValueOperationRepository} from '../src/m26/platform/offline-command-repository.js';
import {escapeHtml} from '../src/m26/platform/html-escape.js';
import {createBrowserKeyValueStore,createIndexedDbKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createCommandBus,createMemoryOperationRepository} from '../src/m26/command-bus.js';
import {createM26Transport,resolveM26Runtime} from '../src/m26/supabase-transport.js';
import {createTelemetryRemoteSync} from '../src/m26/telemetry/remote-sync.js';
import {sessionCommandFailureOutcome} from '../src/m26/workflows/session-sync-recovery-ui.js';

const command={operationId:'op-core-reliability',type:'EJECUCION_GUARDAR_PROGRESO',entityType:'session_execution',entityId:'execution-401',clientId:'client-401',baseRevision:0,conflictSensitive:true,payload:{progressSnapshot:{id:'execution-401'}}};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};

for(const dbName of ['iberfit-m26','core-reliability-isolated']){
  test('blocked IndexedDB closes late connection: '+dbName,async()=>{
    const request={};
    const indexedDBImpl={open:()=>request};
    const store=createIndexedDbKeyValueStore({indexedDBImpl,dbName});
    const read=store.get('key');
    request.onblocked();
    await assert.rejects(read,/M26_INDEXED_DB_BLOCKED/);
    let closed=0;
    request.result={close(){closed++;}};
    request.onsuccess();
    assert.equal(closed,1);
  });
}

test('disposed command bus never dispatches after delayed token lookup',async()=>{
  const token=deferred();let calls=0;
  const bus=createCommandBus({repository:createMemoryOperationRepository(),getToken:()=>token.promise,transport:{preflight:async()=>({}),execute:async()=>{calls++;return {kind:'ack',operationId:command.operationId,remoteRevision:1};}}});
  const work=bus.execute(command);
  bus.dispose();token.resolve('next-account-token');
  await assert.rejects(work,/M26_COMMAND_BUS_DISPOSED/);
  assert.equal(calls,0);
  await assert.rejects(bus.execute(command),/M26_COMMAND_BUS_DISPOSED/);
});

test('foreign operation ACK remains retryable and cannot advance confirmed revision',async()=>{
  const repository=createMemoryOperationRepository();let observed=0;
  const bus=createCommandBus({repository,getToken:async()=>'jwt',transport:{preflight:async()=>({}),execute:async()=>({kind:'ack',operationId:'different-operation',remoteRevision:1})}});
  await assert.rejects(bus.execute(command,{onAck:()=>observed++}),/M26_COMMAND_ACK_IDENTITY_MISMATCH/);
  assert.equal(observed,0);
  assert.equal(bus.confirmedExecutionRevision({id:command.entityId,clientId:command.clientId}),0);
  const [record]=await repository.list();
  assert.equal(record.status,'pending');
  assert.equal(record.retryable,true);
});

test('interrupted JSON response does not become a fabricated rejection',async()=>{
  const runtime=resolveM26Runtime({enabled:true,url:'https://gjztkdwfmunnzhtvxrsu.supabase.co',publishableKey:'public'}, {hostname:'m26-canary.iberfit.cl'});
  const transport=createM26Transport(runtime,{fetchImpl:async()=>({ok:true,status:200,headers:{get:(key)=>key==='content-type'?'application/json':null},json:async()=>{throw new TypeError('NetworkError');}})});
  const repository=createMemoryOperationRepository();
  const bus=createCommandBus({repository,getToken:async()=>'jwt',transport});
  await assert.rejects(bus.execute(command),/NetworkError/);
  assert.equal((await repository.list())[0].retryable,true);
});

test('stopping telemetry while awaiting auth cannot arm a retry timer',async()=>{
  const token=deferred(),entered=deferred();let timers=0;
  const sync=createTelemetryRemoteSync({transport:{importTelemetryBatch:async()=>({})},outbox:{prune:async()=>{},batches:async()=>[{}],summary:async()=>({pendingCount:1}),pending:async()=>[{}],applyBatchAck:async()=>{},markBatchFailure:async()=>({})},getToken:()=>{entered.resolve();return token.promise;},isOnline:()=>true,setTimer:()=>{timers++;return timers;},clearTimer:()=>{}});
  const work=sync.flush();
  await entered.promise;sync.stop();token.resolve(null);
  await assert.rejects(work,/M26_AUTH_REQUIRED/);
  assert.equal(timers,0);
  assert.equal((await sync.flush()).stopped,true);
});

test('revision mismatch preserves actionable focus metadata',()=>{
  const result=sessionCommandFailureOutcome({code:'REVISION_MISMATCH'},{role:'coach'});
  assert.equal(result.status,'retry');
  assert.equal(result.focusSelector,'[data-session-action="preview"]');
});

test('IRI score and report preview recovery have defined escaping and cleaning functions',()=>{
  const workflow=readFileSync(new URL('../src/m26/app/workflow-controller.js',import.meta.url),'utf8');
  const report=readFileSync(new URL('../src/m26/workflows/iri-external-report-controller.js',import.meta.url),'utf8');
  assert.match(workflow,/import \{escapeHtml\} from/);
  assert.equal(escapeHtml(String.fromCharCode(60,62,38,34,39)), '&lt;&gt;&amp;&quot;&#39;');
  assert.match(report,/printPreviewError:cleanText\(error\?\.message,120\)/);
});

function testStorage(){
  const values=new Map();
  let failSet=false,failRemove=false;
  return {get length(){return values.size;},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,
    setItem(k,v){if(failSet)throw new Error('set failed');values.set(k,String(v));},
    removeItem(k){if(failRemove)throw new Error('remove failed');values.delete(k);},
    failSet:v=>{failSet=v;},failRemove:v=>{failRemove=v;}};
}
function testIndexedDB(){
  const values=new Map();
  const state={failSet:false,failRemove:false,transactions:0};
  const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
    state.transactions++;
    const tx={abort(){queueMicrotask(()=>tx.onabort?.());}};
    const req=(fn,fail=false)=>{
      const request={};
      queueMicrotask(()=>{if(fail){request.error=new Error('fake IDB failure');request.onerror?.();tx.onerror?.();return;}
        request.result=fn();request.onsuccess?.();tx.oncomplete?.();});
      return request;
    };
    tx.objectStore=()=>({get:key=>req(()=>values.get(key)),
      put:(value,key)=>req(()=>values.set(key,structuredClone(value)),state.failSet),
      delete:key=>req(()=>values.delete(key),state.failRemove),
      openCursor(){const request={};const keys=[...values.keys()].sort();let i=0;
        const next=()=>queueMicrotask(()=>{
          if(i>=keys.length){request.result=null;request.onsuccess?.();tx.oncomplete?.();return;}
          const key=keys[i++];request.result={key,value:values.get(key),continue:next};request.onsuccess?.();
        });
        next();return request;},
      openKeyCursor(){const request={};const keys=[...values.keys()];let i=0;
        const next=()=>queueMicrotask(()=>{request.result=i<keys.length?{key:keys[i++],continue:next}:null;request.onsuccess?.();});
        next();return request;}
    });
    return tx;
  }};
  return {state,api:{open(){const request={result:db};queueMicrotask(()=>request.onsuccess?.());return request;}}};
}
function storageFixture(){
  const session=testStorage(),idb=testIndexedDB();
  const options={sessionStorageImpl:session,indexedDBImpl:idb.api,dbName:'core-reliability-storage',sessionPrefix:'core:',primaryDeadlineMs:100};
  return {session,idb,options,store:createBrowserKeyValueStore(options)};
}
test('successful primary write removes stale session copy and survives recreation',async()=>{
  const {store,session,options}=storageFixture();
  await store.set('record',{revision:1});
  session.failSet(true);
  await store.set('record',{revision:2});
  assert.deepEqual(await store.get('record'),{revision:2});
  assert.deepEqual(await createBrowserKeyValueStore(options).get('record'),{revision:2});
});
test('unverified deletion does not succeed or resurrect locally',async()=>{
  const {store,idb}=storageFixture();
  await store.set('record',{revision:1});
  idb.state.failRemove=true;
  await assert.rejects(store.remove('record'),/M26_STORAGE_DELETE_UNVERIFIED/);
  assert.equal(await store.get('record'),undefined);
  await assert.rejects(store.clear(),/M26_STORAGE_DELETE_UNVERIFIED/);
  idb.state.failRemove=false;
  await store.remove('record');
  assert.equal(await store.get('record'),undefined);
});
test('memory-only browser write never reports persistent success',async()=>{
  const {store,session,idb}=storageFixture();
  session.failSet(true);idb.state.failSet=true;
  await assert.rejects(store.set('record',{revision:1}),/M26_STORAGE_PERSISTENCE_FAILED/);
});
const sessionFor=id=>({token:'token-'+id,refreshToken:'refresh-'+id,expiresAt:2000000000,user:{id,email:id+'@example.test'}});
test('vault reload observes logout from another instance',()=>{
  const storage=testStorage(),a=createSessionVault({storage}),b=createSessionVault({storage});
  a.save(sessionFor('a'));
  assert.deepEqual(b.load(),sessionFor('a'));
  a.clear();
  assert.equal(b.load(),null);
});
test('failed session save does not revive previous persisted identity',()=>{
  const storage=testStorage(),diagnostics=[],a=createSessionVault({storage,onPersistenceFailure:code=>diagnostics.push(code)});
  a.save(sessionFor('a'));
  storage.failSet(true);
  assert.deepEqual(a.save(sessionFor('b')),sessionFor('b'));
  storage.failSet(false);
  assert.equal(createSessionVault({storage}).load(),null);
  assert.ok(diagnostics.includes('M26_SESSION_PERSISTENCE_UNAVAILABLE'));
});
test('failed physical logout reports uncertainty and suppresses stale vault reads',()=>{
  const storage=testStorage(),a=createSessionVault({storage}),b=createSessionVault({storage});
  a.save(sessionFor('a'));b.load();storage.failRemove(true);
  assert.equal(a.clear(),false);
  assert.equal(b.load(),null);
  storage.failRemove(false);
  assert.equal(a.clear(),true);
});

test('failed migration preserves a valid legacy operation instead of deleting it',async()=>{
  const key='m26:operation:owner-legacy:op-legacy';
  const raw={operationId:'op-legacy',status:'pending',schemaVersion:1};
  let removed=0,writes=0;
  const storage={entries:async()=>[[key,raw]],get:async k=>k===key?raw:undefined,setIfEqual:async()=>{writes++;throw new Error('quota');},remove:async()=>{removed++;}};
  const repository=createKeyValueOperationRepository({storage,ownerId:'owner-legacy'});
  const list=await repository.list();
  assert.equal(list.length,1);
  assert.equal(list[0].operationId,'op-legacy');
  assert.equal(list[0].schemaVersion,2);
  assert.equal(writes,1);
  assert.equal(removed,0);
  assert.equal(await repository.get('missing'),null);
  assert.equal(removed,0);
});
test('telemetry stop prevents late response from mutating outbox; restart reconciles the same batch',async()=>{
  const entered=deferred(),response=deferred();
  let sends=0,applied=0,failed=0;
  const batch={clientId:'client-401',sessionId:'session-401',executionId:'execution-401',eventIds:[],payload:{}};
  const sync=createTelemetryRemoteSync({
    transport:{importTelemetryBatch:async()=>{sends++;if(sends===1){entered.resolve();return response.promise;}throw new Error('M26_TEST_RESTART');}},
    outbox:{prune:async()=>{},batches:async()=>[batch],summary:async()=>({pendingCount:1,terminalCount:0}),pending:async()=>[],applyBatchAck:async()=>{applied++;},markBatchFailure:async()=>{failed++;return {disposition:'retry'};}},
    getToken:async()=>'jwt',isOnline:()=>true
  });
  const first=sync.flush();
  await entered.promise;
  sync.stop();
  const target={addEventListener(){},removeEventListener(){}};
  sync.start({target,flushInitial:false});
  const restarted=sync.flush();
  response.resolve({});
  await assert.rejects(first,/M26_TELEMETRY_REMOTE_STOPPED/);
  assert.equal((await restarted).ok,false);
  assert.equal(sends,2);
  assert.equal(applied,0);
  assert.equal(failed,1,'only current generation may update failure state');
  sync.stop();
});
test('vault created during storage quota failure still clears old readable credentials',()=>{
  const storage=testStorage();
  createSessionVault({storage}).save(sessionFor('a'));
  storage.failSet(true);
  const vault=createSessionVault({storage});
  assert.equal(vault.load()?.user.id,'a');
  assert.equal(vault.clear(),true);
  storage.failSet(false);
  assert.equal(createSessionVault({storage}).load(),null);
});
test('silent credential write failure does not leave a previous identity for reload',()=>{
  const storage=testStorage();
  const vault=createSessionVault({storage});
  vault.save(sessionFor('a'));
  storage.setItem=()=>{};
  vault.save(sessionFor('b'));
  assert.equal(createSessionVault({storage}).load(),null);
});

test('browser operation listing reads one IndexedDB snapshot, retains fallback precedence and owner scope',async()=>{
  const {store,idb,session}=storageFixture();
  for(let index=0;index<24;index++)await store.set('owner-a:'+String(index).padStart(2,'0'),{index});
  await store.set('owner-b:00',{index:99});
  session.setItem('core:owner-a:legacy',JSON.stringify({index:100}));
  session.removeItem('core:owner-a:01');
  const before=idb.state.transactions;
  const result=await store.entries('owner-a:');
  assert.equal(result.length,25);
  assert.deepEqual(result[0],['owner-a:00',{index:0}]);
  assert.deepEqual(result.at(-1),['owner-a:legacy',{index:100}]);
  assert.deepEqual(result[1],['owner-a:01',{index:1}]);
  assert.equal(idb.state.transactions-before,1);
  assert.equal(result.some(([key])=>key.startsWith('owner-b:')),false);
  result[1][1].index=-1;
  assert.deepEqual(await store.get('owner-a:01'),{index:1});
});

test('confirmed browser mirrors never shadow newer revisions or deletions from another tab',async()=>{
  const {store,options}=storageFixture();
  const second=createBrowserKeyValueStore({...options,sessionStorageImpl:testStorage()});
  await store.set('owner-a:record',{revision:1});
  await second.set('owner-a:record',{revision:2});
  assert.deepEqual(await store.get('owner-a:record'),{revision:2});
  assert.deepEqual(await store.entries('owner-a:'),[['owner-a:record',{revision:2}]]);
  await second.remove('owner-a:record');
  assert.equal(await store.get('owner-a:record'),undefined);
  assert.deepEqual(await store.keys('owner-a:'),[]);
  assert.deepEqual(await store.entries('owner-a:'),[]);
  assert.equal(await createBrowserKeyValueStore(options).get('owner-a:record'),undefined);
});
test('a session-only draft survives primary timeout and keeps its fallback after reload',async()=>{
  const session=testStorage();
  const options={sessionStorageImpl:session,indexedDBImpl:{open(){return {};}},dbName:'mirror-timeout',sessionPrefix:'fallback:',primaryDeadlineMs:25};
  const store=createBrowserKeyValueStore(options);
  await store.set('draft',{revision:4});
  assert.deepEqual(await store.get('draft'),{revision:4});
  assert.deepEqual(await createBrowserKeyValueStore(options).entries('draft'),[['draft',{revision:4}]]);
});
test('unmarked historical session-only records remain available without migration',async()=>{
  const {store,session}=storageFixture();
  session.setItem('core:legacy',JSON.stringify({revision:7}));
  assert.deepEqual(await store.get('legacy'),{revision:7});
  assert.deepEqual(await store.entries('legacy'),[['legacy',{revision:7}]]);
});
test('browser storage cannot confirm deletion with neither persistent adapter',async()=>{
  const store=createBrowserKeyValueStore({sessionStorageImpl:{},indexedDBImpl:{}});
  await assert.rejects(store.remove('record'),/M26_STORAGE_DELETE_UNVERIFIED/);
  await assert.rejects(store.clear(),/M26_STORAGE_DELETE_UNVERIFIED/);
});

test('browser storage key and entry order is deterministic for mixed string keys',async()=>{
  const {store}=storageFixture();
  const expected=['owner:10','owner:2','owner:A','owner:a','owner:á'];
  for(const key of [...expected].reverse())await store.set(key,{key});
  assert.deepEqual(await store.keys('owner:'),expected);
  assert.deepEqual((await store.entries('owner:')).map(([key])=>key),expected);
});
