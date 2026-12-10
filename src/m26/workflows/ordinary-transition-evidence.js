// EX94C.5: exact bounded response contract shared by the wire and recovery.
// No authorization, persistence, full execution or retirement claim is made here.
const fields=(...values)=>Object.freeze(values);
const base=fields('kind','operationId','actorUserId','clientId','sessionId','commandType','executionId','executionRevision','remoteRevision','currentExecutionRevision','fullExecutionVerified','journalRetirementAllowed','submittedPreparationVerified','submittedClockFieldsVerified');
const progress=Object.freeze({method:'ordinaryProgressProof',rpc:'iberfit_ordinary_progress_proof_v1',kind:'verified-ordinary-progress-evidence',required:fields('submittedSnapshotVerified','projectedFieldsVerified','preparationReadValidated','activeLockVerified','transitionEventVerified'),optional:fields(),clockRequired:false});
const pauseResume=Object.freeze({method:'ordinaryPauseResumeProof',rpc:'iberfit_ordinary_pause_resume_proof_v1',kind:'verified-ordinary-pause-resume-evidence',required:fields('submittedPatchVerified','preparationReadValidated','activeLockVerified','transitionEventVerified'),optional:fields(),clockRequired:true});
const cancellation=Object.freeze({method:'ordinaryCancellationProof',rpc:'iberfit_ordinary_cancellation_proof_v1',kind:'verified-ordinary-cancellation-evidence',required:fields('submittedPatchVerified','normalizedReasonVerified','preparationReadValidated','terminalStateVerified','cancellationSideEffectsVerified'),optional:fields('appointmentLinked'),clockRequired:true});
export function ordinaryTransitionEvidenceContract(type){
 switch(type){
 case 'EJECUCION_GUARDAR_PROGRESO':return progress;
 case 'EJECUCION_PAUSAR':case 'EJECUCION_REANUDAR':return pauseResume;
 case 'EJECUCION_CANCELAR':return cancellation;
 default:return null;
 }
}
const fail=()=>{throw Error('M26_ORDINARY_TRANSITION_EVIDENCE_INVALID');};
export function verifyOrdinaryTransitionEvidence(raw,{command,sessionId,actorUserId}={}){
 const c=ordinaryTransitionEvidenceContract(command?.type);
 if(!c||command.entityType!=='session_execution'||!Number.isSafeInteger(command.baseRevision)||command.baseRevision<1||command.baseRevision===Number.MAX_SAFE_INTEGER)fail();
 const keys=[...base,...c.required,...c.optional],rev=command.baseRevision+1;
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k))||
 raw.kind!==c.kind||raw.operationId!==command.operationId||raw.actorUserId!==actorUserId||raw.clientId!==command.clientId||
 raw.sessionId!==sessionId||raw.commandType!==command.type||raw.executionId!==command.entityId||
 raw.executionRevision!==rev||raw.remoteRevision!==rev||raw.currentExecutionRevision!==rev||
 raw.fullExecutionVerified!==false||raw.journalRetirementAllowed!==false||
 !c.required.every(k=>raw[k]===true)||!c.optional.every(k=>typeof raw[k]==='boolean')||
 typeof raw.submittedClockFieldsVerified!=='boolean'||(c.clockRequired&&raw.submittedClockFieldsVerified!==true))fail();
 const submitted=Object.hasOwn(command.payload??{},'preparationResults');
 if(raw.submittedPreparationVerified!==(c===progress&&submitted)||(c!==progress&&submitted))fail();
 if(c===cancellation&&Object.hasOwn(command.payload?.patch??{},'appointmentId')&&raw.appointmentLinked!==(command.payload.patch.appointmentId!=null))fail();
 return Object.freeze({...raw});
}
