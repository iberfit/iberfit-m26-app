/** Private local write admission shared by all newly built U60 runtimes.
 * No second exercise engine, result storage or unencrypted identifiers.
 * A stranded claim must be investigated, never expired or silently removed.
 * Same-origin Web Locks serialize peers; server CAS remains mandatory. */
import {scopeOf,sameScope,uid,fail} from './guided-journal.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export function createGuidedWriteFence({ownerId,store,keyProvider,cryptoImpl=globalThis.crypto,locks=globalThis.navigator?.locks}={}){
 const owner=uid(ownerId);
 if(store?.capability!=='persistent-owner-isolated-atomic'||!['get','putIfAbsent','deleteIfEqual'].every(k=>typeof store[k]==='function')||
    typeof keyProvider!=='function'||!cryptoImpl?.subtle||!cryptoImpl?.getRandomValues)fail('FENCE_DEPENDENCIES');
 const hasLocks=typeof locks?.request==='function';
 const target=t=>({clientId:uid(t.clientId),occurrenceId:uid(t.occurrenceId)});
 const aad=t=>enc.encode('IBERFIT|WEAR|GUIDED|FENCE|V1|'+owner+'|'+t.clientId+'|'+t.occurrenceId);
 const name=async t=>'m26:wear-guided:fence:v1:'+hex(await cryptoImpl.subtle.digest('SHA-256',aad(t)));
 const key=async()=>{const k=await keyProvider();if(k?.algorithm?.name!=='AES-GCM'||k.algorithm.length!==256||k.extractable!==false||!k.usages?.includes('encrypt')||!k.usages?.includes('decrypt'))fail('FENCE_KEY');return k};
 async function run(t,fn,{required=false}={}){
  t=target(t);if(!hasLocks){if(required)fail('FENCE_LOCK_UNAVAILABLE');return fn();}
  const lockName=await name(t);
  return locks.request(lockName,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock||lock.name!==lockName||lock.mode!=='exclusive')fail('FENCE_BUSY');
   return fn();
  });
 }
 async function read(t){
  t=target(t);const etag=await store.get(await name(t));if(etag==null)return null;
  if(typeof etag!=='string'||etag.length>4096)fail('FENCE_INVALID');
  let raw;
  try{
   const box=JSON.parse(etag),iv=un64(box.iv),data=un64(box.data);
   if(box.v!==1||iv.length!==12||data.length<16)fail('FENCE_INVALID');
   raw=JSON.parse(dec.decode(await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(t)},await key(),data)));
  }catch{fail('FENCE_AUTHENTICATION_FAILED')}
  const s=scopeOf(raw?.scope);
  if(raw.v!==1||s.accountId!==owner||s.clientId!==t.clientId||s.occurrenceId!==t.occurrenceId)fail('FENCE_SCOPE');
  return {scope:s,operationId:uid(raw.operationId),etag};
 }
 // Invoked only inside a shared lock by the independently authenticated,
 // already validated bridge reservation. The fence precedes journal reserve.
 async function claim(scope,operationId){
  scope=scopeOf(scope);operationId=uid(operationId);
  if(scope.accountId!==owner||!hasLocks)fail('FENCE_SCOPE');
  const prior=await read(scope);
  if(prior){if(prior.operationId!==operationId||!sameScope(prior.scope,scope))fail('FENCE_RESERVED');return;}
  const iv=cryptoImpl.getRandomValues(new Uint8Array(12));
  const bytes=await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(scope)},await key(),enc.encode(JSON.stringify({v:1,scope,operationId})));
  const etag=JSON.stringify({v:1,iv:b64(iv),data:b64(bytes)});
  if(await store.putIfAbsent(await name(scope),etag)!==true)fail('FENCE_CAS');
  const verified=await read(scope);if(!verified||verified.etag!==etag||verified.operationId!==operationId)fail('FENCE_READBACK');
 }
 async function release(scope,operationId){
  scope=scopeOf(scope);operationId=uid(operationId);
  const r=await read(scope);
  if(!r)return false;
  if(r.operationId!==operationId||!sameScope(r.scope,scope))fail('FENCE_SCOPE');
  if(await store.deleteIfEqual(await name(scope),r.etag)!==true||await read(scope))fail('FENCE_CLEAR');
  return true;
 }
 return Object.freeze({hasLocks,run,read,claim,release});
}
