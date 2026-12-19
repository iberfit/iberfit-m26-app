import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createFreeActivityOwnerRemote} from '../src/m26/activities/free-activity-supabase.js';
import {FREE_ACTIVITY_SYNC_PURPOSE as purpose} from '../src/m26/activities/free-activity-history-sync.js';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ref='gjztkdwfmunnzhtvxrsu',identity={role:'client',ownerId:id(1),clientId:id(2)};
const runtime={enabled:true,host:'m26-canary.iberfit.cl',qaOnly:true,canary:true,projectRef:ref,url:`https://${ref}.supabase.co`,publishableKey:'sb_publishable_synthetic'};
const token=(sub=id(1),session_id=id(3))=>['e30',Buffer.from(JSON.stringify({sub,session_id})).toString('base64url'),'synthetic'].join('.');
const grant=(allowed=true,revision=2)=>({purpose,ownerId:identity.ownerId,clientId:identity.clientId,allowed,revision});
const summary={schema:'iberfit.free-activity.owner-summary.v1',activityId:id(4),clientId:id(2),origin:'self-recorded',sport:'walking',startedAt:1700000000000,endedAt:1700000001000,activeMs:1000,distanceMeters:2,gpsPartial:false,heartRate:null,strength:null};
const digest=createHash('sha256').update(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',ref,id(1),summary])).digest('hex');
const page={schema:'iberfit.free-activity.owner-history-page.v1',project:ref,account:id(1),client:id(2),revision:2,rows:[{activityId:id(4),digest,canonical:JSON.stringify(summary)}],next:null};
const response=x=>new Response(JSON.stringify(x),{status:200});
function fixture({enabled=true,delayed=null}={}){
 let scope={role:'client',actorId:id(1),clientId:id(2),lease:{}},actor=identity,bearer=token(),visible=true,currentGrant=grant(),calls=[];
 const adapter=createFreeActivityOwnerRemote({runtime,enabled:true,identity,getIdentity:()=>actor,getScope:()=>scope,
   getToken:async()=>bearer,readToken:()=>bearer,repository:{history:async()=>[]},ownerHistoryEnabled:enabled,canReadHistory:()=>visible,
   fetchImpl:async(url,init)=>{calls.push({url,init});if(url.endsWith('/iberfit_free_activity_v1'))return response(currentGrant);if(delayed)await delayed;return response(page);}});
 return {adapter,calls,hide:()=>{visible=false},switchLease:()=>{scope={...scope,lease:{}}},switchToken:t=>bearer=t,setGrant:g=>currentGrant=g};
}
test('explicit hosted QA switch and consent required; existing remote adapter retained',async()=>{
 const f=fixture({enabled:false});await f.adapter.refresh();assert.equal(f.adapter.ownerHistoryEnabled,false);await assert.rejects(f.adapter.readOwnerHistory());assert.equal(f.calls.length,1);f.adapter.destroy();
 const g=fixture();await assert.rejects(g.adapter.readOwnerHistory());assert.equal(g.calls.length,0);g.adapter.destroy();
});
test('authenticated owner uses the original grant and no bearer in body',async()=>{
 const f=fixture();await f.adapter.refresh();const p=await f.adapter.readOwnerHistory();assert.equal(p.rows[0].activityId,id(4));
 assert.equal(f.calls.length,2);const {url,init}=f.calls[1];assert.equal(url,`${runtime.url}/functions/v1/iberfit-capture-broker-v1`);
 assert.deepEqual(JSON.parse(init.body),{operation:'owner-history',payload:{client:id(2),cursor:null,limit:10}});assert.equal(init.headers.authorization,'Bearer '+token());
 assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.ok(!init.body.includes(token()));f.adapter.destroy();
});
test('mismatched JWT subject or missing session -> never invoke broker',async()=>{
 const f=fixture();await f.adapter.refresh();f.switchToken(token(id(9)));await assert.rejects(f.adapter.readOwnerHistory());f.switchToken(token(id(1),'invalid'));await assert.rejects(f.adapter.readOwnerHistory());assert.equal(f.calls.length,1);f.adapter.destroy();
});
for(const [label,action] of [['new login',f=>f.switchLease()],['token replacement',f=>f.switchToken(token(id(1),id(8)))],['hidden view',f=>f.hide()],['retirement',f=>f.adapter.destroy()],['consent refresh/revocation',async f=>{f.setGrant(grant(false,3));await f.adapter.refresh();}]]){
 test(label+' drops a delayed cloud page without changing archive',async()=>{
  let release;const delayed=new Promise(r=>release=r);const f=fixture({delayed});await f.adapter.refresh();const pending=f.adapter.readOwnerHistory();const denied=assert.rejects(pending);
  await new Promise(r=>setImmediate(r));await action(f);release();await denied;f.adapter.destroy();
 });
}
test('real application and history panel use opt-in cloud reader, no background polling or substitute archive',()=>{
 const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
 const panel=readFileSync(new URL('../src/m26/activities/free-activity-panel.js',import.meta.url),'utf8');
 assert.match(app,/ownerHistoryEnabled:runtimeConfig\?\.connectedLive360WearOwnerHistoryQaCertified===true,readToken:currentToken/);
 assert.match(panel,/await remote\.readOwnerHistory\(/);
 assert.match(panel,/await reconcileOwnerHistoryPage\(/);
 assert.match(panel,/function onPageHide\(\)\{clearCloudHistory\(/);
 assert.match(panel,/function readHistory\(\)/);
 assert.match(panel,/signatureArchivedActivityComparison\(historyRows/);
});
