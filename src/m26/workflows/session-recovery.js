import {hasPreparationObservations,validatePreparationObservations} from './strength-preparation.js';
import { createBrowserKeyValueStore,createMemoryKeyValueStore } from '../platform/key-value-store.js';
import { recoverExecutionTimers } from './session-timer.js';
const VERSION=1;
const RECOVERABLE=new Set(['ready','active','paused','awaiting_feedback','completed','cancelled']);
const SETTLED=new Set(['completed','cancelled']);
const COMPLETION_EVIDENCE_CONFLICT='REMOTE_SETTLED_LOCAL_EVIDENCE_CONFLICT';
const CHECKPOINT_WRITE_CONFLICT='M26_RECOVERY_WRITE_CONFLICT';
const FORBIDDEN_CREDENTIAL_KEYS=new Set(['token','accesstoken','refreshtoken','password','authorization','auth','apikey','secret']);
const DAY_MS=86400000;
function clone(value){return value==null?value:structuredClone(value);}
function parseDate(value){if(!(value instanceof Date)&&typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return null;const ms=value instanceof Date?value.getTime():new Date(value).getTime();return Number.isFinite(ms)?ms:null;}
function safeIso(value=new Date()){const ms=parseDate(value);if(ms===null)throw new Error('M26_RECOVERY_DATE_INVALID');return new Date(ms).toISOString();}
function credentialKey(key){return String(key||'').toLowerCase().replaceAll('_','').replaceAll('-','');}
function containsCredentialKeys(value,seen=new Set()){if(!value||typeof value!=='object'||seen.has(value))return false;seen.add(value);for(const [key,child] of Object.entries(value)){if(FORBIDDEN_CREDENTIAL_KEYS.has(credentialKey(key)))return true;if(containsCredentialKeys(child,seen))return true;}return false;}
function cleanId(value){const id=String(value||'').trim();return id&&id.length<=200&&!/[\u0000-\u001f\u007f]/.test(id)?id:null;}
function finiteInteger(value,{min=0,max=Number.MAX_SAFE_INTEGER}={}){const n=Number(value);return Number.isInteger(n)&&n>=min&&n<=max?n:null;}
function finiteNumber(value,{min=0,max=Number.MAX_SAFE_INTEGER}={}){const n=Number(value);return Number.isFinite(n)&&n>=min&&n<=max?n:null;}
function validOptionalDate(value){return value===null||value===undefined||value===''||parseDate(value)!==null;}
function validateQueue(queue){
  if(!Array.isArray(queue)||queue.length===0||queue.length>1000)return false;
  return queue.every((item)=>{
    if(!item||typeof item!=='object'||Array.isArray(item)||!cleanId(item.blockId)||!cleanId(item.exerciseId))return false;
    const sets=finiteInteger(item.sets,{min:1,max:100});if(sets===null)return false;
    const p=item.prescription;if(p!==undefined&&p!==null){
      if(typeof p!=='object'||Array.isArray(p))return false;
      if(p.restSeconds!==undefined&&finiteNumber(p.restSeconds,{min:0,max:3600})===null)return false;
      if(p.targetRpe!==undefined&&finiteNumber(p.targetRpe,{min:1,max:10})===null)return false;
      if(p.targetRir!==undefined&&finiteNumber(p.targetRir,{min:0,max:10})===null)return false;
      if(p.reps!==undefined&&p.reps!==null&&String(p.reps).length>80)return false;
      if(p.tempo!==undefined&&p.tempo!==null&&String(p.tempo).length>80)return false;
      if(p.alternativeId!==undefined&&p.alternativeId!==null&&!cleanId(p.alternativeId))return false;
    }
    return true;
  });
}
function sanitizeExecution(execution){
  const out=clone(execution);for(const key of ['token','accessToken','access_token','refreshToken','refresh_token','password','authorization','auth','apikey','apiKey','secret'])delete out[key];return out;
}
export function validateExecutionSnapshot(snapshot){
  const errors=[],execution=snapshot?.execution,session=snapshot?.session;
  if(snapshot?.schemaVersion!==VERSION)errors.push('SCHEMA_VERSION_INVALID');
  if(!cleanId(snapshot?.ownerId))errors.push('OWNER_ID_REQUIRED');
  if(parseDate(snapshot?.savedAt)===null)errors.push('SAVED_AT_INVALID');
  if(finiteInteger(snapshot?.sessionRevision,{min:0})===null)errors.push('SESSION_REVISION_INVALID');
  if(!cleanId(execution?.id)||!cleanId(execution?.sessionId)||!cleanId(execution?.clientId))errors.push('EXECUTION_IDENTITY_REQUIRED');
  if(!RECOVERABLE.has(execution?.status))errors.push('EXECUTION_STATUS_INVALID');
  if(!validateQueue(execution?.queue))errors.push('EXECUTION_QUEUE_INVALID');
  if(!validatePreparationObservations(execution))errors.push('EXECUTION_PREPARATION_INVALID');
  const queue=Array.isArray(execution?.queue)?execution.queue:[],index=finiteInteger(execution?.index,{min:0,max:queue.length});
  const mayBeAtEnd=SETTLED.has(execution?.status)||execution?.status==='awaiting_feedback';
  if(index===null||(!mayBeAtEnd&&index>=queue.length))errors.push('EXECUTION_INDEX_INVALID');
  const setIndex=finiteInteger(execution?.setIndex,{min:0,max:99});
  if(setIndex===null||(index===queue.length&&setIndex!==0)||(index<queue.length&&setIndex>=Number(queue[index]?.sets||0)))errors.push('EXECUTION_SET_INDEX_INVALID');
  if(finiteInteger(execution?.revision,{min:0})===null)errors.push('EXECUTION_REVISION_INVALID');
  if(finiteNumber(execution?.accumulatedActiveMs,{min:0,max:365*DAY_MS})===null)errors.push('EXECUTION_TIMER_INVALID');
  for(const field of ['activeSince','restUntil','startedAt','completedAt','cancelledAt','recoveredAt'])if(!validOptionalDate(execution?.[field])){errors.push('EXECUTION_DATE_INVALID');break;}
  if(!cleanId(session?.id)||session.id!==execution?.sessionId)errors.push('SESSION_MISMATCH');
  if(cleanId(session?.clientId||session?.client_id)!==execution?.clientId)errors.push('SESSION_CLIENT_MISMATCH');
  if(snapshot?.appointmentId!==null&&snapshot?.appointmentId!==undefined&&!cleanId(snapshot.appointmentId))errors.push('APPOINTMENT_ID_INVALID');
  if(snapshot?.containsCredentials===true||containsCredentialKeys(snapshot))errors.push('CREDENTIALS_FORBIDDEN');
  return {ok:errors.length===0,errors:[...new Set(errors)]};
}
export function createExecutionSnapshot({execution,session,ownerId,appointmentId=null,sessionRevision=0,savedAt=new Date(),dirty=true}={}){
  if(!execution||!session)throw new Error('M26_RECOVERY_CONTEXT_REQUIRED');
  const snapshot={schemaVersion:VERSION,ownerId:String(ownerId||'').trim(),savedAt:safeIso(savedAt),dirty:Boolean(dirty)||hasPreparationObservations(execution),appointmentId:appointmentId||null,sessionRevision:Number(sessionRevision||0),execution:sanitizeExecution(execution),session:clone(session),containsCredentials:false};
  const validation=validateExecutionSnapshot(snapshot);if(!validation.ok)throw new Error(`M26_RECOVERY_SNAPSHOT_INVALID:${validation.errors.join(',')}`);return snapshot;
}
// Explicit local execution evidence must survive a newer remote final state.
// Keep true zero/false values; do not compare volatile sync state or timers.
function localEvidenceIsIncluded(local,remote,depth=0){
  if(depth>40)return false;
  if(Object.is(local,remote))return true;
  if(local===null||remote===null)return false;
  if(Array.isArray(local)){
    return Array.isArray(remote)&&local.length<=remote.length
      &&local.every((entry,index)=>localEvidenceIsIncluded(entry,remote[index],depth+1));
  }
  if(local&&typeof local==='object'){
    if(!remote||typeof remote!=='object'||Array.isArray(remote))return false;
    return Object.keys(local).every((key)=>Object.prototype.hasOwnProperty.call(remote,key)
      &&localEvidenceIsIncluded(local[key],remote[key],depth+1));
  }
  return false;
}
function remotePreservesLocalEvidence(local,remote,{includeDrafts=true}={}){
  const fields=['queue','results','events','skippedSets','skippedExercises','substitutions','feedback','preparationResults'];
  if(includeDrafts)fields.push('activeSetDraft','finalFeedbackDraft');
  for(const field of fields){
    const value=local?.[field];
    if(value===undefined||value===null)continue;
    if(!localEvidenceIsIncluded(value,remote?.[field]))return false;
  }
  return true;
}
export function reconcileExecutionSnapshots({local,remote}={}){
  if(!local&&!remote)return {kind:'remote',snapshot:null,conflict:null};
  if(!local||!remote){
    const only=local||remote,validation=validateExecutionSnapshot(only);
    return validation.ok?{kind:local?'local':'remote',snapshot:clone(only),conflict:null}
      :{kind:'invalid',snapshot:null,conflict:{code:'SINGLE_SNAPSHOT_INVALID',errors:validation.errors}};
  }
  const localValidation=validateExecutionSnapshot(local),remoteValidation=validateExecutionSnapshot(remote);
  if(!localValidation.ok&&!remoteValidation.ok)return {kind:'invalid',snapshot:null,conflict:{code:'BOTH_SNAPSHOTS_INVALID',localErrors:localValidation.errors,remoteErrors:remoteValidation.errors}};
  if(!localValidation.ok)return {kind:'remote',snapshot:clone(remote),conflict:null};if(!remoteValidation.ok)return {kind:'local',snapshot:clone(local),conflict:null};
  if(local.ownerId!==remote.ownerId||local.execution.id!==remote.execution.id||local.execution.clientId!==remote.execution.clientId||local.execution.sessionId!==remote.execution.sessionId)return {kind:'conflict',snapshot:clone(local),conflict:{code:'SNAPSHOT_SCOPE_MISMATCH'}};
  const localRevision=Number(local.execution.revision||0),remoteRevision=Number(remote.execution.revision||0);
  // The legacy server has no certified preparation readback. A clean flag
  // or a newer revision cannot prove that these independent observations survived.
  if(hasPreparationObservations(local.execution)&&(remoteRevision>localRevision||(SETTLED.has(remote.execution.status)&&remoteRevision===localRevision)))
    return {kind:'conflict',snapshot:clone(local),conflict:{code:'M26_PREPARATION_TRANSPORT_NOT_CERTIFIED',localRevision,remoteRevision}};
  if(SETTLED.has(remote.execution.status)&&remoteRevision>=localRevision){
    if(SETTLED.has(local.execution.status)&&local.execution.status!==remote.execution.status)
      return {kind:'conflict',snapshot:clone(local),conflict:{code:'SNAPSHOT_FINAL_STATUS_CONFLICT',localRevision,remoteRevision}};
    if(local.dirty&&!remotePreservesLocalEvidence(local.execution,remote.execution))
      return {kind:'conflict',snapshot:clone(local),conflict:{code:'REMOTE_SETTLED_LOCAL_EVIDENCE_CONFLICT',localRevision,remoteRevision}};
    return {kind:'remote',snapshot:clone(remote),conflict:null};
  }
  if(remoteRevision>localRevision&&local.dirty)return {kind:'conflict',snapshot:clone(local),conflict:{code:'REMOTE_REVISION_AHEAD',localRevision,remoteRevision,localStatus:local.execution.status,remoteStatus:remote.execution.status}};
  if(remoteRevision>localRevision)return {kind:'remote',snapshot:clone(remote),conflict:null};
  return {kind:'local',snapshot:clone(local),conflict:null};
}
function arrSyncIds(value){
  if(!Array.isArray(value))return [];
  return [...new Set(value.map((item)=>cleanId(item)).filter(Boolean))];
}
function syncOperationId(result){return cleanId(result?.command?.operationId||result?.operationId||'');}
function syncRevision(result){
  const values=[result?.response?.executionRevision,result?.response?.remoteRevision,result?.response?.revision]
    .map((value)=>finiteInteger(value,{min:0}))
    .filter((value)=>value!==null);
  return values.length?Math.max(...values):null;
}
export function reconcileExecutionSyncResult(execution,syncResult={}){
  if(!execution||typeof execution!=='object'||Array.isArray(execution))return Object.freeze({changed:false,matched:0,acked:0,conflicts:0,rejected:0,pending:0});
  const pendingIds=new Set(arrSyncIds(execution.pendingOperationIds));
  const originalStatus=String(execution.syncStatus||'clean');
  const originalError=execution.lastSyncError??null;
  let matched=0,acked=0,conflicts=0,rejected=0;
  let maxRevision=finiteInteger(execution.revision,{min:0})??0;
  let conflictCode=null,rejectedCode=null;
  for(const result of Array.isArray(syncResult?.results)?syncResult.results:[]){
    const operationId=syncOperationId(result);
    if(!operationId||!pendingIds.has(operationId))continue;
    const kind=String(result?.kind||'').toLowerCase();
    if(result?.ok===true&&(kind==='ack'||kind==='duplicate')){
      matched+=1;
      if(hasPreparationObservations(execution)){
        conflicts+=1;
        conflictCode='M26_PREPARATION_TRANSPORT_NOT_CERTIFIED';
        continue;
      }
      pendingIds.delete(operationId);
      acked+=1;
      const revision=syncRevision(result);
      if(revision!==null)maxRevision=Math.max(maxRevision,revision);
      continue;
    }
    if(kind==='conflict'){
      matched+=1;
      pendingIds.delete(operationId);
      conflicts+=1;
      conflictCode=String(result?.response?.reason||result?.error||'REVISION_CONFLICT').slice(0,240);
      continue;
    }
    if(kind==='rejected'){
      matched+=1;
      pendingIds.delete(operationId);
      rejected+=1;
      rejectedCode=String(result?.response?.reason||result?.error||'REJECTED').slice(0,240);
    }
  }
  if(!matched)return Object.freeze({changed:false,matched:0,acked:0,conflicts:0,rejected:0,pending:pendingIds.size});
  execution.pendingOperationIds=[...pendingIds];
  execution.revision=maxRevision;
  if(conflicts){
    execution.syncStatus='conflict';
    execution.lastSyncError=conflictCode;
  }else if(rejected){
    execution.syncStatus='rejected';
    execution.lastSyncError=rejectedCode;
  }else if(['conflict','rejected'].includes(originalStatus)){
    execution.syncStatus=originalStatus;
    execution.lastSyncError=originalError;
  }else if(pendingIds.size){
    execution.syncStatus='pending';
    execution.lastSyncError=null;
  }else{
    execution.syncStatus='clean';
    execution.lastSyncError=null;
  }
  return Object.freeze({changed:true,matched,acked,conflicts,rejected,pending:pendingIds.size});
}

export function createExecutionRecoveryStore({storage=createBrowserKeyValueStore(),ownerId,prefix='m26:execution:',now=()=>new Date(),ttlDays=30}={}){
  const owner=cleanId(ownerId);if(!owner)throw new Error('M26_RECOVERY_OWNER_REQUIRED');
  const ttl=finiteInteger(ttlDays,{min:1,max:365})??30;
  const ownerPrefix=`${prefix}${owner}:`;const key=(executionId)=>{const id=cleanId(executionId);if(!id)throw new Error('M26_RECOVERY_EXECUTION_ID_INVALID');return `${ownerPrefix}${id}`;};
  const currentMs=()=>{const ms=parseDate(now());if(ms===null)throw new Error('M26_RECOVERY_NOW_INVALID');return ms;};
  const expired=(snapshot,at=currentMs())=>{const saved=parseDate(snapshot?.savedAt);return saved===null||saved<at-ttl*DAY_MS;};
  // Keep the exact durable record separate from the timer-adjusted copy.
  // Only snapshots issued by this store can authorize conditional cleanup.
  const observed=new WeakMap(),branchObserved=new WeakMap();
  // A reserved separator cannot occur in a validated execution ID. Conflict
  // copies remain under the same owner prefix for device clearing and TTL.
  const branchPrefix=`${ownerPrefix}\u0000conflict:`;
  const branchIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
  const validBranch=(storageKey,record)=>branchIdPattern.test(record?.branchId||'')&&
    storageKey===branchPrefix+record.branchId&&record.snapshot?.ownerId===owner&&validateExecutionSnapshot(record.snapshot).ok;
  async function saveConflict(context,expected=null){
    const snapshot=createExecutionSnapshot({...context,ownerId:owner,savedAt:new Date(currentMs()),dirty:true});
    const previous=expected===null?undefined:branchObserved.get(expected);
    if(expected!==null&&(!previous||previous.snapshot.execution.id!==snapshot.execution.id||
      previous.snapshot.execution.clientId!==snapshot.execution.clientId||previous.snapshot.execution.sessionId!==snapshot.execution.sessionId||
      Number(previous.snapshot.execution.revision)>Number(snapshot.execution.revision)||Number(previous.snapshot.sessionRevision)>Number(snapshot.sessionRevision)))throw new Error(CHECKPOINT_WRITE_CONFLICT);
    const branchId=previous?.branchId??globalThis.crypto?.randomUUID?.();
    if(!branchIdPattern.test(branchId||''))throw new Error(CHECKPOINT_WRITE_CONFLICT);
    const record={branchId,snapshot},storageKey=branchPrefix+branchId;
    if(typeof storage.setIfEqual!=='function'||!await storage.setIfEqual(storageKey,previous,record,{allowIndependentFallback:true}))throw new Error(CHECKPOINT_WRITE_CONFLICT);
    const out=clone(record);branchObserved.set(out,clone(record));return out;
  }
  async function listConflicts({clientId,executionId,sessionId}={}){
    const scope=clientId==null?null:cleanId(clientId),execution=executionId==null?null:cleanId(executionId),session=sessionId==null?null:cleanId(sessionId);
    if((clientId!=null&&!scope)||(executionId!=null&&!execution)||(sessionId!=null&&!session))throw new Error('M26_RECOVERY_SCOPE_INVALID');
    const at=currentMs(),out=[];
    for(const [storageKey,record] of await storage.entries(branchPrefix)){
      if(!validBranch(storageKey,record))continue;
      if(expired(record.snapshot,at)){await removeExact(storageKey,record);continue;}
      if((scope&&record.snapshot.execution.clientId!==scope)||(execution&&record.snapshot.execution.id!==execution)||(session&&record.snapshot.execution.sessionId!==session))continue;
      out.push(clone(record));
    }
    return out.sort((a,b)=>parseDate(b.snapshot.savedAt)-parseDate(a.snapshot.savedAt));
  }
  // Read-only inspection intentionally skips expiry cleanup: a comparison is
  // not permission to remove a draft, even if its TTL has elapsed.
  async function inspectConflicts({clientId,executionId,sessionId}={}){
    if(!cleanId(clientId)||!cleanId(executionId)||!cleanId(sessionId))throw new Error('M26_RECOVERY_SCOPE_INVALID');
    const at=currentMs();
    const canonical=await storage.get(key(executionId));
    const rows=await storage.entries(branchPrefix);
    const matches=snapshot=>snapshot.execution.clientId===clientId&&snapshot.execution.sessionId===sessionId&&snapshot.execution.id===executionId;
    if(canonical&&(!matchesKey(key(executionId),canonical)||!validateExecutionSnapshot(canonical).ok||!matches(canonical)))throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    return {canonical:canonical&&!expired(canonical,at)?clone(canonical):null,
      rows:rows.filter(([storageKey,record])=>validBranch(storageKey,record)&&!expired(record.snapshot,at)&&matches(record.snapshot)).map(([,record])=>clone(record))};
  }
  // Discovery outside the player is read-only and strictly client-scoped.
  // Do not call listConflicts: that path may remove expired evidence.
  async function inspectClientConflicts({clientId}={}){
    if(!cleanId(clientId))throw new Error('M26_RECOVERY_SCOPE_INVALID');
    const at=currentMs();
    return (await storage.entries(branchPrefix))
      .filter(([storageKey,record])=>validBranch(storageKey,record)&&!expired(record.snapshot,at)&&record.snapshot.execution.clientId===clientId)
      .map(([,record])=>clone(record.snapshot));
  }
  // EX35: read exactly one non-expired branch without cleanup or timer changes.
  // A caller must separately authorize this session and the owner lifecycle.
  async function readConflictForMigration({clientId,sessionId,executionId,branchId}={}){
    if(![clientId,sessionId,executionId].every(id=>typeof id==='string'&&cleanId(id)===id)||
      typeof branchId!=='string'||!branchIdPattern.test(branchId))throw new Error('M26_RECOVERY_SCOPE_INVALID');
    const storageKey=branchPrefix+branchId,record=await storage.get(storageKey);
    if(!validBranch(storageKey,record)||expired(record.snapshot)||record.snapshot.execution.clientId!==clientId||
      record.snapshot.execution.sessionId!==sessionId||record.snapshot.execution.id!==executionId)return null;
    return clone(record);
  }
  function expose(snapshot,at=null){const out=clone(snapshot);if(at!==null)recoverExecutionTimers(out.execution,at);observed.set(out,clone(snapshot));return out;}
  const removeExact=(storageKey,snapshot)=>typeof storage.removeIfEqual==='function'?storage.removeIfEqual(storageKey,snapshot):Promise.resolve(false);
  async function save(context,expected,{allowIndependentFallback=false}={}){
    const at=currentMs(),snapshot=createExecutionSnapshot({...context,ownerId:owner,savedAt:new Date(at)}),storageKey=key(snapshot.execution.id);
    if(expected===undefined)await storage.set(storageKey,snapshot);
    else{
      // null explicitly requests insertion only if absent. Other observations
      // must have been issued by this owner-bound store, never by a caller.
      const previous=expected===null?undefined:observed.get(expected);
      if((expected!==null&&(!previous||!matchesKey(storageKey,previous)||previous.execution.clientId!==snapshot.execution.clientId||previous.execution.sessionId!==snapshot.execution.sessionId||
        Number(previous.execution.revision)>Number(snapshot.execution.revision)||Number(previous.sessionRevision)>Number(snapshot.sessionRevision)))||
        typeof storage.setIfEqual!=='function'||!await storage.setIfEqual(storageKey,previous,snapshot,{allowIndependentFallback}))throw new Error(CHECKPOINT_WRITE_CONFLICT);
    }
    return expose(snapshot);
  }
  // Prefix scans must never select or remove a snapshot belonging to a different owner or execution.
  const matchesKey=(storageKey,snapshot)=>snapshot?.ownerId===owner&&Boolean(cleanId(snapshot.execution?.id))&&key(snapshot.execution.id)===storageKey;
  async function load(executionId){
    const storageKey=key(executionId);let snapshot=await storage.get(storageKey);if(!snapshot)return null;
    if(!matchesKey(storageKey,snapshot))return null;
    if(!validateExecutionSnapshot(snapshot).ok||expired(snapshot)){
      if(await removeExact(storageKey,snapshot))return null;
      // A concurrent refresh may already have replaced the expired record.
      // Re-read once; never spin or remove an unobserved replacement.
      snapshot=await storage.get(storageKey);
      if(!matchesKey(storageKey,snapshot)||!validateExecutionSnapshot(snapshot).ok||expired(snapshot))return null;
    }
    return expose(snapshot,currentMs());
  }
  async function list({clientId,includeSettled=false}={}){
    const at=currentMs(),scope=clientId==null?null:cleanId(clientId);if(clientId!=null&&!scope)throw new Error('M26_RECOVERY_CLIENT_ID_INVALID');
    const out=[];for(const [storageKey,entry] of await storage.entries(ownerPrefix)){
      let snapshot=entry;
      if(validBranch(storageKey,snapshot)){if(expired(snapshot.snapshot,at))await removeExact(storageKey,snapshot);continue;}
      if(!matchesKey(storageKey,snapshot))continue;
      if(!validateExecutionSnapshot(snapshot).ok||expired(snapshot,at)){
        if(await removeExact(storageKey,snapshot))continue;
        snapshot=await storage.get(storageKey);
        if(!matchesKey(storageKey,snapshot)||!validateExecutionSnapshot(snapshot).ok||expired(snapshot,at))continue;
      }
      if(scope&&snapshot.execution.clientId!==scope)continue;
      if(!includeSettled&&SETTLED.has(snapshot.execution.status)&&snapshot.execution.syncStatus==='clean')continue;
      out.push(expose(snapshot,at));
    }
    return out.sort((a,b)=>(parseDate(b.savedAt)||0)-(parseDate(a.savedAt)||0));
  }
  async function remove(executionId,expected){
    const storageKey=key(executionId),snapshot=expected&&observed.get(expected);
    return snapshot&&matchesKey(storageKey,snapshot)?removeExact(storageKey,snapshot):false;
  }
  async function purgeExpired(){const at=currentMs();let removed=0;for(const [storageKey,snapshot] of await storage.entries(ownerPrefix)){
    if(validBranch(storageKey,snapshot)){if(expired(snapshot.snapshot,at)&&await removeExact(storageKey,snapshot))removed+=1;continue;}
    if(!matchesKey(storageKey,snapshot))continue;const validation=validateExecutionSnapshot(snapshot);if(!validation.ok||expired(snapshot,at)){if(await removeExact(storageKey,snapshot))removed+=1;}
  }return removed;}
  async function clearOwner(){await storage.clear(ownerPrefix);}
  return Object.freeze({ownerId:owner,save,load,list,saveConflict,listConflicts,inspectConflicts,inspectClientConflicts,readConflictForMigration,remove,purgeExpired,clearOwner,isObserved:snapshot=>observed.has(snapshot)});
}
export function createMemoryExecutionRecoveryStore(options={}){return createExecutionRecoveryStore({...options,storage:createMemoryKeyValueStore()});}
export function createExecutionRecoveryCoordinator({store,commandBus,isOnline=()=>globalThis.navigator?.onLine!==false,getActiveContext=()=>null,isCurrentOwner=()=>true,canReviewConflict=null,getDetachedReviewScope=null,canReviewDetachedConflict=null,onReconcileError=()=>{}}={}){
  if(!store?.save||!store?.load||!store?.list||!store?.remove)throw new Error('M26_RECOVERY_STORE_REQUIRED');
  // A live object may advance from its own durable observation, not from
  // whichever independent writer happens to be latest. Equal server revisions
  // do not prove common lineage (local drafts do not increment that revision).
  const lineage=new WeakMap(),persistTails=new WeakMap(),retiredSnapshots=new WeakSet(),conflictLineage=new WeakMap();
  function remember(execution,snapshot){
    if(execution&&snapshot&&store.isObserved?.(snapshot))lineage.set(execution,snapshot);
  }
  function sameExecution(a,b){return localEvidenceIsIncluded(a,b)&&localEvidenceIsIncluded(b,a);}
  function sameScope(a,b){return a?.id===b?.id&&a?.clientId===b?.clientId&&a?.sessionId===b?.sessionId;}
  async function archiveConflict(context,source){
    // Never turn a quarantined execution into the canonical writer, even if
    // the canonical checkpoint later disappears. Keep one CAS-protected copy
    // per live object; repeated autosaves do not create unbounded copies.
    if(!isCurrentOwner()||!sameScope(source,context.execution))return false;
    const previous=conflictLineage.get(source)??null;
    conflictLineage.set(source,previous);
    if(typeof store.saveConflict!=='function')return false;
    try{
      const saved=await store.saveConflict(context,previous);
      conflictLineage.set(source,saved);
      return isCurrentOwner();
    }catch{return false;}
  }
  async function rejectConflict(context,source){
    const error=new Error(CHECKPOINT_WRITE_CONFLICT);
    error.conflictPreserved=await archiveConflict(context,source);
    throw error;
  }
  async function saveOrdinary(context,source=context.execution){
    const input={...context,execution:sanitizeExecution(context.execution),session:clone(context.session)};
    const baseline=sanitizeExecution(source),evidence={...input,execution:clone(baseline),dirty:true};
    if(conflictLineage.has(source))return rejectConflict(evidence,source);
    let expected=lineage.get(source);
    if(!lineage.has(source)){
      expected=await store.load(input.execution.id);
      if(!isCurrentOwner())throw new Error('M26_RECOVERY_OWNER_RETIRED');
      if(!sameScope(source,baseline))throw new Error(CHECKPOINT_WRITE_CONFLICT);
      if(expected){
        // An identical restored execution can adopt its observation; a
        // different draft must not silently rebase over an existing record.
        if(!sameScope(expected.execution,baseline))throw new Error(CHECKPOINT_WRITE_CONFLICT);
        if(expected.execution?.recoveredAt)recoverExecutionTimers(baseline,parseDate(expected.execution.recoveredAt));
        if(!sameExecution(baseline,expected.execution)||!sameExecution(expected.session,input.session)||
          Number(expected.sessionRevision)!==Number(input.sessionRevision??0)||
          (expected.appointmentId||null)!==(input.appointmentId||null))return rejectConflict(evidence,source);
      }
    }
    if(!isCurrentOwner())throw new Error('M26_RECOVERY_OWNER_RETIRED');
    if(!sameScope(source,baseline))throw new Error(CHECKPOINT_WRITE_CONFLICT);
    try{
      const saved=await store.save(input,expected??null,{allowIndependentFallback:true});
      remember(source,saved);
      return saved;
    }catch(error){
      if(error?.message!==CHECKPOINT_WRITE_CONFLICT||!isCurrentOwner()||!sameScope(source,baseline))throw error;
      // A concurrent initial insertion may have won with a different scope.
      // Inspect only to reject mismatched identity, never to rebase a draft.
      let latest;
      try{latest=await store.load(input.execution.id);}catch{}
      if(!isCurrentOwner())throw new Error('M26_RECOVERY_OWNER_RETIRED');
      if(!sameScope(source,baseline)||(latest&&!sameScope(latest.execution,baseline)))throw error;
      return rejectConflict(evidence,source);
    }
  }
  function rememberRecovered(snapshot){
    if(snapshot?.execution&&retiredSnapshots.has(snapshot))lineage.set(snapshot.execution,null);
    else remember(snapshot?.execution,snapshot);
    return snapshot;
  }
  // A live execution is mutable even when its object identity is unchanged.
  // Capture its evidence before the first await, and never project a durable
  // completion onto a different or subsequently edited execution.
  function captureLive(context){
    const execution=context?.execution;
    if(!execution)return null;
    const wasActive=activeContext()?.execution===execution;
    const baseline=sanitizeExecution(execution);
    return {handled:false,projected:false,read:()=>isCurrentOwner()&&context.execution===execution&&
      execution.id===baseline.id&&execution.sessionId===baseline.sessionId&&execution.clientId===baseline.clientId&&
      (!wasActive||activeContext()?.execution===execution)?execution:null,baseline};
  }
  function liveChanged(live){
    if(!live)return false;
    const current=live.read();
    return !current||!localEvidenceIsIncluded(live.baseline,current)||!localEvidenceIsIncluded(current,live.baseline);
  }
  async function preserveConcurrentEvidence(snapshot,live,expected=snapshot){
    const current=live.read();
    if(!current)return snapshot;
    current.syncStatus='conflict';
    current.lastSyncError=COMPLETION_EVIDENCE_CONFLICT;
    const execution=clone(current),conflict={...clone(snapshot),execution,dirty:true};
    try{
      const saved=await store.save({execution,session:snapshot.session,appointmentId:snapshot.appointmentId||null,sessionRevision:snapshot.sessionRevision,dirty:true},expected);
      if(lineage.get(current)===snapshot||lineage.get(current)===expected)remember(current,saved);
      return saved;
    }catch(error){
      if(error?.message===CHECKPOINT_WRITE_CONFLICT&&live.read()===current)await archiveConflict({execution,session:snapshot.session,appointmentId:snapshot.appointmentId||null,sessionRevision:snapshot.sessionRevision,dirty:true},current);
      try{onReconcileError(error);}catch{}return conflict;
    }
  }
  async function checkpointWriteConflict(snapshot,live){
    // A different writer won. Do not retry with its new baseline or merge
    // incompatible repetitions, and never consume the old completion ACK.
    let latest=null;
    if(isCurrentOwner())try{latest=await store.load(snapshot.execution.id);}catch(error){try{onReconcileError(error);}catch{}}
    const scoped=isCurrentOwner()&&latest?.execution?.id===snapshot.execution.id&&latest.execution.sessionId===snapshot.execution.sessionId&&latest.execution.clientId===snapshot.execution.clientId&&latest.ownerId===snapshot.ownerId;
    const result=clone(scoped?latest:snapshot);
    result.dirty=true;result.execution.syncStatus='conflict';result.execution.lastSyncError=COMPLETION_EVIDENCE_CONFLICT;
    if(live){
      const current=live.read();
      if(current&&sameScope(current,snapshot.execution))await archiveConflict({execution:sanitizeExecution(current),session:snapshot.session,appointmentId:snapshot.appointmentId||null,sessionRevision:snapshot.sessionRevision,dirty:true},current);
      live.projected=applyRecoveredCompletion({execution:live.read()},result);
    }
    return result;
  }
  async function overlayDurableCompletion(snapshot,live=null){
    if(!isCurrentOwner()||!snapshot?.execution||snapshot.execution.status==='cancelled'||!commandBus?.recoverExecutionCompletion)return snapshot;
    try{
      const recovered=await commandBus.recoverExecutionCompletion(snapshot.execution.id);
      if(!isCurrentOwner()||!recovered)return snapshot;
      const operation=recovered.operation,patch=recovered.patch;
      const operationStatus=String(operation?.status||'').toLowerCase();
      if(!['pending','conflict','rejected','ack'].includes(operationStatus))return snapshot;
      if(
        patch?.id!==snapshot.execution.id||
        patch?.sessionId!==snapshot.execution.sessionId||
        patch?.clientId!==snapshot.execution.clientId||
        operation?.operationId!==snapshot.execution.id||
        patch?.status!=='completed'
      )return snapshot;
      if(live){
        live.handled=true;
        if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live);
      }
      // The durable command proves what was submitted, not that it contains
      // every result subsequently recorded in another local recovery copy.
      // Finalization intentionally omits transient form drafts; compare the
      // committed evidence, and keep both sources when they diverge.
      if(hasPreparationObservations(snapshot.execution)||hasPreparationObservations(patch)||!remotePreservesLocalEvidence(snapshot.execution,patch,{includeDrafts:false})){
        const execution={...clone(snapshot.execution),syncStatus:'conflict',lastSyncError:COMPLETION_EVIDENCE_CONFLICT};
        const conflict={...clone(snapshot),execution,dirty:true};
        try{
          const saved=await store.save({execution,session:snapshot.session,appointmentId:snapshot.appointmentId||null,sessionRevision:snapshot.sessionRevision,dirty:true},snapshot);
          if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live,saved);
          if(live){const current=live.read();if(lineage.get(current)===snapshot)remember(current,saved);live.projected=applyRecoveredCompletion({execution:current},saved);}
          return saved;
        }catch(error){
          try{onReconcileError(error);}catch{}
          if(error?.message===CHECKPOINT_WRITE_CONFLICT)return checkpointWriteConflict(snapshot,live);
          // Never turn a conflicting completion into a clean ACK merely
          // because writing the conflict marker failed. The old copy remains.
          if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live);
          if(live)live.projected=applyRecoveredCompletion({execution:live.read()},conflict);
          return conflict;
        }
      }
      const syncStatus=operationStatus==='ack'?'clean':operationStatus;
      const nextExecution={
        ...clone(patch),
        revision:Math.max(Number(patch.revision||0),Number(snapshot.execution.revision||0)),
        syncStatus,
        pendingOperationIds:operationStatus==='pending'?[operation.operationId]:[],
        lastSyncError:['conflict','rejected'].includes(operationStatus)?(operation.errorCode||operationStatus.toUpperCase()):(operationStatus==='pending'?(operation.errorCode||null):null),
        recoveredAt:safeIso(),
      };
      const candidate={...clone(snapshot),execution:nextExecution,dirty:syncStatus!=='clean',savedAt:safeIso()};
      const validation=validateExecutionSnapshot(candidate);
      if(!validation.ok)throw new Error(`M26_RECOVERY_DURABLE_COMPLETION_INVALID:${validation.errors.join(',')}`);
      const saved=await store.save({
        execution:nextExecution,
        session:snapshot.session,
        appointmentId:snapshot.appointmentId||null,
        sessionRevision:finiteInteger(snapshot.sessionRevision??snapshot.session?.revision??0,{min:0})??0,
        dirty:syncStatus!=='clean',
      },snapshot);
      if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live,saved);
      if(!isCurrentOwner())return saved;
      if(operationStatus==='ack'&&commandBus?.settleExecutionCompletion){
        const settled=await commandBus.settleExecutionCompletion(operation.operationId);
        if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live,saved);
        if(!isCurrentOwner())return saved;
        const removed=settled?await store.remove(nextExecution.id,saved):false;
        if(liveChanged(live))return preserveConcurrentEvidence(snapshot,live,removed?null:saved);
        if(settled&&!removed)return checkpointWriteConflict(snapshot,live);
        if(removed){
          retiredSnapshots.add(saved);
          if(live&&lineage.get(live.read())===snapshot)lineage.set(live.read(),null);
        }
      }
      if(live){const current=live.read();if(lineage.get(current)===snapshot)remember(current,saved);live.projected=applyRecoveredCompletion({execution:current},saved);}
      return saved;
    }catch(error){
      try{onReconcileError(error);}catch{}
      if(error?.message===CHECKPOINT_WRITE_CONFLICT)return checkpointWriteConflict(snapshot,live);
      if(live?.handled&&liveChanged(live))return preserveConcurrentEvidence(snapshot,live);
      return snapshot;
    }
  }
  function applyRecoveredCompletion(context,snapshot){
    if(!context?.execution||!snapshot?.execution)return false;
    if(snapshot.execution.id!==context.execution.id||snapshot.execution.sessionId!==context.execution.sessionId||snapshot.execution.clientId!==context.execution.clientId||context.execution.status==='cancelled')return false;
    if(snapshot.execution.lastSyncError===COMPLETION_EVIDENCE_CONFLICT&&snapshot.execution.syncStatus==='conflict'){
      // Preserve the live evidence too: it may have changed during recovery.
      context.execution.syncStatus='conflict';
      context.execution.lastSyncError=COMPLETION_EVIDENCE_CONFLICT;
      return true;
    }
    if(snapshot.execution.status!=='completed')return false;
    Object.assign(context.execution,clone(snapshot.execution));
    return true;
  }
  async function recoveredList(options={}){
    const includeSettled=options?.includeSettled===true;
    const snapshots=await store.list({...options,includeSettled:true}),out=[];
    for(const snapshot of snapshots){
      const recovered=await overlayDurableCompletion(snapshot);
      if(!recovered)continue;
      if(!includeSettled&&SETTLED.has(recovered.execution?.status)&&recovered.execution?.syncStatus==='clean')continue;
      out.push(rememberRecovered(recovered));
    }
    return out.sort((a,b)=>(parseDate(b?.savedAt)||0)-(parseDate(a?.savedAt)||0));
  }
  function activeContext(){
    try{return getActiveContext?.()||null;}
    catch(error){try{onReconcileError(error);}catch{}return null;}
  }
  function contextStillActive(context,execution){
    return Boolean(context&&execution&&activeContext()===context&&context.execution===execution);
  }
  async function reconcileActiveContext(syncResult,context,execution){
    if(!isCurrentOwner()||conflictLineage.has(execution)||!context?.session||!contextStillActive(context,execution))return false;
    const completionOperationId=cleanId(context.execution.id);
    const durableCompletionPending=arrSyncIds(context.execution.pendingOperationIds).includes(completionOperationId)&&typeof commandBus?.recoverExecutionCompletion==='function';
    if(durableCompletionPending){
      try{
        const live=captureLive(context);
        const checkpoint=await saveOrdinary({
          execution:context.execution,
          session:context.session,
          appointmentId:context.appointmentId||null,
          sessionRevision:finiteInteger(context.sessionRevision??context.session?.revision??0,{min:0})??0,
          dirty:true,
        });
        await overlayDurableCompletion(checkpoint,live);
        if(!contextStillActive(context,execution))return false;
        if(live.handled){
          if(!live.projected||context.execution.lastSyncError===COMPLETION_EVIDENCE_CONFLICT)return live.projected;
          const completionResult=(Array.isArray(syncResult?.results)?syncResult.results:[]).find((item)=>syncOperationId(item)===completionOperationId);
          const confirmedRevision=syncRevision(completionResult);
          if(confirmedRevision!==null)context.execution.revision=Math.max(finiteInteger(context.execution.revision,{min:0})??0,confirmedRevision);
          return true;
        }
      }catch(error){
        try{onReconcileError(error);}catch{}
        if(error?.message===CHECKPOINT_WRITE_CONFLICT||error?.message==='M26_RECOVERY_OWNER_RETIRED')return false;
      }
    }
    if(!isCurrentOwner()||!contextStillActive(context,execution))return false;
    const nextExecution=clone(execution);
    const reconciliation=reconcileExecutionSyncResult(nextExecution,syncResult);
    if(!reconciliation.changed)return false;
    try{
      if(SETTLED.has(nextExecution.status)&&nextExecution.syncStatus==='clean'&&!hasPreparationObservations(nextExecution)){
        let checkpoint=await store.load(nextExecution.id);
        if(!isCurrentOwner()||!contextStillActive(context,execution))return false;
        if(checkpoint){
          const stored=clone(checkpoint.execution);
          reconcileExecutionSyncResult(stored,syncResult);
          if(hasPreparationObservations(stored)||stored.id!==nextExecution.id||stored.sessionId!==nextExecution.sessionId||stored.clientId!==nextExecution.clientId||
            stored.status!==nextExecution.status||stored.syncStatus!=='clean'||Number(stored.revision)>Number(nextExecution.revision)||
            !remotePreservesLocalEvidence(stored,nextExecution))return false;
        }
        if(durableCompletionPending){
          checkpoint=await saveOrdinary({
            execution:nextExecution,
            session:context.session,
            appointmentId:context.appointmentId||null,
            sessionRevision:finiteInteger(context.sessionRevision??context.session?.revision??0,{min:0})??0,
            dirty:false,
          },execution);
        }
        if(!contextStillActive(context,execution))return false;
        // Reconcile only acknowledged operation metadata, not an old full copy.
        reconcileExecutionSyncResult(execution,syncResult);
        if(!SETTLED.has(execution.status)||execution.syncStatus!=='clean'||hasPreparationObservations(execution))return true;
        if(durableCompletionPending&&typeof commandBus?.settleExecutionCompletion==='function')await commandBus.settleExecutionCompletion(nextExecution.id);
        if(!contextStillActive(context,execution)||!SETTLED.has(execution.status)||execution.syncStatus!=='clean'||hasPreparationObservations(execution))return true;
        const beforeRemoval=lineage.get(execution);
        const removed=await store.remove(nextExecution.id,checkpoint);
        if(removed&&lineage.get(execution)===beforeRemoval)lineage.set(execution,null);
        return true;
      }
      await saveOrdinary({
        execution:nextExecution,
        session:context.session,
        appointmentId:context.appointmentId||null,
        sessionRevision:finiteInteger(context.sessionRevision??context.session?.revision??0,{min:0})??0,
        dirty:nextExecution.syncStatus!=='clean',
      },execution);
      if(!contextStillActive(context,execution))return false;
      // The user may have recorded more work while the checkpoint was written.
      // Merge the ACK into the live object rather than replacing its results,
      // events, timers, draft fields or pending IDs with the older snapshot.
      const liveReconciliation=reconcileExecutionSyncResult(execution,syncResult);
      if(liveReconciliation.changed&&(!localEvidenceIsIncluded(execution,nextExecution)||!localEvidenceIsIncluded(nextExecution,execution))){
        // The durable copy was created before the await. Persist the merged
        // state as well, using the existing store and preserving new work.
        await saveOrdinary({
          execution,
          session:context.session,
          appointmentId:context.appointmentId||null,
          sessionRevision:finiteInteger(context.sessionRevision??context.session?.revision??0,{min:0})??0,
          dirty:execution.syncStatus!=='clean',
        });
      }
      return true;
    }catch(error){
      try{onReconcileError(error);}catch{}
      return false;
    }
  }
  // A review is not a restore: never call the command bus, adopt a branch,
  // consume an ACK or return its raw feedback/results to the view.
  function reviewLease(context){
    const execution=context?.execution,session=context?.session;
    if(!execution||!session||typeof canReviewConflict!=='function')return null;
    const scope={clientId:cleanId(execution.clientId),sessionId:cleanId(execution.sessionId),executionId:cleanId(execution.id)};
    if(Object.values(scope).some(value=>!value)||context.session?.id!==scope.sessionId)return null;
    const inScope=()=>isCurrentOwner()&&activeContext()===context&&context.execution===execution&&
      execution.id===scope.executionId&&execution.clientId===scope.clientId&&execution.sessionId===scope.sessionId&&
      context.session===session&&context.session?.id===scope.sessionId;
    if(!inScope())return null;
    const authorization=canReviewConflict(context);
    if(authorization!==true&&(typeof authorization!=='string'||!authorization))return null;
    const current=()=>inScope()&&canReviewConflict(context)===authorization;
    return current()?{scope,current}:null;
  }
  async function reviewConflicts(){
    const lease=reviewLease(activeContext());
    if(!lease||typeof store.inspectConflicts!=='function')throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    const {scope,current}=lease;
    const {canonical,rows}=await store.inspectConflicts(scope);
    if(!current())throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    const matches=snapshot=>snapshot?.ownerId===store.ownerId&&validateExecutionSnapshot(snapshot).ok&&
      snapshot.execution.id===scope.executionId&&snapshot.execution.clientId===scope.clientId&&snapshot.execution.sessionId===scope.sessionId;
    if(canonical&&!matches(canonical))throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    if(!current()||!Array.isArray(rows)||rows.some(row=>!matches(row?.snapshot)))throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    const countResults=execution=>execution?.results&&typeof execution.results==='object'?Object.keys(execution.results).length:0;
    const copies=rows.map(({snapshot})=>({recordedResults:countResults(snapshot.execution),
      // Compare the complete persisted execution and prescription, not just
      // selected metrics. Ignore only envelope metadata (save time/dirty).
      differs:canonical?!sameExecution(snapshot.execution,canonical.execution)||
        snapshot.appointmentId!==canonical.appointmentId||snapshot.sessionRevision!==canonical.sessionRevision||
        !sameExecution(snapshot.session,canonical.session):null}));
    return {canonicalAvailable:Boolean(canonical),canonicalResults:canonical?countResults(canonical.execution):null,copies};
  }
  async function reviewDetachedConflicts(){
    const scope=getDetachedReviewScope?.();
    const clientId=scope?.clientId,role=scope?.role;
    const current=()=>{
      if(!isCurrentOwner()||activeContext())return false;
      const latest=getDetachedReviewScope?.();
      return latest?.clientId===clientId&&latest?.role===role;
    };
    if(!cleanId(clientId)||!['client','coach'].includes(role)||!current()||
      typeof canReviewDetachedConflict!=='function'||typeof store.inspectClientConflicts!=='function')
      throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    const rows=await store.inspectClientConflicts({clientId});
    if(!current()||!Array.isArray(rows))throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    // Never expose branch IDs, raw results or even the existence of archives
    // for a session whose current prescription or access is no longer valid.
    const allowed=rows.filter(snapshot=>snapshot?.ownerId===store.ownerId&&
      validateExecutionSnapshot(snapshot).ok&&snapshot.execution.clientId===clientId&&
      canReviewDetachedConflict(snapshot)===role);
    if(!current())throw new Error('M26_RECOVERY_REVIEW_UNAVAILABLE');
    return {copies:allowed.length,sessions:new Set(allowed.map(snapshot=>snapshot.execution.sessionId)).size};
  }
  return Object.freeze({
    async persist(context){
      if(!isCurrentOwner())throw new Error('M26_RECOVERY_OWNER_RETIRED');
      const execution=context?.execution;
      if(!execution)throw new Error('M26_RECOVERY_CONTEXT_REQUIRED');
      // Serialize ordinary calls for the same live object (autosave/lifecycle).
      // Different workspaces still compete through the atomic storage CAS.
      const pending=(persistTails.get(execution)||Promise.resolve()).catch(()=>{}).then(async()=>{
        if(!isCurrentOwner())throw new Error('M26_RECOVERY_OWNER_RETIRED');
        if(context.execution!==execution)throw new Error(CHECKPOINT_WRITE_CONFLICT);
        const live=captureLive(context);
        const saved=await saveOrdinary({...context,dirty:execution.syncStatus!=='clean'});
        return overlayDurableCompletion(saved,live);
      });
      persistTails.set(execution,pending);
      try{return await pending;}finally{if(persistTails.get(execution)===pending)persistTails.delete(execution);}
    },
    async recover(executionId){return rememberRecovered(await overlayDurableCompletion(await store.load(executionId)));},
    async list(options={}){return recoveredList(options);},
    reviewConflicts,reviewDetachedConflicts,
    async listConflicts(options={}){
      // The production coordinator has an explicit active-workspace gate;
      // raw archives are not a general client-history endpoint.
      if(canReviewConflict){
        const lease=reviewLease(activeContext());
        if(!lease||options.clientId!==lease.scope.clientId||options.sessionId!==lease.scope.sessionId||options.executionId!==lease.scope.executionId)return [];
        const inspection=await store.inspectConflicts?.(lease.scope);
        return lease.current()?inspection?.rows||[]:[];
      }
      if(!isCurrentOwner()||!cleanId(options.clientId))return [];
      const copies=await store.listConflicts?.(options)||[];
      return isCurrentOwner()?copies:[];
    },
    async latest(options={}){return (await recoveredList(options))[0]||null;},
    async purgeExpired(){return store.purgeExpired?.()||0;},
    async settle(execution){
      if(!isCurrentOwner()||conflictLineage.has(execution)||!SETTLED.has(execution?.status)||execution?.syncStatus!=='clean'||hasPreparationObservations(execution))return;
      const live=captureLive({execution});
      try{
        const checkpoint=await store.load(execution.id);
        if(liveChanged(live))return;
        // A clean UI object is not authority to delete a divergent or dirty
        // durable copy, even when its execution ID is the same.
        if(checkpoint&&(hasPreparationObservations(checkpoint.execution)||checkpoint.execution.status!==execution.status||checkpoint.execution.syncStatus!=='clean'||
          checkpoint.execution.id!==execution.id||checkpoint.execution.clientId!==execution.clientId||checkpoint.execution.sessionId!==execution.sessionId||
          Number(checkpoint.execution.revision)>Number(execution.revision)||arrSyncIds(checkpoint.execution.pendingOperationIds).length||
          !remotePreservesLocalEvidence(checkpoint.execution,execution)))return;
        if(commandBus?.settleExecutionCompletion)await commandBus.settleExecutionCompletion(execution.id);
        if(liveChanged(live)||!checkpoint)return;
        const beforeRemoval=lineage.get(execution);
        const removed=await store.remove(execution.id,checkpoint);
        if(removed&&lineage.get(execution)===beforeRemoval)lineage.set(execution,null);
        if(liveChanged(live))await preserveConcurrentEvidence(checkpoint,live,removed?null:checkpoint);
      }catch(error){try{onReconcileError(error);}catch{}}
    },
    async synchronize(){
      if(!isOnline())return {online:false,attempted:0,results:[]};
      if(!isCurrentOwner()||!commandBus?.flushPending)return {online:true,attempted:0,results:[]};
      const context=activeContext();
      const execution=context?.execution;
      const result=await commandBus.flushPending();
      await reconcileActiveContext(result,context,execution);
      return result;
    },
  });
}
