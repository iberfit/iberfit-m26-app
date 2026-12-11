// EX34 · Opt-in encrypted ordinary workout conflict archive. Not mounted to
// the player. Reuses U60 owner leases and U45 atomic ciphertext storage.
// One bounded encrypted manifest avoids non-atomic index/record updates.
// Never retires legacy data, promotes a branch, or falls back to plaintext.
import {validateExecutionSnapshot} from './session-recovery.js';
import {createOccurrenceOwnerKeyVault} from './occurrence-owner-key.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const PROJECT=/^[a-z0-9]{20}$/u;
const MAX_BYTES=524288,MAX_BRANCHES=32;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const fail=reason=>{throw new Error('EX34_'+reason);};
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const b64=bytes=>{
  const a=new Uint8Array(bytes);let s='';
  for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));
  return btoa(s);
};
function unb64(value){
  if(typeof value!=='string'||value.length>MAX_BYTES*2||!/^[A-Za-z0-9+/]*={0,2}$/u.test(value))fail('CIPHERTEXT_INVALID');
  try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}catch{fail('CIPHERTEXT_INVALID');}
}
// Do not silently discard undefined, sparse arrays, dates, nonfinite values,
// cycles or other non-JSON evidence during a future migration.
function jsonData(value,depth=0){
  if(depth>40)fail('SNAPSHOT_NOT_JSON');
  if(value===null||typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)&&!Object.is(value,-0)))return;
  if(!value||typeof value!=='object')fail('SNAPSHOT_NOT_JSON');
  if(Array.isArray(value)){
    if(Reflect.ownKeys(value).length!==value.length+1)fail('SNAPSHOT_NOT_JSON');
    for(let i=0;i<value.length;i++){
      const d=Object.getOwnPropertyDescriptor(value,String(i));
      if(!d||!Object.hasOwn(d,'value'))fail('SNAPSHOT_NOT_JSON');
      jsonData(d.value,depth+1);
    }
  }else{
    if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)fail('SNAPSHOT_NOT_JSON');
    for(const k of Reflect.ownKeys(value)){
      const d=Object.getOwnPropertyDescriptor(value,k);
      if(typeof k!=='string'||!d.enumerable||!Object.hasOwn(d,'value')||k==='toJSON')fail('SNAPSHOT_NOT_JSON');
      jsonData(d.value,depth+1);
    }
  }
}
const archiveScope=(ownerId,projectRef)=>`IBERFIT|EX34|ordinary-recovery-archive|v1|${projectRef}|${ownerId}`;
const archiveLocation=async(cryptoImpl,scope)=>'m26:occurrence:v1:'+Array.from(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',encoder.encode(scope))),b=>b.toString(16).padStart(2,'0')).join('');
// Opt-in privacy adapter. No decryption required to detect encrypted local
// evidence. Only an explicitly inspected exact ciphertext may be removed.
// Must be mounted with the authenticated owner lifecycle, never with a client ID.
export function createEncryptedRecoveryArchivePrivacy({ownerId,projectRef,store,isCurrentOwner,cryptoImpl=globalThis.crypto}={}){
  if(typeof ownerId!=='string'||!UUID.test(ownerId)||typeof projectRef!=='string'||!PROJECT.test(projectRef)||
    store?.capability!=='persistent-owner-isolated-atomic'||typeof store.get!=='function'||typeof store.deleteIfEqual!=='function'||
    typeof isCurrentOwner!=='function'||!cryptoImpl?.subtle?.digest)fail('PRIVACY_DEPENDENCIES_REQUIRED');
  const scope=Object.freeze({ownerId,projectRef});let observation=null,generation=0;
  const check=()=>{if(isCurrentOwner(scope)!==true)fail('PRIVACY_OWNER_RETIRED');};
  const location=()=>archiveLocation(cryptoImpl,archiveScope(ownerId,projectRef));
  const read=async name=>{const value=await store.get(name);check();
    if(value===null||value===undefined)return null;
    if(typeof value!=='string'||value.length<30||value.length>1048576)fail('PRIVACY_RECORD_INVALID');
    return value;
  };
  async function inspectPending(){
    const epoch=++generation;observation=null;check();const name=await location();check();
    const tag=await read(name);if(epoch!==generation)fail('PRIVACY_OBSERVATION_RETIRED');
    observation={name,tag};return Object.freeze({present:tag!==null,countKnown:tag===null});
  }
  async function clearOwner(){
    const seen=observation;observation=null;const epoch=++generation;check();
    if(!seen)return false;
    const current=await read(seen.name);if(epoch!==generation||current!==seen.tag)return false;
    if(current!==null){check();if(await store.deleteIfEqual(seen.name,current)!==true)return false;check();}
    const remaining=await read(seen.name);return epoch===generation&&remaining===null;
  }
  return Object.freeze({inspectPending,clearOwner});
}
export function createEncryptedRecoveryArchive({ownerId,projectRef,store,vault,isAuthorized,cryptoImpl=globalThis.crypto}={}){
  if(typeof ownerId!=='string'||!UUID.test(ownerId)||typeof projectRef!=='string'||!PROJECT.test(projectRef)||
    store?.capability!=='persistent-owner-isolated-atomic'||!['get','putIfAbsent','replaceIfEqual'].every(k=>typeof store[k]==='function')||
    typeof vault?.acquireRecoveryLease!=='function'||typeof isAuthorized!=='function'||
    !cryptoImpl?.subtle?.digest||!cryptoImpl?.subtle?.encrypt||!cryptoImpl?.subtle?.decrypt||!cryptoImpl?.getRandomValues)fail('DEPENDENCIES_REQUIRED');
  const scope=archiveScope(ownerId,projectRef);
  const aad=encoder.encode(scope);
  const location=()=>archiveLocation(cryptoImpl,scope);
  function guard(clientId,lease){
    if(!validId(clientId)||isAuthorized(Object.freeze({ownerId,projectRef,clientId}))!==true)fail('ACCESS_RETIRED');
    if(!lease?.isCurrent?.())fail('KEY_RETIRED');
  }
  function begin(clientId){
    if(!validId(clientId))fail('SCOPE_INVALID');
    const lease=vault.acquireRecoveryLease({ownerId,projectRef});
    const k=lease?.key;
    if(k?.algorithm?.name!=='AES-GCM'||k.algorithm.length!==256||k.extractable!==false||!k.usages?.includes('encrypt')||!k.usages?.includes('decrypt'))fail('KEY_INVALID');
    guard(clientId,lease);return lease;
  }
  function validateBranch(record){
    if(!record||Object.keys(record).length!==2||typeof record.branchId!=='string'||!UUID.test(record.branchId)||
      record.snapshot?.ownerId!==ownerId||!validId(record.snapshot?.execution?.clientId)||!validateExecutionSnapshot(record.snapshot).ok)fail('BRANCH_INVALID');
  }
  async function readManifest(name,clientId,lease){
    const tag=await store.get(name);guard(clientId,lease);
    if(tag===null||tag===undefined)return {tag:null,branches:[]};
    if(typeof tag!=='string'||tag.length>MAX_BYTES*2)fail('CIPHERTEXT_INVALID');
    let wrapper;try{wrapper=JSON.parse(tag);}catch{fail('CIPHERTEXT_INVALID');}
    if(wrapper?.v!==1)fail('CIPHERTEXT_INVALID');
    const iv=unb64(wrapper.iv),cipher=unb64(wrapper.data);
    if(iv.length!==12||cipher.length<16)fail('CIPHERTEXT_INVALID');
    let plain;try{plain=await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},lease.key,cipher);}catch{fail('AUTHENTICATION_FAILED');}
    guard(clientId,lease);
    if(plain.byteLength>MAX_BYTES)fail('CAPACITY_EXCEEDED');
    let manifest;try{manifest=JSON.parse(decoder.decode(plain));}catch{fail('MANIFEST_INVALID');}
    if(manifest?.v!==1||manifest.scope!==scope||!Array.isArray(manifest.branches)||manifest.branches.length>MAX_BRANCHES)fail('MANIFEST_INVALID');
    const ids=new Set();for(const record of manifest.branches){validateBranch(record);if(ids.has(record.branchId))fail('MANIFEST_INVALID');ids.add(record.branchId);}
    return {tag,branches:manifest.branches};
  }
  async function listBranches({clientId}={}){
    const lease=begin(clientId),name=await location();guard(clientId,lease);
    const {branches}=await readManifest(name,clientId,lease);guard(clientId,lease);
    return structuredClone(branches.filter(b=>b.snapshot.execution.clientId===clientId));
  }
  async function archiveWithLease(clientId,record,lease,check=()=>guard(clientId,lease)){
    check();
    jsonData(record);validateBranch(record);
    const captured=JSON.parse(JSON.stringify(record));validateBranch(captured);
    if(captured.snapshot.execution.clientId!==clientId)fail('BRANCH_INVALID');
    const name=await location();check();
    const {tag,branches}=await readManifest(name,clientId,lease);check();
    const prior=branches.find(b=>b.branchId===captured.branchId);
    if(prior){
      if(JSON.stringify(prior)!==JSON.stringify(captured))fail('BRANCH_CONFLICT');
      return {verified:true,alreadyPresent:true};
    }
    if(branches.length>=MAX_BRANCHES)fail('CAPACITY_EXCEEDED');
    const next=[...branches,captured];
    const plain=encoder.encode(JSON.stringify({v:1,scope,branches:next}));
    if(plain.byteLength>MAX_BYTES)fail('CAPACITY_EXCEEDED');
    const iv=cryptoImpl.getRandomValues(new Uint8Array(12));
    const encrypted=await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},lease.key,plain);
    check();
    const ciphertext=JSON.stringify({v:1,iv:b64(iv),data:b64(encrypted)});
    const won=tag===null?await store.putIfAbsent(name,ciphertext):await store.replaceIfEqual(name,tag,ciphertext);
    check();
    if(won!==true)fail('CAS_CONFLICT');
    const confirmed=await readManifest(name,clientId,lease);check();
    if(confirmed.tag!==ciphertext||JSON.stringify(confirmed.branches)!==JSON.stringify(next))fail('PERSISTENCE_UNVERIFIED');
    return {verified:true,alreadyPresent:false};
  }
  async function archiveBranch({clientId,record}={}){
    return archiveWithLease(clientId,record,begin(clientId));
  }
  // Copy-only migration. No removal, promotion, command replay or plaintext
  // fallback. Verification of two separate stores is not a distributed CAS.
  async function copyLegacyBranch({source,clientId,sessionId,executionId,branchId,isCurrentContext,canCopySnapshot}={}){
    if(source?.ownerId!==ownerId||typeof source?.readConflictForMigration!=='function'||
      !validId(sessionId)||!validId(executionId)||typeof branchId!=='string'||!UUID.test(branchId)||
      typeof isCurrentContext!=='function'||typeof canCopySnapshot!=='function')fail('MIGRATION_SCOPE_INVALID');
    const lease=begin(clientId),request=Object.freeze({clientId,sessionId,executionId,branchId});
    const check=()=>{
      guard(clientId,lease);
      if(isCurrentContext(request)!==true)fail('MIGRATION_CONTEXT_RETIRED');
    };
    const readSource=async()=>{
      check();const record=await source.readConflictForMigration(request);check();
      if(!record)fail('MIGRATION_SOURCE_UNAVAILABLE');
      jsonData(record);validateBranch(record);
      const exact=JSON.parse(JSON.stringify(record));validateBranch(exact);
      const e=exact.snapshot.execution;
      if(exact.branchId!==branchId||e.clientId!==clientId||e.sessionId!==sessionId||e.id!==executionId)fail('MIGRATION_SCOPE_INVALID');
      if(canCopySnapshot(structuredClone(exact.snapshot))!==true)fail('MIGRATION_NOT_AUTHORIZED');
      check();return exact;
    };
    const original=await readSource();check();
    const authorized=()=>{check();if(canCopySnapshot(structuredClone(original.snapshot))!==true)fail('MIGRATION_NOT_AUTHORIZED');check();};
    const copied=await archiveWithLease(clientId,original,lease,authorized);authorized();
    const name=await location();authorized();
    const {branches}=await readManifest(name,clientId,lease);authorized();
    if(!branches.some(b=>JSON.stringify(b)===JSON.stringify(original)))fail('PERSISTENCE_UNVERIFIED');
    const current=await readSource();authorized();
    if(JSON.stringify(current)!==JSON.stringify(original))fail('MIGRATION_SOURCE_CHANGED');
    return Object.freeze({verified:true,alreadyPresent:copied.alreadyPresent,sourceRetained:true});
  }
  return Object.freeze({capability:'encrypted-recovery-archive-opt-in',listBranches,archiveBranch,copyLegacyBranch});
}

// EX36 · Explicit one-shot protected review. A private U60 instance is used
// for each request, never the active dated-workout vault. The mount must
// supply a fresh identity/workspace epoch (also on A→B→A), current session
// authorization and call cancel/destroy on navigation, logout or suspension.
// No phrase, key, plaintext snapshot or summary is retained after the request.
export function createProtectedRecoveryReview({ownerId,projectRef,store,getScope,canReviewSnapshot,cryptoImpl=globalThis.crypto}={}){
  const reject=code=>{throw new Error('EX36_'+code);};
  if(typeof ownerId!=='string'||!UUID.test(ownerId)||typeof projectRef!=='string'||!PROJECT.test(projectRef)||
    typeof getScope!=='function'||typeof canReviewSnapshot!=='function'||
    store?.capability!=='persistent-owner-isolated-atomic'||!['get','putIfAbsent','replaceIfEqual'].every(k=>typeof store[k]==='function'))reject('DEPENDENCIES_REQUIRED');
  let active=null,disposed=false;
  function readScope(){
    const s=getScope();
    if(s?.ownerId!==ownerId||s?.projectRef!==projectRef||!validId(s.clientId)||
      !['client','coach'].includes(s.role)||!validId(s.epoch))reject('ACCESS_RETIRED');
    return Object.freeze({ownerId,projectRef,clientId:s.clientId,role:s.role,epoch:s.epoch});
  }
  function current(request){
    if(disposed||active!==request)return false;
    try{const latest=readScope();return !disposed&&active===request&&latest.clientId===request.scope.clientId&&latest.role===request.scope.role&&latest.epoch===request.scope.epoch;}catch{return false;}
  }
  function cancel(){const request=active;active=null;request?.vault.destroy();}
  function destroy(){disposed=true;cancel();}
  async function review(phrase){
    if(disposed)reject('RETIRED');
    if(active)reject('BUSY');
    if(typeof phrase!=='string'||phrase.length<16||phrase.length>256)reject('PHRASE_REQUIRED');
    let scope;try{scope=readScope();}catch{reject('ACCESS_RETIRED');}
    const vault=createOccurrenceOwnerKeyVault({ownerId,projectRef,cryptoImpl});
    const request={scope,vault};active=request;
    const guard=()=>{if(!current(request))reject('ACCESS_RETIRED');};
    try{
      guard();
      const unlocking=vault.unlock(phrase);phrase=null;
      await unlocking;guard();
      const archive=createEncryptedRecoveryArchive({ownerId,projectRef,store,vault,cryptoImpl,
        isAuthorized:s=>current(request)&&s.ownerId===ownerId&&s.projectRef===projectRef&&s.clientId===scope.clientId});
      const rows=await archive.listBranches({clientId:scope.clientId});guard();
      const allowed=[];
      for(const {snapshot} of rows){
        guard();
        // A current prescription/session check is mandatory, including when
        // the owner is allowed to view the client but not a retired session.
        if(canReviewSnapshot(structuredClone(snapshot),scope)===true)allowed.push(snapshot);
        guard();
      }
      const result=Object.freeze({status:allowed.length?'available':'empty',copies:allowed.length,
        sessions:new Set(allowed.map(s=>s.execution.sessionId)).size});
      guard();return result;
    }catch{
      // Do not expose crypto/storage exceptions, IDs or sensitive input.
      if(!current(request))reject('ACCESS_RETIRED');
      reject('REVIEW_UNAVAILABLE');
    }finally{
      phrase=null;vault.destroy();if(active===request)active=null;
    }
  }
  return Object.freeze({review,cancel,destroy,status:()=>disposed?'retired':active?'busy':'locked'});
}


// EX92C · staged ordinary command journal. Reuse EX34 crypto primitives,
// U60 owner lease and U45 atomic store. One slot per owner/project/client/
// session (NOT execution): a new execution ID cannot bypass pending start.
// No network, automatic replay, retirement or runtime activation.
const ORDINARY_TRANSITIONS=new Set(['EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR','EJECUCION_PAUSAR','EJECUCION_REANUDAR','EJECUCION_CANCELAR']);
const journalFail=reason=>{throw new Error('EX92C_'+reason);};
const journalId=v=>typeof v==='string'&&UUID.test(v);
const journalObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function rejectJournalCredentials(value){
 if(!value||typeof value!=='object')return;
 for(const [name,entry] of Object.entries(value)){
  if(/^(?:token|access[_-]?token|refresh[_-]?token|password|authorization|jwt|recovery[_-]?phrase|api[_-]?key)$/iu.test(name))journalFail('CREDENTIAL_FIELD');
  rejectJournalCredentials(entry);
 }
}
function validateOrdinaryJournalCommand(command,target){
 if(!journalObject(command)||!journalId(command.operationId)||command.clientId!==target.clientId||
   !Number.isSafeInteger(command.baseRevision)||command.baseRevision<1||command.baseRevision===Number.MAX_SAFE_INTEGER||
   !journalObject(command.payload))journalFail('COMMAND_INVALID');
 const start=command.type==='SESION_INICIAR';
 const p=command.payload;
 if(start){
  if(command.entityType!=='session'||command.entityId!==target.sessionId||!journalId(p.executionId)||
    p.preparationWriteVersion!==1||p.patch?.activeExecutionId!==p.executionId)journalFail('COMMAND_SCOPE_MISMATCH');
 }else{
  const snapshot=command.type==='EJECUCION_GUARDAR_PROGRESO'?p.progressSnapshot:p.patch;
  if(!ORDINARY_TRANSITIONS.has(command.type)||command.entityType!=='session_execution'||!journalId(command.entityId)||
    snapshot?.id!==command.entityId||snapshot.clientId!==target.clientId||snapshot.sessionId!==target.sessionId||
    snapshot.occurrenceId!=null||snapshot.revision!==command.baseRevision)journalFail('COMMAND_SCOPE_MISMATCH');
 }
 rejectJournalCredentials(command);
}
// EX93C replaces the unmounted EX92C per-session layout before any activation.
// A single owner/project ciphertext makes inventory and CAS updates atomic.
// Legacy staged slot keys are never deleted or silently imported.
const ordinaryManifestScope=(ownerId,projectRef)=>['IBERFIT','EX93C','ordinary-manifest','v1',projectRef,ownerId].join('|');
const ordinarySlot=target=>target.clientId+'|'+target.sessionId;
const ordinaryEntryLimit=32;
export function createStagedOrdinaryCommandJournal({certificationVersion=0,ownerId,projectRef,store,vault,getScope,cryptoImpl=globalThis.crypto}={}){
 if(certificationVersion!==1)return Object.freeze({enabled:false,readPending:async()=>journalFail('NOT_CERTIFIED'),writePending:async()=>journalFail('NOT_CERTIFIED')});
 if(!journalId(ownerId)||typeof projectRef!=='string'||!PROJECT.test(projectRef)||
   store?.capability!=='persistent-owner-isolated-atomic'||!['get','putIfAbsent','replaceIfEqual'].every(k=>typeof store[k]==='function')||
   typeof vault?.acquireRecoveryLease!=='function'||typeof getScope!=='function'||
   !cryptoImpl?.subtle?.digest||!cryptoImpl?.subtle?.encrypt||!cryptoImpl?.subtle?.decrypt||!cryptoImpl?.getRandomValues)journalFail('DEPENDENCIES_REQUIRED');
 const scope=ordinaryManifestScope(ownerId,projectRef),aad=encoder.encode(scope);
 function context(target){
  const s=getScope();
  if(s?.ownerId!==ownerId||s.projectRef!==projectRef||s.clientId!==target.clientId||s.sessionId!==target.sessionId||
    !['client','cliente','coach'].includes(s.role)||!validId(s.epoch)||s.authorized!==true)journalFail('ACCESS_RETIRED');
  return {role:s.role,epoch:s.epoch};
 }
 function begin(input){
  if(!journalId(input?.clientId)||!journalId(input?.sessionId))journalFail('SCOPE_INVALID');
  const target=Object.freeze({clientId:input.clientId,sessionId:input.sessionId});
  const before=context(target),lease=vault.acquireRecoveryLease({ownerId,projectRef});
  if(lease?.key?.algorithm?.name!=='AES-GCM'||lease.key.algorithm.length!==256||lease.key.extractable!==false||
    !lease.key.usages?.includes('encrypt')||!lease.key.usages?.includes('decrypt'))journalFail('KEY_INVALID');
  const guard=()=>{
   const after=context(target);
   if(before.role!==after.role||before.epoch!==after.epoch)journalFail('ACCESS_RETIRED');
   if(lease.isCurrent?.()!==true)journalFail('KEY_RETIRED');
  };
  guard();
  return {target,lease,guard};
 }
 async function locate(state){
  const name=await archiveLocation(cryptoImpl,scope);state.guard();
  const legacyScope=['IBERFIT','EX92C','ordinary-command','v1',projectRef,ownerId,state.target.clientId,state.target.sessionId].join('|');
  const legacyName=await archiveLocation(cryptoImpl,legacyScope);state.guard();
  const legacy=await store.get(legacyName);state.guard();
  if(legacy!=null)journalFail('LEGACY_STAGED_RECORD');
  return name;
 }
 async function readRecord(name,state){
  const {lease,guard}=state;
  const tag=await store.get(name);guard();
  if(tag==null)return {tag:null,entries:[]};
  if(typeof tag!=='string'||tag.length>MAX_BYTES*2)journalFail('CIPHERTEXT_INVALID');
  let wrapper;try{wrapper=JSON.parse(tag);}catch{journalFail('CIPHERTEXT_INVALID');}
  if(wrapper?.v!==1)journalFail('CIPHERTEXT_INVALID');
  const iv=unb64(wrapper.iv),cipher=unb64(wrapper.data);
  if(iv.length!==12||cipher.length<16)journalFail('CIPHERTEXT_INVALID');
  let plain;try{plain=await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},lease.key,cipher);}catch{journalFail('AUTHENTICATION_FAILED');}
  guard();
  if(plain.byteLength>MAX_BYTES)journalFail('CAPACITY_EXCEEDED');
  let record;try{record=JSON.parse(decoder.decode(plain));}catch{journalFail('RECORD_INVALID');}
  if(record?.v!==1||record.scope!==scope||!Array.isArray(record.entries)||record.entries.length<1||record.entries.length>ordinaryEntryLimit)journalFail('RECORD_INVALID');
  const seen=new Set(),operations=new Set();
  for(const entry of record.entries){
   if(!journalId(entry?.clientId)||!journalId(entry?.sessionId)||seen.has(ordinarySlot(entry)))journalFail('RECORD_INVALID');
   validateOrdinaryJournalCommand(entry.command,entry);
   if(operations.has(entry.command.operationId))journalFail('RECORD_INVALID');
   seen.add(ordinarySlot(entry));operations.add(entry.command.operationId);
  }
  return {tag,entries:record.entries};
 }
 async function readPending(target){
  const state=begin(target),name=await locate(state);state.guard();
  const record=await readRecord(name,state);state.guard();
  const entry=record.entries.find(e=>ordinarySlot(e)===ordinarySlot(state.target));
  return entry?structuredClone(entry.command):null;
 }
 async function writePending(target,command){
  const state=begin(target);
  jsonData(command);validateOrdinaryJournalCommand(command,state.target);
  const captured=JSON.parse(JSON.stringify(command));validateOrdinaryJournalCommand(captured,state.target);
  const name=await locate(state);state.guard();
  const prior=await readRecord(name,state);state.guard();
  const existing=prior.entries.find(e=>ordinarySlot(e)===ordinarySlot(state.target));
  if(existing){
   if(JSON.stringify(existing.command)!==JSON.stringify(captured))journalFail('PENDING_CONFLICT');
   return Object.freeze({verified:true,alreadyPresent:true});
  }
  if(prior.entries.some(e=>e.command.operationId===captured.operationId))journalFail('PENDING_CONFLICT');
  if(prior.entries.length>=ordinaryEntryLimit)journalFail('CAPACITY_EXCEEDED');
  const entries=[...prior.entries,{...state.target,command:captured}];
  const plain=encoder.encode(JSON.stringify({v:1,scope,entries}));
  if(plain.byteLength>MAX_BYTES)journalFail('CAPACITY_EXCEEDED');
  const iv=cryptoImpl.getRandomValues(new Uint8Array(12));
  const encrypted=await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},state.lease.key,plain);state.guard();
  const tag=JSON.stringify({v:1,iv:b64(iv),data:b64(encrypted)});
  const won=prior.tag===null?await store.putIfAbsent(name,tag):await store.replaceIfEqual(name,prior.tag,tag);state.guard();
  if(won!==true)journalFail('PENDING_CONFLICT');
  const confirmed=await readRecord(name,state);state.guard();
  if(confirmed.tag!==tag||JSON.stringify(confirmed.entries)!==JSON.stringify(entries))journalFail('PERSISTENCE_UNVERIFIED');
  return Object.freeze({verified:true,alreadyPresent:false});
 }
 // Synchronous guard captures the original key generation across the entire
 // coordinator operation, including network boundaries. No key is exposed.
 function acquireDispatchLease(target){
  const state=begin(target);
  return Object.freeze({assertCurrent:state.guard});
 }
 return Object.freeze({enabled:true,capability:'encrypted-ordinary-command-journal-staged',readPending,writePending,acquireDispatchLease});
}

// Locked privacy inspection sees only the owner/project ciphertext presence.
// No session/Client enumeration, no decryption, no key derivation, no deletion.
// Unknown legacy test slots and browser eviction make absence inconclusive.
export function createStagedOrdinaryJournalPrivacy({ownerId,projectRef,store,getOwnerScope,cryptoImpl=globalThis.crypto}={}){
 if(!journalId(ownerId)||typeof projectRef!=='string'||!PROJECT.test(projectRef)||
   store?.capability!=='persistent-owner-isolated-atomic'||typeof store.get!=='function'||
   typeof getOwnerScope!=='function'||!cryptoImpl?.subtle?.digest)journalFail('PRIVACY_DEPENDENCIES_REQUIRED');
 function current(){
  const s=getOwnerScope();
  if(s?.ownerId!==ownerId||s.projectRef!==projectRef||!validId(s.epoch)||s.authorized!==true)journalFail('ACCESS_RETIRED');
  return s.epoch;
 }
 async function inspectPending(){
  const epoch=current(),name=await archiveLocation(cryptoImpl,ordinaryManifestScope(ownerId,projectRef));
  if(current()!==epoch)journalFail('ACCESS_RETIRED');
  const tag=await store.get(name);
  if(current()!==epoch)journalFail('ACCESS_RETIRED');
  if(tag!=null&&(typeof tag!=='string'||tag.length>MAX_BYTES*2))journalFail('CIPHERTEXT_INVALID');
  return Object.freeze({present:tag!=null,countKnown:false});
 }
 // Even explicit generic device cleanup is not permitted to erase unresolved
 // commands until a separate reviewed retirement/export flow is certified.
 async function clearOwner(){current();return false;}
 return Object.freeze({inspectPending,clearOwner});
}
