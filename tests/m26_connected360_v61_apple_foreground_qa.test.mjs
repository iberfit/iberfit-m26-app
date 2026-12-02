import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {connected360AppleActivityPage,connected360AppleRecentRows,connected360OwnerProviderContinuity,connected360DualOwnerRecentView,connected360WorkoutMix,connected360RecentTimeline,connected360ActivityContinuity} from '../src/m26/wearables/v46-production-summary.js';
import {createAppleForegroundQaChannel,createAppleForegroundQaSync,createAppleForegroundApprovalBinding} from '../src/m26/wearables/apple-foreground-qa-channel.js';
const ownerId='11111111-1111-4111-8111-111111111111',clientId='22222222-2222-4222-8222-222222222222',grantId='33333333-3333-4333-8333-333333333333';
const at=Date.parse('2026-11-30T18:00:00Z'),prefix='iberfit.connected360.apple.foreground.qa.';
function fixture({origin='https://m26-canary.iberfit.cl',approved=true,server=true,enabled=true,continuation=false}={}){
 let id=0,actor={role:'client',ownerId,clientId};const sent=[],listeners=new Set(),calls=[];
 const emit=v=>{for(const cb of [...listeners])cb({detail:v});};
 const scope={location:{origin},crypto:{randomUUID:()=>`44444444-4444-4444-8444-${String(++id).padStart(12,'0')}`},setTimeout,clearTimeout,
 addEventListener:(event,cb)=>listeners.add(cb),removeEventListener:(event,cb)=>listeners.delete(cb),
 webkit:{messageHandlers:{iberfitConnected360AppleForegroundQa:{postMessage(cmd){sent.push(cmd);
 if(cmd.action==='health.bind')queueMicrotask(()=>emit({schema:prefix+'bound.v1',binding:cmd.binding,requestId:cmd.requestId,approved}));
 if(cmd.action==='health.readPage')queueMicrotask(()=>emit({schema:prefix+'page.v1',binding:cmd.binding,requestId:cmd.requestId,page:{schema:'iberfit.connected360.v54.apple.page.v1',provider:'apple_health',days:cmd.days,cursor:cmd.cursor,nextCursor:continuation&&cmd.cursor===null?'55555555-5555-4555-8555-555555555555':null,acquiredAt:new Date(at).toISOString(),records:[{observationKey:'a'.repeat(64),sport:'running',startedAt:'2026-11-30T16:00:00.000Z',endedAt:'2026-11-30T17:00:00.000Z',activeSeconds:3600,distanceMeters:10000}],readPermissionStatus:'not_disclosed',persisted:false}}));
 }}}}};
 const transport={connected360AppleCandidateAvailable:()=>enabled,connected360AppleCandidateStatus:async()=>{calls.push('status');return {ok:true,provider:'apple_health',serverEnabled:true,authorized:server,reason:server?'authorized':'consent-required',grantId:server?grantId:null,revocationCursor:0,scopes:server?['exerciseSessions']:[]};},importConnected360AppleCandidate:async()=>{calls.push('import');return {ok:true,provider:'apple_health',persisted:true,inserted:1,updated:0,unchanged:0,sourceIdentityVerified:false,automaticSyncCertified:false};}};
 return {scope,sent,calls,listeners,emit,transport,getIdentity:()=>actor,getToken:async()=>'valid-secret-test-token',canRun:()=>true,now:()=>at,setActor:a=>{actor=a}};
}
test('V61 foreground acquisition requires independent local and server authorization',async()=>{
 for(const config of [{approved:false},{server:false},{enabled:false},{origin:'https://app.iberfit.cl'}]){
  const h=fixture(config),sync=createAppleForegroundQaSync(h);
  await sync.trigger();assert.equal(h.sent.filter(c=>c.action==='health.readPage').length,0);assert.ok(!h.calls.includes('import'));sync.destroy();
 }
 const h=fixture(),sync=createAppleForegroundQaSync(h);
 const result=await sync.trigger();assert.equal(result.inserted,1);assert.deepEqual(h.calls,['status','status','import']);
 assert.equal(h.sent.find(c=>c.action==='health.readPage').days,30);
 assert.doesNotMatch(JSON.stringify(h.sent),new RegExp([ownerId,clientId,grantId,'valid-secret-test-token'].join('|')));
 await sync.trigger();assert.equal(h.calls.filter(x=>x==='import').length,1);
 sync.suspend();await sync.trigger();assert.equal(h.sent.filter(c=>c.action==='health.readPage').at(-1).days,7);sync.destroy();assert.equal(h.listeners.size,0);
});
test('V61 channel denies owner replacement and invalidates document binding on destruction',async()=>{
 const h=fixture(),channel=createAppleForegroundQaChannel(h);
 assert.equal(await channel.bind(),true);
 h.setActor({role:'client',ownerId:'55555555-5555-4555-8555-555555555555',clientId});
 await assert.rejects(channel.readCandidatePage({days:30}),/SCOPE_CHANGED/);
 assert.equal(h.sent.filter(c=>c.action==='health.readPage').length,0);
 channel.destroy();assert.equal(h.scope.__IBERFIT_APPLE_FOREGROUND_QA_BINDING__,undefined);assert.equal(h.listeners.size,0);
});

test('V61 controller foreground integration remains behind Canary host and explicit harness; revocation and suspension retire the reader',()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const controller=read('src/m26/wearables/controller.js'),app=read('src/m26/app/application.js'),shell=read('public/m26/sw.js');
 assert.match(controller,/connected360AppleCandidateAvailable\?\.\(\)===true\s*&&isAppleForegroundQaAvailable\(globalThis\)/);
 assert.match(controller,/appleForeground\?\.suspend\(\)/);
 assert.match(controller,/appleForeground\?\.invalidate\(\)/);
 assert.match(controller,/appleForeground\?\.destroy\(\)/);
 assert.match(controller,/foreground:appleForeground/);
 assert.match(app,/wearables.appleForegroundQaReady\?\.\(\)===true/);
 assert.ok(shell.includes('/src/m26/wearables/apple-foreground-qa-channel.js'));
});

test('V61 Apple owner feed retains provider and separates active pace from total pace; retained history cannot drive continuity',()=>{
 const now=new Date('2026-11-30T18:00:00Z');
 const workout=(n,day,state)=>({id:'55555555-5555-4555-8555-'+String(n).padStart(12,'0'),sport:'running',startedAt:day+'T12:00:00.000000Z',endedAt:day+'T13:00:00.000000Z',activeSeconds:1800,distanceMeters:5000,authorizationState:state,linkedToTraining:false});
 const page=connected360AppleActivityPage({ok:true,schema:'iberfit.connected360.apple.activity-page.v1',provider:'apple_health',exerciseEvidence:[workout(3,'2026-11-30','current'),workout(2,'2026-11-29','current'),workout(1,'2026-11-20','retained')],nextCursor:null},{now});
 const recent=connected360AppleRecentRows(page.rows,{now});
 assert.equal(recent.length,2);assert.equal(recent[0].provider,'apple_health');
 assert.equal(connected360AppleRecentRows(page.rows,{now,limit:1}).length,1);
 assert.deepEqual(connected360AppleRecentRows([{...recent[0],provider:'health_connect'}],{now}),[]);
 const mix=connected360WorkoutMix(recent);
 assert.ok(mix[0].ranges.some(r=>r.key==='activePaceSecondsPerKm'&&r.min===360));
 assert.ok(!mix[0].ranges.some(r=>r.key==='elapsedPaceSecondsPerKm'));
 assert.equal(connected360ActivityContinuity(connected360RecentTimeline(recent.map(r=>({...r,authorizationState:'retained'})),[]),{now}),null);
});

test('V61 owner continuity unions provider days without inventing workout identity or counting retained history',()=>{
 const now=new Date('2026-11-30T18:00:00Z');
 const row=(date,provider,state='current')=>({source:'imported',provider,dayKey:date,orderAt:Date.parse(date+'T12:00:00Z'),label:'Carrera',authorizationState:state});
 const apple=['2026-11-30','2026-11-28','2026-11-27'].map(d=>row(d,'apple_health'));
 const android=['2026-11-29','2026-11-28','2026-11-26'].map(d=>row(d,'health_connect'));
 assert.equal(connected360OwnerProviderContinuity({apple,android,now}).days,5);
 assert.equal(connected360OwnerProviderContinuity({apple,android,now}).runningDays,5);
 assert.equal(connected360OwnerProviderContinuity({apple,android:android.map(r=>({...r,authorizationState:'retained'})),now}),null);
 assert.equal(connected360OwnerProviderContinuity({apple:android,android:apple,now}),null);
 assert.equal(connected360OwnerProviderContinuity({apple,android,now}).automaticPlanChange,false);
});

test('V61 dual owner recent view keeps both records but counts each date once',()=>{
 const now=new Date('2026-11-30T18:00:00Z');
 const row=(date,provider)=>({source:'imported',provider,dayKey:date,orderAt:Date.parse(date+'T12:00:00Z'),label:'Carrera',authorizationState:'current'});
 const apple=['2026-11-30','2026-11-28','2026-11-27'].map(d=>row(d,'apple_health'));
 const android=['2026-11-29','2026-11-28','2026-11-26'].map(d=>row(d,'health_connect'));
 const view=connected360DualOwnerRecentView({apple,android,now});
 assert.equal(view.rows.length,6);assert.equal(view.continuity.days,5);assert.equal(view.coverage,'partial');
 assert.equal(view.rows.filter(r=>r.dayKey==='2026-11-28').length,2);
 assert.equal(view.apple.length,3);assert.equal(view.android.length,3);
 assert.equal(connected360DualOwnerRecentView({apple,android:[],now}).continuity,null);
});

test('V61 paired owner history reads do not compete for the common transaction fence',()=>{
 const source=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 const start=source.indexOf("if(dual&&source===null)"),end=source.indexOf("if(live())renderDual(results,new Date());",start);
 assert.ok(start>=0&&end>start);
 const branch=source.slice(start,end);
 assert.match(branch,/for\(const which of \['apple_health','health_connect'\]\)/);
 assert.match(branch,/if\(!live\(\)\)return/);
 assert.match(branch,/await read\(which,null\)/);
 assert.doesNotMatch(branch,/Promise\.all/);
});

test('V61 persisted approval binding rotates across session, grant, owner and revocation generation',async()=>{
 const store=new Map();
 const scope={atob,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},crypto:globalThis.crypto};
 const session='77777777-7777-4777-8777-777777777777';
 const tokenFor=session_id=>'header.'+btoa(JSON.stringify({session_id}))+'.signature';
 const proof={identity:{ownerId,clientId},token:tokenFor(session),status:{authorized:true,grantId,revocationCursor:0}};
 const first=createAppleForegroundApprovalBinding({scope});
 const binding=await first.resolve(proof);assert.ok(binding);
 const restored=createAppleForegroundApprovalBinding({scope});
 assert.equal(await restored.resolve(proof),binding);
 const stored=[...store.values()].join('');
 assert.doesNotMatch(stored,new RegExp([ownerId,clientId,session,grantId,'signature'].join('|')));
 const rotated=await restored.resolve({...proof,status:{...proof.status,revocationCursor:1}});
 assert.notEqual(rotated,binding);
 assert.notEqual(await restored.resolve({...proof,token:tokenFor('88888888-8888-4888-8888-888888888888')}),rotated);
 assert.equal(await restored.resolve({...proof,status:{...proof.status,authorized:false}}),null);
 assert.equal(store.size,0);
 restored.clear();
});

test('V61 late persisted-binding digest cannot resurrect approval after logout',async()=>{
 const store=new Map();let complete;
 const scope={atob,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 crypto:{randomUUID:()=>crypto.randomUUID(),subtle:{digest:()=>new Promise(resolve=>{complete=resolve;})}}};
 let active=true;
 const binding=createAppleForegroundApprovalBinding({scope});
 const pending=binding.resolve({identity:{ownerId,clientId},token:'header.'+btoa(JSON.stringify({session_id:'77777777-7777-4777-8777-777777777777'}))+'.signature',
 status:{authorized:true,grantId,revocationCursor:0},stillCurrent:()=>active});
 assert.equal(typeof complete,'function');
 active=false;binding.clear();complete(new Uint8Array(32).buffer);
 assert.equal(await pending,null);assert.equal(store.size,0);
});

test('V61 persisted native binding rejects a different authenticated session before sending a read',async()=>{
 const h=fixture(),store=new Map();
 const session='77777777-7777-4777-8777-777777777777';
 const tokenFor=session_id=>'header.'+btoa(JSON.stringify({session_id}))+'.signature';
 let current=tokenFor(session);
 Object.assign(h.scope,{atob,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
 h.scope.crypto.subtle=crypto.subtle;
 const approvalBinding=createAppleForegroundApprovalBinding({scope:h.scope});
 const channel=createAppleForegroundQaChannel({...h,getToken:async()=>current,approvalBinding});
 const status={authorized:true,grantId,revocationCursor:0};
 assert.equal(await channel.bind({status,verifiedSession:session}),true);
 current=tokenFor('88888888-8888-4888-8888-888888888888');
 await assert.rejects(channel.readCandidatePage({days:30,status}),/SESSION_CHANGED/);
 assert.equal(h.sent.filter(c=>c.action==='health.readPage').length,0);
 assert.equal(store.size,0);
 channel.destroy();
});
test('V61 native binding cannot inherit a different grant generation before reading',async()=>{
 const h=fixture(),store=new Map();
 const session='77777777-7777-4777-8777-777777777777';
 const current='header.'+btoa(JSON.stringify({session_id:session}))+'.signature';
 Object.assign(h.scope,{atob,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
 h.scope.crypto.subtle=crypto.subtle;
 const channel=createAppleForegroundQaChannel({...h,getToken:async()=>current,approvalBinding:createAppleForegroundApprovalBinding({scope:h.scope})});
 const status={authorized:true,grantId,revocationCursor:0};
 assert.equal(await channel.bind({status,verifiedSession:session}),true);
 await assert.rejects(channel.readCandidatePage({days:30,status:{...status,revocationCursor:1}}),/GRANT_CHANGED/);
 assert.equal(h.sent.filter(c=>c.action==='health.readPage').length,0);
 channel.destroy();
});

test('GX closure: a confirmed first Apple page refreshes once even when the next import fails',async()=>{
 const h=fixture({continuation:true}),notify=[];let writes=0;
 const original=h.transport.importConnected360AppleCandidate;
 h.transport.importConnected360AppleCandidate=async(...args)=>{
  if(++writes===2)throw Error('later-page-network-error');return original(...args);
 };
 const sync=createAppleForegroundQaSync({...h,onPersisted:page=>notify.push(page)});
 try{await assert.rejects(sync.trigger(),/later-page-network-error/);
 assert.equal(writes,2);assert.equal(notify.length,1);assert.equal(notify[0].inserted,1);}
 finally{sync.destroy();}
});

test('GX closure: multiple Apple pages trigger only one refresh',async()=>{
 const h=fixture({continuation:true}),notify=[];
 const sync=createAppleForegroundQaSync({...h,onPersisted:page=>notify.push(page)});
 try{await sync.trigger();assert.equal(h.calls.filter(x=>x==='import').length,2);assert.equal(notify.length,1);}
 finally{sync.destroy();}
});

test('GX closure: partial Apple persistence never notifies a replacement owner',async()=>{
 const h=fixture({continuation:true}),notify=[];let writes=0;
 const original=h.transport.importConnected360AppleCandidate;
 h.transport.importConnected360AppleCandidate=async(...args)=>{
  if(++writes===2)h.setActor({role:'client',ownerId:'66666666-6666-4666-8666-666666666666',clientId});
  return original(...args);
 };
 const sync=createAppleForegroundQaSync({...h,onPersisted:page=>notify.push(page)});
 try{await assert.rejects(sync.trigger(),/OWNER_CHANGED/);assert.equal(writes,2);assert.equal(notify.length,0);}
 finally{sync.destroy();}
});
