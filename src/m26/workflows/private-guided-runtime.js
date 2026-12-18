/** Integrates the original U60/U42/U51 host without exporting credentials,
 * raw commands, journal methods or commit/settle to a watch/WebView message.
 * Native installation and authority issuance remain external release gates. */
import {createGuidedJournal,scopeOf,sameScope,uid,canonicalIntent,fail} from './guided-journal.js';
import {buildOccurrenceWorkoutCommand} from './occurrence-workout-draft.js';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const authSessionClaim=token=>{
 try{
  if(typeof token!=='string'||token.length>8192||!/^[-_A-Za-z0-9]+[.][-_A-Za-z0-9]+[.][-_A-Za-z0-9]+$/u.test(token))return null;
  const p=token.split('.')[1];if(p.length%4===1)return null;
  const bytes=Uint8Array.from(atob(p.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const claims=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  return uid(claims.session_id);
 }catch{return null;}
};

export function createPrivateGuidedMount({host,ownerId,store,keyProvider,cryptoImpl,checkpoint,fence,getAuthContext,transport}){
 if(!host||typeof host.authority!=='function'||typeof host.elapsedMs!=='function'||typeof host.enrollment?.claimFirst!=='function'||
    !fence.hasLocks||transport.guidedReceiptCapability!=='qa-private-guided-receipt-v1'||typeof transport.occurrenceGuidedReceipt!=='function')fail('MOUNT_DEPENDENCIES');
 const scope=scopeOf(host.scope);
 if(scope.accountId!==uid(ownerId))fail('MOUNT_SCOPE');
 const target={clientId:scope.clientId,occurrenceId:scope.occurrenceId};
 const authority=()=>{const a=host.authority();if(!sameScope(a,scope)||typeof a.peer!=='string'||!a.peer||a.peer.length>256)fail('MOUNT_AUTHORITY');uid(a.bindingId);uid(a.authSessionId);return a};
 const lease=()=>{const a=authority();return JSON.stringify([uid(a.bindingId),a.peer,uid(a.authSessionId)]);};
 async function auth(binding){
  const a=await getAuthContext();
  if(uid(a?.userId)!==scope.accountId||!['client','cliente'].includes(a?.role)||uid(a?.clientId)!==scope.clientId||
     typeof a.accessToken!=='string'||!a.accessToken||authSessionClaim(a.accessToken)!==uid(authority().authSessionId)||lease()!==binding)fail('MOUNT_AUTH_CHANGED');
 }
 const raw=createGuidedJournal({scope,store,keyProvider,cryptoImpl,enrollment:host.enrollment});
 // The outer receive gate holds the same occurrence-wide lock as U40.
 // Persist the independent fence before the metadata journal reservation.
 const journal=Object.freeze({...raw,async reserve(input){
   const binding=lease();await auth(binding);const intent=canonicalIntent(input);
   const existing=await raw.inspect(intent.operationId);
   if(existing){
    if(!['APPLIED','REJECTED'].includes(existing.state)){
     const f=await fence.read(target);if(!f||f.operationId!==intent.operationId||!sameScope(f.scope,scope))fail('MOUNT_FENCE_MISSING');
    }
    await auth(binding);return raw.reserve(intent);
   }
   if(await raw.pending())fail('MOUNT_PENDING');
   await fence.claim(scope,intent.operationId);await auth(binding);
   return raw.reserve(intent);
 }});
 const permit=Object.freeze({});
 let runtime=null,activeCommit=null;
 const matchTarget=t=>t?.clientId===scope.clientId&&t?.occurrenceId===scope.occurrenceId;
 function verifyCommandScope(command,actor){
  if(actor.userId!==scope.accountId||!['client','cliente'].includes(actor.role)||actor.clientId!==scope.clientId||
    command.clientId!==scope.clientId||command.entityId!==scope.occurrenceId||
    command.type!=='OCURRENCIA_GUARDAR_PROGRESO'||command.payload?.executionId!==scope.executionId)fail('MOUNT_COMMAND_SCOPE');
 }
 async function verifyGuided(command,actor,token){
  if(token!==permit||activeCommit!==command.operationId)fail('MOUNT_PERMIT');
  verifyCommandScope(command,actor);const binding=lease();await auth(binding);
  const reservation=await fence.read(target),pending=await raw.inspect(command.operationId),saved=await checkpoint.readCheckpoint(target);
  await auth(binding);
  if(!reservation||reservation.operationId!==command.operationId||!sameScope(reservation.scope,scope)||
    pending?.state!=='COMMITTING'||!saved?.snapshot?.wearGuidedStage||
    !equal(canonicalIntent(saved.snapshot.wearGuidedStage),pending.intent)||
    saved.snapshot.sessionId!==scope.sessionId||saved.snapshot.execution?.id!==scope.executionId||
    !equal(buildOccurrenceWorkoutCommand(saved.snapshot,{action:'progress',operationId:command.operationId}),command))fail('MOUNT_COMMAND_UNVERIFIED');
  return finalActor=>{if(!finalActor||authSessionClaim(finalActor.accessToken)!==uid(authority().authSessionId)||lease()!==binding||activeCommit!==command.operationId)fail('MOUNT_AUTH_CHANGED')};
 }
 const bind=({workout,coordinator})=>{if(runtime)fail('MOUNT_DUPLICATE');runtime={workout,coordinator};};
 const port=Object.freeze({
  async prepare(){const b=lease();return fence.run(target,async()=>{await auth(b);const r=await raw.initialize();await auth(b);return r},{required:true})},
  async receive(peer,message){
   // The verified channel supplies peer; it is not accepted from the message.
   try{if(typeof message!=='string'||message.length>4096||new TextEncoder().encode(message).length>4096)return {status:'UNAVAILABLE'};const b=lease();if(authority().peer!==peer)return {status:'UNAVAILABLE'};
    return await fence.run(target,async()=>{await auth(b);if(await runtime.coordinator.hasUncertain(target)){
     // INSPECT is read-only and can recover after a lost ACK; host admission
     // checks its exact shape and never accepts a remote COMMIT.
     let kind;try{kind=JSON.parse(message)?.kind}catch{}
     if(kind!=='INSPECT')return {status:'UNAVAILABLE'};
    }
    const r=await runtime.workout.guidedWear.receive(peer,message);await auth(b);return r},{required:true});
   }catch{return {status:'UNAVAILABLE'};}
  },
  // Only the phone's trusted owner, never the receive path, can commit.
  async commit(operationId){const b=lease();operationId=uid(operationId);return fence.run(target,async()=>{
    await auth(b);activeCommit=operationId;
    try{const r=await runtime.workout.guidedWear.commit(operationId);await auth(b);return r}
    finally{activeCommit=null}
  },{required:true})},
  async inspect(operationId){const b=lease();return fence.run(target,async()=>{await auth(b);const r=await runtime.workout.guidedWear.inspect(uid(operationId));await auth(b);return r},{required:true})},
  async recover(operationId){const b=lease();operationId=uid(operationId);return fence.run(target,async()=>{
    await auth(b);const e=await raw.inspect(operationId);if(e?.state!=='APPLIED')fail('MOUNT_RECEIPT_REQUIRED');
    const result=await runtime.workout.guidedWear.recover(operationId);await auth(b);
    if(await checkpoint.readCheckpoint(target)||await runtime.coordinator.hasUncertain(target)||result?.hasUncertain||result?.unsavedWork)fail('MOUNT_RECOVERY_INCOMPLETE');
    await auth(b);await fence.release(scope,operationId);await auth(b);return result;
  },{required:true})},
  revoke(){runtime?.workout.guidedWear.revoke()},
 });
 return Object.freeze({permit,verifyGuided,bind,port,matchTarget,scope,
  wearGuided:{journal,authority,elapsedMs:host.elapsedMs,
    sendProgress:command=>runtime.coordinator.send(command,permit)}});
}
