import {buildPreparedSessionOutline} from './prepared-session-outline.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {computeProgressSummary,confirmedCheckinRecordsForClient,confirmedCheckinDate,checkinValues} from '../engagement/progress-engine.js';
import {confirmedScheduledCompletion,reusableConfirmedSummary,adherenceDecisionContext} from '../engagement/progress-continuity.js';
import {normalizeAppointmentRecord} from '../domain/appointment.js';
import {reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {listExercisePerformanceMemories} from '../engagement/exercise-performance-engine.js';
import {confirmedSessionExecutionsForClient,sessionExecutionCompletionDate,sessionExecutionId,sessionExecutionIsCompleted,sessionExecutionIsConfirmed,sessionCompletionPlanEvidence} from '../domain/session-execution-truth.js';
import {summarizeActionOutcomes,actionOutcomeReviewQuality} from './action-outcome.js';
import {selectInitialIriBaseline,initialIriMeasurementDate} from '../workflows/iri-2-longitudinal.js';
import {evidenceNumber,currentWearableEvidence,observedSet,stableEvidenceJson} from '../domain/evidence-signal.js';
import {executionResultForStep,skippedSetForStep} from '../workflows/session-execution.js';
import {connected360RecentTrainingRows,connected360ActivityContinuity} from '../wearables/v46-production-summary.js';
import {coachPreparationProgression,coachPreparationStrengthHistory} from '../workflows/coach-progression-review.js';
import {connected360CoachContinuity} from '../wearables/v49-coach-activity-contract.js';

function arr(value){return Array.isArray(value)?value:[];}
function unwrap(record){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?{...record,...record.body}:record||{};}
function field(record,...keys){const item=unwrap(record);for(const key of keys){const value=item?.[key]??record?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
function clientIdOf(record){return unambiguousTrainingRecordOwner(record);}
function safeDate(value){if(!value)return null;const date=new Date(value);return Number.isNaN(date.getTime())?null:date;}
function dateOf(record){return field(record,'startAt','start_at','completedAt','completed_at','recordedAt','recorded_at','updatedAt','updated_at','createdAt','created_at','date','fecha');}
function statusOf(record){return String(field(record,'status','estado')||'').trim().toLowerCase();}
function idOf(record){return String(field(record,'id','entityId','entity_id')||'').trim();}
function titleOf(record,fallback='Sesión IBERFIT'){return String(field(record,'title','name','nombre','titulo')||fallback).trim().slice(0,140);}
function forClient(state,key,clientId){const expected=String(clientId||'').trim();return arr(state?.collections?.[key]).filter((item)=>clientIdOf(item)===expected);}
function percent(value){const measured=finite(value);return measured===null?null:Math.round(measured*100);}
function finite(value){return evidenceNumber(value);}
function text(value,max=1600){return String(value??'').trim().slice(0,max);}
// Compare the immutable prescribed queue with the completed workout queue.
 // These counts are informational. Missing results are unknown, never successes.
export function summarizeConfirmedSessionSets(execution){
  const item=unwrap(execution);
  if(!sessionExecutionIsCompleted(item)||!sessionExecutionIsConfirmed(item)||
    !Array.isArray(item.queue)||!item.queue.length||
    !item.results||typeof item.results!=='object'||Array.isArray(item.results))
    return null;
  const original=item.planSnapshot||item.plan_snapshot;
  const sessionId=String(field(item,'sessionId','session_id')||'');
  if(!sessionId||String(original?.sessionId||'')!==sessionId||
    !Array.isArray(original?.queue)||!original.queue.length)return null;
  const sumSets=queue=>{
    let total=0;
    if(queue.length>200)return null;
    for(const item of queue){
      const sets=evidenceNumber(item?.sets,{min:1,max:100,integer:true});
      if(!item?.exerciseId||sets===null)return null;
      total+=sets;
      if(total>2500)return null;
    }
    return total;
  };
  const plannedSets=sumSets(original.queue);
  const executionSets=sumSets(item.queue);
  if(plannedSets===null||executionSets===null)return null;
  let recordedSets=0,skippedSets=0;
  const hasRecordedMetric=result=>observedSet(result)&&[
    ['reps',true],['seconds',false],['distanceKm',false],['distanceM',false],
    ['intervalsCompleted',true],
  ].some(([key,integer])=>evidenceNumber(result[key],{min:0,integer})!==null);
  for(const block of item.queue){
    for(let setNumber=1;setNumber<=block.sets;setNumber++){
      const step={...block,setNumber,totalSets:block.sets};
      const result=executionResultForStep(item,step,setNumber);
      const skipped=skippedSetForStep(item,step,setNumber);
      if(hasRecordedMetric(result)&&skipped)return null; // contradictory ACK
      if(hasRecordedMetric(result))recordedSets++;
      else if(skipped)skippedSets++;
    }
  }
  return Object.freeze({
    plannedSets,executionSets,recordedSets,skippedSets,
    unrecordedSets:executionSets-recordedSets-skippedSets,
    source:'completed-confirmed-snapshot',
  });
}
function feedbackOf(execution){
  const item=unwrap(execution);
  const feedback=item?.feedback&&typeof item.feedback==='object'&&!Array.isArray(item.feedback)?item.feedback:{};
  return Object.freeze({
    sessionRpe:evidenceNumber(feedback.sessionRpe??feedback.session_rpe,{min:1,max:10}),
    comment:text(feedback.comment??feedback.comments??feedback.note??feedback.notes,1200)||null,
    pain:feedback.pain===true||feedback.pain==='true',
    painNotes:text(feedback.painNotes??feedback.pain_notes,800)||null,
  });
}
function nextAppointment(state,clientId,now){
  const nowMs=(now instanceof Date?now:new Date(now)).getTime();
  let selected=null,earliest=Infinity;
  for(const raw of forClient(state,'appointments',clientId)){
    const item=normalizeAppointmentRecord(raw);
    if(item.clientId!==clientId||item.status!=='confirmada')continue;
    const start=safeDate(item.startAt)?.getTime();
    const end=safeDate(item.endAt)?.getTime();
    if(!Number.isFinite(start)||
      !(start>=nowMs||(Number.isFinite(end)&&end>start&&end>nowMs)))continue;
    // Equal start times preserve the original stable source order.
    if(selected===null||start<earliest){
      const links=preparationAliases(raw,['sessionId','session_id']);
      selected=links.size>1||links.has(null)?Object.freeze({...item,sessionLinkUnverified:true}):item;
      earliest=start;
    }
  }
  return selected;
}
const STARTABLE_SESSION_STATES=new Set(['published','publicado','active','activo','enabled','habilitado']);
function latestRecord(records,when=dateOf){
  let chosen=null,mostRecent=-Infinity;
  for(const record of records){
    const time=safeDate(when(record))?.getTime()||0;
    if(chosen===null||time>mostRecent){chosen=record;mostRecent=time;}
  }
  return chosen;
}
// A preparation is not an authorization to execute. Treat contradictory
// identity and lifecycle evidence as unresolved, not as a newer prescription.
const UNAVAILABLE_PREPARATION_STATES=new Set(['cancelada','cancelado','cancelled','canceled','revocada','revocado','revoked','archived','archivada','archivado','deleted','eliminada','eliminado']);
function preparationAliases(record,keys){
  const values=new Set();
  for(const source of [record,record?.body]){
    if(!source||typeof source!=='object'||Array.isArray(source))continue;
    for(const key of keys){
      const raw=source[key];
      if(raw==null||raw==='')continue;
      if(typeof raw!=='string'&&!(Number.isSafeInteger(raw)&&raw>0)){values.add(null);continue;}
      const value=String(raw).trim();
      if(value)values.add(value);
    }
  }
  return values;
}
function preparationLifecycleValid(record){
  const statuses=preparationAliases(record,['status','estado']);
  if(statuses.has(null))return false;
  const categories=new Set();
  for(const raw of statuses){
    const status=raw.toLowerCase();
    if(UNAVAILABLE_PREPARATION_STATES.has(status))return false;
    categories.add(STARTABLE_SESSION_STATES.has(status)?'ready':
      ['draft','borrador','borradora'].includes(status)?'draft':status);
  }
  return categories.size<=1;
}
function sessionForPreparation(state,clientId,appointment){
  if(appointment?.sessionLinkUnverified===true)return null;
  const byId=new Map();
  // Index the loaded directory once. A divergent duplicate or inconsistent
  // owner/ID cannot win by array order. Identical JSON replicas are harmless.
  for(const item of arr(state?.collections?.sessions)){
    const ids=preparationAliases(item,['id','entityId','entity_id']);
    const eligible=ids.size===1&&!ids.has(null)&&clientIdOf(item)===clientId&&preparationLifecycleValid(item);
    for(const id of ids){
      if(id===null)continue;
      if(!eligible){byId.set(id,null);continue;}
      if(!byId.has(id))byId.set(id,item);
      else if(byId.get(id)!==null&&stableEvidenceJson(byId.get(id))!==stableEvidenceJson(item))byId.set(id,null);
    }
  }
  const appointmentSessionId=String(field(appointment,'sessionId','session_id')||'').trim();
  if(appointmentSessionId){
    // An explicit link never falls back to another session.
    return byId.get(appointmentSessionId)||null;
  }
  const sessions=[...byId.values()].filter(Boolean);
  let newestPublished=null,publishedTime=-Infinity;
  let newestAny=null,anyTime=-Infinity;
  for(const item of sessions){
    const stamp=safeDate(dateOf(item))?.getTime()||0;
    if(newestAny===null||stamp>anyTime){newestAny=item;anyTime=stamp;}
    if(STARTABLE_SESSION_STATES.has(statusOf(item))&&
      (newestPublished===null||stamp>publishedTime)){
      newestPublished=item;publishedTime=stamp;
    }
  }
  return newestPublished||newestAny;
}
function latestExecution(state,clientId,now){
  const today=reportCivilDate(now);
  if(!today)return null;
  return latestRecord(confirmedSessionExecutionsForClient(
    state,clientId,{requireCompleted:true,requireDate:false},
  ).filter(record=>isWithinCivilPeriod(sessionExecutionCompletionDate(record),'0001-01-01',today,now)),sessionExecutionCompletionDate);
}
function loadLabel(load){
  if(!load)return null;
  if(load.raw!==undefined&&load.raw!==null&&String(load.raw).trim())return String(load.raw).trim().slice(0,80);
  if(finite(load.value)!==null){
    const unit=String(load.unit||load.comparableKey||'').trim();
    return `${Number(load.value)}${unit?` ${unit}`:''}`;
  }
  return null;
}
function preparationExerciseTargets(session,clientId){
  const targets=new Map();
  const blocks=field(session,'blocks');
  if(!session||clientIdOf(session)!==clientId||!Array.isArray(blocks)||blocks.length>200)return targets;
  const add=(id,prescription)=>{
    if(typeof id!=='string'||!id||id.trim()!==id||id.length>200)return;
    // Repeated exercise IDs (including grouped appearances) cannot support
    // a unique next prescription. Still useful for prioritizing history.
    targets.set(id,targets.has(id)?null:prescription);
  };
  for(const block of blocks){
    if(block?.type==='exercise')add(block.exerciseId,block);
    else if(['biserie','triserie','circuito','amrap','tabata'].includes(block?.type)&&Array.isArray(block.exerciseIds)&&block.exerciseIds.length<=50){
      for(const id of block.exerciseIds)add(id,null);
    }
  }
  return targets.size<=200?targets:new Map();
}
function recentExerciseMemory(state,clientId,exerciseNames=null,now=new Date(),session=null){
  const targets=state?.identity?.role==='coach'?preparationExerciseTargets(session,clientId):new Map();
  return Object.freeze(
    listExercisePerformanceMemories(state,clientId,{limit:6,historyLimit:12,now,preferredExerciseIds:[...targets.keys()]})
      .map((memory)=>{
        const latest=memory.latest||null;
        const name=typeof exerciseNames==='function'
          ?text(exerciseNames(memory.exerciseId),120)
          :null;
        return Object.freeze({
          exerciseId:memory.exerciseId,
          exerciseName:name||memory.exerciseId,
          exposureCount:Number(memory.exposureCount||0),
          completedAt:latest?.completedAt||null,
          lastLoad:loadLabel(latest?.lastLoad),
          peakLoad:loadLabel(latest?.peakLoad),
          averageRpe:finite(latest?.averageRpe),
          averageRir:finite(latest?.averageRir),
          setCount:Number(latest?.setCount||0),
          ...(targets.has(memory.exerciseId)?{
            inPreparedSession:true,
            progressionReview:coachPreparationProgression(memory,targets.get(memory.exerciseId)),
            strengthHistory:coachPreparationStrengthHistory(memory,targets.get(memory.exerciseId)),
          }:{}),
        });
      })
  );
}
function iriContext(state,clientId,progress,now){
  const iri=selectInitialIriBaseline(state?.collections?.iriAssessments,clientId,{now});
  // A longitudinal record cannot stand in for the initial IRI baseline.
  if(!iri)return null;
  const id=idOf(iri),sameBaseline=progress?.iri2?.currentAssessmentId===id;
  const baseline=sameBaseline?progress.iri2:null;
  return Object.freeze({
    assessmentId:id||null,
    assessmentDate:initialIriMeasurementDate(iri)||null,
    status:statusOf(iri)||null,
    assessmentCount:1,
    kind:baseline?.kind||null,
    label:baseline?.label||null,
    detail:baseline?.detail||null,
    comparableCount:Number(baseline?.comparableCount||0),
  });
}
const WELLBEING_SHIFT_THRESHOLD=2;
const WELLBEING_SHIFT_METRICS=Object.freeze([
  Object.freeze({key:'energy',direction:'lower',label:'Energía reciente más baja que en los dos registros previos.'}),
  Object.freeze({key:'sleep',direction:'lower',label:'Sueño reciente más bajo que en los dos registros previos.'}),
  Object.freeze({key:'stress',direction:'higher',label:'Estrés reciente más alto que en los dos registros previos.'}),
  Object.freeze({key:'fatigue',direction:'higher',label:'Fatiga reciente más alta que en los dos registros previos.'}),
  Object.freeze({key:'motivation',direction:'lower',label:'Motivación reciente más baja que en los dos registros previos.'}),
]);
function wellbeingScore(value){
  // Check-in scales are 0–10; invalid or missing values are unknown, never zero.
  const n=finite(value);
  return n!==null&&n>=0&&n<=10?n:null;
}
function wellbeingScores(record){
  const {energy,sleep,stress,fatigue,motivation}=checkinValues(record);
  return Object.freeze({energy,sleep,stress,fatigue,motivation});
}
function pairAverage(values){
  return values.every(Number.isFinite)
    ?values.reduce((sum,value)=>sum+value,0)/values.length
    :null;
}
function wellbeingShift(state,clientId,{now=new Date(),days=28,threshold=WELLBEING_SHIFT_THRESHOLD}={}){
  const end=now instanceof Date?now:new Date(now);
  const endMs=Number.isFinite(end.getTime())?end.getTime():Date.now();
  const startMs=endMs-Math.max(1,Number(days)||28)*86_400_000;
  // Keep only the four newest owner-scoped check-ins. Stable ties preserve
  // input order, and older history is never cloned or sorted.
  const selected=[];
  for(const item of confirmedCheckinRecordsForClient(state,clientId)){
    const time=safeDate(confirmedCheckinDate(item))?.getTime();
    if(!Number.isFinite(time)||time<startMs||time>endMs)continue;
    const index=selected.findIndex(row=>time>row.time);
    const at=index<0?selected.length:index;
    if(at<4)selected.splice(at,0,{time,item});
    if(selected.length>4)selected.pop();
  }
  const rows=selected.map(row=>row.item);
  if(rows.length<4)return Object.freeze({
    available:false,
    reason:'insufficient_checkins',
    checkins:rows.length,
    threshold,
    compared:0,
    signals:Object.freeze([]),
  });
  const scores=rows.map(wellbeingScores);
  const signals=[];
  let compared=0;
  for(const metric of WELLBEING_SHIFT_METRICS){
    const recent=pairAverage([scores[0]?.[metric.key],scores[1]?.[metric.key]]);
    const previous=pairAverage([scores[2]?.[metric.key],scores[3]?.[metric.key]]);
    if(!Number.isFinite(recent)||!Number.isFinite(previous))continue;
    compared+=1;
    const delta=Math.round((recent-previous)*10)/10;
    const adverse=metric.direction==='lower'
      ?delta<=-Math.abs(threshold)
      :delta>=Math.abs(threshold);
    if(!adverse)continue;
    signals.push(Object.freeze({
      key:metric.key,
      direction:metric.direction,
      recent:Math.round(recent*10)/10,
      previous:Math.round(previous*10)/10,
      delta,
      label:metric.label,
    }));
  }
  signals.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  return Object.freeze({
    available:compared>0,
    reason:compared>0?'comparable':'missing_metric_values',
    checkins:rows.length,
    threshold,
    compared,
    signals:Object.freeze(signals),
  });
}

// V44 is a dated daily summary, NOT a verified sensor update time.
// Only expose aggregate context from one provider at a time. Unknown,
// overlapping or stale sources must not manufacture a readiness score.
function wearableContextForPreparation(summary,{now=new Date()}={}){
  const signal=currentWearableEvidence(summary);
  const daysWithData=signal.availableDays??0;
  const recentDays=evidenceNumber(summary?.decision?.currentEvidenceDays,{min:0,integer:true})??0;
  if(!Number.isFinite(daysWithData)||daysWithData<=0)return Object.freeze({
    status:'missing',daysWithData:0,recentDays:0,metrics:null,
  });
  if(summary?.decision?.eligible!==true||recentDays<=0)return Object.freeze({
    status:'historical',daysWithData,recentDays:0,metrics:null,
  });
  const providers=Array.isArray(summary?.decision?.providers)
    ?summary.decision.providers:[];
  if(providers.length!==1)return Object.freeze({
    status:'multiple-sources',daysWithData,recentDays,metrics:null,
  });
  if(!signal.eligible)return Object.freeze({status:'historical',daysWithData,recentDays:0,metrics:null});
  const end=now instanceof Date?now:new Date(now);
  if(!Number.isFinite(end.getTime()))return Object.freeze({
    status:'historical',daysWithData,recentDays:0,metrics:null,
  });
  const today=reportCivilDate(end);
  const rows=(Array.isArray(summary?.records)?summary.records:[]).filter((row)=>{
    if(row?.provider!==signal.provider||typeof row?.date!=='string'||reportCivilDate(row.date)!==row.date||row.date>today)return false;
    const dayEnd=Date.parse(row.date+'T23:59:59Z');
    return Number.isFinite(dayEnd)&&Math.max(0,end.getTime()-dayEnd)<=48*3_600_000;
  });
  if(!rows.length||new Set(rows.map(row=>row.date)).size!==signal.days||rows.length!==signal.days)return Object.freeze({
    status:'historical',daysWithData,recentDays:0,metrics:null,
  });
  const avg=(key)=>{
    const values=rows.map((row)=>row.metrics?.[key]).filter(Number.isFinite);
    return values.length
      ?Math.round(values.reduce((sum,value)=>sum+value,0)/values.length)
      :null;
  };
  const metrics=Object.freeze({
    steps:avg('steps'),
    sleepMinutes:avg('sleepMinutes'),
    restingHeartRate:avg('restingHeartRate'),
  });
  return Object.freeze({
    status:'recent',daysWithData,
    recentDays:new Set(rows.map((row)=>row.date)).size,
    metrics,
  });
}

function reviewReasons({progress,outcomes,feedback,session,wellbeingTrend}={}){
  const reasons=[];
  if(!session)reasons.push(Object.freeze({kind:'session',label:'No hay una sesión preparada para revisar.'}));
  else if(!STARTABLE_SESSION_STATES.has(statusOf(session)))reasons.push(Object.freeze({kind:'session-unpublished',label:'La sesión disponible todavía no está publicada. Revisa y publica antes de iniciar.'}));
  if(outcomes?.openCount)reasons.push(Object.freeze({kind:'decision',label:`${outcomes.openCount} decisión${outcomes.openCount===1?'':'es'} pendiente${outcomes.openCount===1?'':'s'} de resultado.`}));
  if(outcomes?.overdueCount)reasons.push(Object.freeze({kind:'decision-overdue',label:`${outcomes.overdueCount} seguimiento${outcomes.overdueCount===1?'':'s'} con revisión vencida.`}));
  if(outcomes?.dueTodayCount)reasons.push(Object.freeze({kind:'decision-overdue',label:'Hay seguimientos programados para revisión hoy.'}));
  if(outcomes?.conflictCount||outcomes?.unconfirmedCount)reasons.push(Object.freeze({kind:'data',label:'Hay seguimientos pendientes de verificación. No se incluyen en los indicadores.'}));
  if(feedback?.pain)reasons.push(Object.freeze({kind:'pain',label:'La última sesión registró dolor; revisa el contexto antes de decidir.'}));
  const checkinPain=finite(progress?.latestCheckin?.pain);
  if(Number.isFinite(checkinPain)&&checkinPain>0)reasons.push(Object.freeze({kind:'wellbeing',label:'El último check-in incluye dolor informado por el cliente.'}));
  for(const signal of (wellbeingTrend?.signals||[]).slice(0,2))reasons.push(Object.freeze({kind:'wellbeing-shift',label:signal.label}));
  if(Number(progress?.unconfirmedExecutions||0)>0)reasons.push(Object.freeze({kind:'data',label:'Hay ejecuciones sin confirmación que no se usan para decidir.'}));
  if(adherenceDecisionContext(progress).uncertain)reasons.push(Object.freeze({kind:'data',label:'Hay citas sin resolver, ausencias del entrenador o evidencia de agenda pendiente. No atribuirlas a falta de adherencia del cliente.'}));
  if(progress?.dataQuality==='limitada')reasons.push(Object.freeze({kind:'data',label:'La ventana reciente tiene evidencia limitada; evita inferencias amplias.'}));
  // Review safety and integrity before routine administrative tasks. The
  // original ordering remains stable within each priority.
  const priority={pain:0,wellbeing:0,'wellbeing-shift':1,'decision-overdue':2,decision:3,'session-unpublished':4,session:4,data:5};
  return Object.freeze(reasons.sort((a,b)=>(priority[a.kind]??6)-(priority[b.kind]??6)));
}

// Life360 professional review is longitudinal follow-up, never a second IRI.
function reviewCivilDay(value){return reportCivilDate(value);}
function confirmedExecutionDay(record){return reviewCivilDay(sessionExecutionCompletionDate(record));}
export function buildTrainingSinceLastCoachReview(state,clientId,{now=new Date(),outcomes=null}={}){
  const owner=String(clientId||'').trim(),today=reviewCivilDay(now);
  const missing=(reason)=>Object.freeze({available:false,reason,clientId:owner,
    reviewedAt:null,confirmedSessions:null,latestSessionAt:null,
    semantics:'coach-review-followup-not-initial-iri'});
  if(!owner||!today)return missing('invalid-context');
  // The caller's object is not an authorization grant: re-check owner and
  // canonical closed status even if it is supplied by a trusted preparer.
  const decisions=outcomes?.closed||summarizeActionOutcomes(
    state?.collections?.m26Entities||[],owner,{now}).closed;
  // Select the most recent verified follow-up in one pass. Equal dates keep
  // their original order; an invalid civil date is never treated as a review.
  let latestReview=null;
  for(const item of decisions){
    if(item?.clientId!==owner||item.status!=='cerrado'
      ||typeof item.reviewedAt!=='string'
      ||!/^\d{4}-\d{2}-\d{2}$/.test(item.reviewedAt)
      ||item.reviewedAt>today)continue;
    const instant=Date.parse(item.reviewedAt+'T12:00:00Z');
    if(!Number.isFinite(instant)
      ||new Date(instant).toISOString().slice(0,10)!==item.reviewedAt)continue;
    if(!latestReview||item.reviewedAt>latestReview.reviewedAt)
      latestReview=item;
  }
  if(!latestReview)return missing('no-closed-review');
  const elapsed=(Date.parse(today+'T12:00:00Z')
    -Date.parse(latestReview.reviewedAt+'T12:00:00Z'))/86400000;
  if(!Number.isInteger(elapsed)||elapsed<0||elapsed>365)
    return missing('review-out-of-range');
  const seen=new Set();
  let confirmedSessions=0,latestSessionAt=null;
  for(const execution of confirmedSessionExecutionsForClient(state,owner,{
    requireCompleted:true,requireDate:false,
  })){
    const id=sessionExecutionId(execution),day=confirmedExecutionDay(execution);
    if(!id||seen.has(id)||!day||day<=latestReview.reviewedAt||!isWithinCivilPeriod(sessionExecutionCompletionDate(execution),latestReview.reviewedAt,today,now))continue;
    seen.add(id);
    confirmedSessions++;
    if(!latestSessionAt||day>latestSessionAt)latestSessionAt=day;
  }
  return Object.freeze({
    available:true,reason:'verified-loaded-history',clientId:owner,
    reviewedAt:latestReview.reviewedAt,confirmedSessions,latestSessionAt,
    reviewId:latestReview.id,
    semantics:'coach-review-followup-not-initial-iri',
    caveat:'Se cuentan solo ejecuciones confirmadas y fechadas a partir del día siguiente de la última revisión registrada, dentro del historial cargado. No se atribuye causalidad.',
  });
}

export function confirmedCoachTrainingRows(state,clientId,{now=new Date()}={}){
 return connected360RecentTrainingRows(confirmedSessionExecutionsForClient(state,clientId,{requireCompleted:true})
  .filter(record=>sessionExecutionIsCompleted(record,{allowDatedFallback:false}))
  .map(record=>({completedAt:sessionExecutionCompletionDate(record)})),{now});
}
// Reuse the canonical appointment evidence; do not invent a denominator or
// call unresolved/coach-absence appointments failures of the client.
export function preparationAdherenceDetail(progress){
  const evidence=progress?.adherenceEvidence,scheduled=confirmedScheduledCompletion(progress);
  if(!evidence||!scheduled||evidence.denominatorSource!=='scheduled-appointments-only'||
    evidence.plannedSessions!==scheduled.planned||evidence.scheduledCompleted!==scheduled.completed)return null;
  const keys=['missedAppointments','unresolvedAppointments','coachAbsenceAppointments','standaloneExecutions',
    'conflictingAppointments','unverifiedAppointments','conflictingExecutions','unverifiedExecutions','unconfirmedExecutions','contradictoryAppointmentLinks'];
  if(!keys.every(key=>Number.isSafeInteger(evidence[key])&&evidence[key]>=0))return null;
  if(scheduled.completed+evidence.missedAppointments+evidence.unresolvedAppointments+evidence.coachAbsenceAppointments!==scheduled.planned)return null;
  return Object.freeze({fulfilled:scheduled.completed,missed:evidence.missedAppointments,
    unresolved:evidence.unresolvedAppointments,coachAbsence:evidence.coachAbsenceAppointments,
    standalone:evidence.standaloneExecutions,
    needsVerification:keys.slice(4).some(key=>evidence[key]>0)||Number(progress.unconfirmedExecutions||0)>0});
}
// Only use the reconciled, loaded Coach records. Dates are civil dates in
// Santiago; due dates never imply a specific review time or causal effect.
function preparationDecisionContinuity(outcomes,clientId,appointment,now){
  const today=reportCivilDate(now);
  if(!today)return null;
  const appointmentDay=reportCivilDate(field(appointment,'startAt','start_at'));
  const horizon=appointmentDay&&appointmentDay>=today?appointmentDay:today;
  const start=new Date(today+'T12:00:00Z');
  start.setUTCDate(start.getUTCDate()-27);
  const firstDay=start.toISOString().slice(0,10);
  const own=item=>item?.clientId===clientId&&item.visibleToClient===false;
  const priority=item=>!item.reviewAt?'undated':item.reviewAt<today?'overdue':item.reviewAt===today?'today':item.reviewAt<=horizon?'by-appointment':'later';
  const open=outcomes.open.filter(own);
  const pendingByAppointment=open.filter(item=>['overdue','today','by-appointment'].includes(priority(item))).length;
  // Keep just the two most recent documented reviews, ordered by actual
  // review date. Equal dates retain canonical order, no sort of the history.
  const recent=[];
  let recentCount=0,excludedClosedCount=0;
  for(const item of outcomes.closed){
    if(!own(item))continue;
    if(!actionOutcomeReviewQuality(item,{asOf:today}).documented){excludedClosedCount++;continue;}
    if(item.reviewedAt<firstDay)continue;
    recentCount++;
    const index=recent.findIndex(row=>row.reviewedAt<item.reviewedAt);
    if(index>=0)recent.splice(index,0,item);
    else if(recent.length<2)recent.push(item);
    if(recent.length>2)recent.pop();
  }
  return Object.freeze({clientId,today,appointmentDay:appointmentDay&&appointmentDay>=today?appointmentDay:null,
    pendingByAppointment,openCount:open.length,
    open:Object.freeze(open.slice(0,4).map(item=>Object.freeze({...item,reviewPriority:priority(item)}))),
    recentCount,recent:Object.freeze(recent),excludedClosedCount,
    unverifiedCount:outcomes.conflictCount+outcomes.unconfirmedCount});
}
export function buildNextSessionPreparation(state,clientId,{now=new Date(),exerciseName=null,exerciseEquipment=null,summary=null,authorizedCoachDays=null}={}){
  const safeClientId=String(clientId||'').trim();
  if(!safeClientId)return null;
  // Reuse only the same-owner, same-window projection from this render.
  // No persistent cache or cross-route reuse.
  const progress=reusableConfirmedSummary(summary,safeClientId,28,{now})
    ??computeProgressSummary(state,safeClientId,{now,days:28});
  const appointment=nextAppointment(state,safeClientId,now);
  const session=sessionForPreparation(state,safeClientId,appointment);
  const execution=latestExecution(state,safeClientId,now);
  const feedback=feedbackOf(execution);
  const outcomes=summarizeActionOutcomes(state?.collections?.m26Entities||[],safeClientId,{now});
  const sinceLastReview=buildTrainingSinceLastCoachReview(state,safeClientId,{now,outcomes});
  const memories=recentExerciseMemory(state,safeClientId,exerciseName,now,session);
  const iri=iriContext(state,safeClientId,progress,now);
  const wellbeingTrend=wellbeingShift(state,safeClientId,{now});
  const deviceContext=wearableContextForPreparation(progress?.wearable,{now});
  // Canonical executions remain independently usable. External context is
  // an explicit, freshly authorized per-render transport response only,
  // never sourced from the generic state collection or owner-private data.
  const trainingRows=confirmedCoachTrainingRows(state,safeClientId,{now});
  const canonicalContinuity=connected360ActivityContinuity(trainingRows,{now});
  let activityContinuity=canonicalContinuity;
  if(authorizedCoachDays!==null&&state?.identity?.role==='coach'){
    try{activityContinuity=connected360CoachContinuity(authorizedCoachDays,{clientId:safeClientId,now,confirmedRows:trainingRows});}
    catch{/* Invalid, stale or cross-client device context is discarded. */}
  }
  const appointmentSessionId=String(field(appointment,'sessionId','session_id')||'').trim()||null;
  const reasons=[...reviewReasons({progress,outcomes,feedback,session,wellbeingTrend})];
  if(activityContinuity){
    // Keep explicit pain/wellbeing findings ahead of this non-clinical context.
    const position=reasons.findIndex(reason=>!['pain','wellbeing','wellbeing-shift'].includes(reason.kind));
    reasons.splice(position<0?reasons.length:position,0,Object.freeze({
      kind:'activity-continuity',label:activityContinuity.days+(activityContinuity.source==='coach_authorized_activity'
        ?activityContinuity.discipline==='running'
          ?' · Días consecutivos con carrera registrada y compartida. Revisa la recuperación antes de decidir.'
          :' · Días consecutivos con actividad registrada. Revisa la recuperación antes de decidir.'
        :' · Días consecutivos con entrenamiento IBERFIT confirmado. Revisa la recuperación antes de decidir.'),
    }));
  }
  const sessionId=idOf(session)||null;
  const appointmentMismatch=Boolean(appointment?.sessionLinkUnverified===true||(appointmentSessionId&&appointmentSessionId!==sessionId));
  if(appointmentMismatch)reasons.push(Object.freeze({kind:'appointment-session-mismatch',label:'La cita confirmada apunta a una sesión diferente o no disponible. Revisa la vinculación antes de iniciar.'}));
  const appointmentStart=field(appointment,'startAt','start_at')||null;
  const appointmentEnd=field(appointment,'endAt','end_at')||null;
  const sessionStatus=session?statusOf(session):null;
  const sessionStartable=Boolean(sessionId&&STARTABLE_SESSION_STATES.has(sessionStatus)&&!appointmentMismatch);
  const sessionSource=appointmentMismatch?'appointment-mismatch':sessionId&&appointmentSessionId===sessionId
    ?'appointment'
    :sessionStartable
      ?'published'
      :sessionId
        ?'draft-fallback'
        :'none';
  const planEvidence=execution?sessionCompletionPlanEvidence(execution,{includeStrengthDetail:state?.identity?.role==='coach'}):null;
  const planDetail=planEvidence?.coverage?.strengthDetail;
  // Resolve names for the bounded selection, not just the six exercise-memory cards.
  const namedPlanEvidence=planDetail?.length?Object.freeze({...planEvidence,coverage:Object.freeze({...planEvidence.coverage,strengthDetail:Object.freeze(planDetail.map(row=>{
    const resolved=typeof exerciseName==='function'?text(exerciseName(row.exerciseId),120):null;
    return Object.freeze({...row,exerciseName:row.exerciseName||(resolved&&resolved!==row.exerciseId?resolved:null)});
  }))})}):planEvidence;
  const scheduled=confirmedScheduledCompletion(progress);
  const adherencePercent=percent(scheduled?.adherence);

  return Object.freeze({
    kind:'next-session-preparation',
    clientId:safeClientId,
    generatedAt:(now instanceof Date?now:new Date(now)).toISOString(),
    session:Object.freeze({
      id:sessionId,
      title:session?titleOf(session):null,
      status:sessionStatus,
      startable:sessionStartable,
      source:sessionSource,
    }),
    ...(state?.identity?.role==='coach'?{preparedOutline:buildPreparedSessionOutline(session,{clientId:safeClientId,exerciseName,exerciseEquipment})}:{}),
    appointment:appointment?Object.freeze({
      id:idOf(appointment)||null,
      startAt:appointmentStart,
      endAt:appointmentEnd,
      modality:text(field(appointment,'modality','modalidad'),80)||null,
      location:text(field(appointment,'location','ubicacion'),300)||null,
    }):null,
    iri,
    wellbeingShift:wellbeingTrend,
    sinceLastReview,
    deviceContext,
    activityContinuity,
    progress:Object.freeze({
      plannedSessions:Number(progress?.plannedSessions||0),
      completedSessions:Number(progress?.completedSessions||0),
      scheduledCompletedSessions:progress?.scheduledCompletedSessions??null,
      adherence:scheduled?.adherence??null,
      adherencePercent,
      adherenceDetail:state?.identity?.role==='coach'?preparationAdherenceDetail(progress):null,
      averageRpe:finite(progress?.averageRpe),
      lastExecutionRpe:finite(progress?.lastExecutionRpe),
      lastExecutionAt:progress?.lastExecutionAt||null,
      latestCheckinAt:progress?.latestCheckinAt||null,
      latestCheckin:progress?.latestCheckin||null,
      checkinAverage:progress?.checkinAverage||null,
      dataQuality:progress?.dataQuality||'limitada',
      unconfirmedExecutions:Number(progress?.unconfirmedExecutions||0),
    }),
    lastExecution:execution?Object.freeze({
      id:idOf(execution)||null,
      sessionId:String(field(execution,'sessionId','session_id')||'').trim()||null,
      completedAt:sessionExecutionCompletionDate(execution)||null,
      feedback,
      seriesEvidence:summarizeConfirmedSessionSets(execution),
      planEvidence:namedPlanEvidence,
    }):null,
    exerciseMemory:memories,
    decisionContinuity:state?.identity?.role==='coach'?preparationDecisionContinuity(outcomes,safeClientId,appointment,now):null,
    decisions:Object.freeze({
      total:outcomes.total,
      openCount:outcomes.openCount,
      closedCount:outcomes.closedCount,
      overdueCount:outcomes.overdueCount,
      dueTodayCount:outcomes.dueTodayCount,
      conflictCount:outcomes.conflictCount,
      unconfirmedCount:outcomes.unconfirmedCount,
      open:Object.freeze(outcomes.open.slice(0,4)),
      recentClosed:Object.freeze(outcomes.closed.slice(0,2)),
      needsReview:outcomes.needsReview||null,
    }),
    reviewRequired:reasons.length>0,
    reviewReasons:Object.freeze(reasons),
    evidence:Object.freeze({
      dataQuality:progress?.dataQuality||'limitada',
      exerciseMemories:memories.length,
      openDecisions:outcomes.openCount,
      hasIri:Boolean(iri),
      hasRecentExecution:Boolean(execution),
      hasRecentCheckin:Boolean(progress?.latestCheckinAt),
      hasWellbeingComparison:wellbeingTrend?.available===true,
    }),
    safety:Object.freeze({
      automaticLoadChange:false,
      automaticExerciseChange:false,
      automaticClinicalDecision:false,
      coachConfirmationRequired:true,
      note:'Resumen informativo para el Coach. No modifica cargas, ejercicios, planificación ni mensajes automáticamente.',
    }),
  });
}

export const __nextSessionPreparationInternals=Object.freeze({
  unwrap,field,clientIdOf,dateOf,statusOf,nextAppointment,sessionForPreparation,
  latestExecution,feedbackOf,recentExerciseMemory,reviewReasons,loadLabel,
  wellbeingScores,wellbeingShift,wearableContextForPreparation,pairAverage,WELLBEING_SHIFT_THRESHOLD,
  STARTABLE_SESSION_STATES,
});
