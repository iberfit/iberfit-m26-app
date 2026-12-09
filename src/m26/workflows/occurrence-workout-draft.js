// SIGNATURE U47 · date-scoped, server-snapshot-verified workout preparation.
// This is a private, opt-in contract bridge; NO UI mount or public RPC grant.
// A dated execution MUST NOT call the legacy canonical session dispatcher.
import {
  createExecution,startExecution,currentStep,advanceExecution,
  executionResultForStep,skippedSetForStep,
} from './session-execution.js';
import {assertPreparationTransportReady} from './strength-preparation.js';
import {buildOccurrenceScopedCommand} from '../domain/occurrence-commands.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const DATE=/^\d{4}-\d{2}-\d{2}$/u;
const fail=reason=>{throw new Error('U47_'+reason);};
// The U31 start ACK exposes the same PostgreSQL clock as the persisted
// execution. Use it instead of starting a second, device-local clock after
// network latency. Older isolated mocks without serverAt remain compatible.
function authoritativeAckClock(value,{required=false}={}){
  if(value==null&&!required)return null;
  if(typeof value!=='string'||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)||
    !Number.isFinite(Date.parse(value)))fail('ACK_SERVER_CLOCK_INVALID');
  return new Date(value).toISOString();
}
function uuid(value){
  if(typeof value!=='string'||!UUID.test(value))fail('IDENTITY_INVALID');
  return value.toLowerCase();
}
function revision(value){
  if(!Number.isSafeInteger(value)||value<0)fail('REVISION_INVALID');
  return value;
}
function sameField(a,b){return String(a??'')===String(b??'');}
function validDate(value){
  if(typeof value!=='string'||!DATE.test(value))fail('DATE_INVALID');
  const [y,m,d]=value.split('-').map(Number),check=new Date(Date.UTC(y,m-1,d));
  if(check.getUTCFullYear()!==y||check.getUTCMonth()+1!==m||check.getUTCDate()!==d)
    fail('DATE_INVALID');
  return value;
}
export function canonicalJson(value){
  if(Array.isArray(value))return value.map(canonicalJson);
  if(value&&typeof value==='object'){
    return Object.fromEntries(Object.keys(value).sort()
      .map(key=>[key,canonicalJson(value[key])]));
  }
  return value;
}
// U44 verification is deliberately against raw frozen blocks, not against
// the sports player's normalized prescription (which adds defaults).
// This protects start and recovery without rebuilding the training plan.
export function assertFrozenOccurrencePrescription(snapshot){
  const fail=()=>{throw new Error('U47_PRESCRIPTION_DRIFT');};
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const scalarId=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=160&&!/[\u0000-\u001f\u007f]/u.test(v);
  const same=(a,b)=>{
    if(a===b)return true;
    if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
    if(!object(a)||!object(b))return false;
    const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>own(b,k)&&same(a[k],b[k]));
  };
  const count=v=>{if(v==null)return 1;if((typeof v!=='number'&&typeof v!=='string')||!/^\d{1,3}$/u.test(String(v)))fail();const n=Number(v);if(!Number.isInteger(n)||n<1||n>100)fail();return n;};
  if(!object(snapshot)||!Array.isArray(snapshot.blocks)||snapshot.blocks.length<1||snapshot.blocks.length>300||!Array.isArray(snapshot.queue)||snapshot.queue.length<1||snapshot.queue.length>500)fail();
  const blockIds=new Set();let i=0;
  const verify=expected=>{if(i>=snapshot.queue.length||!same(snapshot.queue[i],expected))fail();i++;};
  for(const block of snapshot.blocks){
    if(!object(block)||!scalarId(block.id)||blockIds.has(block.id))fail();
    blockIds.add(block.id);
    if(block.type==='exercise'){
      if(!scalarId(block.exerciseId))fail();
      const {id,type,exerciseId,sets,...prescription}=block;
      verify({blockId:id,exerciseId,sets:count(sets),prescription});
    }else{
      if(!['biserie','triserie','circuito','amrap','tabata'].includes(block.type)||!Array.isArray(block.exerciseIds)||block.exerciseIds.length<1||block.exerciseIds.length>50)fail();
      const members=new Set();const sets=count(block.rounds);
      if(block.prescriptions!=null&&!object(block.prescriptions))fail();
      for(const [groupOrder,exerciseId] of block.exerciseIds.entries()){
        // A repeated exercise within one block aliases its result storage key.
        // The same exercise in DIFFERENT blocks remains supported.
        if(!scalarId(exerciseId)||members.has(exerciseId))fail();members.add(exerciseId);
        const prescription=block.prescriptions&&own(block.prescriptions,exerciseId)?block.prescriptions[exerciseId]:{};
        if(!object(prescription))fail();
        verify({blockId:block.id,exerciseId,sets,groupType:block.type,groupOrder,groupSize:block.exerciseIds.length,prescription});
      }
    }
  }
  if(i!==snapshot.queue.length)fail();
  return true;
}

function verifyQueue(reference,prepared){
  if(!Array.isArray(reference)||reference.length<1||reference.length>500
    ||reference.length!==prepared.length)fail('QUEUE_DRIFT');
  const comparable=item=>({
    blockId:String(item?.blockId??''),
    exerciseId:String(item?.exerciseId??''),
    sets:item?.sets,
    groupType:item?.groupType??null,
    groupOrder:item?.groupOrder??null,
    groupSize:item?.groupSize??null,
  });
  for(let i=0;i<reference.length;i++){
    const server=comparable(reference[i]),local=comparable(prepared[i]);
    if(!server.blockId||!server.exerciseId||
      JSON.stringify(server)!==JSON.stringify(local))
      fail('QUEUE_DRIFT');
    if(!reference[i]?.prescription||typeof reference[i].prescription!=='object'
      ||Array.isArray(reference[i].prescription))
      fail('QUEUE_DRIFT');
  }
}
/**
 * The caller MUST supply the private U30 source snapshot fetched under actual
 * authenticated server authorization. U33 CALENDARIO intentionally does not
 * return this snapshot. No caller-provided exercise list is sent as authority.
 * Only a confirmed, not-yet-started occurrence may create a NEW local draft.
 */
export function createOccurrenceWorkoutDraft({
  occurrence,prescriptionSnapshot,executionId,
}={}){
  if(!occurrence||typeof occurrence!=='object'||Array.isArray(occurrence)
    ||!prescriptionSnapshot||typeof prescriptionSnapshot!=='object'
    ||Array.isArray(prescriptionSnapshot))fail('PRIVATE_SNAPSHOT_REQUIRED');
  const clientId=uuid(occurrence.clientId);
  const occurrenceId=uuid(occurrence.id);
  const sessionId=uuid(occurrence.sessionId);
  const id=uuid(executionId);
  const localDate=validDate(occurrence.localDate);
  const occurrenceRevision=revision(occurrence.revision);
  if(occurrence.status!=='confirmada'||occurrence.executionId!=null)
    fail('OCCURRENCE_NOT_STARTABLE');
  if(occurrence.timeZone!=='America/Santiago')
    fail('TIME_ZONE_MISMATCH');
  if(uuid(prescriptionSnapshot.clientId)!==clientId
    ||uuid(prescriptionSnapshot.sessionId)!==sessionId)
    fail('SNAPSHOT_OWNER_MISMATCH');
  if(!Array.isArray(prescriptionSnapshot.blocks)
    ||!Array.isArray(prescriptionSnapshot.queue))
    fail('PRIVATE_SNAPSHOT_REQUIRED');
  // Clone to avoid caller mutation of a plan while a workout is under way.
  const session={id:sessionId,clientId,
    ...(typeof prescriptionSnapshot.title==='string'?{title:prescriptionSnapshot.title}:{}),
    ...(typeof prescriptionSnapshot.cycleId==='string'&&UUID.test(prescriptionSnapshot.cycleId)?{cycleId:prescriptionSnapshot.cycleId}:{}),
    blocks:structuredClone(prescriptionSnapshot.blocks)};
  const execution=createExecution({session,clientId,executionId:id});
  verifyQueue(prescriptionSnapshot.queue,execution.queue);
  assertFrozenOccurrencePrescription(prescriptionSnapshot);
  return {
    kind:'iberfit.occurrence-workout-draft.v1',
    clientId,occurrenceId,sessionId,localDate,
    occurrenceRevision,executionRevision:null,
    phase:'ready',session,execution,
  };
}
function assertDraft(draft){
  if(draft?.kind!=='iberfit.occurrence-workout-draft.v1'
    ||!draft.execution||!draft.session
    ||uuid(draft.clientId)!==uuid(draft.execution.clientId)
    ||uuid(draft.sessionId)!==uuid(draft.execution.sessionId)
    ||uuid(draft.sessionId)!==uuid(draft.session.id)
    ||uuid(draft.clientId)!==uuid(draft.session.clientId))
    fail('DRAFT_IDENTITY_DRIFT');
  revision(draft.occurrenceRevision);
}
const writes=Object.freeze({
  start:'OCURRENCIA_INICIAR',
  progress:'OCURRENCIA_GUARDAR_PROGRESO',
  pause:'OCURRENCIA_PAUSAR',
  resume:'OCURRENCIA_REANUDAR',
  complete:'OCURRENCIA_COMPLETAR',
});
/**
 * Does not dispatch or persist data. U40/U42/U45 must durably journal any
 * returned command before transport. Distinct occurrence/execution CAS only.
 */
export function buildOccurrenceWorkoutCommand(draft,{action,operationId}={}){
  assertDraft(draft);
  assertPreparationTransportReady(draft.execution);
  const type=writes[action];
  if(!type)fail('ACTION_FORBIDDEN');
  const payload={
    type,operationId:uuid(operationId),
    clientId:draft.clientId,occurrenceId:uuid(draft.occurrenceId),
    baseRevision:draft.occurrenceRevision,
    executionId:uuid(draft.execution.id),
  };
  if(action==='start'){
    if(draft.phase!=='ready'||draft.execution.status!=='ready'
      ||draft.executionRevision!==null)fail('START_NOT_READY');
  }else{
    if(draft.phase!=='active'||!Number.isSafeInteger(draft.executionRevision)
      ||draft.executionRevision<1)fail('EXECUTION_NOT_ACKNOWLEDGED');
    payload.executionBaseRevision=draft.executionRevision;
    if(action==='pause'&&draft.execution.status!=='active')fail('PAUSE_NOT_ACTIVE');
    if(action==='resume'&&draft.execution.status!=='paused')fail('RESUME_NOT_PAUSED');
    if(['pause','resume'].includes(action))return buildOccurrenceScopedCommand(payload);
    if(!draft.execution.results||typeof draft.execution.results!=='object'
      ||Array.isArray(draft.execution.results))fail('RESULTS_INVALID');
    payload.results=structuredClone(draft.execution.results);
    payload.skippedSets=structuredClone(draft.execution.skippedSets||{});
    if(action==='complete'){
      if(draft.execution.status!=='completed'||!draft.execution.feedback)
        fail('COMPLETION_NOT_READY');
      payload.feedback=structuredClone(draft.execution.feedback);
    }else if(!['active','awaiting_feedback'].includes(draft.execution.status)){
      fail('PROGRESS_NOT_READY');
    }
  }
  return buildOccurrenceScopedCommand(payload);
}
/**
 * Apply ONLY a U40-confirmed ACK for the exact date/execution/operation.
 * Never call this for a conflict, rejected command or uncertain network error.
 * A reloaded draft requires a fresh authenticated server snapshot, not an
 * optimistic reconstruction from a cached operation.
 */
export function applyOccurrenceWorkoutAck(draft,command,ack){
  assertDraft(draft);
  if(!ack||ack.kind!=='ack'||!command||
    uuid(command.clientId)!==draft.clientId
    ||uuid(command.entityId)!==draft.occurrenceId
    ||uuid(command.payload?.executionId)!==uuid(draft.execution.id)
    ||uuid(command.operationId)!==uuid(ack.operationId)
    ||uuid(ack.entityId)!==draft.occurrenceId
    ||uuid(ack.executionId)!==uuid(draft.execution.id))
    fail('ACK_IDENTITY_MISMATCH');
  const action=Object.keys(writes).find(k=>writes[k]===command.type);
  if(!action)fail('ACK_ACTION_INVALID');
  const serverAt=['start','pause'].includes(action)
    ?authoritativeAckClock(ack.serverAt,{required:action==='pause'}):null;
  const status=action==='complete'?'completada':'en_curso';
  if(['pause','resume'].includes(action)){
    const paused=action==='pause';
    if(ack.executionStatus!==(paused?'pausada':'en_curso')||
      !Number.isSafeInteger(ack.accumulatedActiveMs)||
      ack.accumulatedActiveMs<0||ack.accumulatedActiveMs>604800000||
      (paused&&ack.activeSince!==null)||
      (!paused&&!Number.isFinite(Date.parse(ack.activeSince))))
      fail('ACK_U72_CLOCK_INVALID');
  }
  if(ack.status!==status||!Number.isSafeInteger(ack.remoteRevision)
    ||!Number.isSafeInteger(ack.executionRevision)
    ||ack.executionRevision<1||ack.remoteRevision<draft.occurrenceRevision)
    fail('ACK_REVISION_INVALID');
  if(action==='start'){
    if(draft.phase!=='ready'||draft.execution.status!=='ready'
      ||command.baseRevision!==draft.occurrenceRevision
      ||ack.remoteRevision!==draft.occurrenceRevision+1
      ||ack.executionRevision!==1)fail('ACK_START_INVALID');
    startExecution(draft.execution);
    if(serverAt){
      draft.execution.startedAt=serverAt;
      draft.execution.activeSince=serverAt;
    }
    draft.phase='active';
  }else{
    if(draft.phase!=='active'
      ||command.baseRevision!==draft.occurrenceRevision
      ||command.payload.executionBaseRevision!==draft.executionRevision
      ||ack.executionRevision!==draft.executionRevision+1
      ||(['progress','pause','resume'].includes(action)&&ack.remoteRevision!==draft.occurrenceRevision)
      ||(action==='complete'&&(draft.execution.status!=='completed'
        ||ack.remoteRevision!==draft.occurrenceRevision+1)))
      fail('ACK_CAS_INVALID');
    if(action==='pause'){
      if(draft.execution.status!=='active')fail('ACK_PAUSE_INVALID');
      draft.execution.status='paused';draft.execution.activeSince=null;
      draft.execution.pausedAt=serverAt;
      draft.execution.accumulatedActiveMs=ack.accumulatedActiveMs;
    }
    if(action==='resume'){
      if(draft.execution.status!=='paused')fail('ACK_RESUME_INVALID');
      draft.execution.status='active';draft.execution.pausedAt=null;
      draft.execution.activeSince=ack.activeSince;
      draft.execution.accumulatedActiveMs=ack.accumulatedActiveMs;
    }
    if(action==='complete')draft.phase='completed';
  }
  draft.occurrenceRevision=ack.remoteRevision;
  draft.executionRevision=ack.executionRevision;
  draft.execution.revision=ack.executionRevision;
  return draft;
}

/**
 * SIGNATURE U48 · Resume a DATED execution from a fresh privately authorized
 * server record. In-flight writes MUST first be reconciled via U40/U42/U45.
 * Never rehydrate from U33's public calendar projection or localStorage.
 * Never restart the canonical prescription when this read fails.
 */
export function rehydrateOccurrenceWorkoutDraft({
  occurrence,prescriptionSnapshot,executionBody,
}={}){
  if(!occurrence||!executionBody||typeof executionBody!=='object'
    ||Array.isArray(executionBody)
    ||occurrence.status!=='en_curso'
    ||occurrence.timeZone!=='America/Santiago'
    ||!Number.isSafeInteger(occurrence.revision)||occurrence.revision<2
    ||!['en_curso','pausada'].includes(executionBody.status))
    fail('REHYDRATION_NOT_ACTIVE');
  assertPreparationTransportReady(executionBody);
  const executionId=uuid(occurrence.executionId);
  if(uuid(executionBody.id)!==executionId
    ||uuid(executionBody.clientId)!==uuid(occurrence.clientId)
    ||uuid(executionBody.sessionId)!==uuid(occurrence.sessionId)
    ||uuid(executionBody.occurrenceId)!==uuid(occurrence.id))
    fail('REHYDRATION_OWNER_MISMATCH');
  if(!executionBody.sourceSnapshot
    ||uuid(executionBody.sourceSnapshot.clientId)!==uuid(occurrence.clientId)
    ||uuid(executionBody.sourceSnapshot.sessionId)!==uuid(occurrence.sessionId))
    fail('REHYDRATION_SOURCE_MISMATCH');
  if(!Array.isArray(executionBody.sourceSnapshot.queue)
    ||JSON.stringify(canonicalJson(executionBody.sourceSnapshot.queue))!==
      JSON.stringify(canonicalJson(prescriptionSnapshot?.queue))
    ||JSON.stringify(canonicalJson(executionBody.sourceSnapshot.blocks))!==
      JSON.stringify(canonicalJson(prescriptionSnapshot?.blocks)))
    fail('REHYDRATION_SOURCE_MISMATCH');
  const execRevision=revision(executionBody.revision);
  if(execRevision<1||!executionBody.results
    ||typeof executionBody.results!=='object'
    ||Array.isArray(executionBody.results)
    ||!executionBody.skippedSets
    ||typeof executionBody.skippedSets!=='object'
    ||Array.isArray(executionBody.skippedSets))
    fail('REHYDRATION_RESULTS_INVALID');
  const started=Date.parse(executionBody.startedAt);
  if(!Number.isFinite(started)||started>Date.now()+5*60_000)
    fail('REHYDRATION_START_INVALID');
  // Reuse the one existing sports motor; the server's frozen U44 queue must
  // match its exercise/group ordering before restoring any progress.
  const draft=createOccurrenceWorkoutDraft({
    occurrence:{...occurrence,status:'confirmada',executionId:null},
    prescriptionSnapshot,executionId,
  });
  verifyQueue(executionBody.queue,draft.execution.queue);
  startExecution(draft.execution);
  draft.execution.startedAt=new Date(started).toISOString();
  const active=executionBody.status!=='pausada';
  const ms=Number(executionBody.accumulatedActiveMs??0);
  if(!Number.isSafeInteger(ms)||ms<0||ms>604800000)
    fail('REHYDRATION_TIMER_INVALID');
  if(!active&&(executionBody.activeSince!=null||
    !Number.isFinite(Date.parse(executionBody.pausedAt))))
    fail('REHYDRATION_PAUSED_CLOCK_INVALID');
  draft.execution.activeSince=active
    ?(executionBody.activeSince||draft.execution.startedAt):null;
  draft.execution.accumulatedActiveMs=ms;
  draft.execution.results=structuredClone(executionBody.results);
  draft.execution.skippedSets=structuredClone(executionBody.skippedSets);
  draft.execution.events=Array.isArray(executionBody.events)
    ?structuredClone(executionBody.events):[];
  draft.execution.revision=execRevision;
  draft.phase='active';
  draft.executionRevision=execRevision;
  // Move only across sets the server has already persisted; never mark a
  // missing result complete. A wholly resolved workout may await feedback.
  const maxSteps=draft.execution.queue.reduce((sum,item)=>sum+item.sets,0);
  for(let index=0;index<maxSteps;index++){
    const step=currentStep(draft.execution,draft.session);
    if(!step||(!executionResultForStep(draft.execution,step)
      &&!skippedSetForStep(draft.execution,step)))break;
    advanceExecution(draft.execution);
  }
  if(executionBody.status==='pausada'){
    draft.execution.status='paused';
    draft.execution.activeSince=null;
    draft.execution.pausedAt=executionBody.pausedAt;
  }
  // Navigating to persisted results is reconstruction, NOT a new training
  // event. Keep the authoritative server history without fabricated steps.
  draft.execution.events=Array.isArray(executionBody.events)
    ?structuredClone(executionBody.events):[];
  return draft;
}
