// IBERFIT U60 · explicit opt-in bundle: Coach dates, Client execution,
// owner-encrypted recovery and private read. Never auto-mount before QA gates.
import {createAtomicOccurrenceIndexedDbStore} from './occurrence-indexeddb-store.js';
import {createEncryptedOccurrenceJournal} from './occurrence-encrypted-journal.js';
import {createEncryptedOccurrenceWorkoutCheckpoint} from './occurrence-workout-checkpoint.js';
import {createOccurrenceCoordinator} from './occurrence-coordinator.js';
import {createOccurrenceWorkoutService} from './occurrence-workout-service.js';
import {createOccurrencePrivateReader} from './occurrence-private-reader.js';
import {createGuidedWriteFence} from './guided-write-fence.js';
import {createPrivateGuidedMount} from './private-guided-runtime.js';
import {createCoachOccurrenceBatchPublisher} from './occurrence-coach-batch-publisher.js';
import {planDatedTrainingOccurrences} from '../domain/dated-training-occurrences.js';
const fail=code=>{throw new Error('U60_RUNTIME_'+code);};
export function createTraining360OccurrenceRuntime({
 enabled=false,ownerId,transport,getAuthContext,keyProvider,
 readPrivateOccurrence,store,cryptoImpl=globalThis.crypto,
 wearGuidedHost=null,locks=globalThis.navigator?.locks,
 createId=()=>globalThis.crypto?.randomUUID?.(),
}={}){
 if(enabled!==true)return Object.freeze({
   enabled:false,previewDates:()=>fail('NOT_ENABLED'),
   calendar:async()=>fail('NOT_ENABLED'),
   publishDates:async()=>fail('NOT_ENABLED'),
   openWorkout:async()=>fail('NOT_ENABLED'),
 });
 if(typeof getAuthContext!=='function'
   ||typeof keyProvider!=='function'
   ||(readPrivateOccurrence!=null&&typeof readPrivateOccurrence!=='function')
   ||typeof createId!=='function'||!transport)
   fail('DEPENDENCIES_REQUIRED');
 // Never derive a key from the access token or create an ephemeral key:
 // the caller supplies its already-unlocked, non-extractable owner key.
 const persistence=store||createAtomicOccurrenceIndexedDbStore();
 const journal=createEncryptedOccurrenceJournal({
   ownerId,store:persistence,keyProvider,cryptoImpl,
 });
 const checkpoint=createEncryptedOccurrenceWorkoutCheckpoint({
   ownerId,store:persistence,keyProvider,cryptoImpl,
 });
 if(wearGuidedHost!==null&&readPrivateOccurrence!=null)fail('GUIDED_ORIGINAL_READER_REQUIRED');
 const fence=createGuidedWriteFence({ownerId:String(ownerId).toLowerCase(),store:persistence,keyProvider,cryptoImpl,locks});
 // All newly built runtimes check the same durable occurrence fence, including
 // the original dated UI which supplies no Wear mount. No raw proof injection.
 const mount=wearGuidedHost===null?null:createPrivateGuidedMount({
   host:wearGuidedHost,ownerId:String(ownerId).toLowerCase(),store:persistence,keyProvider,cryptoImpl,checkpoint,fence,getAuthContext,transport,
 });
 async function checkOrdinaryFence(target){
   if(await fence.read(target)||(await checkpoint.readCheckpoint(target))?.snapshot?.wearGuidedStage)
     fail('GUIDED_RECOVERY_REQUIRED');
 }
 const writeAdmission=async({command,actor,recovery,permit},run)=>{
   const target={clientId:command.clientId,occurrenceId:command.entityId};
   if(String(actor.userId).toLowerCase()!==String(ownerId).toLowerCase())fail('OWNER_CHANGED');
   if(permit!==null){
     if(!mount||permit!==mount.permit||recovery)fail('GUIDED_PERMIT_INVALID');
     const verify=()=>mount.verifyGuided(command,actor,permit);
     await verify();return run(verify); // mount.commit already holds exact lock
   }
   return fence.run(target,async()=>{
     const verify=()=>checkOrdinaryFence(target);
     await verify();return run(verify);
   });
 };
 const coordinator=createOccurrenceCoordinator({
   enabled:true,transport,getAuthContext,journal,writeAdmission,
   ...(mount?{readGuidedReceipt:(token,command)=>transport.occurrenceGuidedReceipt(token,command)}:{}),
 });
 const publisher=createCoachOccurrenceBatchPublisher({
   enabled:true,transport,getAuthContext,journal,
 });
 const privateRead=readPrivateOccurrence||createOccurrencePrivateReader({
   enabled:true,transport,getAuthContext,
 }).read;
 const workout=createOccurrenceWorkoutService({
   enabled:true,coordinator,checkpoint,readPrivateOccurrence:privateRead,createId,checkOrdinaryFence,
   ...(mount?{wearGuided:mount.wearGuided}:{}),
 });
 if(mount)mount.bind({workout,coordinator});
 // Do not expose the underlying guarded coordinator's private methods or
 // guidedWear implementation on the old public recovery/workout interface.
 const recovery=Object.freeze({calendar:coordinator.calendar,send:cmd=>coordinator.send(cmd),
   retryUncertain:coordinator.retryUncertain,hasUncertain:coordinator.hasUncertain});
 const ordinaryWorkout=Object.fromEntries(Object.entries(workout).filter(([key])=>key!=='guidedWear'));
 async function previewDates(options){
   const actor=await getAuthContext();
   if(actor?.role!=='coach')fail('COACH_REQUIRED');
   const result=planDatedTrainingOccurrences(options);
   if(!result.occurrences.every(row=>
     row.clientId===options?.clientId&&row.sessionId===options?.sessionId))
     fail('PREVIEW_SCOPE_INVALID');
   return result;
 }
 return Object.freeze({
   enabled:true,capability:'encrypted-dated-occurrence-opt-in',
   previewDates,calendar:coordinator.calendar,
   publishDates:publisher.publish,retryDates:publisher.retryPending,
   hasPendingDates:publisher.hasPending,
   openWorkout:workout.open,workout:Object.freeze(ordinaryWorkout),
   recovery,
   ...(mount?{privatePhoneGuided:mount.port}:{}),
 });
}
