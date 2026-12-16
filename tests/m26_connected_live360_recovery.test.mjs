import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createFreeActivity} from '../src/m26/activities/free-activity.js';
import {createFreeActivityRecovery} from '../src/m26/activities/free-activity-recovery.js';
const ownerId='00000000-0000-4000-8000-000000000001',clientId='00000000-0000-4000-8000-000000000002',id='00000000-0000-4000-8000-000000000003';
const identity={role:'client',ownerId,clientId},projectRef='abcdefghijklmnopqrst';
async function fixture(){const storage=createMemoryKeyValueStore();const key=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);let current=identity,unlocked=true,t=0;const vault={acquireRecoveryLease:()=>({key,isCurrent:()=>unlocked})};const make=(overrides={})=>createFreeActivityRecovery({identity,getIdentity:()=>current,projectRef,storage,keyVault:vault,cryptoImpl:webcrypto,...overrides});const activity=createFreeActivity({id,sport:'strength',identity,getIdentity:()=>current,clock:()=>t,wallClock:()=>1700000000000+t});activity.start();activity.addStrengthSet({exerciseId:'squat',reps:8,loadKg:42});return {storage,key,make,activity,time:x=>{t=x;},lock:()=>{unlocked=false;},owner:x=>{current=x;}};}
test('encrypted roundtrip; no exercise, UUID or measurement in clear storage',async()=>{const f=await fixture(),r=f.make();assert.equal(await r.load(),null);const h=await r.save(f.activity.checkpoint());assert.equal(h.persistence,'encrypted-local-only');const rows=await f.storage.entries();assert.equal(rows.length,1);assert.ok(!JSON.stringify(rows).includes('squat'));assert.ok(!JSON.stringify(rows).includes(ownerId));assert.equal((await f.make().load()).checkpoint.sets[0].loadKg,42);});
test('atomic conflict rejects simultaneous tabs, no blind overwrite',async()=>{const f=await fixture(),a=f.make(),b=f.make();const cp=f.activity.checkpoint();const results=await Promise.allSettled([a.save(cp),b.save(cp)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.match(results.find(x=>x.status==='rejected').reason.message,/CONFLICT/);});
test('exact handles and terminal guard prevent stale overwrite',async()=>{const f=await fixture(),r=f.make(),h=await r.save(f.activity.checkpoint());f.time(1000);const second=await r.save(f.activity.checkpoint(),h);await assert.rejects(r.save(f.activity.checkpoint(),h),/CONFLICT/);f.activity.finish();const last=await r.save(f.activity.checkpoint(),second);await assert.rejects(r.save(f.activity.checkpoint(),last),/TERMINAL/);await assert.rejects(r.discard(last),/CONFIRMATION/);assert.equal(await r.discard(last,{confirmed:true}),true);assert.equal(await r.load(),null);});
test('different owner and key lock cannot read data',async()=>{const f=await fixture(),r=f.make();await r.save(f.activity.checkpoint());f.owner({...identity,clientId:id});await assert.rejects(r.load(),/OWNER_CHANGED/);f.owner(identity);f.lock();await assert.rejects(r.load(),/KEY_CHANGED/);});
test('tampered ciphertext fails authenticated read without deletion',async()=>{const f=await fixture(),r=f.make();await r.save(f.activity.checkpoint());const [[k,v]]=await f.storage.entries();const data=JSON.parse(v);data.ciphertext=(data.ciphertext[0]==='A'?'B':'A')+data.ciphertext.slice(1);await f.storage.set(k,JSON.stringify(data));await assert.rejects(r.load(),/AUTHENTICATION_FAILED/);assert.equal((await f.storage.entries()).length,1);});
test('different project scope cannot recover the prior activity',async()=>{const f=await fixture(),r=f.make();await r.save(f.activity.checkpoint());assert.equal(await f.make({projectRef:'abcdefghijklmnopqrsu'}).load(),null);});
test('wrong key fails closed',async()=>{const f=await fixture(),r=f.make();await r.save(f.activity.checkpoint());const key=await webcrypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await assert.rejects(f.make({keyVault:{acquireRecoveryLease:()=>({key,isCurrent:()=>true})}}).load(),/AUTHENTICATION_FAILED/);});

test('encrypted saves cannot rewrite prior source provenance',async()=>{const f=await fixture(),r=f.make();f.time(1000);f.activity.heartRate({...identity,activityId:id,at:1000,provider:'ble_direct',bpm:120,quality:'alta'});const h=await r.save(f.activity.checkpoint());f.time(2000);await assert.rejects(r.save({...f.activity.checkpoint(),hrSource:'apple_health',hrSourceCounts:{apple_health:1}},h),/STALE_OR_TERMINAL/);f.activity.pause();f.activity.resume();f.activity.heartRate({...identity,activityId:id,at:2000,provider:'wear_os_health_services',bpm:140,quality:'alta'});await r.save(f.activity.checkpoint(),h);assert.deepEqual((await r.load()).checkpoint.hrSourceCounts,{ble_direct:1,wear_os_health_services:1});});

test('deterministic storage address is reused without retaining plaintext or bypassing the lease',async()=>{
 const f=await fixture();let digests=0,decrypts=0;
 const cryptoImpl={getRandomValues:x=>webcrypto.getRandomValues(x),subtle:{
  digest:(...args)=>{digests++;return webcrypto.subtle.digest(...args);},
  encrypt:(...args)=>webcrypto.subtle.encrypt(...args),
  decrypt:(...args)=>{decrypts++;return webcrypto.subtle.decrypt(...args);}
 }};
 const r=f.make({cryptoImpl});await r.load();assert.equal(digests,2);
 await r.save(f.activity.checkpoint());await r.load();await r.load();
 assert.equal(digests,2);assert.equal(decrypts,2);
 f.lock();await assert.rejects(r.load(),/KEY_CHANGED/);assert.equal(decrypts,2);r.destroy();
});
test('failed storage address derivation is not cached; a fresh operation can recover',async()=>{
 const f=await fixture();let digests=0;
 const cryptoImpl={getRandomValues:x=>webcrypto.getRandomValues(x),subtle:{digest:(...args)=>{if(++digests===1)return Promise.reject(Error('TRANSIENT'));return webcrypto.subtle.digest(...args);}}};
 const r=f.make({cryptoImpl});await assert.rejects(r.load(),/TRANSIENT/);
 assert.equal(await r.load(),null);assert.equal(digests,3);assert.equal(await r.load(),null);assert.equal(digests,3);r.destroy();
});
