import {projectNativeActivityPage} from './free-activity-native-history.js';
import {validateFreeActivityCheckpoint} from './free-activity.js';

// Local candidate: no production transport, tokens, permissions UI or remote
// writes. A future authenticated server must enforce these same invariants.
export const FREE_ACTIVITY_SYNC_PURPOSE='free-activity-owner-sync-v1';
export const FREE_ACTIVITY_SYNC_LIMIT=10;
const SCHEMA='iberfit.free-activity.owner-summary.v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const DIGEST=/^[0-9a-f]{64}$/u;
const fail=reason=>{throw Error('M26_FREE_HISTORY_SYNC_'+reason);};
const same=(a,b)=>b?.role==='client'&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const validOwner=x=>x?.role==='client'&&UUID.test(x.ownerId||'')&&UUID.test(x.clientId||'');
const validRevision=n=>Number.isSafeInteger(n)&&n>=1&&n<=2147483647;
const dateMs=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const round2=n=>Math.round(n*100)/100;
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');

// Fixed field order is part of the v1 digest contract. Missing observations
// remain null, including load and GPS; nothing here represents a prescribed
// session, a medical measurement, raw coordinates or an exercise prescription.
export function freeActivityOwnerSummary(checkpoint,identity){
  const x=validateFreeActivityCheckpoint(checkpoint,identity);
  if(x.phase!=='finished'||!dateMs(x.startedAt)||!dateMs(x.endedAt))fail('NOT_FINISHED');
  const loaded=x.sets.filter(s=>s.loadKg!==null);
  return Object.freeze({schema:SCHEMA,activityId:x.id,clientId:x.clientId,origin:'self-recorded',sport:x.sport,
    startedAt:x.startedAt,endedAt:x.endedAt,activeMs:Math.floor(x.activeMs),
    distanceMeters:x.trackLocation&&x.gpsSegments>0?round2(x.distance):null,
    gpsPartial:x.gpsClosureIncomplete,
    heartRate:x.hrCount?Object.freeze({sampleCount:x.hrCount,meanBpm:round2(x.hrSum/x.hrCount),minBpm:x.hrMin,maxBpm:x.hrMax,
      sourceCounts:Object.freeze({...x.hrSourceCounts})}):null,
    strength:x.sport==='strength'?Object.freeze({exerciseCount:new Set(x.sets.map(s=>s.exerciseId)).size,setCount:x.sets.length,
      repetitions:x.sets.reduce((n,s)=>n+s.reps,0),loadedSetCount:loaded.length,
      recordedVolumeKg:loaded.length?round2(loaded.reduce((n,s)=>n+s.reps*s.loadKg,0)):null}):null});
}
const cmp=(a,b)=>b.endedAt-a.endedAt||(a.activityId<b.activityId?-1:a.activityId>b.activityId?1:0);
const afterCursor=(s,c)=>!c||s.endedAt<c.endedAt||(s.endedAt===c.endedAt&&s.activityId>c.activityId);
export async function prepareFreeActivitySyncPage({checkpoints,identity,projectRef,cursor=null,limit=FREE_ACTIVITY_SYNC_LIMIT,cryptoImpl=globalThis.crypto}={}){
  if(!validOwner(identity)||!/^[a-z0-9]{20}$/u.test(projectRef||'')||!Array.isArray(checkpoints)||!Number.isInteger(limit)||limit<1||limit>FREE_ACTIVITY_SYNC_LIMIT||!cryptoImpl?.subtle||
    (cursor!==null&&(!exact(cursor,['endedAt','activityId'])||!dateMs(cursor.endedAt)||!UUID.test(cursor.activityId||''))))fail('CONFIG');
  const seen=new Set();const summaries=checkpoints.map(x=>{const summary=freeActivityOwnerSummary(x,identity);if(seen.has(summary.activityId))fail('DUPLICATE');seen.add(summary.activityId);return summary;}).sort(cmp).filter(s=>afterCursor(s,cursor));
  const rows=await Promise.all(summaries.slice(0,limit).map(async summary=>Object.freeze({activityId:summary.activityId,
    digest:hex(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',projectRef,identity.ownerId,summary])))),summary})));
  const last=rows.at(-1)?.summary;
  return Object.freeze({rows:Object.freeze(rows),nextCursor:summaries.length>limit?Object.freeze({endedAt:last.endedAt,activityId:last.activityId}):null});
}
function authorization(value,owner){return value?.purpose===FREE_ACTIVITY_SYNC_PURPOSE&&value.allowed===true&&value.ownerId===owner.ownerId&&value.clientId===owner.clientId&&validRevision(value.revision);}
function verifyReceipt(value,{owner,revision,rows,kind}){
  if(!exact(value,['schema','ownerId','clientId','consentRevision','items'])||value.schema!==`iberfit.free-activity.${kind}-receipt.v1`||value.ownerId!==owner.ownerId||value.clientId!==owner.clientId||value.consentRevision!==revision||!Array.isArray(value.items)||value.items.length!==rows.length)fail('RECEIPT');
  const remaining=new Map(rows.map(r=>[r.activityId,r.digest]));
  const states=new Map();
  for(const item of value.items){
    if(!exact(item,['activityId','digest','status'])||!DIGEST.test(item.digest||'')||!remaining.has(item.activityId)||remaining.get(item.activityId)!==item.digest||
      !(kind==='inspect'?['present','missing','conflict']:['stored','present']).includes(item.status))fail('RECEIPT');
    remaining.delete(item.activityId);states.set(item.activityId,item.status);
  }
  if(remaining.size)fail('RECEIPT');return states;
}
/** One bounded reconciliation page per invocation. Reads archived history,
 * checks server presence by id+digest, uploads only missing rows, then accepts
 * only exact acknowledgements. Never deletes or rewrites the encrypted archive.
 * No timer/polling; caller must schedule only after the certified consent flow.
 * A lost write response is retried by inspection, not assumed successful.
 */
export function createFreeActivityHistorySync({identity,getIdentity,getAuthorization,projectRef,repository,transport,nativeHistory=null,cryptoImpl=globalThis.crypto,timeoutMs=10000,localTimeoutMs=30000}={}){
  if(!Number.isInteger(localTimeoutMs)||localTimeoutMs<1||localTimeoutMs>60000||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000||!validOwner(identity)||typeof getIdentity!=='function'||typeof getAuthorization!=='function'||typeof repository?.history!=='function'||!['inspect','commit'].every(k=>typeof transport?.[k]==='function')||!/^[a-z0-9]{20}$/u.test(projectRef||''))fail('CONFIG');
  const owner=Object.freeze({role:'client',ownerId:identity.ownerId,clientId:identity.clientId});
  let busy=false,retired=false,cancelPending=null;
  function guard(revision){if(retired||!same(owner,getIdentity()))fail('OWNER_CHANGED');const consent=getAuthorization();if(!authorization(consent,owner)||revision!==undefined&&consent.revision!==revision)fail('CONSENT_CHANGED');return consent.revision;}
  // Timeout is not evidence of a failed commit: a later retry must inspect
  // again, and the server must enforce idempotence atomically even if it
  // cannot cancel an operation that already reached its transaction boundary.
  async function boundedCall(action,check,deadlineMs=timeoutMs){
    const controller=new AbortController();let timer;
    const deadline=new Promise((_,reject)=>{
      const stop=reason=>{controller.abort();reject(Error('M26_FREE_HISTORY_SYNC_'+reason));};
      cancelPending=()=>stop('OWNER_CHANGED');timer=setTimeout(()=>stop('TIMEOUT'),deadlineMs);
    });
    try{return await Promise.race([Promise.resolve().then(()=>{
      if(controller.signal.aborted)fail('OWNER_CHANGED');check();return action(controller.signal);}),deadline]);}
    finally{clearTimeout(timer);cancelPending=null;}
  }
  // Local storage and WebCrypto may stall too. Their late results cannot
  // reach transport after the deadline or retirement; the archive is read-only.
  const boundedLocal=(action,check)=>boundedCall(action,check,localTimeoutMs);
  function bounded(kind,request,checkNative=()=>{}){
    return boundedCall(signal=>transport[kind](request,{signal}),()=>{guard(request.consentRevision);checkNative();});
  }
  async function reconcile(page,revision,checkNative=()=>{}){
      checkNative();
      if(!page.rows.length)return Object.freeze({confirmed:0,uploaded:0,nextCursor:null});
      const scope=Object.freeze({clientId:owner.clientId,consentRevision:revision});
      const keys=Object.freeze(page.rows.map(({activityId,digest})=>Object.freeze({activityId,digest})));
      const checked=await bounded('inspect',Object.freeze({...scope,items:keys}),checkNative);guard(revision);checkNative();
      const states=verifyReceipt(checked,{owner,revision,rows:page.rows,kind:'inspect'});
      if([...states.values()].includes('conflict'))fail('CONFLICT');
      const missing=Object.freeze(page.rows.filter(r=>states.get(r.activityId)==='missing'));
      let uploaded=0;
      if(missing.length){guard(revision);const result=await bounded('commit',Object.freeze({...scope,items:missing}),checkNative);guard(revision);checkNative();
        const receipt=verifyReceipt(result,{owner,revision,rows:missing,kind:'commit'});uploaded=[...receipt.values()].filter(s=>s==='stored').length;
        // One bounded readback only for a page that wrote: an ACK alone is not
        // persistence evidence. No additional call for all-present pages.
        const writtenKeys=Object.freeze(missing.map(({activityId,digest})=>Object.freeze({activityId,digest})));
        const readback=await bounded('inspect',Object.freeze({...scope,items:writtenKeys}),checkNative);guard(revision);checkNative();
        const persisted=verifyReceipt(readback,{owner,revision,rows:missing,kind:'inspect'});
        if([...persisted.values()].some(state=>state!=='present'))fail('UNCONFIRMED');}
      guard(revision);return Object.freeze({confirmed:page.rows.length,uploaded,nextCursor:page.nextCursor});
  }
  // Explicit bounded native page, separate from the web archive cursor. Never
  // deletes native entries; unresolved legacy rows remain visible to the caller.
  async function syncNativePage({after=null,limit=FREE_ACTIVITY_SYNC_LIMIT}={}){
    if(typeof nativeHistory?.acquirePage!=='function'||!Number.isInteger(limit)||limit<1||limit>FREE_ACTIVITY_SYNC_LIMIT||!(after===null||typeof after==='string'&&/^athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}$/u.test(after)))fail('NATIVE_CONFIG');
    if(busy)fail('BUSY');const revision=guard();busy=true;
    try{
      const lease=await boundedCall(signal=>nativeHistory.acquirePage(Object.freeze({after,limit}),{signal}),()=>guard(revision));guard(revision);
      const checkNative=()=>{if(typeof lease?.isCurrent!=='function'||lease.isCurrent()!==true)fail('NATIVE_AUTHORITY_CHANGED');};
      checkNative();const page=projectNativeActivityPage(lease.text,{identity:owner,projectRef});guard(revision);checkNative();
      if(page.summaries.length+page.retained.length>limit||page.next!==null&&after!==null&&page.next<=after)fail('NATIVE_PAGE');
      const rows=await boundedLocal(()=>Promise.all(page.summaries.map(async summary=>Object.freeze({activityId:summary.activityId,
        digest:hex(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',projectRef,owner.ownerId,summary])))),summary}))),()=>{guard(revision);checkNative();});
      guard(revision);const result=await reconcile({rows:Object.freeze(rows),nextCursor:null},revision,checkNative);
      guard(revision);checkNative();return Object.freeze({confirmed:result.confirmed,uploaded:result.uploaded,retained:page.retained,next:page.next});
    }finally{busy=false;}
  }
  async function syncPage({cursor=null,limit=FREE_ACTIVITY_SYNC_LIMIT}={}){
    if(busy)fail('BUSY');const revision=guard();busy=true;
    try{
      const checkpoints=await boundedLocal(()=>repository.history(),()=>guard(revision));guard(revision);
      const page=await boundedLocal(()=>prepareFreeActivitySyncPage({checkpoints,identity:owner,projectRef,cursor,limit,cryptoImpl}),()=>guard(revision));guard(revision);
      return await reconcile(page,revision);

    }finally{busy=false;}
  }
  return Object.freeze({syncPage,syncNativePage,destroy(){retired=true;cancelPending?.();}});
}
