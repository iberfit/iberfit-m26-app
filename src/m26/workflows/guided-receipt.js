/** Candidate private host. Read only; never sends a training command.
 * The authenticated server verifies the ORIGINAL U31 JSONB request hash,
 * stored actor/receipt, and U60 canonical typed execution mirror. */
import {buildOccurrenceWorkoutCommand} from './occurrence-workout-draft.js';
import {executionResultForStep,skippedSetForStep} from './session-execution.js';
import {scopeOf,sameScope,canonicalIntent,coordinateOf,hashValid,uid,fail} from './guided-journal.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createGuidedReceiptReader({checkpoint,authority,coordinator,journal}={}){
 if(typeof authority!=='function'||typeof coordinator?.readGuidedCanonical!=='function'||
    checkpoint?.capability!=='encrypted-owner-bound-cas'||typeof journal?.inspect!=='function')fail('RECEIPT_DEPENDENCIES');
 const expected=scopeOf(journal.scope);
 return async function readVerifiedReceipt({scope,intent}){
  if(!sameScope(scope,expected))fail('RECEIPT_SCOPE');
  scope=scopeOf(scope);intent=canonicalIntent(intent);
  const binding=uid(authority()?.bindingId);
  const check=()=>{const a=authority();if(!sameScope(a,scope)||a.bindingId!==binding)fail('RECEIPT_AUTHORITY');};
  check();const e=await journal.inspect(intent.operationId);check();
  if(!e||!same(e.intent,intent)||e.state!=='COMMITTING')return null;
  const target={clientId:scope.clientId,occurrenceId:scope.occurrenceId};
  const saved=await checkpoint.readCheckpoint(target);check();
  const d=saved?.snapshot,m=d?.wearGuidedStage;
  if(!saved?.etag||d?.kind!=='iberfit.occurrence-workout-draft.v1'||d.clientId!==scope.clientId||
     d.occurrenceId!==scope.occurrenceId||d.sessionId!==scope.sessionId||d.execution?.id!==scope.executionId||
     d.occurrenceRevision!==intent.occurrenceRevision||d.executionRevision!==intent.executionRevision||
     !m||!same(canonicalIntent(m),intent))return null;
  const c=coordinateOf(intent.coordinate);
  const matches=d.execution.queue.filter(item=>item.blockId===c.blockId&&item.exerciseId===c.exerciseId&&item.sets>=c.setNumber);
  if(matches.length!==1)return null;
  const step={...matches[0],setNumber:c.setNumber,totalSets:matches[0].sets};
  const recorded=executionResultForStep(d.execution,step,c.setNumber),skipped=skippedSetForStep(d.execution,step,c.setNumber);
  if(intent.action==='RECORD'?(!recorded||skipped):(!skipped||recorded))return null;
  const command=buildOccurrenceWorkoutCommand(d,{action:'progress',operationId:intent.operationId});
  const proof=await coordinator.readGuidedCanonical(command,scope.accountId);check();
  const ack=proof?.ack;
  if(!hashValid(proof?.receiptHash)||proof.sessionId!==scope.sessionId||
     ack?.kind!=='ack'||ack.entityType!=='training_occurrence'||ack.operationId!==intent.operationId||
     ack.entityId!==scope.occurrenceId||ack.executionId!==scope.executionId||ack.status!=='en_curso'||
     ack.remoteRevision!==intent.occurrenceRevision||ack.executionRevision!==intent.executionRevision+1)return null;
  const again=await checkpoint.readCheckpoint(target);check();
  if(!again||again.etag!==saved.etag||!same(again.snapshot,d))return null;
  const next=await journal.inspect(intent.operationId);check();
  if(next?.state!=='COMMITTING'||!same(next.intent,intent))return null;
  return {...intent,scope,baseOccurrenceRevision:intent.occurrenceRevision,baseExecutionRevision:intent.executionRevision,
    occurrenceRevision:ack.remoteRevision,executionRevision:ack.executionRevision,canonicalOperationId:ack.operationId,
    receiptHash:proof.receiptHash,outcome:'APPLIED',resolution:intent.action==='RECORD'?'RECORDED':'SKIPPED'};
 };
}
// The only host-supplied capability is a private authenticated RPC transport.
// It MUST return parsed RPC data (not a Supabase SDK envelope).
export function createGuidedReceiptRpc(rpc){
 if(typeof rpc!=='function')fail('RECEIPT_RPC_REQUIRED');
 return async (accessToken,command)=>{
  if(typeof accessToken!=='string'||!accessToken||command?.type!=='OCURRENCIA_GUARDAR_PROGRESO')fail('RECEIPT_RPC_INVALID');
  return rpc(accessToken,'iberfit_occurrence_api_u60_v1',{p_action:'RECIBO_GUIADO',p_payload:command});
 };
}
