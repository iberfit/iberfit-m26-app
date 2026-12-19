import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyOwnerHistoryPage,mergeOwnerHistory,createOwnerHistorySource,reconcileOwnerHistoryPage} from '../server/owner-history-client.mjs';
import {createFreeActivity} from '../../../../../src/m26/activities/free-activity.js';
import {prepareFreeActivitySyncPage} from '../../../../../src/m26/activities/free-activity-history-sync.js';
import {createOwnerHistoryReader} from '../server/owner-history.mjs';
const owner={project:'gjztkdwfmunnzhtvxrsu',account:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',role:'client'};
const a='44444444-4444-4444-8444-444444444444',b='55555555-5555-4555-8555-555555555555',start=1800000000000;
function row(activityId=a,change={}){
 const summary={schema:'iberfit.free-activity.owner-summary.v1',activityId,clientId:owner.client,origin:'self-recorded',sport:'running',startedAt:start,endedAt:start+1000,activeMs:1000,distanceMeters:2,gpsPartial:true,heartRate:{sampleCount:2,meanBpm:90,minBpm:80,maxBpm:100,sourceCounts:{wear_os_health_services:2}},strength:null,...change};
 const dg=createHash('sha256').update(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',owner.project,owner.account,summary])).digest('hex');
 return {activityId,digest:dg,summary};
}
const wire=r=>({activityId:r.activityId,digest:r.digest,canonical:JSON.stringify(r.summary)});
const page=(rows=[row()],rest={})=>({schema:'iberfit.free-activity.owner-history-page.v1',project:owner.project,account:owner.account,client:owner.client,revision:2,rows:rows.map(wire),next:null,...rest});
const config={owner,revision:2};
test('original digest verified; partial GPS preserved',async()=>{const r=await verifyOwnerHistoryPage(page(),config);assert.deepEqual(r.rows[0],row());assert.equal(r.rows[0].summary.gpsPartial,true)});
test('same activity local and cloud counts once confirmed',async()=>{const r=await mergeOwnerHistory({owner,local:[row()],remote:[row()]});assert.equal(r.rows.length,1);assert.equal(r.rows[0].source,'confirmed');assert.deepEqual(r.conflicts,[])});
test('different digest same id quarantines conflict rather than adding to totals',async()=>{const r=await mergeOwnerHistory({owner,local:[row()],remote:[row(a,{distanceMeters:3}),row(b)]});assert.deepEqual(r.conflicts,[a]);assert.equal(r.rows.length,1);assert.equal(r.rows[0].activityId,b)});
test('different activities retain exact canonical order',async()=>{const r=await mergeOwnerHistory({owner,local:[row(b)],remote:[row(a)]});assert.deepEqual(r.rows.map(x=>x.activityId),[a,b])});
for(const [name,value] of Object.entries({'wrong owner':page([row()],{account:owner.client}),'wrong consent revision':page([row()],{revision:3}),'duplicate':page([row(),row()]),'invalid sort':page([row(b),row(a)]),'wrong cursor':page([row()],{next:{activityId:b,endedAt:start+1000}}),'bad digest':{...page(),rows:[{...wire(row()),digest:'a'.repeat(64)}]},'extra health field':{...page(),rows:[{...wire(row()),rawGps:[1,2]}]}})){
 test('reject '+name,async()=>assert.rejects(verifyOwnerHistoryPage(value,config)));
}
test('page cursor exact and no backtracking',async()=>{const p=page([row()],{next:{activityId:a,endedAt:start+1000}});assert.deepEqual((await verifyOwnerHistoryPage(p,{...config,limit:1})).next,p.next);await assert.rejects(verifyOwnerHistoryPage(p,{...config,limit:1,cursor:p.next}));assert.equal((await verifyOwnerHistoryPage(page([row(b)]),{...config,limit:1,cursor:p.next})).rows[0].activityId,b)});
test('reject tampered local archive digest; no silent overwrite',async()=>assert.rejects(mergeOwnerHistory({owner,local:[{...row(),digest:'a'.repeat(64)}]})));
function source(opts={}){
 let session={...owner,session:'33333333-3333-4333-8333-333333333333',token:'abc.def.ghi'},consent={account:owner.account,client:owner.client,allowed:true,revision:2};const calls=[];
 const api=createOwnerHistorySource({enabled:true,origin:'https://m26-canary.iberfit.cl',apiKey:'sb_publishable_test',getSession:()=>session,getConsent:()=>consent,
  fetchImpl:async(url,init)=>{calls.push({url,init});if(opts.delay)await opts.delay;return new Response(JSON.stringify(page()),{status:200})}});
 return {api,calls,changeConsent:v=>consent=v,changeSession:v=>session=v};
}
test('one authenticated page no bearer in body',async()=>{const f=source();const r=await f.api.page();assert.equal(r.rows.length,1);assert.equal(f.calls.length,1);assert.equal(JSON.parse(f.calls[0].init.body).operation,'owner-history');assert.ok(!f.calls[0].init.body.includes('abc.def.ghi'))});
test('consent revoked during page fetch drops late result',async()=>{let release;const f=source({delay:new Promise(r=>release=r)});const p=f.api.page();f.changeConsent({account:owner.account,client:owner.client,allowed:false,revision:3});release();await assert.rejects(p)});
test('retirement prevents later page',async()=>{const f=source();f.api.retire();await assert.rejects(f.api.page());assert.equal(f.calls.length,0)});
test('server owner reader uses same verified transaction and private RPC',async()=>{const calls=[];const db={query:async(sql,args)=>{calls.push({sql,args});return sql.includes('owner_history')?{rows:[{history:page()}]}:{}},release:()=>{}};
 const read=createOwnerHistoryReader({pool:{connect:async()=>db},bindVerifiedContext:async(_,ctx)=>{assert.equal(ctx,'trusted');calls.push({sql:'verify'})}});
 const p=await read({client:owner.client,cursor:null,limit:10},'trusted');assert.equal(p.account,owner.account);assert.equal(calls[0].sql,'BEGIN');assert.equal(calls[1].sql,'verify');assert.match(calls[2].sql,/owner_history/);assert.equal(calls[3].sql,'COMMIT');
});

test('digest alone cannot admit invalid nested health data or contradictory strength/GPS',async()=>{
 const malformed=[
  {heartRate:{sampleCount:2,meanBpm:90,minBpm:80,maxBpm:100,sourceCounts:{wear_os_health_services:2},raw:[1]}},
  {heartRate:{sampleCount:2,meanBpm:90,minBpm:80,maxBpm:100,sourceCounts:{wear_os_health_services:1}}},
  {heartRate:{sampleCount:2,meanBpm:200,minBpm:80,maxBpm:100,sourceCounts:{wear_os_health_services:2}}},
  {strength:{exerciseCount:1,setCount:1,repetitions:10,loadedSetCount:1,recordedVolumeKg:100}},
  {sport:'strength',strength:{exerciseCount:1,setCount:1,repetitions:10,loadedSetCount:1,recordedVolumeKg:100}},
  {sport:'strength',distanceMeters:null,gpsPartial:false,strength:{exerciseCount:1,setCount:1,repetitions:10,loadedSetCount:0,recordedVolumeKg:100}}
 ];
 for(const patch of malformed)await assert.rejects(verifyOwnerHistoryPage(page([row(a,patch)]),config));
});
test('owner timeline reconciliation uses the existing canonical encrypted archive and does not duplicate cloud copies',async()=>{
 const actor={role:'client',ownerId:owner.account,clientId:owner.client};let t=0;
 const activity=createFreeActivity({id:a,sport:'running',identity:actor,getIdentity:()=>actor,clock:()=>t,wallClock:()=>start+t});
 activity.start();t=1000;activity.finish();const cp=activity.checkpoint();
 const prepared=await prepareFreeActivitySyncPage({checkpoints:[cp],identity:actor,projectRef:owner.project});
 const local=prepared.rows[0],remote=row(b),p={rows:[local,remote]};
 const merged=await reconcileOwnerHistoryPage({owner,identity:actor,checkpoints:[cp],page:p});
 assert.deepEqual(merged.confirmed,[a]);assert.deepEqual(merged.rows,[remote.summary]);assert.deepEqual(merged.conflicts,[]);
 const conflict=await reconcileOwnerHistoryPage({owner,identity:actor,checkpoints:[cp],page:{rows:[row(a),remote]}});
 assert.deepEqual(conflict.conflicts,[a]);assert.deepEqual(conflict.rows,[remote.summary]);assert.equal(cp.id,a);
 await assert.rejects(reconcileOwnerHistoryPage({owner,identity:{...actor,ownerId:owner.client},checkpoints:[cp],page:p}));
});
