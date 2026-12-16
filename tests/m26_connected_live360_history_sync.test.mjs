import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createFreeActivity} from '../src/m26/activities/free-activity.js';
import {createFreeActivityRecovery} from '../src/m26/activities/free-activity-recovery.js';
import {FREE_ACTIVITY_SYNC_PURPOSE,freeActivityOwnerSummary,prepareFreeActivitySyncPage,createFreeActivityHistorySync} from '../src/m26/activities/free-activity-history-sync.js';
import {FREE_ACTIVITY_COACH_PURPOSE,freeActivityCoachHistoryRequest,verifyFreeActivityCoachHistory} from '../src/m26/activities/free-activity-coach-history.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const identity={role:'client',ownerId:id(1),clientId:id(2)},projectRef='abcdefghijklmnopqrst';
const consent={purpose:FREE_ACTIVITY_SYNC_PURPOSE,ownerId:identity.ownerId,clientId:identity.clientId,allowed:true,revision:1};
function cp(n,{sport='strength',phase='finished',actor=identity,at=1700000000000+n*10000}={}){
  let t=0;const a=createFreeActivity({id:id(n+100),sport,identity:actor,getIdentity:()=>actor,clock:()=>t,wallClock:()=>at+t});a.start();
  if(sport==='strength'){a.addStrengthSet({exerciseId:'synthetic-private-exercise',reps:8,loadKg:42});a.addStrengthSet({exerciseId:'synthetic-private-exercise',reps:5,loadKg:null});}
  t=1200;if(phase==='finished')a.finish();return a.checkpoint();
}
const prepare=(checkpoints,opts={})=>prepareFreeActivitySyncPage({checkpoints,identity,projectRef,cryptoImpl:webcrypto,...opts});
function fixture(rows=[cp(1),cp(2)]){
  let actor=identity,grant=consent;const calls=[],stored=new Map();
  function response(kind,request,items){return {schema:`iberfit.free-activity.${kind}-receipt.v1`,ownerId:identity.ownerId,clientId:identity.clientId,consentRevision:request.consentRevision,items};}
  const transport={async inspect(req){calls.push(['inspect',req]);return response('inspect',req,req.items.map(({activityId,digest})=>({activityId,digest,status:stored.has(activityId)?stored.get(activityId)===digest?'present':'conflict':'missing'})));},async commit(req){calls.push(['commit',req]);const items=req.items.map(({activityId,digest})=>{const status=stored.has(activityId)?'present':'stored';if(status==='present'&&stored.get(activityId)!==digest)throw Error('SERVER_CONFLICT');stored.set(activityId,digest);return {activityId,digest,status};});return response('commit',req,items);}};
  const opts={identity,getIdentity:()=>actor,getAuthorization:()=>grant,projectRef,repository:{history:async()=>rows},transport,cryptoImpl:webcrypto};
  return {opts,calls,stored,transport,changeOwner:x=>{actor=x;},changeConsent:x=>{grant=x;},sync:extra=>createFreeActivityHistorySync({...opts,...extra})};
}
test('summary is explicit and minimized; absent load, GPS and heart rate are not fabricated',()=>{
  const s=freeActivityOwnerSummary({...cp(1),coordinates:[{lat:1,lon:2}],rawSamples:[123],token:'secret'},identity);
  assert.equal(s.origin,'self-recorded');assert.deepEqual(s.strength,{exerciseCount:1,setCount:2,repetitions:13,loadedSetCount:1,recordedVolumeKg:336});assert.equal(s.distanceMeters,null);assert.equal(s.heartRate,null);assert.ok(!JSON.stringify(s).includes('synthetic-private-exercise'));assert.ok(!JSON.stringify(s).includes('secret'));assert.ok(!('ownerId'in s));
});
test('heart rate aggregates preserve source counts and partial GPS stays explicit',()=>{
  const c={...cp(1,{sport:'running'}),trackLocation:true,distance:123.456,gpsSegments:2,gpsClosureIncomplete:true,hrCount:2,hrSum:250,hrMin:120,hrMax:130,hrSource:'mixed',hrSourceCounts:{ble_direct:1,wear_os_health_services:1}};
  const s=freeActivityOwnerSummary(c,identity);assert.equal(s.distanceMeters,123.46);assert.equal(s.gpsPartial,true);assert.deepEqual(s.heartRate,{sampleCount:2,meanBpm:125,minBpm:120,maxBpm:130,sourceCounts:{ble_direct:1,wear_os_health_services:1}});
});
test('no active or foreign activity can be exported',()=>{assert.throws(()=>freeActivityOwnerSummary(cp(1,{phase:'active'}),identity),/NOT_FINISHED/);assert.throws(()=>freeActivityOwnerSummary(cp(1,{actor:{...identity,clientId:id(7)}}),identity),/CHECKPOINT_INVALID/);});
test('page is bounded, deterministic and handles equal timestamps without skipping',async()=>{
  const rows=Array.from({length:23},(_,i)=>cp(i+1,{at:1700000000000}));let cursor=null;const seen=[];
  do{const p=await prepare(rows,{cursor});assert.ok(p.rows.length<=10);seen.push(...p.rows.map(x=>x.activityId));cursor=p.nextCursor;}while(cursor);
  assert.deepEqual(seen,rows.map(x=>x.id));assert.deepEqual(await prepare(rows),await prepare([...rows].reverse()));
  await assert.rejects(prepare([...rows,rows[0]]),/DUPLICATE/);await assert.rejects(prepare(rows,{limit:11}),/CONFIG/);
});
test('digest differs by exact owner/project or summary content',async()=>{
  const row=cp(1),a=(await prepare([row])).rows[0];const b=(await prepare([row],{projectRef:'abcdefghijklmnopqrsu'})).rows[0];const c=(await prepare([{...row,activeMs:100}])).rows[0];const owner={...identity,ownerId:id(99)};const d=(await prepare([{...row,ownerId:owner.ownerId}],{identity:owner})).rows[0];assert.equal(new Set([a,b,c,d].map(x=>x.digest)).size,4);
});
test('inspect then commit missing only; repeated sync does not write again',async()=>{
  const f=fixture(),s=f.sync();assert.deepEqual(await s.syncPage(),{confirmed:2,uploaded:2,nextCursor:null});assert.deepEqual(await s.syncPage(),{confirmed:2,uploaded:0,nextCursor:null});assert.deepEqual(f.calls.map(x=>x[0]),['inspect','commit','inspect','inspect']);assert.ok(!('summary'in f.calls[0][1].items[0]));assert.equal(f.calls[1][1].items.length,2);
});
test('loss of commit response is recoverable without repeating a successful write',async()=>{
  const f=fixture(),s=f.sync({transport:{...f.transport,commit:async x=>{await f.transport.commit(x);throw Error('OFFLINE');}}});await assert.rejects(s.syncPage(),/OFFLINE/);assert.deepEqual(await s.syncPage(),{confirmed:2,uploaded:0,nextCursor:null});assert.equal(f.calls.filter(x=>x[0]==='commit').length,1);
});
test('conflicting digest blocks the entire page without overwrite',async()=>{const f=fixture();f.stored.set(cp(1).id,'0'.repeat(64));await assert.rejects(f.sync().syncPage(),/CONFLICT/);assert.deepEqual(f.calls.map(x=>x[0]),['inspect']);assert.equal(f.stored.size,1);});
test('no consent, wrong consent purpose, revision change, or account change can advance the upload',async()=>{
  for(const g of [null,{...consent,allowed:false},{...consent,purpose:FREE_ACTIVITY_COACH_PURPOSE},{...consent,revision:0}]){const f=fixture();f.changeConsent(g);await assert.rejects(f.sync().syncPage(),/CONSENT_CHANGED/);assert.equal(f.calls.length,0);}
  for(const changed of ['consent','owner']){const f=fixture();const s=f.sync({transport:{...f.transport,inspect:async x=>{const r=await f.transport.inspect(x);if(changed==='consent')f.changeConsent({...consent,revision:2});else f.changeOwner({...identity,clientId:id(44)});return r;}}});await assert.rejects(s.syncPage(),/CHANGED/);assert.equal(f.calls.length,1);}
});
test('late commit acknowledgement after retirement or consent revocation is not accepted',async()=>{
  for(const changed of ['retired','consent']){const f=fixture();let s;s=f.sync({transport:{...f.transport,commit:async x=>{const r=await f.transport.commit(x);if(changed==='retired')s.destroy();else f.changeConsent({...consent,allowed:false});return r;}}});await assert.rejects(s.syncPage(),/CHANGED/);assert.equal(f.stored.size,2);}
});
test('malformed, foreign, duplicate and incomplete receipts never confirm synchronization',async()=>{
  for(const mutate of [r=>({...r,ownerId:id(9)}),r=>({...r,consentRevision:2}),r=>({...r,items:r.items.slice(0,1)}),r=>({...r,items:[r.items[0],r.items[0]]}),r=>({...r,items:r.items.map(x=>({...x,digest:'0'.repeat(64)}))}),r=>({...r,extra:true})]){const f=fixture(),s=f.sync({transport:{...f.transport,inspect:async x=>mutate(await f.transport.inspect(x))}});await assert.rejects(s.syncPage(),/RECEIPT/);assert.equal(f.calls.length,1);}
  const f=fixture(),s=f.sync({transport:{...f.transport,commit:async x=>({...await f.transport.commit(x),items:[]})}});await assert.rejects(s.syncPage(),/RECEIPT/);
});
test('one sync flight, no traffic for empty page',async()=>{
  const f=fixture();let release;const blocked=new Promise(r=>{release=r;});const s=f.sync({repository:{history:async()=>{await blocked;return [];}}});const first=s.syncPage();await assert.rejects(s.syncPage(),/BUSY/);release();assert.deepEqual(await first,{confirmed:0,uploaded:0,nextCursor:null});assert.equal(f.calls.length,0);
});
test('actual encrypted archive is read without mutating or exposing its individual sets',async()=>{
  const storage=createMemoryKeyValueStore();const key=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);const repo=createFreeActivityRecovery({identity,getIdentity:()=>identity,projectRef,storage,cryptoImpl:webcrypto,keyVault:{acquireRecoveryLease:()=>({key,isCurrent:()=>true})}});
  await repo.archive(await repo.save(cp(1)));await repo.archive(await repo.save(cp(2)));const before=await storage.entries();const f=fixture(),s=f.sync({repository:repo});assert.equal((await s.syncPage()).confirmed,2);assert.deepEqual(await storage.entries(),before);assert.ok(!JSON.stringify(f.calls).includes('synthetic-private-exercise'));
});
const req=freeActivityCoachHistoryRequest({clientId:identity.clientId,assignmentId:id(3),consentRevision:1,limit:2});const coachId=id(4);
const coachRow=(n,endedAt=1000)=>({activityId:id(n+100),origin:'self-recorded',sport:'running',endedAt,activeMs:100,distanceMeters:120,gpsPartial:false});
const response=(rows=[coachRow(1),coachRow(2)],nextCursor=null)=>({schema:'iberfit.free-activity.coach-summary-page.v1',coachId,clientId:req.clientId,assignmentId:req.assignmentId,purpose:req.purpose,consentRevision:req.consentRevision,rows,nextCursor});
test('coach projection is purpose scoped, bounded and excludes biometric and detailed strength data',()=>{const r=verifyFreeActivityCoachHistory(response(),{request:req,coachId});assert.equal(r.rows.length,2);assert.equal(req.purpose,FREE_ACTIVITY_COACH_PURPOSE);for(const extra of [{heartRate:123},{sets:[]},{ownerId:id(1)},{route:[]}])assert.throws(()=>verifyFreeActivityCoachHistory(response([{...coachRow(1),...extra}]),{request:req,coachId}),/INVALID/);});
test('coach projection rejects changed assignment, consent, recipient, unknown sport and duplicate/order errors',()=>{
  for(const x of [{coachId:id(9)},{assignmentId:id(9)},{consentRevision:2},{purpose:FREE_ACTIVITY_SYNC_PURPOSE},{clientId:id(9)},{rows:[coachRow(2),coachRow(1)]},{rows:[coachRow(1),coachRow(1)]},{rows:[{...coachRow(1),sport:'invalid'}]}])assert.throws(()=>verifyFreeActivityCoachHistory({...response(),...x},{request:req,coachId}),/INVALID/);
});
test('coach continuation cannot claim rows outside the requested cursor',()=>{const next={endedAt:1000,activityId:coachRow(2).activityId};const first=verifyFreeActivityCoachHistory(response(undefined,next),{request:req,coachId});assert.deepEqual(first.nextCursor,next);const second=freeActivityCoachHistoryRequest({...req,cursor:next});assert.throws(()=>verifyFreeActivityCoachHistory(response(),{request:second,coachId}),/INVALID/);assert.equal(verifyFreeActivityCoachHistory(response([coachRow(3)]),{request:second,coachId}).rows.length,1);assert.throws(()=>verifyFreeActivityCoachHistory(response([coachRow(1)],next),{request:req,coachId}),/INVALID/);});
test('remote timeout releases busy state, aborts the transport and does not advance cursor',async()=>{
  const f=fixture();let calls=0,signal;const s=f.sync({timeoutMs:10,transport:{...f.transport,inspect:(req,opt)=>{calls++;signal=opt.signal;return calls===1?new Promise(()=>{}):f.transport.inspect(req);}}});await assert.rejects(s.syncPage(),/TIMEOUT/);assert.equal(signal.aborted,true);assert.equal((await s.syncPage()).confirmed,2);
});
test('retirement cancels the pending transport and cannot report confirmation',async()=>{
  const f=fixture();let entered;const ready=new Promise(r=>{entered=r;});let signal;const s=f.sync({transport:{...f.transport,inspect:(_,opt)=>{signal=opt.signal;entered();return new Promise(()=>{});}}});const pending=s.syncPage();await ready;s.destroy();await assert.rejects(pending,/OWNER_CHANGED/);assert.equal(signal.aborted,true);await assert.rejects(s.syncPage(),/OWNER_CHANGED/);
});

test('commit acknowledgement without readback cannot confirm or advance page',async()=>{
  const f=fixture();let commits=0;const transport={...f.transport,async commit(req){commits++;return {schema:'iberfit.free-activity.commit-receipt.v1',ownerId:identity.ownerId,clientId:identity.clientId,consentRevision:req.consentRevision,items:req.items.map(({activityId,digest})=>({activityId,digest,status:'stored'}))};}};
  await assert.rejects(f.sync({transport}).syncPage(),/UNCONFIRMED/);assert.equal(commits,1);assert.equal(f.stored.size,0);
});
test('lost readback response after successful commit retries by inspection without write',async()=>{
  const f=fixture();let reads=0;const s=f.sync({transport:{...f.transport,inspect:async req=>{if(++reads===2)throw Error('READBACK_OFFLINE');return f.transport.inspect(req);}}});
  await assert.rejects(s.syncPage(),/READBACK_OFFLINE/);assert.deepEqual(await s.syncPage(),{confirmed:2,uploaded:0,nextCursor:null});assert.equal(f.calls.filter(x=>x[0]==='commit').length,1);
});
test('readback scope change and contradictory digest do not confirm',async()=>{
  for(const mode of ['consent','conflict']){const f=fixture();let reads=0;const s=f.sync({transport:{...f.transport,inspect:async req=>{const r=await f.transport.inspect(req);if(++reads===2){if(mode==='consent')f.changeConsent({...consent,revision:2});else return {...r,items:r.items.map(x=>({...x,status:'conflict'}))};}return r;}}});await assert.rejects(s.syncPage(),/CONSENT_CHANGED|UNCONFIRMED/);}
});

test('stalled local archive releases the flight; late read cannot send and retry reconciles',async()=>{
 const f=fixture();let release,reads=0;const blocked=new Promise(r=>{release=r;});const s=f.sync({localTimeoutMs:20,repository:{history:()=>++reads===1?blocked:Promise.resolve([cp(2)])}});
 await assert.rejects(s.syncPage(),/TIMEOUT/);assert.equal(f.calls.length,0);
 release([cp(1)]);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,0);
 assert.deepEqual(await s.syncPage(),{confirmed:1,uploaded:1,nextCursor:null});assert.equal(f.stored.has(cp(1).id),false);assert.equal(f.stored.has(cp(2).id),true);
});
test('retirement during archive read rejects immediately and fences late result',async()=>{
 const f=fixture();let release,entered;const ready=new Promise(r=>{entered=r;});const blocked=new Promise(r=>{release=r;});
 const s=f.sync({repository:{history:()=>{entered();return blocked;}}});const pending=s.syncPage();await ready;s.destroy();await assert.rejects(pending,/OWNER_CHANGED/);
 release([cp(1)]);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,0);
});
test('stalled local digest cannot reach remote and a fresh digest can reconcile',async()=>{
 const f=fixture([cp(1)]);let release,calls=0;const blocked=new Promise(r=>{release=r;});const cryptoImpl={subtle:{digest:(...args)=>++calls===1?blocked:webcrypto.subtle.digest(...args)}};
 const s=f.sync({localTimeoutMs:20,cryptoImpl});await assert.rejects(s.syncPage(),/TIMEOUT/);assert.equal(f.calls.length,0);
 release(new Uint8Array(32).buffer);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,0);
 assert.deepEqual(await s.syncPage(),{confirmed:1,uploaded:1,nextCursor:null});
});
test('retirement during digest fences the old generation before any remote inspection',async()=>{
 const f=fixture([cp(1)]);let release,entered;const ready=new Promise(r=>{entered=r;});const blocked=new Promise(r=>{release=r;});
 const s=f.sync({cryptoImpl:{subtle:{digest:()=>{entered();return blocked;}}}});const pending=s.syncPage();await ready;s.destroy();
 await assert.rejects(pending,/OWNER_CHANGED/);release(new Uint8Array(32).buffer);await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,0);
});
test('local deadline configuration fails closed for invalid durations',()=>{
 const f=fixture();for(const localTimeoutMs of [0,-1,60001,NaN,Infinity,1.5])assert.throws(()=>f.sync({localTimeoutMs}),/CONFIG/);
});
