import test from 'node:test';
import assert from 'node:assert/strict';
import {createFreeActivityAutoSync} from '../src/m26/activities/free-activity-auto-sync.js';
import {FREE_ACTIVITY_SYNC_PURPOSE} from '../src/m26/activities/free-activity-history-sync.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner={role:'client',ownerId:id(1),clientId:id(2)};
const grant={purpose:FREE_ACTIVITY_SYNC_PURPOSE,allowed:true,ownerId:owner.ownerId,clientId:owner.clientId,revision:1};
const page=(n=10,nextCursor=null,uploaded=n)=>({confirmed:n,uploaded,nextCursor});
const c=(n,t=100)=>({endedAt:t,activityId:id(n)});
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
function fixture(opts={}){let who=owner,consent=grant,online=true,unlocked=true,foreground=true,now=100000;let pages=[page(1)],destroyed=0,created=0;const calls=[],statuses=[];const auto=createFreeActivityAutoSync({identity:owner,getIdentity:()=>who,getAuthorization:()=>consent,isOnline:()=>online,isUnlocked:()=>unlocked,isForeground:()=>foreground,clock:()=>now,onStatus:s=>statuses.push(s),createSync:()=>{created++;return {syncPage:async x=>{calls.push(x);const p=pages.shift();if(typeof p==='function')return p(x);if(!p)throw Error('NO_FIXTURE_PAGE');return p;},destroy(){destroyed++;}}},...opts});return {auto,calls,statuses,setPages:p=>{pages=p;},setOwner:x=>{who=x;},setConsent:x=>{consent=x;},setOnline:x=>{online=x;},setUnlocked:x=>{unlocked=x;},setForeground:x=>{foreground=x;},advance:n=>{now+=n;},get destroyed(){return destroyed;},get created(){return created;}};}
test('no work before eligible lifecycle event; initial sync and immediate archived event, passive events coalesced',async()=>{const f=fixture();assert.equal(f.created,0);assert.deepEqual(await f.auto.trigger('opened'),{state:'confirmed',confirmed:1,uploaded:1,more:false});assert.equal(f.destroyed,1);await f.auto.trigger('foreground');assert.equal(f.calls.length,1);f.setPages([page(1,null,0)]);await f.auto.trigger('archived');assert.equal(f.calls.length,2);f.advance(30001);f.setPages([page(0)]);assert.equal((await f.auto.trigger('foreground')).confirmed,0);assert.equal(f.calls.length,3);});
test('fails closed before opening when no consent, wrong account, locked, offline or background',async()=>{for(const [fn,x,reason] of [['setConsent',null,'consent'],['setConsent',{...grant,revision:0},'consent'],['setOwner',{...owner,clientId:id(5)},'owner'],['setOnline',false,'offline'],['setUnlocked',false,'locked'],['setForeground',false,'background']]){const f=fixture();f[fn](x);assert.equal((await f.auto.trigger('opened')).reason,reason);assert.equal(f.created,0);}});
test('bounded pages resume without starving the tail',async()=>{const f=fixture({maxPages:2});f.setPages([page(10,c(1)),page(10,c(2)),page(5)]);assert.deepEqual(await f.auto.trigger('opened'),{state:'pending',confirmed:20,uploaded:20,more:true});assert.equal(f.calls.length,2);assert.deepEqual(await f.auto.trigger('foreground'),{state:'confirmed',confirmed:5,uploaded:5,more:false});assert.deepEqual(f.calls.map(x=>x.cursor),[null,c(1),c(2)]);});
test('archive while busy coalesces into head rescan within budget',async()=>{const f=fixture();const d=defer();f.setPages([()=>d.promise,page(2)]);const a=f.auto.trigger('opened');await Promise.resolve();const b=f.auto.trigger('archived');assert.equal(a,b);d.resolve(page(1));assert.deepEqual(await a,{state:'confirmed',confirmed:3,uploaded:3,more:false});assert.deepEqual(f.calls.map(x=>x.cursor),[null,null]);assert.equal(f.created,1);});
test('archive at last page schedules head pass on next passive event even within throttle',async()=>{const f=fixture({maxPages:1});const d=defer();f.setPages([()=>d.promise,page(2)]);const a=f.auto.trigger('opened');await Promise.resolve();f.auto.trigger('archived');d.resolve(page(1));assert.equal((await a).state,'pending');assert.equal((await f.auto.trigger('foreground')).state,'confirmed');assert.deepEqual(f.calls.map(x=>x.cursor),[null,null]);});
test('archive while cursor pending finishes tail before restarting head',async()=>{const f=fixture({maxPages:2});f.setPages([page(10,c(1)),page(10,c(2)),page(1),page(3)]);await f.auto.trigger('opened');assert.equal((await f.auto.trigger('archived')).state,'confirmed');assert.deepEqual(f.calls.map(x=>x.cursor),[null,c(1),c(2),null]);});
test('revocation cancels old flight and late response cannot change status or trigger writes',async()=>{const f=fixture();const d=defer();f.setPages([()=>d.promise]);const a=f.auto.trigger('opened');await Promise.resolve();f.setConsent(null);await f.auto.trigger('revoked');d.resolve(page(10,c(1)));await a;assert.equal(f.auto.getStatus().state,'paused');assert.equal(f.calls.length,1);assert.equal(f.destroyed,1);});
test('account change without lifecycle event is detected before accepting receipt',async()=>{const f=fixture();const d=defer();f.setPages([()=>d.promise]);const a=f.auto.trigger('opened');await Promise.resolve();f.setOwner({...owner,clientId:id(9)});d.resolve(page(1));assert.equal((await a).state,'paused');assert.equal(f.destroyed,1);});
test('scope change before microtask starts does not leave flight stuck',async()=>{const f=fixture();const a=f.auto.trigger('opened');f.setOnline(false);assert.equal((await a).state,'paused');assert.equal(f.created,0);f.setOnline(true);assert.equal((await f.auto.trigger('online')).state,'confirmed');});
test('stale response cannot erase new flight or status after reconnect',async()=>{const f=fixture();const d=defer(),e=defer();f.setPages([()=>d.promise,()=>e.promise]);const a=f.auto.trigger('opened');await Promise.resolve();await f.auto.trigger('offline');const b=f.auto.trigger('online');await Promise.resolve();d.resolve(page(5));await a;assert.equal(f.auto.getStatus().state,'syncing');assert.equal(f.auto.trigger('foreground'),b);e.resolve(page(2));assert.equal((await b).confirmed,2);assert.equal(f.destroyed,2);});
test('error or bad receipt never confirms the page; next attempt restarts at head',async()=>{for(const bad of [()=>{throw Error('M26_FREE_HISTORY_SYNC_TIMEOUT');},page(10,c(1)),page(11),page(0,c(3))]){const f=fixture();f.setPages([page(10,c(1)),bad,page(1,null,0)]);const r=await f.auto.trigger('opened');assert.equal(r.state,'unconfirmed');assert.equal(r.confirmed,10);assert.equal((await f.auto.trigger('retry')).state,'confirmed');assert.equal(f.calls.at(-1).cursor,null);}});
test('new revision retires old flight; unknown event rejected and destroy idempotent',async()=>{const f=fixture();const d=defer();f.setPages([()=>d.promise,page(1)]);const a=f.auto.trigger('opened');await Promise.resolve();f.setConsent({...grant,revision:2});const b=f.auto.trigger('authorized');d.resolve(page(1));await a;assert.equal((await b).state,'confirmed');f.auto.destroy();f.auto.destroy();assert.equal((await f.auto.trigger('archived')).state,'paused');assert.throws(()=>f.auto.trigger('random'),/EVENT/);assert.equal(f.created,2);assert.equal(f.destroyed,2);});

test('terminal observer archive starts a new sweep rather than joining an already completed flight',async()=>{
 let f,followup;f=fixture({onStatus:s=>{if(s.state==='confirmed'&&!followup)followup=f.auto.trigger('archived');}});f.setPages([page(1),page(2)]);
 const first=f.auto.trigger('opened');assert.equal((await first).confirmed,1);assert.ok(followup);assert.notEqual(first,followup);assert.equal((await followup).confirmed,2);assert.equal(f.calls.length,2);assert.equal(f.destroyed,2);
});
test('unavailable authority during an in-flight response pauses and permits safe recovery',async()=>{
 let broken=false;const f=fixture({getAuthorization:()=>{if(broken)throw Error('private diagnostic');return grant;}});const d=defer();f.setPages([()=>d.promise,page(1)]);const a=f.auto.trigger('opened');await Promise.resolve();broken=true;d.resolve(page(1));assert.equal((await a).state,'paused');assert.equal(f.destroyed,1);broken=false;assert.equal((await f.auto.trigger('foreground')).state,'confirmed');assert.equal(f.calls.length,2);
});
test('passive event after failed receipt is not suppressed by successful-sweep throttle',async()=>{
 const f=fixture();f.setPages([()=>{throw Error('M26_FREE_HISTORY_SYNC_TIMEOUT');},page(1)]);assert.equal((await f.auto.trigger('opened')).state,'unconfirmed');assert.equal((await f.auto.trigger('foreground')).state,'confirmed');assert.equal(f.calls.length,2);
});
test('clock rollback does not indefinitely suppress a new passive reconciliation',async()=>{
 const f=fixture();f.setPages([page(1),page(2)]);await f.auto.trigger('opened');f.advance(-100000);assert.equal((await f.auto.trigger('foreground')).confirmed,2);
});
test('terminal failure observer retry starts a new sweep with fresh inspection',async()=>{
 let f,retry;f=fixture({onStatus:s=>{if(s.state==='unconfirmed'&&!retry)retry=f.auto.trigger('retry');}});f.setPages([()=>{throw Error('M26_FREE_HISTORY_SYNC_TIMEOUT');},page(1)]);const first=f.auto.trigger('opened');assert.equal((await first).state,'unconfirmed');assert.notEqual(first,retry);assert.equal((await retry).state,'confirmed');assert.deepEqual(f.calls.map(x=>x.cursor),[null,null]);assert.equal(f.destroyed,2);
});

const nc=n=>`athletic-catalog-v1-${'a'.repeat(64)}-${n.toString(16).padStart(64,'0')}`;
const np=(confirmed=0,next=null,retained=[],uploaded=confirmed)=>({confirmed,uploaded,retained,next});
const retained=n=>({activityId:id(n),reason:'pending-record'});
function dual({web=[],native=[],...opts}={}){
 const calls=[];const f=fixture({nativeHistoryEnabled:true,createSync:()=>({syncPage:async x=>{calls.push(['web',x.cursor]);const r=web.shift();if(!r)throw Error('NO_WEB');return typeof r==='function'?r():r;},syncNativePage:async x=>{calls.push(['native',x.after]);const r=native.shift();if(!r)throw Error('NO_NATIVE');return typeof r==='function'?r():r;},destroy(){}}),...opts});return {...f,dualCalls:calls};
}
test('native and web alternate under a shared one-page budget, with separate cursors',async()=>{
 const f=dual({maxPages:1,web:[page(10,c(1)),page(2)],native:[np(10,nc(1)),np(1)]});
 for(let i=0;i<3;i++)assert.equal((await f.auto.trigger('foreground')).state,'pending');
 assert.deepEqual(await f.auto.trigger('foreground'),{state:'confirmed',confirmed:1,uploaded:1,more:false,nativeRetained:0});
 assert.deepEqual(f.dualCalls,[['web',null],['native',null],['web',c(1)],['native',nc(1)]]);
});
test('retained native records are not reported as fully synchronized, including across event boundaries',async()=>{
 const f=dual({maxPages:1,web:[page(0)],native:[np(9,nc(1),[retained(20)]),np(1)]});
 await f.auto.trigger('opened');const pending=await f.auto.trigger('foreground');assert.equal(pending.nativeRetained,1);assert.equal(pending.state,'pending');
 const last=await f.auto.trigger('foreground');assert.deepEqual(last,{state:'retained',confirmed:1,uploaded:1,more:false,nativeRetained:1});
 await f.auto.trigger('foreground');assert.equal(f.dualCalls.length,3);
});
test('invalid native cursor and duplicate retained IDs fail closed',async()=>{
 for(const invalid of [np(10,'../../other'),np(0,null,[retained(20),retained(20)]),np(1,nc(1)),np(11)]){
  const f=dual({web:[page(0)],native:[invalid]});const r=await f.auto.trigger('opened');assert.equal(r.state,'unconfirmed');assert.equal(r.confirmed,0);
 }
});
test('nonadvancing native cursor restarts both sweeps on retry',async()=>{
 const f=dual({maxPages:3,web:[page(0),page(0)],native:[np(10,nc(1)),np(10,nc(1)),np(0)]});
 assert.equal((await f.auto.trigger('opened')).state,'unconfirmed');assert.equal((await f.auto.trigger('retry')).state,'confirmed');assert.deepEqual(f.dualCalls,[['web',null],['native',null],['native',nc(1)],['web',null],['native',null]]);
});
test('native receipt arriving after revocation cannot confirm or continue sweep',async()=>{
 const d=defer();const f=dual({web:[page(0)],native:[()=>d.promise]});const a=f.auto.trigger('opened');while(f.dualCalls.length<2)await Promise.resolve();f.setConsent(null);await f.auto.trigger('revoked');d.resolve(np(1));await a;assert.equal(f.auto.getStatus().state,'paused');assert.equal(f.dualCalls.length,2);
});
test('archive event during a native page rescans both heads within bounded follow-up',async()=>{
 const d=defer();const f=dual({maxPages:2,web:[page(0),page(1)],native:[()=>d.promise,np(1)]});const a=f.auto.trigger('opened');while(f.dualCalls.length<2)await Promise.resolve();assert.equal(f.auto.trigger('archived'),a);d.resolve(np(1));assert.equal((await a).state,'pending');assert.equal((await f.auto.trigger('foreground')).state,'confirmed');assert.deepEqual(f.dualCalls,[['web',null],['native',null],['web',null],['native',null]]);
});
test('native synchronization is explicit; missing native method does not silently confirm',async()=>{const f=fixture({nativeHistoryEnabled:true});assert.equal((await f.auto.trigger('opened')).state,'unconfirmed');assert.equal(f.calls.length,0);});
