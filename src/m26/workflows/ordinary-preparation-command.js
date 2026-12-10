// EX91C candidate only. This module does not send commands or authorize actors.
// The integration must supply fresh, authenticated readback evidence, never an
// ACK alone or a locally fabricated enrollment. All existing builders stay closed.
import {buildStartExecutionCommand,buildProgressExecutionCommand,buildExecutionCommand,buildPauseExecutionCommand,buildResumeExecutionCommand,buildCancelExecutionCommand} from './session-execution.js';
import {ordinaryPreparationScope,ordinaryPreparationEnvelope} from './ordinary-preparation-reader.js';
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
