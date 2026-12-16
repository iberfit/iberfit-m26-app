import {validateFreeActivityCheckpoint} from './free-activity.js';

// Explicit authenticated unlock, same owner key vault used by protected U60.
// The caller owns the key lifecycle; no fallback key or plaintext store.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const MAX_BYTES=131072;
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const fail=reason=>{throw Error('M26_FREE_RECOVERY_'+reason);};
const same=(a,b)=>b?.role==='client'&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const b64=bytes=>{let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);};
function decode(raw,max){if(typeof raw!=='string'||raw.length>max*2||!/^[A-Za-z0-9+/]*={0,2}$/u.test(raw))fail('CIPHERTEXT_INVALID');try{return Uint8Array.from(atob(raw),c=>c.charCodeAt(0));}catch{fail('CIPHERTEXT_INVALID');}}

// Owner-prefixed hashed keys permit account-scoped device deletion without
// decrypting biometrics or exposing an account identifier in the record key.
async function ownerPrefix(ownerId,projectRef,cryptoImpl){
  if(!UUID.test(ownerId||'')||! /^[a-z0-9]{20}$/u.test(projectRef||'')||!cryptoImpl?.subtle)fail('CONFIG_INVALID');
  const hash=await cryptoImpl.subtle.digest('SHA-256',encoder.encode(`IBERFIT|free-activity-owner|v1|${projectRef}|${ownerId}`));
  return 'm26:free-activity:v1:'+hex(new Uint8Array(hash))+':';
}
export function createFreeActivityDeviceData({ownerId,projectRef,storage,isCurrent,cryptoImpl=globalThis.crypto}={}){
  if(typeof isCurrent!=='function'||!['keys','get','removeIfEqual'].every(k=>typeof storage?.[k]==='function'))fail('CONFIG_INVALID');
  function guard(){if(isCurrent()!==true)fail('OWNER_CHANGED');}
  async function keys(){guard();const prefix=await ownerPrefix(ownerId,projectRef,cryptoImpl);guard();const rows=await storage.keys(prefix);guard();if(!Array.isArray(rows)||rows.some(k=>typeof k!=='string'||!k.startsWith(prefix)))fail('KEYS_INVALID');return rows;}
  return Object.freeze({async inspectPending(){const present=(await keys()).length>0;return Object.freeze({present,countKnown:!present});},async clearOwner(){for(const key of await keys()){guard();const raw=await storage.get(key);guard();if(raw!==undefined&&!await storage.removeIfEqual(key,raw))fail('CONFLICT');guard();}return (await keys()).length===0;}});
}

/** One recoverable activity per account/client/project. CAS prevents two tabs
 * overwriting one another, including an unsynchronized completed session. */
export function createFreeActivityRecovery({identity,getIdentity,projectRef,storage,keyVault,nativeCipher,cryptoImpl=globalThis.crypto}={}){
  if(identity?.role!=='client'||!UUID.test(identity.ownerId||'')||!UUID.test(identity.clientId||'')||
    !/^[a-z0-9]{20}$/u.test(projectRef||'')||typeof getIdentity!=='function'||
    !['get','setIfEqual','removeIfEqual'].every(k=>typeof storage?.[k]==='function')||
    (nativeCipher?keyVault!=null||typeof nativeCipher.acquireRecoveryLease!=='function':typeof keyVault?.acquireRecoveryLease!=='function')||!cryptoImpl?.subtle||!cryptoImpl?.getRandomValues)fail('CONFIG_INVALID');
  const owner=Object.freeze({role:'client',ownerId:identity.ownerId,clientId:identity.clientId});
  const aad=encoder.encode(`IBERFIT|free-activity|v1|${projectRef}|${owner.ownerId}|${owner.clientId}`);
  let disposed=false,storageKey=null;
  function assertOwner(){if(disposed||!same(owner,getIdentity()))fail('OWNER_CHANGED');}
  function begin(){assertOwner();
    if(nativeCipher){const lease=nativeCipher.acquireRecoveryLease({ownerId:owner.ownerId,clientId:owner.clientId,projectRef});
      if(!['seal','open','isCurrent'].every(k=>typeof lease?.[k]==='function'))fail('NATIVE_LEASE_INVALID');
      const check=()=>{assertOwner();if(lease.isCurrent()!==true)fail('KEY_CHANGED');};check();return {native:lease,check};}
    const lease=keyVault.acquireRecoveryLease({ownerId:owner.ownerId,projectRef});
    if(lease?.key?.extractable!==false||lease.key.algorithm?.name!=='AES-GCM'||lease.key.algorithm?.length!==256||typeof lease.isCurrent!=='function')fail('KEY_INVALID');
    const check=()=>{assertOwner();if(!lease.isCurrent())fail('KEY_CHANGED');};check();return {key:lease.key,check};}
  // Only the deterministic storage address is memoized, never a key lease,
  // decrypted checkpoint or rejected/in-flight promise. Every caller still
  // checks the current owner and lease before accessing storage.
  async function keyFor(){
    if(storageKey!==null)return storageKey;
    const value=(await ownerPrefix(owner.ownerId,projectRef,cryptoImpl))+hex(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',aad)));
    if(!disposed)storageKey=value;return value;
  }
  async function decrypt(raw,lease){
    if(typeof raw!=='string'||raw.length>MAX_BYTES*2)fail('CIPHERTEXT_INVALID');let envelope;
    try{envelope=JSON.parse(raw);}catch{fail('CIPHERTEXT_INVALID');}
    if(Object.keys(envelope??{}).sort().join(',')!=='ciphertext,iv,v')fail('CIPHERTEXT_INVALID');
    if(envelope.v!==(lease.native?2:1))fail('KEY_MODE_MISMATCH');
    const iv=decode(envelope.iv,12),ciphertext=decode(envelope.ciphertext,MAX_BYTES+16);
    if(iv.length!==12||ciphertext.length<16||ciphertext.length>MAX_BYTES+16)fail('CIPHERTEXT_INVALID');
    let bytes;try{bytes=lease.native?await lease.native.open({iv,ciphertext}):await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},lease.key,ciphertext);}catch{fail('AUTHENTICATION_FAILED');}
    if(lease.native&&(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_BYTES))fail('PAYLOAD_INVALID');
    let data;try{lease.check();try{data=JSON.parse(decoder.decode(bytes));}catch{fail('PAYLOAD_INVALID');}}finally{if(lease.native)bytes.fill(0);}
    return validateFreeActivityCheckpoint(data,owner);
  }
  // Record handles are deliberately opaque. Only a handle returned by this
  // repository can be used for CAS; no remote acknowledgement is implied.
  const handles=new WeakMap();
  function handle(raw,checkpoint){const result=Object.freeze({checkpoint,persistence:'encrypted-local-only'});handles.set(result,raw);return result;}
  async function load(){const lease=begin(),key=await keyFor();lease.check();if(historyAvailable)await historyProof(key,lease);const raw=await storage.get(key);lease.check();
    if(raw===undefined)return null;const checkpoint=await decrypt(raw,lease);lease.check();return handle(raw,checkpoint);}
  async function save(checkpoint,expected=null){const lease=begin();const value=validateFreeActivityCheckpoint(checkpoint,owner);
    if(expected!==null&&!handles.has(expected))fail('HANDLE_INVALID');
    if(expected!==null){const old=expected.checkpoint;
      if(old.id!==value.id||old.sport!==value.sport||old.trackLocation!==value.trackLocation||old.startedAt!==value.startedAt||
        value.capturedAt<old.capturedAt||value.activeMs<old.activeMs||value.distance<old.distance||value.hrCount<old.hrCount||
        Object.entries(old.hrSourceCounts).some(([source,count])=>(value.hrSourceCounts[source]||0)<count)||
        value.sets.length<old.sets.length||JSON.stringify(value.sets.slice(0,old.sets.length))!==JSON.stringify(old.sets)||old.phase==='finished')fail('STALE_OR_TERMINAL');}
    const payload=encoder.encode(JSON.stringify(value));if(payload.length>MAX_BYTES)fail('PAYLOAD_TOO_LARGE');
    const key=await keyFor();lease.check();const proof=historyAvailable&&expected===null?await historyProof(key,lease):null;let iv,cipher;
    if(lease.native){
      // Never provision a key over existing ciphertext, including a v1 pilot
      // record. CAS remains the final authority if another tab wins the race.
      if(expected===null){const existing=await storage.get(key);lease.check();if(existing!==undefined)fail('CONFLICT');}
      const sealed=await lease.native.seal(payload,{allowCreate:expected===null});lease.check();
      iv=sealed?.iv;cipher=sealed?.ciphertext;
      if(!(iv instanceof Uint8Array)||iv.length!==12||!(cipher instanceof Uint8Array)||cipher.length!==payload.length+16)fail('CIPHERTEXT_INVALID');
    }else{iv=cryptoImpl.getRandomValues(new Uint8Array(12));cipher=new Uint8Array(await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},lease.key,payload));lease.check();}
    const raw=JSON.stringify({v:lease.native?2:1,iv:b64(iv),ciphertext:b64(cipher)});
    const written=proof?await storage.setIfEqualGuarded(key,undefined,raw,proof.key,proof.raw):await storage.setIfEqual(key,expected===null?undefined:handles.get(expected),raw);
    lease.check();if(written!==true)fail('CONFLICT');return handle(raw,value);
  }
  async function discard(expected,{confirmed=false}={}){const lease=begin();if(confirmed!==true||!handles.has(expected))fail('CONFIRMATION_REQUIRED');
    const key=await keyFor();lease.check();const removed=await storage.removeIfEqual(key,handles.get(expected));lease.check();if(removed!==true)fail('CONFLICT');return true;}
  const historyAvailable=['moveIfEqual','entries','setIfEqualGuarded','keys'].every(k=>typeof storage[k]==='function');
  const anchorKey=key=>key+':history:anchor';
  async function historyProof(key,lease){
    const anchor=anchorKey(key),raw=await storage.get(anchor);lease.check();
    if(raw!==undefined){const checkpoint=await decrypt(raw,lease);if(checkpoint.phase!=='finished')fail('ARCHIVE_INVALID');lease.check();return {key:anchor,raw,checkpoint};}
    // A missing anchor with remaining archive rows is corruption, not a new account.
    const keys=await storage.keys(key+':history:');lease.check();if(keys.length){if(keys.includes(anchor))fail('ARCHIVE_CONFLICT');fail('ARCHIVE_INVALID');}
    return {key:anchor,raw:undefined,checkpoint:null};
  }
  async function archiveKey(prefix,id){return prefix+hex(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',encoder.encode(`IBERFIT|free-activity-archive|v1|${id}`))));}
  async function archive(expected){
    const lease=begin();if(!historyAvailable||!handles.has(expected)||expected.checkpoint.phase!=='finished')fail('ARCHIVE_NOT_READY');
    const key=await keyFor(),proof=await historyProof(key,lease);
    if(proof.checkpoint?.id===expected.checkpoint.id)fail('ARCHIVE_CONFLICT');
    const target=proof.raw===undefined?proof.key:await archiveKey(key+':history:',expected.checkpoint.id);lease.check();
    // The encrypted payload is already authenticated for this owner/client.
    // CAS moves it in ONE durable transaction. No decrypt/re-encrypt window.
    const moved=await storage.moveIfEqual(key,target,handles.get(expected));lease.check();
    if(moved!==true)fail('ARCHIVE_CONFLICT');return true;
  }
  async function history(){
    const lease=begin();if(!historyAvailable)fail('ARCHIVE_UNAVAILABLE');
    const activeKey=await keyFor(),prefix=activeKey+':history:';lease.check();const rows=await storage.entries(prefix);lease.check();
    if(!Array.isArray(rows)||rows.length&&!rows.some(([key])=>key===anchorKey(activeKey)))fail('ARCHIVE_INVALID');
    const records=[];const seen=new Set();
    for(const [key,raw] of rows){
      lease.check();const value=await decrypt(raw,lease);
      if(value.phase!=='finished'||(key!==anchorKey(activeKey)&&key!==await archiveKey(prefix,value.id))||seen.has(value.id))fail('ARCHIVE_INVALID');
      lease.check();seen.add(value.id);records.push(value);
    }
    lease.check();return Object.freeze(records.sort((a,b)=>b.endedAt-a.endedAt||a.id.localeCompare(b.id)));
  }
  return Object.freeze({load,save,discard,...(historyAvailable?{archive,history}:{}),destroy(){disposed=true;storageKey=null;}});
}
