import test from 'node:test';
import assert from 'node:assert/strict';
import {createFreeActivityHistoryLifecycle} from '../src/m26/activities/free-activity-history-lifecycle.js';
import {FREE_ACTIVITY_SYNC_PURPOSE} from '../src/m26/activities/free-activity-history-sync.js';
const identity={role:'client',ownerId:'00000000-0000-4000-8000-000000000001',clientId:'00000000-0000-4000-8000-000000000002'};
const grant={purpose:FREE_ACTIVITY_SYNC_PURPOSE,allowed:true,ownerId:identity.ownerId,clientId:identity.clientId,revision:1};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const fire=(scope,event)=>scope.dispatchEvent(new Event(event));
function fixture(options={}){
  const scope=new EventTarget();scope.document=new EventTarget();scope.document.visibilityState='visible';scope.navigator={onLine:true};
  let actor=identity,consent=grant,visible=true,unlocked=true,subscriber=null,created=0,destroyed=0,calls=0,unsubscribed=0,now=100000;
  let handler=async()=>({confirmed:1,uploaded:1,nextCursor:null});const statuses=[];
  const lifecycle=createFreeActivityHistoryLifecycle({identity,getIdentity:()=>actor,getAuthorization:()=>consent,subscribeAuthorization:fn=>{subscriber=fn;return ()=>{subscriber=null;unsubscribed++;};},isUnlocked:()=>unlocked,isSurfaceVisible:()=>visible,scope,clock:()=>now,onStatus:s=>statuses.push(s),createSync:()=>{created++;return {async syncPage(){calls++;return handler();},destroy(){destroyed++;}};},...options});
  return {scope,lifecycle,statuses,setActor:x=>{actor=x;},setGrant:x=>{consent=x;subscriber?.();},setVisible:x=>{visible=x;},setUnlocked:x=>{unlocked=x;},setHandler:x=>{handler=x;},advance:x=>{now+=x;},get calls(){return calls;},get created(){return created;},get destroyed(){return destroyed;},get unsubscribed(){return unsubscribed;}};
}
test('does not send at mount, then unlock and archive initiate automatic sync',async()=>{const f=fixture();assert.equal(f.calls,0);await f.lifecycle.unlocked();await f.lifecycle.archived();assert.equal(f.calls,2);assert.equal(f.lifecycle.getStatus().state,'confirmed');f.lifecycle.destroy();});
test('offline and reconnect events gate all work',async()=>{const f=fixture();f.scope.navigator.onLine=false;await f.lifecycle.unlocked();assert.equal(f.calls,0);f.scope.navigator.onLine=true;fire(f.scope,'online');await settle();assert.equal(f.calls,1);f.scope.navigator.onLine=false;fire(f.scope,'offline');assert.equal(f.lifecycle.getStatus().state,'paused');f.lifecycle.destroy();});
test('hidden document and pagehide independently prevent dispatch until pageshow',async()=>{const f=fixture();f.scope.document.visibilityState='hidden';await f.lifecycle.unlocked();assert.equal(f.calls,0);f.scope.document.visibilityState='visible';fire(f.scope.document,'visibilitychange');await settle();assert.equal(f.calls,1);fire(f.scope,'pagehide');await f.lifecycle.archived();assert.equal(f.calls,1);fire(f.scope,'pageshow');await settle();assert.equal(f.calls,2);f.lifecycle.destroy();});
test('route departure cancels outstanding reply; return safely reconciles',async()=>{const f=fixture();let resolve;f.setHandler(()=>new Promise(r=>{resolve=r;}));const pending=f.lifecycle.unlocked();await settle();f.setVisible(false);await f.lifecycle.surfaceChanged();assert.equal(f.destroyed,1);resolve({confirmed:1,uploaded:1,nextCursor:null});await pending;assert.equal(f.lifecycle.getStatus().state,'paused');f.setVisible(true);f.setHandler(async()=>({confirmed:0,uploaded:0,nextCursor:null}));await f.lifecycle.surfaceChanged();assert.equal(f.calls,2);assert.equal(f.lifecycle.getStatus().confirmed,0);f.lifecycle.destroy();});
test('grant notification after revocation cancels and never confirms late data',async()=>{const f=fixture();let resolve;f.setHandler(()=>new Promise(r=>{resolve=r;}));const pending=f.lifecycle.unlocked();await settle();f.setGrant(null);resolve({confirmed:1,uploaded:1,nextCursor:null});await pending;assert.equal(f.lifecycle.getStatus().state,'paused');assert.equal(f.destroyed,1);f.setGrant({...grant,revision:2});f.setHandler(async()=>({confirmed:0,uploaded:0,nextCursor:null}));await settle();assert.equal(f.calls,2);f.lifecycle.destroy();});
test('missing consent or locked archive never constructs engine',async()=>{const f=fixture();f.setUnlocked(false);f.setGrant(null);await f.lifecycle.unlocked();f.setGrant(grant);await settle();assert.equal(f.created,0);f.setUnlocked(true);await f.lifecycle.unlocked();assert.equal(f.created,1);f.lifecycle.destroy();});
test('account transition cannot confirm or send new records',async()=>{const f=fixture();let resolve;f.setHandler(()=>new Promise(r=>{resolve=r;}));const pending=f.lifecycle.unlocked();await settle();f.setActor({...identity,clientId:'00000000-0000-4000-8000-000000000003'});resolve({confirmed:1,uploaded:1,nextCursor:null});await pending;await f.lifecycle.archived();assert.equal(f.calls,1);assert.equal(f.lifecycle.getStatus().state,'paused');f.lifecycle.destroy();});
test('destroy removes subscriptions and prevents late callbacks and status updates',async()=>{const f=fixture();let resolve;f.setHandler(()=>new Promise(r=>{resolve=r;}));const pending=f.lifecycle.unlocked();await settle();const count=f.statuses.length;f.lifecycle.destroy();f.lifecycle.destroy();fire(f.scope,'online');fire(f.scope.document,'visibilitychange');f.setGrant(grant);resolve({confirmed:1,uploaded:1,nextCursor:null});await pending;await f.lifecycle.archived();assert.equal(f.calls,1);assert.equal(f.statuses.length,count);assert.equal(f.unsubscribed,1);});
test('failing authority snapshot cancels rather than permitting sync',async()=>{let broken=false;const f=fixture({getAuthorization:()=>{if(broken)throw Error('unavailable');return grant;}});await f.lifecycle.unlocked();broken=true;await f.lifecycle.archived();assert.equal(f.calls,1);assert.equal(f.lifecycle.getStatus().state,'paused');f.lifecycle.destroy();});
test('subscription setup failure removes listeners and rejects configuration',()=>{assert.throws(()=>fixture({subscribeAuthorization:()=>null}),/SUBSCRIPTION/);});

test('native opt-in uses the existing online lifecycle and never reads while hidden',async()=>{
 const calls=[];const f=fixture({nativeHistoryEnabled:true,createSync:()=>({async syncPage(){calls.push('web');return {confirmed:0,uploaded:0,nextCursor:null};},async syncNativePage(){calls.push('native');return {confirmed:0,uploaded:0,retained:[],next:null};},destroy(){}})});
 f.scope.navigator.onLine=false;await f.lifecycle.unlocked();assert.deepEqual(calls,[]);f.scope.navigator.onLine=true;f.scope.document.visibilityState='hidden';fire(f.scope,'online');await settle();assert.deepEqual(calls,[]);f.scope.document.visibilityState='visible';fire(f.scope.document,'visibilitychange');await settle();assert.deepEqual(calls,['web','native']);assert.equal(f.lifecycle.getStatus().state,'confirmed');f.lifecycle.destroy();
});

const cursor=n=>({endedAt:100,activityId:'00000000-0000-4000-8000-'+String(n).padStart(12,'0')});
const full=n=>({confirmed:10,uploaded:10,nextCursor:cursor(n)});
function fakeContinuations(f){
 let next=0;const timers=new Map(),callbacks=[];
 f.scope.setTimeout=(fn,ms)=>{assert.equal(ms,1000);const id=++next;timers.set(id,fn);callbacks.push(fn);return id;};
 f.scope.clearTimeout=id=>timers.delete(id);
 return {timers,callbacks,async tick(){assert.equal(timers.size,1);const [id,fn]=timers.entries().next().value;timers.delete(id);fn();await settle();}};
}
test('partial foreground history drains automatically without reopening, then no further timer',async()=>{
 const f=fixture();const t=fakeContinuations(f);let n=0;
 f.setHandler(async()=>++n<=3?full(n):{confirmed:1,uploaded:1,nextCursor:null});
 await f.lifecycle.unlocked();assert.equal(f.calls,3);assert.equal(f.lifecycle.getStatus().state,'pending');assert.equal(t.timers.size,1);
 await t.tick();assert.equal(f.calls,4);assert.equal(f.lifecycle.getStatus().state,'confirmed');assert.equal(t.timers.size,0);f.lifecycle.destroy();
});
test('continuations are bounded; explicit retry resumes without resetting the archive cursor',async()=>{
 const f=fixture();const t=fakeContinuations(f);let n=0;f.setHandler(async()=>full(++n));
 await f.lifecycle.unlocked();for(let i=0;i<8;i++)await t.tick();
 assert.equal(f.calls,27);assert.equal(f.lifecycle.getStatus().state,'pending');assert.equal(t.timers.size,0);
 f.setHandler(async()=>({confirmed:1,uploaded:0,nextCursor:null}));await f.lifecycle.retry();
 assert.equal(f.calls,28);assert.equal(f.lifecycle.getStatus().state,'confirmed');assert.equal(t.timers.size,0);f.lifecycle.destroy();
});
test('scheduled batch is cancelled on lifecycle stop and stale queued callback cannot send',async()=>{
 for(const stop of ['offline','hidden','route','revoked','destroy']){
  const f=fixture();const t=fakeContinuations(f);let n=0;f.setHandler(async()=>full(++n));await f.lifecycle.unlocked();
  const stale=t.callbacks[0];
  if(stop==='offline'){f.scope.navigator.onLine=false;fire(f.scope,'offline');}
  if(stop==='hidden'){f.scope.document.visibilityState='hidden';fire(f.scope.document,'visibilitychange');}
  if(stop==='route'){f.setVisible(false);await f.lifecycle.surfaceChanged();}
  if(stop==='revoked')f.setGrant(null);
  if(stop==='destroy')f.lifecycle.destroy();
  assert.equal(t.timers.size,0);stale();await settle();assert.equal(f.calls,3);f.lifecycle.destroy();
 }
});
test('continuation rechecks account and consent even without a lifecycle notification',async()=>{
 const f=fixture();const t=fakeContinuations(f);let n=0;f.setHandler(async()=>full(++n));await f.lifecycle.unlocked();
 f.setActor({...identity,clientId:'00000000-0000-4000-8000-000000000003'});await t.tick();
 assert.equal(f.calls,3);assert.equal(f.lifecycle.getStatus().state,'paused');assert.equal(t.timers.size,0);f.lifecycle.destroy();
});
test('uncertain receipt and retained records do not cause an automatic retry loop',async()=>{
 const f=fixture();const t=fakeContinuations(f);let n=0;f.setHandler(async()=>{if(++n<=3)return full(n);throw Error('M26_FREE_HISTORY_SYNC_TIMEOUT');});
 await f.lifecycle.unlocked();await t.tick();assert.equal(f.lifecycle.getStatus().state,'unconfirmed');assert.equal(t.timers.size,0);f.lifecycle.destroy();
 const g=fixture({nativeHistoryEnabled:true,createSync:()=>({async syncPage(){return {confirmed:0,uploaded:0,nextCursor:null};},async syncNativePage(){return {confirmed:0,uploaded:0,retained:[{activityId:identity.clientId,reason:'pending-record'}],next:null};},destroy(){}})});
 const u=fakeContinuations(g);await g.lifecycle.unlocked();assert.equal(g.lifecycle.getStatus().state,'retained');assert.equal(u.timers.size,0);g.lifecycle.destroy();
});
test('manual retry cancels scheduled continuation and stale timer cannot duplicate work',async()=>{
 const f=fixture();const t=fakeContinuations(f);let n=0;f.setHandler(async()=>++n<=3?full(n):{confirmed:1,uploaded:0,nextCursor:null});await f.lifecycle.unlocked();
 const stale=t.callbacks[0];await f.lifecycle.retry();stale();await settle();
 assert.equal(f.calls,4);assert.equal(t.timers.size,0);assert.equal(f.lifecycle.getStatus().state,'confirmed');f.lifecycle.destroy();
});
