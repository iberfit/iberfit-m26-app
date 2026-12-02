import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountConnected360AppleExerciseQaPanel} from '../src/m26/wearables/controller.js';
import {verifyAppleExerciseStatus,appleExerciseConsentParams,verifyAppleExerciseConsentReceipt,appleExerciseImportParams,verifyAppleExerciseImportReceipt,createAppleExerciseCandidateSync} from '../src/m26/wearables/v53-apple-authorization-contract.js';
const old='00000000-0000-4000-8000-000000000001',fresh='00000000-0000-4000-8000-000000000002';
const base={ok:true,provider:'apple_health',serverEnabled:true,authorized:false,reason:'consent-required',grantId:old,revocationCursor:8,scopes:[]};
const active={...base,authorized:true,reason:'authorized',scopes:['exerciseSessions']};
test('stale grant is CAS input, never authorization',()=>{
 assert.equal(verifyAppleExerciseStatus(base).authorized,false);
 assert.throws(()=>appleExerciseConsentParams(base));
 assert.deepEqual(appleExerciseConsentParams(base,{confirmed:true}),{p_expected_grant:old,p_expected_cursor:8,p_confirmed:true});
});
test('disabled, blocked and conflicting permissions forbid authorization',()=>{
 for(const status of [{...base,serverEnabled:false,reason:'release-disabled'},{...base,reason:'connection-blocked'},{...base,reason:'scope-conflict'}]){
  assert.equal(verifyAppleExerciseStatus(status).authorized,false);
  assert.throws(()=>appleExerciseConsentParams(status,{confirmed:true}));
 }
});
test('reject provider mixing, invented scope, malformed or inconsistent status',()=>{
 for(const v of [{...base,provider:'health_connect'},{...base,authorized:true},{...base,revocationCursor:'8'},{...base,revocationCursor:Number.MAX_SAFE_INTEGER+1},{...base,scopes:['generalHeartRate']},{...active,grantId:null},{...active,scopes:['exerciseSessions','generalHeartRate']},{...base,extra:true}])assert.throws(()=>verifyAppleExerciseStatus(v));
});
test('exact acknowledgement permits new grant or idempotent current grant only',()=>{
 const params=appleExerciseConsentParams(base,{confirmed:true});
 const ack={ok:true,provider:'apple_health',grantId:fresh,revocationCursor:8,scopes:['exerciseSessions'],alreadyAuthorized:false};
 assert.equal(verifyAppleExerciseConsentReceipt(ack,params).grantId,fresh);
 assert.equal(verifyAppleExerciseConsentReceipt({...ack,grantId:old,alreadyAuthorized:true},params).grantId,old);
 for(const v of [{...ack,revocationCursor:9},{...ack,grantId:old},{...ack,alreadyAuthorized:true},{...ack,provider:'health_connect'},{...ack,scopes:['exerciseSessions','sleepMinutes']}])assert.throws(()=>verifyAppleExerciseConsentReceipt(v,params));
});

const at=Date.parse('2026-11-28T12:00:00Z');
const workout={observationKey:'a'.repeat(64),sport:'swimming',startedAt:'2026-11-28T10:00:00Z',endedAt:'2026-11-28T11:00:00Z',activeSeconds:3000,distanceMeters:null};
const payload={schema:'iberfit.connected360.v54.apple.ingest.v1',acquiredAt:'2026-11-28T12:00:00Z',exerciseEvidence:[workout]};
test('Apple import candidate preserves null, zero and exact workout fields',()=>{
 const p=appleExerciseImportParams(active,payload,{at});
 assert.equal(p.p_grant_id,old);
 assert.equal(p.p_payload.exerciseEvidence[0].distanceMeters,null);
 assert.equal(appleExerciseImportParams(active,{...payload,exerciseEvidence:[{...workout,distanceMeters:0}]},{at}).p_payload.exerciseEvidence[0].distanceMeters,0);
});
test('Apple import rejects unauthorized, duplicate, invalid dates, coercion and biometric fields',()=>{
 assert.throws(()=>appleExerciseImportParams(base,payload,{at}));
 for(const rows of [[workout,workout],[{...workout,startedAt:'2026-11-31T10:00:00Z'}],[{...workout,activeSeconds:'3000'}],[{...workout,avgBpm:140}],[{...workout,distanceMeters:undefined}],[{...workout,activeSeconds:3602}],[]])
  assert.throws(()=>appleExerciseImportParams(active,{...payload,exerciseEvidence:rows},{at}));
 assert.throws(()=>appleExerciseImportParams(active,payload,{at:at+1200001}));
});
test('Apple import acknowledgement requires all rows and never certifies device identity',()=>{
 const p=appleExerciseImportParams(active,payload,{at});
 const ack={ok:true,provider:'apple_health',persisted:true,inserted:1,updated:0,unchanged:0,sourceIdentityVerified:false,automaticSyncCertified:false};
 assert.equal(verifyAppleExerciseImportReceipt(ack,p).inserted,1);
 for(const r of [{...ack,inserted:0},{...ack,provider:'health_connect'},{...ack,sourceIdentityVerified:true},{...ack,automaticSyncCertified:true},{...ack,updated:1}])assert.throws(()=>verifyAppleExerciseImportReceipt(r,p));
});

const next='00000000-0000-4000-8000-000000000003';
const owner='00000000-0000-4000-8000-000000000004';
const clientId='00000000-0000-4000-8000-000000000005';
const ack={ok:true,provider:'apple_health',persisted:true,inserted:1,updated:0,unchanged:0,sourceIdentityVerified:false,automaticSyncCertified:false};
function syncHarness(){
 let identity={role:'client',ownerId:owner,clientId},status=active,enabled=true,receipt=ack,override=null,readHook=null;
 const reads=[],writes=[],statuses=[];
 const native={readCandidatePage:async args=>{
  reads.push(args);if(readHook)await readHook();
  return {schema:'iberfit.connected360.v54.apple.page.v1',provider:'apple_health',days:args.days,cursor:args.cursor,
   nextCursor:args.cursor===null&&args.days===30?next:null,acquiredAt:payload.acquiredAt,records:[workout],readPermissionStatus:'not_disclosed',persisted:false,...override};
 }};
 const transport={connected360AppleCandidateStatus:async()=>{statuses.push(status);return status;},
  importConnected360AppleCandidate:async(token,s,p)=>{writes.push({token,s,p});return receipt;}};
 const sync=createAppleExerciseCandidateSync({native,transport,getIdentity:()=>identity,getToken:async()=>'test-token-only',canRun:()=>enabled,now:()=>at});
 return {sync,reads,writes,statuses,setStatus:v=>status=v,setReceipt:v=>receipt=v,setPage:v=>override=v,setReadHook:v=>readHook=v,setIdentity:v=>identity=v,setEnabled:v=>enabled=v};
}
test('Apple coordinator advances only after complete ACK, then switches from 30 days to 7',async()=>{
 const h=syncHarness();h.setReceipt({...ack,inserted:0});
 await assert.rejects(h.sync.runPage());
 h.setReceipt(ack);
 assert.equal((await h.sync.runPage()).workoutHistoryPending,true);
 assert.equal(h.reads[0].cursor,null);assert.equal(h.reads[1].cursor,null);
 assert.equal((await h.sync.runPage()).workoutHistoryPending,false);
 assert.equal(h.reads[2].cursor,next);
 await h.sync.runPage();assert.equal(h.reads[3].days,7);
 assert.equal(h.writes.length,4);
});
test('Apple coordinator does not read without current consent or import after revocation',async()=>{
 const h=syncHarness();h.setStatus(base);
 assert.equal((await h.sync.runPage()).skipped,'consent-required');
 assert.equal(h.reads.length,0);
 h.setStatus(active);h.setReadHook(()=>h.setStatus({...base,revocationCursor:9}));
 await assert.rejects(h.sync.runPage(),/CONSENT_CHANGED/u);
 assert.equal(h.writes.length,0);
});
test('Apple coordinator refuses account replacement during native read',async()=>{
 const h=syncHarness();h.setReadHook(()=>h.setIdentity({role:'client',ownerId:fresh,clientId}));
 await assert.rejects(h.sync.runPage(),/OWNER_CHANGED/u);assert.equal(h.writes.length,0);
});
test('Apple coordinator does not write empty pages or claim read permission',async()=>{
 const h=syncHarness();h.setPage({records:[],nextCursor:null});
 const r=await h.sync.runPage();assert.equal(r.observedRows,0);assert.equal(r.readPermissionStatus,'not_disclosed');
 assert.equal(h.writes.length,0);assert.equal(h.statuses.length,2);
});
test('Apple coordinator coalesces simultaneous requests and invalidates pending work',async()=>{
 const h=syncHarness();let release;const hold=new Promise(r=>release=r);h.setReadHook(()=>hold);
 const a=h.sync.runPage(),b=h.sync.runPage();
 release();await Promise.all([a,b]);assert.equal(h.reads.length,1);assert.equal(h.writes.length,1);
 const h2=syncHarness();let resolve;const block=new Promise(r=>resolve=r);h2.setReadHook(()=>block);
 const c=h2.sync.runPage();h2.sync.invalidate();resolve();
 await assert.rejects(c,/INVALIDATED/u);assert.equal(h2.writes.length,0);
});
test('Apple coordinator resets a repeated cursor and refuses malformed or biometric pages',async()=>{
 const h=syncHarness();await h.sync.runPage();
 h.setPage({nextCursor:next});await assert.rejects(h.sync.runPage(),/PAGE_INVALID/u);assert.equal(h.writes.length,1);
 h.setPage({records:[{...workout,avgBpm:150}]});await assert.rejects(h.sync.runPage());assert.equal(h.writes.length,1);
});
test('Apple coordinator aborts when leaving foreground and keeps grant-specific history',async()=>{
 const h=syncHarness();await h.sync.runPage();
 h.setStatus({...active,grantId:fresh,revocationCursor:9});
 await h.sync.runPage();assert.equal(h.reads[1].cursor,null);assert.equal(h.reads[1].days,30);
 h.setReadHook(()=>h.setEnabled(false));
 await assert.rejects(h.sync.runPage(),/INVALIDATED/u);
 assert.equal(h.writes.length,2);
});

test('explicit QA exercise panel uses existing coordinator, no production or foreground activation',()=>{
 const source=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 const panel=source.slice(source.indexOf('export function mountConnected360AppleExerciseQaPanel'),source.indexOf('export function createWearableController'));
 assert.match(panel,/connected360AppleCandidateAvailable\?\.\(\)!==true/);
 assert.match(panel,/native\?\.available\?\.\(\)!==true/);
 assert.match(panel,/if\(!check.checked\)return/);
 assert.match(panel,/authorizeConnected360AppleCandidate\(freshToken,current,\{confirmed:true,signal\}\)/);
 assert.match(panel,/runConnected360ForegroundPages\(\{runPage:\(\)=>coordinator.runPage\(\{signal\}\)/);
 assert.match(panel,/connected360AppleCandidateHistory\(token,cursor,\{signal\}\)/);
 assert.match(panel,/coordinator.destroy\(\)/);
 assert.doesNotMatch(panel,/setInterval|setTimeout|productionSync|localStorage/);
 const foreground=source.slice(source.indexOf('async function autoSyncNativeProviders'),source.indexOf('const foregroundSync=createWearableForegroundSync'));
 assert.doesNotMatch(foreground,/AppleExerciseQaPanel|AppleCandidate/);
});

test('Apple reopens 30-day recovery after a long pause, clock rollback or stale continuation',async()=>{
 let time=at,continuation=null;const reads=[];
 const sync=createAppleExerciseCandidateSync({
  transport:{connected360AppleCandidateStatus:async()=>active,importConnected360AppleCandidate:async()=>ack},
  native:{readCandidatePage:async({days,cursor})=>{
   reads.push([days,cursor]);return {schema:'iberfit.connected360.v54.apple.page.v1',provider:'apple_health',
    days,cursor,nextCursor:continuation,acquiredAt:new Date(time).toISOString(),records:[{...workout,
     startedAt:new Date(time-7200000).toISOString(),endedAt:new Date(time-3600000).toISOString()}],readPermissionStatus:'not_disclosed',persisted:false};
  }},getIdentity:()=>({role:'client',ownerId:owner,clientId}),getToken:async()=> 'test-token-only',
  canRun:()=>true,now:()=>time,
 });
 await sync.runPage();time+=5*86400000;await sync.runPage();
 time+=8*86400000;await sync.runPage();time-=86400000;await sync.runPage();
 continuation=next;await sync.runPage();time+=10*86400000;continuation=null;await sync.runPage();
 assert.deepEqual(reads,[[30,null],[7,null],[30,null],[30,null],[7,null],[30,null]]);
 sync.destroy();
});

test('Apple saved history navigates exact cursors, retains the prior page on error and retires on identity change',async()=>{
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.listeners={};this.isConnected=true;this.disabled=false;this.checked=false;this.hidden=false;this.textContent='';}
  append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}addEventListener(name,fn){this.listeners[name]=fn;}remove(){this.isConnected=false;}
  click(){if(!this.disabled)return this.listeners.click?.();}
 }
 const all=(n,tag)=>[...(n.tag===tag?[n]:[]),...n.children.flatMap(x=>all(x,tag))];
 const wrap=new Node('div');wrap.ownerDocument={createElement:tag=>new Node(tag)};
 const cursor={id:next,startedAt:'2026-11-28T10:00:00.123456Z'};
 const reads=[];let fail=false,account=owner,retired=0;
 const row={source:'imported',provider:'apple_health',label:'Carrera',dayKey:'2026-11-28',dayLabel:'28 nov',dayDetail:'07:00 · 4 km',authorizationState:'current'};
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateStatus:async()=>active,
  authorizeConnected360AppleCandidate:async()=>{throw Error('unexpected consent');},
  importConnected360AppleCandidate:async()=>{throw Error('unexpected import');},
  connected360AppleCandidateHistory:async(_token,value)=>{reads.push(value);if(fail)throw Error('network');
   return {rows:[{...row,dayDetail:value?'06:00 · 3 km':'07:00 · 4 km'}],nextCursor:value?null:cursor};}};
 const native={available:()=>true,readCandidatePage:async()=>{throw Error('unexpected native read');},invalidate:()=>retired++};
 const panel=mountConnected360AppleExerciseQaPanel(wrap,{transport,native,getIdentity:()=>({role:'client',ownerId:account,clientId}),
  getToken:async()=>'test-token-only',stillCurrent:()=>true});
 const [, ,history,previous,nextButton]=all(panel.panel,'button');
 assert.equal(reads.length,0);assert.equal(previous.disabled,true);assert.equal(nextButton.disabled,true);
 await history.click();assert.deepEqual(reads,[null]);assert.equal(nextButton.disabled,false);
 fail=true;await nextButton.click();assert.equal(all(panel.panel,'li')[0].textContent,'Carrera · 07:00 · 4 km');
 assert.equal(nextButton.disabled,false);fail=false;await nextButton.click();
 assert.equal(all(panel.panel,'li')[0].textContent,'Carrera · 06:00 · 3 km');assert.equal(previous.disabled,false);assert.equal(nextButton.disabled,true);
 await previous.click();assert.deepEqual(reads,[null,cursor,cursor,null]);
 account=fresh;await nextButton.click();assert.equal(reads.length,4);
 panel.retire();assert.equal(retired,1);assert.equal(all(panel.panel,'li').length,0);
});

test('Apple empty recovery does not lose older workouts after HealthKit read permission changes',async()=>{
 const h=syncHarness();h.setPage({records:[],nextCursor:null});
 await h.sync.runPage();await h.sync.runPage();
 assert.deepEqual(h.reads.map(x=>x.days),[30,30]);assert.equal(h.writes.length,0);
 h.setPage({records:[workout],nextCursor:null});await h.sync.runPage();await h.sync.runPage();
 assert.deepEqual(h.reads.map(x=>x.days),[30,30,30,7]);
 assert.equal(h.writes.length,2);
});
test('Apple recovery keeps confirmed evidence across an empty final page but not an all-empty sweep',async()=>{
 const h=syncHarness();await h.sync.runPage();
 h.setPage({records:[],nextCursor:null});await h.sync.runPage();await h.sync.runPage();
 assert.deepEqual(h.reads.map(x=>x.days),[30,30,7]);assert.equal(h.writes.length,1);
 const empty=syncHarness();empty.setPage({records:[],nextCursor:next});await empty.sync.runPage();
 empty.setPage({records:[],nextCursor:null});await empty.sync.runPage();await empty.sync.runPage();
 assert.deepEqual(empty.reads.map(x=>x.days),[30,30,30]);assert.equal(empty.reads[2].cursor,null);assert.equal(empty.writes.length,0);
});

test('GX closure: Apple history coalesces a refresh during a pending read and never refreshes after retirement',async()=>{
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.listeners={};this.isConnected=true;this.disabled=false;this.checked=false;this.hidden=false;this.textContent='';}
  append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}
  setAttribute(){}addEventListener(name,fn){this.listeners[name]=fn;}remove(){this.isConnected=false;}
  click(){if(!this.disabled)return this.listeners.click?.();}
 }
 const wrap=new Node('div');wrap.ownerDocument={createElement:tag=>new Node(tag)};
 let release,reads=0;const wait=()=>new Promise(resolve=>setImmediate(resolve));
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateStatus:async()=>active,
  authorizeConnected360AppleCandidate:async()=>{},importConnected360AppleCandidate:async()=>{},
  connected360AppleCandidateHistory:async()=>{reads++;if(reads===1)await new Promise(resolve=>{release=resolve;});return {rows:[],nextCursor:null};}};
 const panel=mountConnected360AppleExerciseQaPanel(wrap,{transport,native:{available:()=>true},foreground:{},
  getIdentity:()=>({role:'client',ownerId:owner,clientId}),getToken:async()=>'test-token-only',stillCurrent:()=>true});
 panel.refreshAfterSync();await wait();assert.equal(reads,1);
 panel.refreshAfterSync();panel.refreshAfterSync();assert.equal(reads,1);
 release();await wait();assert.equal(reads,2);
 panel.retire();panel.refreshAfterSync();await wait();assert.equal(reads,2);
});
