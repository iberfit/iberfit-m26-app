// EX91C candidate only. This module does not send commands or authorize actors.
// The integration must supply fresh, authenticated readback evidence, never an
// ACK alone or a locally fabricated enrollment. All existing builders stay closed.
import {buildStartExecutionCommand,buildProgressExecutionCommand,buildExecutionCommand,buildPauseExecutionCommand,buildResumeExecutionCommand,buildCancelExecutionCommand} from './session-execution.js';
import {ordinaryPreparationScope,ordinaryPreparationEnvelope,createOrdinaryPreparationReader} from './ordinary-preparation-reader.js';
import {validatePreparationObservations,hasPreparationObservations} from './strength-preparation.js';
const fail=reason=>{throw Error('M26_PREPARATION_COMMAND_'+reason);};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const own=(x,k)=>Object.hasOwn(x,k);
const key=row=>JSON.stringify([row.blockId,row.exerciseId,row.number]);
const equal=(a,b)=>a.reps===b.reps&&a.load===b.load;
function checkEvidence(execution,scope,evidence,baseRevision,rows,canWrite){
 const stored=ordinaryPreparationEnvelope(evidence,scope).executionBody;
 if(stored.revision!==baseRevision||execution.revision!==baseRevision)fail('REVISION_MISMATCH');
 if(!validatePreparationObservations({...execution,preparationResults:stored.preparationResults}))fail('SOURCE_MISMATCH');
 const local=new Map(rows.map(row=>[key(row),row]));
 for(const prior of stored.preparationResults){
  const next=local.get(key(prior));
  // Until an explicit correction protocol is certified, a previously stored
  // value must match even when progress/completion can append new rows.
  if(!next||!equal(prior,next))fail('UNCONFIRMED_OBSERVATIONS');
 }
 if(!canWrite&&local.size!==stored.preparationResults.length)fail('UNCONFIRMED_OBSERVATIONS');
}
function standardCommand(action,execution,baseRevision,appointmentId){
 switch(action){
 case 'start':return buildStartExecutionCommand(execution,{appointmentId,sessionRevision:baseRevision});
 case 'progress':return buildProgressExecutionCommand(execution,baseRevision);
 case 'complete':return buildExecutionCommand(execution,baseRevision);
 case 'pause':return buildPauseExecutionCommand(execution,baseRevision);
 case 'resume':return buildResumeExecutionCommand(execution,baseRevision);
 case 'cancel':return buildCancelExecutionCommand(execution,execution.cancellationReason,baseRevision);
 default:return fail('TRANSITION_UNSUPPORTED');
 }
}
export function buildStagedOrdinaryPreparationCommand({certificationVersion=0,action,execution,baseRevision,operationId,appointmentId,evidence}={}){
 if(certificationVersion!==1)fail('NOT_CERTIFIED');
 if(!execution||execution.occurrenceId!=null||own(execution,'preparationSourceV1')||!positive(baseRevision)
  ||typeof operationId!=='string'||!UUID.test(operationId))fail('CONTEXT_INVALID');
 const scope=ordinaryPreparationScope({clientId:execution.clientId,sessionId:execution.sessionId,executionId:execution.id});
 if(execution.planSnapshot?.sessionId!==scope.sessionId||!positive(execution.planSnapshot?.sessionRevision)
  ||!Array.isArray(execution.planSnapshot?.queue)||!validatePreparationObservations(execution))fail('SOURCE_INVALID');
 const rows=execution.preparationResults??[];
 const canWrite=action==='progress'||action==='complete';
 if(action==='start'){
  if(evidence!=null||execution.revision!==0||execution.planSnapshot.sessionRevision!==baseRevision
   ||!['ready','active'].includes(execution.status)||hasPreparationObservations(execution))fail('START_CONTEXT_INVALID');
 }else{
  checkEvidence(execution,scope,evidence,baseRevision,rows,canWrite);
 }
 // Existing snapshot builders must never receive observations. The independent
 // field is appended ONLY after the legacy command has been built.
 const snapshot=structuredClone(execution);
 delete snapshot.preparationResults;
 const command=standardCommand(action,snapshot,baseRevision,appointmentId);
 const payload=command.payload;
 if(action==='start')payload.preparationWriteVersion=1;
 else if(canWrite&&rows.length){
  payload.preparationWriteVersion=1;
  payload.preparationResults=structuredClone(rows);
 }
 if(action==='complete')payload.feedback=structuredClone(execution.feedback);
 return {...command,operationId};
}

// EX92B: structural verification of the actual RC29 receipt contract.
// Only the authenticated transport may provide reply; this predicate does
// not authenticate a caller, prove preparation persistence or retire a journal.
const receiptObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const receiptTransitions=new Set(['EJECUCION_GUARDAR_PROGRESO','EJECUCION_COMPLETAR','EJECUCION_PAUSAR','EJECUCION_REANUDAR','EJECUCION_CANCELAR']);
const uuidValue=x=>typeof x==='string'&&UUID.test(x);
function consistentOptional(value,expected){
 return value==null||value===expected;
}
export function verifyStagedOrdinaryPreparationReceipt({certificationVersion=0,command,reply,actorUserId}={}){
 if(certificationVersion!==1)fail('RECEIPT_NOT_CERTIFIED');
 const start=command?.type==='SESION_INICIAR';
 if(!receiptObject(command)||!uuidValue(actorUserId)
  ||![command.operationId,command.entityId,command.clientId].every(uuidValue)
  ||!positive(command.baseRevision)||command.baseRevision===Number.MAX_SAFE_INTEGER
  ||!receiptObject(command.payload)
  ||(start?(command.entityType!=='session'||command.payload.preparationWriteVersion!==1||!uuidValue(command.payload.executionId))
    :(!receiptTransitions.has(command.type)||command.entityType!=='session_execution')))fail('RECEIPT_CONTEXT_INVALID');
 const receipt=reply?.receipt;
 const revision=command.baseRevision+1;
 if(!receiptObject(reply)||reply.kind!=='ack'||reply.operationId!==command.operationId
  ||reply.remoteRevision!==revision||typeof reply.duplicate!=='boolean'||!receiptObject(receipt)
  ||receipt.operation_id!==command.operationId||receipt.command_type!==command.type
  ||receipt.entity_type!==command.entityType||receipt.entity_id!==command.entityId
  ||receipt.client_id!==command.clientId||receipt.actor_user_id!==actorUserId
  ||receipt.base_revision!==command.baseRevision||receipt.remote_revision!==revision
  ||!receiptObject(receipt.response)
  ||!consistentOptional(reply.commandType,command.type)||!consistentOptional(reply.entityType,command.entityType)
  ||!consistentOptional(reply.entityId,command.entityId)||!consistentOptional(reply.clientId,command.clientId)
  ||!consistentOptional(reply.baseRevision,command.baseRevision))fail('RECEIPT_UNVERIFIED');
 const executionId=start?command.payload.executionId:command.entityId;
 const executionRevision=start?1:revision;
 if((start&&(receipt.response.executionId!==executionId||receipt.response.executionRevision!==1))
  ||!consistentOptional(receipt.response.executionId,executionId)
  ||!consistentOptional(receipt.response.executionRevision,executionRevision)
  ||!consistentOptional(reply.executionId,executionId)
  ||!consistentOptional(reply.executionRevision,executionRevision))fail('RECEIPT_EXECUTION_MISMATCH');
 return Object.freeze({kind:'verified-ordinary-command-receipt',operationId:command.operationId,
  commandType:command.type,clientId:command.clientId,entityId:command.entityId,actorUserId,
  executionId,executionRevision,remoteRevision:revision,duplicate:reply.duplicate});
}


// EX92D: staged composition only. The dedicated authenticated write adapter
// does not yet exist in the hosted runtime. Never use generic execute fallback.
const recoveryFail=reason=>{throw Error('EX92D_'+reason);};
const qaProject='gjztkdwfmunnzhtvxrsu';
function recoveryTarget(input){
 if(!uuidValue(input?.clientId)||!uuidValue(input?.sessionId))recoveryFail('SCOPE_INVALID');
 return Object.freeze({clientId:input.clientId,sessionId:input.sessionId});
}
function exactPreparationRows(expected,actual){
 if(!Array.isArray(expected)||expected.length!==actual.length)return false;
 const byId=new Map(actual.map(row=>[key(row),row]));
 return expected.every(row=>{const found=byId.get(key(row));return found&&equal(row,found);});
}
export function createStagedOrdinaryRecoveryCoordinator({certificationVersion=0,projectRef,ownerId,journal,transport,getAuthContext}={}){
 if(certificationVersion!==1)return Object.freeze({enabled:false,submit:async()=>recoveryFail('NOT_CERTIFIED'),inspectPending:async()=>recoveryFail('NOT_CERTIFIED')});
 if(projectRef!==qaProject||!uuidValue(ownerId)||journal?.capability!=='encrypted-ordinary-command-journal-staged'||
  !['readPending','writePending','acquireDispatchLease'].every(k=>typeof journal[k]==='function')||
  !['ordinaryPreparationCommand','ordinaryPreparationPrivateRead'].every(k=>typeof transport?.[k]==='function')||
  typeof getAuthContext!=='function')recoveryFail('DEPENDENCIES_REQUIRED');
 const active=new Set();
 async function auth(target){
  const s=await getAuthContext();
  if(s?.userId!==ownerId||s.projectRef!==projectRef||s.workspaceClientId!==target.clientId||s.sessionId!==target.sessionId||
   !['client','cliente','coach'].includes(s.role)||s.authorized!==true||
   typeof s.epoch!=='string'||!s.epoch.trim()||s.epoch.length>200||
   typeof s.accessToken!=='string'||!s.accessToken.trim()||s.accessToken.length>16384||
   (s.role!=='coach'&&s.clientId!==target.clientId))recoveryFail('AUTH_CONTEXT_INVALID');
  return {userId:s.userId,role:s.role,epoch:s.epoch,accessToken:s.accessToken,clientId:s.clientId??null};
 }
 async function guarded(target,before,lease){
  lease.assertCurrent();
  const current=await auth(target);
  lease.assertCurrent();
  if(Object.keys(before).some(k=>before[k]!==current[k]))recoveryFail('AUTH_CONTEXT_CHANGED');
  return current;
 }
 async function pendingMatches(target,command,before,lease){
  const persisted=await journal.readPending(target);await guarded(target,before,lease);
  if(!persisted||JSON.stringify(persisted)!==JSON.stringify(command))recoveryFail('JOURNAL_UNVERIFIED');
 }
 async function inspectPending(input){
  const target=recoveryTarget(input),lease=journal.acquireDispatchLease(target),before=await auth(target);
  lease.assertCurrent();
  const pending=await journal.readPending(target);await guarded(target,before,lease);
  return Object.freeze({state:pending?'recovery-required':'no-local-record',journalRetained:Boolean(pending),remoteStateKnown:false});
 }
 async function submit(input={}){
  // Capture all caller-owned values before awaiting anything.
  const captured=structuredClone(input);
  const execution=captured.execution;
  const target=recoveryTarget(execution);
  const scope=target.clientId+'|'+target.sessionId;
  if(active.has(scope))recoveryFail('IN_FLIGHT');
  active.add(scope);
  try{
   const lease=journal.acquireDispatchLease(target),before=await auth(target);
   lease.assertCurrent();
   const pending=await journal.readPending(target);await guarded(target,before,lease);
   if(pending)recoveryFail('RECOVERY_REQUIRED');
   const reader=createOrdinaryPreparationReader({enabled:true,transport,getAuthContext:()=>guarded(target,before,lease)});
   const evidence=captured.action==='start'?undefined:await reader.readBaseline({execution,expectedRevision:captured.baseRevision});
   await guarded(target,before,lease);
   const command=buildStagedOrdinaryPreparationCommand({certificationVersion:1,action:captured.action,
    execution,baseRevision:captured.baseRevision,operationId:captured.operationId,appointmentId:captured.appointmentId,evidence});
   const expected=structuredClone(execution.preparationResults??[]);
   const written=await journal.writePending(target,command);await guarded(target,before,lease);
   if(written?.verified!==true||written.alreadyPresent!==false)recoveryFail('RECOVERY_REQUIRED');
   await pendingMatches(target,command,before,lease);
   const dispatch=await guarded(target,before,lease);
   // Exactly one first dispatch by the durable insertion winner; retain on
   // errors, non-ACK, duplicate or later reads. No resend/retirement method.
   lease.assertCurrent();
   const reply=await transport.ordinaryPreparationCommand(dispatch.accessToken,structuredClone(command));await guarded(target,before,lease);
   const ack=verifyStagedOrdinaryPreparationReceipt({certificationVersion:1,command,reply,actorUserId:before.userId});
   if(ack.duplicate)recoveryFail('DUPLICATE_REQUIRES_RECONCILIATION');
   const readScope=ordinaryPreparationScope({...target,executionId:ack.executionId});
   const latest=await guarded(target,before,lease);
   lease.assertCurrent();
   const raw=await transport.ordinaryPreparationPrivateRead(latest.accessToken,readScope);await guarded(target,before,lease);
   const body=ordinaryPreparationEnvelope(raw,readScope).executionBody;
   if(body.revision!==ack.executionRevision||!validatePreparationObservations({...execution,preparationResults:body.preparationResults})||
    !exactPreparationRows(expected,body.preparationResults))recoveryFail('READBACK_MISMATCH');
   await pendingMatches(target,command,before,lease);
   // This is evidence of preparation rows only, never a complete workout
   // confirmation. No journal clearing, automatic retry or live UI mounting.
   return Object.freeze({state:'preparation-evidence-verified',operationId:ack.operationId,
    executionRevision:ack.executionRevision,journalRetained:true,fullExecutionVerified:false});
  }finally{active.delete(scope);}
 }
 return Object.freeze({enabled:true,submit,inspectPending});
}


// EX93E: independent read-only recovery. Does NOT require a writer dependency.
// Only the exact original durable journal command can be consulted. Missing
// local storage is not a remote admission decision, including on new devices.
const reconcileFail=reason=>{throw Error('EX93E_'+reason);};
const reconciliationBaseFields=['kind','operationId','actorUserId','clientId','sessionId','commandType','executionId','executionRevision','remoteRevision','currentExecutionRevision','fullExecutionVerified'];
const reconciliationClosureFields=['submittedResultsVerified','submittedSkippedSetsVerified','submittedEventsVerified','submittedFeedbackVerified','preparationReadValidated','terminalStateVerified','closureSideEffectsVerified'];
function reconciliationExpected(command,target){
 if(!receiptObject(command)||!uuidValue(command.operationId)||!uuidValue(command.entityId)||command.clientId!==target.clientId||
  !positive(command.baseRevision)||command.baseRevision===Number.MAX_SAFE_INTEGER||!receiptObject(command.payload))reconcileFail('JOURNAL_INVALID');
 const start=command.type==='SESION_INICIAR',p=command.payload;
 if(start){
  if(command.entityType!=='session'||command.entityId!==target.sessionId||!uuidValue(p.executionId)||p.preparationWriteVersion!==1)reconcileFail('JOURNAL_INVALID');
 }else{
  const s=command.type==='EJECUCION_GUARDAR_PROGRESO'?p.progressSnapshot:p.patch;
  if(!receiptTransitions.has(command.type)||command.entityType!=='session_execution'||!receiptObject(s)||
   s.id!==command.entityId||s.clientId!==target.clientId||s.sessionId!==target.sessionId||s.occurrenceId!=null||s.revision!==command.baseRevision)reconcileFail('JOURNAL_INVALID');
 }
 return {executionId:start?p.executionId:command.entityId,executionRevision:start?1:command.baseRevision+1,remoteRevision:command.baseRevision+1};
}
function reconciliationEvidence(raw,command,target,actor,expected,closure){
 const keys=closure?[...reconciliationBaseFields,...reconciliationClosureFields,'submittedPreparationVerified','submittedClockFieldsVerified','journalRetirementAllowed']:reconciliationBaseFields;
 if(!receiptObject(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k))||
  raw.kind!==(closure?'verified-ordinary-closure-evidence':'verified-ordinary-receipt-lookup')||
  raw.operationId!==command.operationId||raw.actorUserId!==actor||raw.clientId!==target.clientId||raw.sessionId!==target.sessionId||
  raw.commandType!==command.type||raw.executionId!==expected.executionId||raw.executionRevision!==expected.executionRevision||
  raw.remoteRevision!==expected.remoteRevision||!Number.isSafeInteger(raw.currentExecutionRevision)||
  raw.currentExecutionRevision<expected.executionRevision||raw.fullExecutionVerified!==false)reconcileFail('EVIDENCE_INVALID');
 if(closure&&(raw.currentExecutionRevision!==expected.executionRevision||raw.journalRetirementAllowed!==false||
  !reconciliationClosureFields.every(k=>raw[k]===true)||typeof raw.submittedPreparationVerified!=='boolean'||
  typeof raw.submittedClockFieldsVerified!=='boolean'))reconcileFail('EVIDENCE_INVALID');
 return Object.freeze({...raw});
}
// EX94C.5 shared strict transition evidence contract.
const transitionProofSpecs=Object.freeze({
 EJECUCION_GUARDAR_PROGRESO:Object.freeze({kind:'verified-ordinary-progress-evidence',rpc:'iberfit_ordinary_progress_proof_v1',method:'ordinaryProgressProof',required:Object.freeze(["submittedSnapshotVerified","projectedFieldsVerified","preparationReadValidated","activeLockVerified","transitionEventVerified"]),booleans:Object.freeze(["submittedPreparationVerified"])}),
 EJECUCION_PAUSAR:Object.freeze({kind:'verified-ordinary-pause-resume-evidence',rpc:'iberfit_ordinary_pause_resume_proof_v1',method:'ordinaryPauseResumeProof',required:Object.freeze(["submittedPatchVerified","preparationReadValidated","activeLockVerified","transitionEventVerified","submittedClockFieldsVerified"]),booleans:Object.freeze(["submittedPreparationVerified"])}),
 EJECUCION_REANUDAR:Object.freeze({kind:'verified-ordinary-pause-resume-evidence',rpc:'iberfit_ordinary_pause_resume_proof_v1',method:'ordinaryPauseResumeProof',required:Object.freeze(["submittedPatchVerified","preparationReadValidated","activeLockVerified","transitionEventVerified","submittedClockFieldsVerified"]),booleans:Object.freeze(["submittedPreparationVerified"])}),
 EJECUCION_CANCELAR:Object.freeze({kind:'verified-ordinary-cancellation-evidence',rpc:'iberfit_ordinary_cancellation_proof_v1',method:'ordinaryCancellationProof',required:Object.freeze(["submittedPatchVerified","normalizedReasonVerified","preparationReadValidated","submittedClockFieldsVerified","terminalStateVerified","cancellationSideEffectsVerified"]),booleans:Object.freeze(["submittedPreparationVerified","appointmentLinked"])})
});
export function ordinaryTransitionProofSpec(type){return Object.hasOwn(transitionProofSpecs,type)?transitionProofSpecs[type]:null;}
export function verifyOrdinaryTransitionProof(raw,{command,target,actor}){
 const spec=ordinaryTransitionProofSpec(command.type),expected=reconciliationExpected(command,target);
 if(!spec||!receiptObject(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))reconcileFail('EVIDENCE_INVALID');
 const keys=[...reconciliationBaseFields,...spec.required,...spec.booleans,'journalRetirementAllowed'];
 if(Reflect.ownKeys(raw).length!==keys.length||!keys.every(k=>{const d=Object.getOwnPropertyDescriptor(raw,k);return d?.enumerable&&Object.hasOwn(d,'value');}))reconcileFail('EVIDENCE_INVALID');
 if(raw.kind!==spec.kind||raw.journalRetirementAllowed!==false||raw.currentExecutionRevision!==expected.executionRevision||
 !spec.required.every(k=>raw[k]===true)||!spec.booleans.every(k=>typeof raw[k]==='boolean')||
 raw.submittedPreparationVerified!==(command.type==='EJECUCION_GUARDAR_PROGRESO'&&Object.hasOwn(command.payload,'preparationResults')))reconcileFail('EVIDENCE_INVALID');
 if(command.type==='EJECUCION_CANCELAR'&&Object.hasOwn(command.payload.patch,'appointmentId')&&raw.appointmentLinked!==(command.payload.patch.appointmentId!=null))reconcileFail('EVIDENCE_INVALID');
 const base=Object.fromEntries(reconciliationBaseFields.map(k=>[k,k==='kind'?'verified-ordinary-receipt-lookup':raw[k]]));
 reconciliationEvidence(base,command,target,actor,expected,false);
 return Object.freeze({...raw});
}
export function createStagedOrdinaryReadOnlyRecovery({certificationVersion=0,transitionCertificationVersion=0,projectRef,ownerId,journal,transport,getAuthContext}={}){
 if(certificationVersion!==1)return Object.freeze({enabled:false,reconcile:async()=>reconcileFail('NOT_CERTIFIED')});
 if(projectRef!==qaProject||!uuidValue(ownerId)||journal?.capability!=='encrypted-ordinary-command-journal-staged'||
  !['readPending','acquireDispatchLease'].every(k=>typeof journal[k]==='function')||
  !['ordinaryReceiptLookup','ordinaryClosureProof','ordinaryPreparationPrivateRead'].every(k=>typeof transport?.[k]==='function')||
  typeof getAuthContext!=='function')reconcileFail('DEPENDENCIES_REQUIRED');
 const transitionEnabled=transitionCertificationVersion===1;
 if(transitionCertificationVersion!==0&&!transitionEnabled)reconcileFail('DEPENDENCIES_REQUIRED');
 if(transitionEnabled&&!['ordinaryProgressProof','ordinaryPauseResumeProof','ordinaryCancellationProof'].every(k=>typeof transport[k]==='function'))reconcileFail('DEPENDENCIES_REQUIRED');
 const active=new Set();
 async function auth(target){
  const s=await getAuthContext();
  if(s?.userId!==ownerId||s.projectRef!==projectRef||s.workspaceClientId!==target.clientId||s.sessionId!==target.sessionId||
   !['client','cliente','coach'].includes(s.role)||s.authorized!==true||typeof s.epoch!=='string'||!s.epoch.trim()||s.epoch.length>200||
   typeof s.accessToken!=='string'||!s.accessToken.trim()||s.accessToken.length>16384||
   (s.role!=='coach'&&s.clientId!==target.clientId))reconcileFail('AUTH_CONTEXT_INVALID');
  return {userId:s.userId,role:s.role,epoch:s.epoch,accessToken:s.accessToken,clientId:s.clientId??null};
 }
 async function reconcile(input,{signal}={}){
  if(!receiptObject(input)||Object.keys(input).length!==2||!['clientId','sessionId'].every(k=>Object.hasOwn(input,k)&&uuidValue(input[k])))reconcileFail('SCOPE_INVALID');
  const target=Object.freeze({clientId:input.clientId,sessionId:input.sessionId}),slot=target.clientId+'|'+target.sessionId;
  if(signal?.aborted)reconcileFail('CANCELLED');
  if(active.has(slot))reconcileFail('IN_FLIGHT');
  active.add(slot);
  try{
   const lease=journal.acquireDispatchLease(target);
   const localGuard=()=>{if(signal?.aborted)reconcileFail('CANCELLED');lease.assertCurrent();};
   localGuard();const before=await auth(target);localGuard();
   async function guard(){
    localGuard();const after=await auth(target);localGuard();
    if(Object.keys(before).some(k=>before[k]!==after[k]))reconcileFail('AUTH_CONTEXT_CHANGED');
   }
   const record=await journal.readPending(target);await guard();
   if(record===null)return Object.freeze({state:'local-record-unavailable',journalRetained:false,remoteStateKnown:false,maySubmit:false,journalRetirementAllowed:false});
   const command=structuredClone(record),fingerprint=JSON.stringify(command),expected=reconciliationExpected(command,target);
   async function unchanged(){
    const current=await journal.readPending(target);await guard();
    if(!current||JSON.stringify(current)!==fingerprint)reconcileFail('JOURNAL_CHANGED');
   }
   const lookupInput=()=>({sessionId:target.sessionId,actorUserId:before.userId,command:structuredClone(command)});
   async function read(method,args){
    await unchanged();localGuard();
    let reply;
    try{reply=await transport[method](before.accessToken,args,{signal});}
    catch{await guard();reconcileFail('REMOTE_EVIDENCE_UNAVAILABLE');}
    await guard();await unchanged();return reply;
   }
   const receipt=reconciliationEvidence(await read('ordinaryReceiptLookup',lookupInput()),command,target,before.userId,expected,false);
   const result={operationId:command.operationId,executionRevision:expected.executionRevision,currentExecutionRevision:receipt.currentExecutionRevision,
    journalRetained:true,remoteStateKnown:true,maySubmit:false,journalRetirementAllowed:false,fullExecutionVerified:false};
   // Historical receipt proves original admission, not the current workout.
   if(receipt.currentExecutionRevision!==expected.executionRevision){
    localGuard();return Object.freeze({state:'historical-receipt-only',...result,submittedPreparationVerified:false,closureEvidenceVerified:false});
   }
   const transitionSpec=transitionEnabled?ordinaryTransitionProofSpec(command.type):null;
   const cancellation=transitionSpec&&command.type==='EJECUCION_CANCELAR';
   // Cancelled executions require the dedicated terminal proof.
   let body=null;
   if(!cancellation){
    const scope=ordinaryPreparationScope({...target,executionId:expected.executionId});
    body=ordinaryPreparationEnvelope(await read('ordinaryPreparationPrivateRead',scope),scope).executionBody;
    if(body.revision!==expected.executionRevision)reconcileFail('READBACK_REVISION_CHANGED');
   }
   // For start the intended preparation set is empty. For other transitions,
   // omission is NOT a declaration that no preparation exists.
   const submitted=command.type==='SESION_INICIAR'?[]:command.payload.preparationResults;
   const submittedKnown=command.type==='SESION_INICIAR'||Object.hasOwn(command.payload,'preparationResults');
   if(submittedKnown&&(!body||!Array.isArray(submitted)||!exactPreparationRows(submitted,body.preparationResults)))reconcileFail('PREPARATION_MISMATCH');
   const transition=transitionSpec?verifyOrdinaryTransitionProof(await read(transitionSpec.method,lookupInput()),{command,target,actor:before.userId}):null;
   let closure=null;
   if(command.type==='EJECUCION_COMPLETAR'){
    closure=reconciliationEvidence(await read('ordinaryClosureProof',lookupInput()),command,target,before.userId,expected,true);
    if(closure.submittedPreparationVerified!==submittedKnown)reconcileFail('EVIDENCE_INVALID');
   }
   // No data retirement, automatic resubmission, or local-success mutation.
   // A last independent lookup detects revision changes between read routes.
   const finalReceipt=reconciliationEvidence(await read('ordinaryReceiptLookup',lookupInput()),command,target,before.userId,expected,false);
   if(finalReceipt.currentExecutionRevision!==expected.executionRevision)reconcileFail('READBACK_REVISION_CHANGED');
   localGuard();return Object.freeze({state:transition?'bounded-transition-evidence':closure?'bounded-closure-evidence':'current-receipt-evidence',...result,
    submittedPreparationVerified:submittedKnown,closureEvidenceVerified:Boolean(closure),submittedClockFieldsVerified:closure?.submittedClockFieldsVerified===true||transition?.submittedClockFieldsVerified===true,
    ...(transition?{transitionEvidenceVerified:true,transitionEvidenceKind:transition.kind}:{})});
  }finally{active.delete(slot);}
 }
 return Object.freeze({enabled:true,reconcile});
}

// EX94B: explicit first-start adapter only. Reuse the certified durable
// coordinator, never expose its generic transition entry point. The server
// atomically decides fresh admission; journal absence is not authorization.
export function createStagedOrdinaryStartCoordinator({certificationVersion=0,projectRef,ownerId,journal,transport,getAuthContext}={}){
 if(certificationVersion!==1)return Object.freeze({enabled:false,start:async()=>recoveryFail('NOT_CERTIFIED'),inspectPending:async()=>recoveryFail('NOT_CERTIFIED')});
 if(typeof transport?.ordinaryStartAdmission!=='function'||typeof transport?.ordinaryPreparationPrivateRead!=='function')recoveryFail('DEPENDENCIES_REQUIRED');
 const coordinator=createStagedOrdinaryRecoveryCoordinator({certificationVersion,projectRef,ownerId,journal,getAuthContext,
  transport:{
   ordinaryPreparationCommand:(token,command)=>{
    if(command?.type!=='SESION_INICIAR'||command.entityType!=='session')recoveryFail('TRANSITION_UNSUPPORTED');
    return transport.ordinaryStartAdmission(token,{sessionId:command.entityId,actorUserId:ownerId,command});
   },
   ordinaryPreparationPrivateRead:(token,scope)=>transport.ordinaryPreparationPrivateRead(token,scope),
  }});
 async function start(input){
  if(!receiptObject(input)||input.explicitStart!==true||Object.hasOwn(input,'action')||
   Object.keys(input).some(k=>!['explicitStart','execution','baseRevision','operationId','appointmentId'].includes(k)))recoveryFail('EXPLICIT_START_REQUIRED');
  const captured=structuredClone(input);
  // The wire contract is lowercase UUIDs and safe positive revisions.
  // Reject before claiming an irreversible pending slot, never rewrite IDs.
  const wireId=x=>uuidValue(x)&&x===x.toLowerCase();
  if(![ownerId,captured.operationId,captured.execution?.id,captured.execution?.clientId,captured.execution?.sessionId].every(wireId)||
   !positive(captured.baseRevision)||captured.baseRevision===Number.MAX_SAFE_INTEGER||
   (captured.appointmentId!=null&&!wireId(captured.appointmentId)))recoveryFail('START_INPUT_INVALID');
  return coordinator.submit({action:'start',execution:captured.execution,baseRevision:captured.baseRevision,operationId:captured.operationId,appointmentId:captured.appointmentId});
 }
 return Object.freeze({enabled:true,start,inspectPending:coordinator.inspectPending});
}
