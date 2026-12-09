import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createNativeForegroundHeartbeat,
  runConnected360ForegroundPages,
  createWearableForegroundSync,
  WEARABLE_NATIVE_FOREGROUND_HEARTBEAT_MS,
  CONNECTED360_FOREGROUND_PAGE_LIMIT,
  wearableManualSyncMessage,
  summarizeWearableForegroundReceipt,
} from '../src/m26/wearables/foreground-sync.js';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

test('retired timer callbacks cannot run after stop or consume a replacement foreground lease',async()=>{
  const callbacks=[],cleared=[];let ticks=0;
  const heartbeat=createNativeForegroundHeartbeat({
    canRun:()=>true,onTick:()=>{ticks++;},
    setTimer:(fn,ms)=>{assert.equal(ms,WEARABLE_NATIVE_FOREGROUND_HEARTBEAT_MS);callbacks.push(fn);return callbacks.length;},
    clearTimer:id=>cleared.push(id),
  });
  assert.equal(heartbeat.start(),true);
  const old=callbacks[0];old();await turn();assert.equal(ticks,1);
  assert.equal(heartbeat.stop(),true);old();await turn();assert.equal(ticks,1,'queued callback after stop must be inert');
  assert.equal(heartbeat.start(),true);old();await turn();assert.equal(ticks,1,'old callback cannot enter new lease');
  callbacks[1]();await turn();assert.equal(ticks,2);
  heartbeat.stop();assert.deepEqual(cleared,[1,2]);
});

test('a timer registration failure leaves any captured callback inert and allows recovery',async()=>{
  let callback,ticks=0,registrations=0;
  const heartbeat=createNativeForegroundHeartbeat({
    canRun:()=>true,onTick:()=>{ticks++;},
    setTimer:fn=>{callback=fn;return ++registrations===1?null:registrations;},clearTimer:()=>{},
  });
  assert.throws(()=>heartbeat.start(),/HEARTBEAT_TIMER_UNAVAILABLE/u);
  const orphan=callback;orphan();await turn();assert.equal(ticks,0);
  assert.equal(heartbeat.active,false);assert.equal(heartbeat.start(),true);
  orphan();await turn();assert.equal(ticks,0);
  callback();await turn();assert.equal(ticks,1);
  heartbeat.stop();
});

test('old in-flight heartbeat rejection cannot affect the replacement lease',async()=>{
  const callbacks=[],errors=[],first=deferred(),second=deferred();let calls=0;
  const heartbeat=createNativeForegroundHeartbeat({
    canRun:()=>true,onTick:()=>++calls===1?first.promise:second.promise,
    setTimer:fn=>{callbacks.push(fn);return callbacks.length;},clearTimer:()=>{},onError:e=>errors.push(e.message),
  });
  heartbeat.start();callbacks[0]();heartbeat.stop();heartbeat.start();callbacks[1]();
  first.reject(Error('old owner'));await turn();callbacks[1]();assert.equal(calls,2);
  assert.deepEqual(errors,[]);second.reject(Error('current owner'));await turn();assert.deepEqual(errors,['current owner']);
  heartbeat.stop();
});

test('a rejected page after owner retirement is discarded rather than leaking a stale error',async()=>{
  const controller=new AbortController(),page=deferred();let published=0,calls=0;
  const pending=runConnected360ForegroundPages({now:()=>0,canRun:()=>true,signal:controller.signal,runPage:()=>{calls++;return page.promise;},onPage:()=>published++});
  controller.abort();page.reject(Error('retired provider error'));
  assert.deepEqual(await pending,{skipped:'invalidated'});assert.equal(calls,1);assert.equal(published,0);
});

test('a final-page callback that retires its lease cannot publish a stale final result',async()=>{
  const controller=new AbortController();let calls=0,published=0;
  const result=await runConnected360ForegroundPages({now:()=>0,canRun:()=>true,signal:controller.signal,
    runPage:async()=>{calls++;return {ok:true,workoutHistoryPending:false};},
    onPage:()=>{published++;controller.abort();},
  });
  assert.deepEqual(result,{skipped:'invalidated'});assert.equal(calls,1);assert.equal(published,1);
});

test('current-owner failure still propagates and is never retried by the page drain',async()=>{
  let calls=0;const seen=[];
  await assert.rejects(runConnected360ForegroundPages({now:()=>0,canRun:()=>true,
    runPage:async()=>{if(++calls===2)throw Error('current transport error');return {ok:true,workoutHistoryPending:true};},
    onPage:p=>seen.push(p),
  }),/current transport error/u);
  assert.equal(calls,2);assert.deepEqual(seen,[{ok:true,workoutHistoryPending:true}]);
});

test('healthy backlog remains bounded and sequential',async()=>{
  let calls=0,concurrent=0,peak=0;
  const receipt=await runConnected360ForegroundPages({now:()=>0,canRun:()=>true,runPage:async()=>{
    concurrent++;peak=Math.max(peak,concurrent);await turn();concurrent--;return {ok:true,workoutHistoryPending:true,page:++calls};
  }});
  assert.equal(calls,CONNECTED360_FOREGROUND_PAGE_LIMIT);assert.equal(receipt.page,calls);assert.equal(peak,1);
});

test('existing single flight, owner invalidation and short retry cooldown are preserved',async()=>{
  let clock=0,calls=0;const old=deferred();
  const sync=createWearableForegroundSync({now:()=>clock,canRun:()=>true,run:async()=>{
    calls++;if(calls===1)return old.promise;if(calls===2)throw Error('transient');return {ok:true};
  }});
  const prior=sync.trigger();assert.equal(sync.trigger({force:true}),prior);await turn();sync.invalidate();
  await assert.rejects(sync.trigger(),/transient/u);old.reject(Error('old client'));assert.deepEqual(await prior,{skipped:'invalidated'});
  clock=29_999;assert.deepEqual(await sync.trigger(),{skipped:'retry-backoff'});clock=30_000;assert.deepEqual(await sync.trigger(),{ok:true});
  assert.deepEqual(await sync.trigger(),{skipped:'recently-checked'});assert.equal(calls,3);
});

// A successful import followed by an empty page is not an empty sync.
test('manual feedback acknowledges previously saved activities on an empty final page',()=>{
  assert.equal(wearableManualSyncMessage({skipped:'no-recent-observations',workoutHistoryPending:false,savedEarlierPage:true}),
    'Sincronización automática completada.');
});
test('manual feedback acknowledges earlier saved activities while history remains pending',()=>{
  assert.equal(wearableManualSyncMessage({skipped:'no-recent-observations',workoutHistoryPending:true,savedEarlierPage:true}),
    'Actividades guardadas. La recuperación del historial continuará al volver a sincronizar.');
});
test('empty history without a durable acknowledgement remains empty or pending',()=>{
  assert.match(wearableManualSyncMessage({skipped:'no-recent-observations'}),/No hay mediciones recientes/u);
  assert.equal(wearableManualSyncMessage({skipped:'no-recent-observations',workoutHistoryPending:true}),
    'Recuperación del historial en curso. Quedan páginas por consultar.');
});
test('a prior saved page never masks permission loss or interruption',()=>{
  assert.match(wearableManualSyncMessage({skipped:'android-permission-required',savedEarlierPage:true}),/Faltan permisos/u);
  assert.match(wearableManualSyncMessage({skipped:'sync-interrupted',partial:true,savedEarlierPage:true}),/se interrumpió/u);
});

test('foreground summary preserves the empty final receipt without inventing counts or mutating it',async()=>{
  const pages=[Object.freeze({ok:true,inserted:2,workoutHistoryPending:true}),Object.freeze({skipped:'no-recent-observations',workoutHistoryPending:false})];
  let saved=false,index=0;
  const last=await runConnected360ForegroundPages({now:()=>0,canRun:()=>true,runPage:async()=>pages[index++],onPage:p=>{saved=saved||p.ok===true;}});
  const result=summarizeWearableForegroundReceipt(last,saved);
  assert.deepEqual(result,{skipped:'no-recent-observations',workoutHistoryPending:false,savedEarlierPage:true});
  assert.equal(Object.isFrozen(result),true);assert.equal(last,pages[1]);assert.equal(last.savedEarlierPage,undefined);
  assert.equal(wearableManualSyncMessage(result),'Sincronización automática completada.');
});
test('foreground summary never changes a current success, an empty-only run or an error receipt',()=>{
  const empty=Object.freeze({skipped:'no-recent-observations',workoutHistoryPending:false});
  assert.equal(summarizeWearableForegroundReceipt(empty,false),empty);
  for(const receipt of [{ok:true,inserted:1},{skipped:'consent-required'},{skipped:'sync-interrupted',partial:true},null])
    assert.equal(summarizeWearableForegroundReceipt(receipt,true),receipt);
});

test('eligibility lost before acquisition does not consume the healthy-sync interval',async()=>{
  let eligible=true,calls=0;
  const sync=createWearableForegroundSync({now:()=>100,canRun:()=>eligible,run:async()=>{calls++;return {ok:true};}});
  const pending=sync.trigger();eligible=false;
  assert.deepEqual(await pending,{skipped:'invalidated'});assert.equal(calls,0);
  eligible=true;assert.deepEqual(await sync.trigger(),{ok:true});assert.equal(calls,1);
  assert.deepEqual(await sync.trigger(),{skipped:'recently-checked'});
});

test('an aborted preflight does not reset an existing retry cooldown or healthy timestamp',async()=>{
  let eligible=true,calls=0,clock=0;
  const sync=createWearableForegroundSync({now:()=>clock,canRun:()=>eligible,run:async()=>{
    if(++calls===1)throw Error('transient');return {ok:true};
  }});
  await assert.rejects(sync.trigger(),/transient/u);
  clock=1000;const pending=sync.trigger({force:true});eligible=false;
  assert.deepEqual(await pending,{skipped:'invalidated'});
  eligible=true;clock=29_999;assert.deepEqual(await sync.trigger(),{skipped:'retry-backoff'});
  clock=30_000;assert.deepEqual(await sync.trigger(),{ok:true});assert.equal(calls,2);
});
