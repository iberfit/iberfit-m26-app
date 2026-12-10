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
