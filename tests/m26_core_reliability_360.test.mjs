import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createIndexedDbKeyValueStore} from '../src/m26/platform/key-value-store.js';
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
  assert.match(workflow,/function escapeHtml\(value\)/);
  assert.match(report,/printPreviewError:cleanText\(error\?\.message,120\)/);
});
