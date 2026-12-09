import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnected360V46ProdNativeChannel} from '../src/m26/wearables/v46-prod-native-channel.js';
import {createConnected360ProductionSync} from '../src/m26/wearables/v46-production-sync.js';
const ownerId='11111111-1111-4111-8111-111111111111';
const clientId='22222222-2222-4222-8222-222222222222';
const grantId='33333333-3333-4333-8333-333333333333';
const cursor='44444444-4444-4444-8444-444444444444';
const metrics=['exerciseSessions'];
const identity=()=>({role:'client',ownerId,clientId});
const token='synthetic-token-only';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture(getToken){
 let id=0;const requests=[],listeners=new Set();
 const scope={location:{origin:'https://app.iberfit.cl'},crypto:{randomUUID:()=>`abcd1234-1234-4234-8234-${String(++id).padStart(12,'0')}`},setTimeout,clearTimeout,
  IBERFIT_CONNECTED360_NATIVE:{postMessage(raw){requests.push(JSON.parse(raw));},addEventListener(_,fn){listeners.add(fn);},removeEventListener(_,fn){listeners.delete(fn);}}};
 const api=createConnected360V46ProdNativeChannel({scope,getIdentity:identity,getToken,timeoutMs:1000});
 const reads=()=>requests.filter(r=>r.action==='health.readV46');
 const reply=request=>{for(const fn of [...listeners])fn({data:JSON.stringify({schema:'iberfit.connected360.native.v46.local.v1',requestId:request.requestId,provider:'health_connect',persisted:false,automatic:false,grantedMetrics:metrics,envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:[]}})});};
 return {scope,api,reads,reply,listeners};
}
test('invalidated token preflight never starts an old native read after same-owner resume',async()=>{
 const gate=deferred();let calls=0;const f=fixture(()=>++calls===1?gate.promise:Promise.resolve(token));
 const old=f.api.readLocal({metrics});const oldOutcome=old.catch(e=>e);
 f.api.invalidate();gate.resolve(token);await flush();
 const staleReads=f.reads().length;f.api.invalidate();await oldOutcome;
 assert.equal(staleReads,0);f.api.destroy();
});
test('invalidating post-response token check retires old result without blocking fresh same-owner read',async()=>{
 const gate=deferred();let calls=0;const f=fixture(()=>++calls===2?gate.promise:Promise.resolve(token));
 const old=f.api.readLocal({metrics});const oldOutcome=old.catch(e=>e);await flush();f.reply(f.reads()[0]);await flush();
 f.api.invalidate();const fresh=f.api.readLocal({metrics});const freshOutcome=fresh.catch(e=>e);await flush();
 if(f.reads().length===2)f.reply(f.reads()[1]);await flush();gate.resolve(token);
 const a=await oldOutcome,b=await freshOutcome;f.api.destroy();
 assert.match(a.message??'',/INVALIDATED/u);assert.equal(b.provider,'health_connect');assert.equal(f.reads().length,2);
});
test('old preflight finally cannot release the current native read lock',async()=>{
 const gate=deferred();let calls=0;const f=fixture(()=>++calls===1?gate.promise:Promise.resolve(token));
 const old=f.api.readLocal({metrics});const oldOutcome=old.catch(e=>e);f.api.invalidate();
 const fresh=f.api.readLocal({metrics});const freshOutcome=fresh.catch(e=>e);await flush();gate.resolve(token);await flush();
 const third=f.api.readLocal({metrics});const thirdOutcome=third.catch(e=>e);await flush();
 f.reply(f.reads().at(-1));await flush();f.api.invalidate();
 const a=await oldOutcome,b=await freshOutcome,c=await thirdOutcome;f.api.destroy();
 assert.match(a.message??'',/INVALIDATED/u);assert.equal(b.provider,'health_connect');assert.match(c.message??'',/BUSY/u);assert.equal(f.reads().length,1);
});
test('expired native history cursor restarts bounded recovery without sending an obsolete handle',async()=>{
 let now=Date.parse('2026-12-07T12:00:00Z');const reads=[];
 const api=createConnected360ProductionSync({transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId,revocationCursor:0,scopes:metrics})},native:{readLocal:async options=>{reads.push(options);return {ownerId,clientId,provider:'health_connect',persisted:false,metrics,envelope:{heartRateDaily:[],exerciseEvidence:[]},workoutPage:{days:options.workoutHistoryDays,nextCursor:reads.length===1?cursor:null}};},invalidate(){}},getIdentity:identity,getToken:async()=>token,now:()=>now,isOnline:()=>true});
 await api.sync();api.invalidate();now+=2*60*60*1000+1;await api.sync();api.destroy();
 assert.deepEqual(reads.map(r=>[r.workoutHistoryDays,r.workoutCursor??null]),[[30,null],[30,null]]);
});

test('bridge replacement during token preflight fails closed without native acquisition',async()=>{
 const gate=deferred();const f=fixture(()=>gate.promise);
 const read=f.api.readLocal({metrics});const outcome=read.catch(e=>e);
 f.scope.IBERFIT_CONNECTED360_NATIVE={postMessage(){throw Error('unexpected read');},addEventListener(){}};
 gate.resolve(token);const error=await outcome;f.api.destroy();
 assert.match(error.message??'',/CHANNEL_UNAVAILABLE/u);assert.equal(f.reads().length,0);
});
test('an ordinary foreground transition preserves a valid acknowledged history cursor before expiry',async()=>{
 let now=Date.parse('2026-12-07T12:00:00Z');const reads=[];
 const api=createConnected360ProductionSync({transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId,revocationCursor:0,scopes:metrics})},native:{readLocal:async options=>{reads.push(options);return {ownerId,clientId,provider:'health_connect',persisted:false,metrics,envelope:{heartRateDaily:[],exerciseEvidence:[]},workoutPage:{days:options.workoutHistoryDays,nextCursor:reads.length===1?cursor:null}};},invalidate(){}},getIdentity:identity,getToken:async()=>token,now:()=>now,isOnline:()=>true});
 await api.sync();api.invalidate();now+=2*60*60*1000-1;await api.sync();await api.sync();api.destroy();
 assert.deepEqual(reads.map(r=>[r.workoutHistoryDays,r.workoutCursor??null]),[[30,null],[30,cursor],[7,null]]);
});
test('native cancellation removes the previous listener and rejects only its own operation',async()=>{
 const f=fixture(async()=>token);const old=f.api.readLocal({metrics});const oldOutcome=old.catch(e=>e);await flush();const first=f.reads()[0];
 assert.equal(f.listeners.size,1);f.api.invalidate();assert.equal(f.listeners.size,0);
 const fresh=f.api.readLocal({metrics});await flush();const second=f.reads()[1];f.reply(first);await flush();assert.equal(f.listeners.size,1);
 f.reply(second);assert.equal((await fresh).provider,'health_connect');assert.match((await oldOutcome).message,/INVALIDATED/u);
 assert.equal(f.listeners.size,0);f.api.destroy();
});
