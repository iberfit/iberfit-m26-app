import {summarizeWearableData} from '../wearables/normalization.js';
import {evidenceNumber,observedSet,observedLoadKg,stableEvidenceJson,observedMetricNumber,observedExerciseContext} from '../domain/evidence-signal.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {reportResultCollection,verifiedSportCoordinates} from '../workflows/report-result-coordinates.js';
import {buildPeriodSportProjection,SPORT_REPORT_LABELS} from '../workflows/report-sport-evidence.js';
import {confirmedAdherenceEvidence} from './confirmed-adherence.js';
import {parseDateValue,reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {confirmedFirstSessionDraft,validateFirstSessionDraft} from '../workflows/iri-first-session.js';
import {IRI_INITIAL_DIAGNOSTIC_KIND} from '../workflows/iri-2-longitudinal.js';
import {
  confirmedSessionExecutionsForClient,
  unconfirmedSessionExecutionIds as unconfirmedCompletionIds,
  sessionExecutionIsConfirmed as executionIsConfirmed,
  sessionExecutionIsCompleted as executionIsCompleted,
  sessionExecutionId,
  sessionExecutionCompletionDate,
  reconcileSessionExecutionsForClient,
  readOriginalExecutionPrescription,
  originalSeriesCoverage,
} from '../domain/session-execution-truth.js';
function clone(value){return value==null?value:structuredClone(value);}
function arr(value){return Array.isArray(value)?value:[];}
function first(record,...keys){for(const key of keys){const value=record?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
function clientIdOf(record){return first(record,'clientId','client_id','clienteId','cliente_id');}
function statusOf(record){return String(first(record,'status','estado')||'').trim().toLowerCase();}
function dateOf(record){return first(record,
  'completedAt','completed_at','endedAt','ended_at','recordedAt','recorded_at',
  'assessmentDate','assessment_date','evaluatedAt','evaluated_at','startAt','start_at',
  'scheduledAt','scheduled_at','savedAt','saved_at','createdAt','created_at','date','fecha');}
function safeDate(value){return parseDateValue(value);}
function number(value,range={}){return evidenceNumber(typeof value==='string'?value.trim().replace(',','.'):value,range);}
function round(value,digits=1){if(!Number.isFinite(value))return null;const p=10**digits;return Math.round(value*p)/p;}
function within(date,from,to){const time=safeDate(date)?.getTime();return Number.isFinite(time)&&time>=from.getTime()&&time<=to.getTime();}
function byDateDesc(a,b){return (safeDate(dateOf(b))?.getTime()||0)-(safeDate(dateOf(a))?.getTime()||0);}
function collection(state,key){return arr(state?.collections?.[key]);}
function forClient(state,key,clientId){return collection(state,key).filter((item)=>clientIdOf(item)===clientId);}
function unwrap(record){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?{...record,...record.body}:record;}

function rowsFrom(value){
  if(Array.isArray(value))return value.filter((row)=>row&&typeof row==='object'&&!Array.isArray(row));
  if(value&&typeof value==='object')return Object.values(value).filter((row)=>row&&typeof row==='object'&&!Array.isArray(row));
  return [];
}
function setRows(execution){
  const source=unwrap(execution)||{};
  const candidates=[source.results,source.setResults,source.set_results,source.progressSnapshot?.results,source.progress_snapshot?.results,source.feedback?.sets];
  for(const candidate of candidates){const rows=rowsFrom(candidate);if(rows.length)return rows;}
  return [];
}
function rpeValues(execution){return setRows(execution).filter(observedSet).map((row)=>observedMetricNumber(row,['rpe','actualRpe','actual_rpe'],{min:1,max:10})).filter(Number.isFinite);}
// Resolve the recorded collection before unwrapping: aliases must agree.
// An immutable plan can prove series coverage; a legacy result list cannot.
function recordedVolume(execution,{original,coverage,points}){
  const result=reportResultCollection(execution),skips=reportResultCollection(execution,['skippedSets','skipped_sets']);
  if(result.conflict||skips.conflict)return {volume:null,comparisonKey:null};
  const rawRows=rowsFrom(result.raw);
  const source=unwrap(execution)||{};
  const declared=[execution,execution?.body].some(record=>record&&['results','setResults','set_results'].some(key=>record[key]!=null&&record[key]!==''));
  const rows=declared?rawRows:setRows(source);
  const rawCount=Array.isArray(result.raw)?result.raw.length:Object.keys(result.raw).length;
  let complete=original.kind!=='invalid'&&(!declared||rawRows.length===rawCount),entries=[];
  if(original.snapshot){
    entries=points.map(point=>({row:point.row,coordinate:[point.blockIndex,point.block.type,point.exerciseId,point.setNumber]}));
    complete=complete&&Boolean(coverage?.completeEvidence&&coverage.matchedRecordedSets===coverage.plannedSets&&
      coverage.matchedSkippedSets===0&&coverage.unlinkedRecordedSets===0&&coverage.unlinkedSkippedSets===0&&entries.length===rows.length);
  }else{
    // Legacy explicit coordinates can be duplicated or contradicted by a skip.
    // Different explicit blocks remain distinct; unscoped claims are ambiguous.
    const groups=new Map(),claims=[];
    const aliases=(row,keys)=>keys.map(key=>row[key]).filter(v=>v!==undefined&&v!==null&&v!=='');
    const exact=values=>values.length&&values.every(v=>v===values[0])?values[0]:null;
    const add=(row,skip)=>{
      const ids=aliases(row,['exerciseId','exercise_id','exerciseKey','exercise_key']);
      const numbers=aliases(row,['setNumber','set_number','serie','series']).map(v=>evidenceNumber(v,{min:1,max:10000,integer:true}));
      const blocks=aliases(row,['blockId','block_id']);
      const id=exact(ids),number=exact(numbers),block=exact(blocks);
      const valid=(!ids.length||typeof id==='string'&&id.trim())&&(!numbers.length||number!==null)&&(!blocks.length||typeof block==='string'&&block.trim());
      const claim={row,skip,valid,id,number,block,groups:[]};claims.push(claim);
      // An invalid alias also poisons every plausible coordinate.
      for(const x of new Set(ids.filter(v=>typeof v==='string'&&v.trim())))for(const n of new Set(numbers.filter(v=>v!==null))){
        const key=JSON.stringify([x,n]);const group=groups.get(key)||[];group.push(claim);groups.set(key,group);claim.groups.push(key);
      }
    };
    for(const row of rows)add(row,false);
    for(const row of rowsFrom(skips.raw))add(row,true);
    for(const claim of claims){
      const ambiguous=claim.groups.some(key=>groups.get(key).some(other=>other!==claim&&(!claim.block||!other.block||claim.block===other.block||!other.valid)));
      if(!claim.valid||ambiguous||claim.skip||!observedSet(claim.row)){complete=false;continue;}
      if(claim.groups.some(key=>groups.get(key).length>1))complete=false;
      entries.push({row:claim.row,coordinate:[claim.id,claim.number]});
    }
  }
  let total=0,measured=0;const items=[];
  for(const {row,coordinate} of entries){
    const id=String(first(row,'exerciseId','exercise_id','exerciseKey','exercise_key')||'').trim();
    const reps=observedMetricNumber(row,['reps','actualReps','actual_reps','repetitions','repeticiones'],{min:0,max:10000,integer:true});
    const load=epKnownLoadKg(row),context=observedExerciseContext(row);
    if(!Number.isFinite(reps)||!Number.isFinite(load)){complete=false;continue;}
    total+=reps*load;measured++;
    if(!id||!context){complete=false;continue;}
    items.push(JSON.stringify([coordinate,id,context.variantId,context.side,context.equipmentId,context.loadBasis,context.loadUnit]));
  }
  const key=complete&&items.length&&items.length===entries.length?JSON.stringify([original.snapshot?'original':'legacy',items.sort((a,b)=>a<b?-1:a>b?1:0)]):null;
  return {volume:measured?total:null,comparisonKey:key,originalCoverage:Boolean(original.snapshot&&key)};
}
// Scope strength to explicit original prescriptions, not a mutable catalog,
// session label or an inferred measurement profile. Do not mix load bases.
function recordedStrengthVolume({original,coverage,points}){
  const snapshot=original.snapshot;
  const unknown={classified:false,plannedSets:0,measuredSets:0,volume:null,comparisonKey:null,originalCoverage:false};
  if(!snapshot)return unknown;
  if(!coverage)return unknown;
  const profiles=new Set(['strength','power','endurance','intervals','isometric','mobility','carry']);
  const expected=new Map(),queueByCoordinate=new Map();let classified=true,protocolConsistent=true;
  const queueRows=arr(snapshot.queue);if(queueRows.length>500)return unknown;
  for(const q of queueRows){const key=JSON.stringify([q?.blockId,q?.exerciseId]);const list=queueByCoordinate.get(key)||[];list.push(q);queueByCoordinate.set(key,list);}
  for(const [index,block] of snapshot.blocks.entries()){
    const individual=block.type==='exercise'||(!block.type&&(block.exerciseId||block.exercise_id));
    const ids=individual?[block.exerciseId||block.exercise_id]:block.exerciseIds;
    const count=Number((individual?block.sets:block.rounds)??1);
    if(!Array.isArray(ids)||!Number.isInteger(count)||count<1||count>100)return unknown;
    for(const id of ids){
      const target=individual?block:block.prescriptions?.[id];
      const queue=queueByCoordinate.get(JSON.stringify([block.id,id]))||[];
      const values=[target?.measurementProfile,target?.measurement_profile,...queue.flatMap(q=>[q.prescription?.measurementProfile,q.prescription?.measurement_profile])].filter(v=>v!=null&&v!=='');
      const kind=values[0];
      if(queue.length>1||!profiles.has(kind)||values.some(v=>v!==kind)){classified=false;continue;}
      if(kind!=='strength')continue;
      // Include the programmed repetition scheme and rest/tempo in the
      // comparison signature; a change of protocol is a distinct reference.
      const queuePrescription=queue[0]?.prescription;
      const protocolField=key=>{
        const values=[target?.[key],queuePrescription?.[key]].filter(v=>v!=null&&v!=='').map(v=>typeof v==='string'||typeof v==='number'&&Number.isFinite(v)?String(v).trim():null);
        if(values.some(v=>!v||v!==values[0]))protocolConsistent=false;
        return values[0]??null;
      };
      const protocol=[block.type??'exercise',ids,id,...['reps','restSeconds','tempo','targetRpe','targetRir'].map(protocolField)];
      for(let n=1;n<=count;n++)expected.set(JSON.stringify([index,id,n]),[protocol,n]);
    }
  }
  let total=0,measured=0;const items=[];
  for(const point of points){
    const key=JSON.stringify([point.blockIndex,point.exerciseId,point.setNumber]),protocol=expected.get(key);
    if(!protocol)continue;
    const row=point.row,context=observedExerciseContext(row);
    const reps=observedMetricNumber(row,['reps','actualReps','actual_reps','repetitions','repeticiones'],{min:0,max:10000,integer:true});
    const load=epKnownLoadKg(row);
    if(context?.loadBasis!=='total'||!Number.isFinite(reps)||!Number.isFinite(load))continue;
    total+=reps*load;measured++;
    if(!context.variantId||!context.equipmentId||!context.side)continue;
    items.push(JSON.stringify([key,protocol,context.variantId,context.equipmentId,context.side]));
  }
  // Missing non-strength results do not invalidate original strength coverage.
  // Unlinked, contradictory or extra records do: their modality may be unknown.
  const complete=classified&&protocolConsistent&&expected.size>0&&items.length===expected.size&&measured===expected.size&&coverage.completeEvidence&&coverage.unlinkedRecordedSets===0&&coverage.unlinkedSkippedSets===0;
  return {classified,plannedSets:expected.size,measuredSets:measured,volume:measured?total:null,comparisonKey:complete?JSON.stringify(items.sort((a,b)=>a<b?-1:a>b?1:0)):null,originalCoverage:complete};
}
export function checkinValues(record){
  const item=unwrap(record)||{};
  return {
    energy:number(first(item,'energy','energia'),{min:0,max:10}),
    sleep:number(first(item,'sleep','sueno','sueño'),{min:0,max:10}),
    stress:number(first(item,'stress','estres','estrés'),{min:0,max:10}),
    pain:number(first(item,'pain','dolor'),{min:0,max:10}),
    fatigue:number(first(item,'fatigue','fatiga'),{min:0,max:10}),
    motivation:number(first(item,'motivation','motivacion','motivación'),{min:0,max:10}),
  };
}
// Resolve check-in revisions before testing eligibility or dates. A later
// cancellation/pending revision must not resurrect an earlier confirmed copy.
// Same-revision contradictions remain unknown, not whichever copy arrived first.
export function confirmedCheckinRecordsForClient(state,clientId){
  if(typeof clientId!=='string'||!clientId)return [];
  const byId=new Map();
  const aliases=(parts,keys)=>parts.flatMap(part=>keys.map(key=>part[key]))
    .filter(value=>value!==undefined&&value!==null&&value!=='');
  const denied=new Set(['anulado','anulada','void','voided','cancelled','canceled','cancelado','cancelada','deleted','eliminado','eliminada','archivado','archivada','rejected','rechazado','rechazada','conflict','conflicto','draft','pending','pendiente','unconfirmed','borrador']);
  for(const raw of collection(state,'checkins')){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))continue;
    const parts=[raw,...(raw.body&&typeof raw.body==='object'&&!Array.isArray(raw.body)?[raw.body]:[])];
    const owners=aliases(parts,['clientId','client_id','clienteId','cliente_id']);
    if(!owners.length||owners.some(value=>value!==clientId))continue;
    const ids=aliases(parts,['id','entityId','entity_id']);
    if(ids.some(value=>typeof value!=='string'||!value.trim()||value!==ids[0]))continue;
    const revisions=aliases(parts,['revision']);
    const revision=revisions.length?evidenceNumber(revisions[0],{min:0,integer:true}):0;
    if(revision===null||revisions.some(value=>evidenceNumber(value,{min:0,integer:true})!==revision))continue;
    const item=unwrap(raw),values=checkinValues(item);
    const confirmed=parts.every(part=>observedSet(part)&&part.server_confirmed!==false&&
      !aliases([part],['status','estado']).some(value=>denied.has(String(value).trim().toLowerCase()))&&
      !aliases([part],['syncStatus','sync_status']).some(value=>String(value).trim().toLowerCase()!=='clean'));
    const date=dateOf(item);
    const usable=confirmed&&Boolean(safeDate(date))&&Object.values(values).some(Number.isFinite);
    const signature=stableEvidenceJson({date,values,usable});
    const key=ids.length?'id:'+ids[0]:'legacy:'+signature;
    const prior=byId.get(key);
    if(!prior||revision>prior.revision)byId.set(key,{item,revision,usable,signature,conflict:false});
    else if(revision===prior.revision&&prior.signature!==signature)prior.conflict=true;
  }
  return [...byId.values()].filter(row=>row.usable&&!row.conflict).map(row=>row.item);
}
export function confirmedCheckinDate(record){return dateOf(unwrap(record));}
function average(values){const valid=values.filter(Number.isFinite);return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:null;}
function objectiveValue(value){
  if(value===null||value===undefined||value==='')return false;
  if(typeof value==='number')return Number.isFinite(value);
  if(typeof value==='string')return Number.isFinite(number(value));
  if(Array.isArray(value))return value.some(objectiveValue);
  if(typeof value==='object')return Object.values(value).some(objectiveValue);
  return false;
}
function iriDomainCoverage(record){
  const item=unwrap(record)||{};
  const cardiovascular=Number.isFinite(number(first(item,'stepFinalHr','step_final_hr')))&&Number.isFinite(number(first(item,'stepOneMinuteHr','step_one_minute_hr')));
  const bodyComposition=objectiveValue(first(item,'bodyComposition','body_composition'));
  const strength=objectiveValue(first(item,'strengthPatterns','strength_patterns'))||objectiveValue(first(item,'chairStand30s','chair_stand_30s'))||objectiveValue(first(item,'pushUps','push_ups'));
  return [cardiovascular,bodyComposition,strength].filter(Boolean).length;
}
function safePositiveInteger(value,{fallback,min=1,max=3650}={}){const parsed=Number(value);return Number.isInteger(parsed)&&parsed>=min&&parsed<=max?parsed:fallback;}

function iriRecordBody(record={}){
  return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:record;
}
function iriConfirmedRecord(record={}){
  const item=iriRecordBody(record);
  return Boolean(item?.firstSessionCompletedAt||item?.first_session_completed_at);
}
function iriRecordClientId(record={}){
  const item=iriRecordBody(record);
  return String(first(record,'clientId','client_id','clienteId','cliente_id')||first(item,'clientId','client_id','clienteId','cliente_id')||'').trim();
}
function iriRecordType(record={}){
  const item=iriRecordBody(record);
  return String(first(record,'assessmentType','assessment_type')||first(item,'assessmentType','assessment_type')||'').trim().toLowerCase();
}
function iriBaselineRecord(state,clientId,{confirmedOnly=false}={}){
  const expectedClient=String(clientId||'').trim();
  const candidates=collection(state,'iriAssessments').filter((record)=>{
    if(iriRecordClientId(record)!==expectedClient)return false;
    const type=iriRecordType(record);
    if(type&&type!=='inicial')return false;
    return !confirmedOnly||iriConfirmedRecord(record);
  });
  const explicit=candidates.filter((record)=>iriRecordType(record)==='inicial');
  const pool=explicit.length?explicit:candidates;
  return [...pool].sort((a,b)=>{
    const at=safeDate(dateOf(unwrap(a)))?.getTime()||0;
    const bt=safeDate(dateOf(unwrap(b)))?.getTime()||0;
    return at-bt;
  })[0]||null;
}
function iriBaselineProgressSummary(state,clientId){
  const record=iriBaselineRecord(state,clientId,{confirmedOnly:true});
  if(!record)return null;
  let baseline=null;
  try{
    baseline=confirmedFirstSessionDraft(record,clientId);
    if(!validateFirstSessionDraft(baseline).ok)return null;
  }catch{return null;}
  return Object.freeze({
    kind:IRI_INITIAL_DIAGNOSTIC_KIND,
    initialDiagnosticKind:IRI_INITIAL_DIAGNOSTIC_KIND,
    confirmedCount:1,
    baselineAssessmentId:baseline.assessmentId||null,
    baselineAssessmentDate:baseline.assessmentDate||null,
    currentAssessmentId:baseline.assessmentId||null,
    currentAssessmentDate:baseline.assessmentDate||null,
    previousAssessmentId:null,
    previousAssessmentDate:null,
    available:false,
    comparableCount:0,
    totalCompared:0,
    label:'Diagnóstico IRI inicial',
    detail:'Punto de partida confirmado. Las reevaluaciones y el seguimiento longitudinal se mantienen fuera del Diagnóstico IRI.',
    headline:Object.freeze([]),
  });
}



function plannedPositiveCount(value,fallback=1){
  const count=Number(value);
  return Number.isInteger(count)&&count>=1&&count<=100?count:fallback;
}

function sessionPlanShape(record={}){
  const session=unwrap(record)||{};
  let plannedSets=0;
  let plannedExercises=0;
  for(const block of arr(session.blocks)){
    const directExercise=String(first(block,'exerciseId','exercise_id')||'').trim();
    const type=String(first(block,'type','kind')||'').trim().toLowerCase();
    if(directExercise&&(!type||type==='exercise')){
      plannedExercises+=1;
      plannedSets+=plannedPositiveCount(first(block,'sets'),1);
      continue;
    }
    const nestedIds=[
      ...arr(first(block,'exerciseIds','exercise_ids')),
      ...arr(block.exercises).map((item)=>first(item,'exerciseId','exercise_id','id')),
      ...arr(block.items).map((item)=>first(item,'exerciseId','exercise_id','id')),
    ].map((value)=>String(value||'').trim()).filter(Boolean);
    if(!nestedIds.length)continue;
    const rounds=plannedPositiveCount(first(block,'rounds','sets'),1);
    plannedExercises+=nestedIds.length;
    plannedSets+=nestedIds.length*rounds;
  }
  return Object.freeze({plannedSets,plannedExercises});
}

function skippedSetCount(record={}){
  const execution=unwrap(record)||{};
  const skipped=execution.skippedSets??execution.skipped_sets;
  if(Array.isArray(skipped))return skipped.filter(Boolean).length;
  if(skipped&&typeof skipped==='object')return Object.values(skipped).filter(Boolean).length;
  return 0;
}

function executionEventCount(record,type){
  const expected=String(type||'').trim().toUpperCase();
  return arr((unwrap(record)||{}).events)
    .filter((item)=>item&&typeof item==='object')
    .filter((item)=>String(item?.type||'').trim().toUpperCase()===expected)
    .length;
}

function planExecutionQuality(compared){
  return compared>=6?'alta':compared>=2?'media':compared>=1?'limitada':'insuficiente';
}

export function buildPlanExecutionSummary(state,clientId,{now=new Date(),days=28,civilPeriod=false,requireSnapshot=false}={}){
  if(!clientId)return null;
  const window=progressWindow({now,days,civilPeriod});
  const expectedClient=String(clientId);
  const sessions=new Map();
  // A live plan is only a descriptive fallback for legacy executions.
  // Reconcile its identity and revisions before looking up any execution.
  // Never attribute ownerless or contradictory records to the selected client.
  const aliases=(rows,keys)=>rows.flatMap(row=>keys.map(key=>row[key])).filter(v=>v!==null&&v!==undefined&&v!=='');
  for(const original of collection(state,'sessions')){
    if(!original||typeof original!=='object'||Array.isArray(original))continue;
    const parts=[original,...(original.body&&typeof original.body==='object'&&!Array.isArray(original.body)?[original.body]:[])];
    const owners=aliases(parts,['clientId','client_id','clienteId','cliente_id']);
    if(!owners.length||owners.some(v=>v!==expectedClient))continue;
    const ids=aliases(parts,['id','sessionId','session_id']);
    const id=ids[0];
    if(typeof id!=='string'||!id.trim()||ids.some(v=>v!==id))continue;
    const session=unwrap(original);
    const revisions=aliases(parts,['revision','remoteRevision','remote_revision']).map(v=>evidenceNumber(v,{min:0,integer:true}));
    const revision=revisions.length?revisions[0]:0;
    if(revision===null||revisions.some(v=>v!==revision))continue;
    const shapeAliases=aliases(parts,['blocks']);
    const signature=stableEvidenceJson([session.blocks,first(session,'title','name','nombre'),statusOf(session),first(session,'syncStatus','sync_status'),first(session,'serverConfirmed','server_confirmed')]);
    const denied=parts.some(part=>['draft','borrador','deleted','eliminado','eliminada','archived','archivado','archivada','cancelled','cancelado','cancelada','pending','pendiente','rejected','rechazado','rechazada','conflict','conflicto'].includes(statusOf(part))||['syncStatus','sync_status'].some(k=>part[k]!=null&&part[k]!==''&&part[k]!=='clean')||['serverConfirmed','server_confirmed'].some(k=>part[k]===false));
    const invalid=denied||shapeAliases.some(v=>stableEvidenceJson(v)!==stableEvidenceJson(shapeAliases[0]));
    const prior=sessions.get(id);
    if(!prior||revision>prior.revision)sessions.set(id,{session,revision,signature,invalid});
    else if(revision===prior.revision&&(prior.signature!==signature||invalid))prior.invalid=true;
  }

  const completed=confirmedSessionExecutionsForClient(
    state,
    clientId,
    {requireCompleted:true,requireDate:false},
  )
    .filter((item)=>executionWithinWindow(unwrap(item),window))
    .sort((a,b)=>executionTime(unwrap(b),window)-executionTime(unwrap(a),window));

  const rows=[];
  let unmatchedExecutions=0;
  for(const original of completed){
    const execution=unwrap(original);
    const sessionId=String(first(execution,'sessionId','session_id')||'').trim();
    const candidate=sessionId?sessions.get(sessionId):null;
    const session=candidate&&!candidate.invalid?candidate.session:null;
    const historical=readOriginalExecutionPrescription(original);
    if(historical.kind==='invalid'){unmatchedExecutions+=1;continue;}
    const planSnapshot=historical.snapshot;
    if(requireSnapshot&&(!planSnapshot||!sessionId||String(first(planSnapshot,'sessionId','session_id')||'').trim()!==sessionId)){unmatchedExecutions+=1;continue;}
    if(planSnapshot){
      const snapshotSessionId=String(first(planSnapshot,'sessionId','session_id')||'').trim();
      if(snapshotSessionId&&snapshotSessionId!==sessionId){unmatchedExecutions+=1;continue;}
    }
    const planSource=planSnapshot||session;
    if(!planSource){unmatchedExecutions+=1;continue;}
    const shape=sessionPlanShape(planSource);
    if(!shape.plannedSets){unmatchedExecutions+=1;continue;}

    const coverage=planSnapshot?originalSeriesCoverage(original,planSnapshot):null;
    const coordinateVerified=Boolean(coverage&&coverage.plannedSets===shape.plannedSets);
    const verified=coordinateVerified?coverage:null;
    // Preserve legacy descriptive counts without certifying the old plan.
    const recordedSets=verified?verified.matchedRecordedSets+verified.unlinkedRecordedSets:setRows(execution).filter(observedSet).length;
    const skippedSets=verified?verified.matchedSkippedSets+verified.unlinkedSkippedSets:skippedSetCount(execution);
    const addedSets=executionEventCount(execution,'SET_ADDED');
    const addedExercises=executionEventCount(execution,'EXERCISE_ADDED');
    const substitutions=executionEventCount(execution,'EXERCISE_SUBSTITUTED');
    const explicitAdjustments=addedSets+addedExercises+substitutions;
    const resolvedPlannedSets=Math.min(shape.plannedSets,recordedSets+skippedSets);
    const unresolvedPlannedSets=verified?verified.unresolvedPlannedSets:Math.max(0,shape.plannedSets-resolvedPlannedSets);
    const countMatched=recordedSets===shape.plannedSets&&skippedSets===0&&explicitAdjustments===0;
    const asPlanned=Boolean(verified&&verified.completeEvidence&&verified.matchedRecordedSets===shape.plannedSets&&verified.unlinkedRecordedSets===0&&verified.unlinkedSkippedSets===0&&countMatched);

    rows.push(Object.freeze({
      executionId:String(first(execution,'id','executionId','execution_id')||''),
      sessionId,
      sessionTitle:String((planSnapshot?first(planSnapshot,'title','name','nombre'):first(session,'title','name','nombre'))||first(execution,'title','sessionTitle','session_title')||'Sesión IBERFIT').trim().slice(0,120),
      completedAt:sessionExecutionCompletionDate(execution)||null,
      prescriptionSource:planSnapshot?'original-snapshot':'current-plan-reference',
      plannedExercises:shape.plannedExercises,
      plannedSets:shape.plannedSets,
      recordedSets,
      skippedSets,
      unresolvedPlannedSets,
      addedSets,
      addedExercises,
      substitutions,
      explicitAdjustments,
      asPlanned,
      countMatched,
      coordinateCoverage:verified,
    }));
  }

  const totals=rows.reduce((acc,row)=>{
    acc.plannedExercises+=row.plannedExercises;
    acc.plannedSets+=row.plannedSets;
    acc.recordedSets+=row.recordedSets;
    acc.skippedSets+=row.skippedSets;
    acc.unresolvedPlannedSets+=row.unresolvedPlannedSets;
    acc.addedSets+=row.addedSets;
    acc.addedExercises+=row.addedExercises;
    acc.substitutions+=row.substitutions;
    acc.explicitAdjustments+=row.explicitAdjustments;
    const c=row.coordinateCoverage;
    if(row.asPlanned)acc.asPlannedSessions+=1;
    if(row.explicitAdjustments>0)acc.explicitlyAdjustedSessions+=1;
    // Backward-compatible descriptive difference counter, not a judgement.
    if(!row.countMatched||c&&!row.asPlanned)acc.adjustedSessions+=1;
    if(!c)acc.unverifiedSessions+=1;
    else{acc.coordinateSessions+=1;acc.matchedRecordedSets+=c.matchedRecordedSets;acc.matchedSkippedSets+=c.matchedSkippedSets;acc.unlinkedRecordedSets+=c.unlinkedRecordedSets;acc.unlinkedSkippedSets+=c.unlinkedSkippedSets;acc.excludedRows+=c.excludedRows;acc.conflictingCoordinates+=c.conflictingCoordinates;if(!c.completeEvidence)acc.incompleteCoordinateSessions+=1;}
    return acc;
  },{plannedExercises:0,plannedSets:0,recordedSets:0,skippedSets:0,unresolvedPlannedSets:0,addedSets:0,addedExercises:0,substitutions:0,explicitAdjustments:0,asPlannedSessions:0,adjustedSessions:0,explicitlyAdjustedSessions:0,coordinateSessions:0,unverifiedSessions:0,incompleteCoordinateSessions:0,matchedRecordedSets:0,matchedSkippedSets:0,unlinkedRecordedSets:0,unlinkedSkippedSets:0,excludedRows:0,conflictingCoordinates:0});

  const comparedSessions=rows.length;
  return Object.freeze({
    clientId:expectedClient,
    days:window.days,
    startAt:window.start.toISOString(),
    endAt:window.end.toISOString(),
    comparedSessions,
    unmatchedExecutions,
    quality:planExecutionQuality(comparedSessions),
    originalPrescriptionSessions:rows.filter(row=>row.prescriptionSource==='original-snapshot').length,
    currentPlanReferenceSessions:rows.filter(row=>row.prescriptionSource==='current-plan-reference').length,
    ...totals,
    latest:rows[0]||null,
    sessions:Object.freeze(rows),
    summary:comparedSessions
      ?`${comparedSessions} ${comparedSessions===1?'sesión comparable':'sesiones comparables'} · ${totals.plannedSets} ${totals.plannedSets===1?'serie prevista':'series previstas'} · ${totals.recordedSets} ${totals.recordedSets===1?'serie registrada':'series registradas'} · ${totals.skippedSets} ${totals.skippedSets===1?'serie omitida':'series omitidas'} · ${totals.explicitAdjustments} ${totals.explicitAdjustments===1?'ajuste explícito':'ajustes explícitos'}`
      :'Sin sesiones con una planificación publicada comparable en la ventana.',
    semantics:Object.freeze({
      neutral:'Describe diferencias entre la planificación publicada y la ejecución confirmada; no las clasifica como mejores o peores.',
      skipped:'Una serie omitida se conserva como omitida y nunca se cuenta como registrada.',
      adjustments:'Sustituciones, series añadidas y ejercicios añadidos se informan como ajustes explícitos; el Coach interpreta el contexto.',
      missing:'Una ejecución sin una sesión publicada comparable queda fuera del recuento y se informa por separado.',
      coordinates:'La coincidencia de series acredita únicamente las coordenadas registradas, no la intensidad, técnica ni el logro deportivo. Los recuentos sin prescripción original son descriptivos.',
    }),
  });
}

export function progressWindow({now=new Date(),days=28,civilPeriod=false}={}){
  const end=safeDate(now);if(!end)throw new Error('M26_PROGRESS_NOW_INVALID');
  const safeDays=safePositiveInteger(days,{fallback:28,min:1,max:3650});
  if(civilPeriod){
    const periodEnd=reportCivilDate(end);
    const start=new Date(periodEnd+'T00:00:00Z');
    start.setUTCDate(start.getUTCDate()-safeDays+1);
    return {start,end,days:safeDays,civilPeriod:true,periodStart:start.toISOString().slice(0,10),periodEnd};
  }
  const start=new Date(end);start.setUTCDate(start.getUTCDate()-safeDays);
  return {start,end,days:safeDays};
}
function withinWindow(value,window){
  return window.civilPeriod?isWithinCivilPeriod(value,window.periodStart,window.periodEnd,window.end):within(value,window.start,window.end);
}
function executionWithinWindow(record,window){
  return withinWindow(sessionExecutionCompletionDate(record),window);
}
function executionTime(record,window){
  return safeDate(sessionExecutionCompletionDate(record))?.getTime()||0;
}

// Positive partial records still describe observed work, but cannot establish
// a session-to-session trend. An explicitly measured zero is not missing.
function summarizeRecordedVolume(records,{reportEvidenceOnly=false}={}){
  const series=records.filter(item=>Number.isFinite(item.volume)&&item.volume>=0)
    .sort((a,b)=>a.date-b.date);
  const volumes=series.map(item=>item.volume);
  const split=Math.ceil(series.length/2);
  const complete=series.filter(item=>item.comparisonKey!==null).length;
  const comparable=series.length>=2&&series.length===records.length&&series[0].comparisonKey!==null
    &&series.every(item=>item.comparisonKey===series[0].comparisonKey)
    &&series[split-1].date<series[split].date
    &&series.every((item,index)=>index===0||series[index-1].date<item.date);
  const older=comparable?average(volumes.slice(0,split)):null;
  const recent=comparable?average(volumes.slice(split)):null;
  const volumeDelta=older!==null&&older>0&&recent!==null?round((recent-older)/older*100,1):null;
  const comparableVolumeSeries=comparable?Object.freeze(series.slice(-16)
    .filter(item=>item.date>0).map(item=>Object.freeze({date:new Date(item.date).toISOString(),volume:round(item.volume,1)}))):Object.freeze([]);
  return {volume:round(average(volumes),1),volumeDelta,comparableVolumeSeries,
    reportVolumeReadings:reportEvidenceOnly&&comparable?series.map(item=>({date:reportCivilDate(new Date(item.date)),value:round(item.volume,2)})):[],
    volumeEvidence:Object.freeze({recordedSessions:series.length,completeSessions:complete,partialSessions:series.length-complete,unmeasuredSessions:records.length-series.length,originalCoverageSessions:series.filter(item=>item.originalCoverage).length,
      comparableSessions:comparable?series.length:0,olderSessions:comparable?split:0,recentSessions:comparable?series.length-split:0,
      olderMean:round(older,1),recentMean:round(recent,1)})};
}

function summarizeStrengthVolume(records,{reportEvidenceOnly=false}={}){
  const eligible=records.filter(r=>r.plannedSets>0);
  const measured=summarizeRecordedVolume(eligible,{reportEvidenceOnly});
  return Object.freeze({...measured,eligibleSessions:eligible.length,unclassifiedSessions:records.filter(r=>!r.classified).length,
    plannedSets:eligible.reduce((n,r)=>n+r.plannedSets,0),measuredSets:eligible.reduce((n,r)=>n+r.measuredSets,0)});
}
export function recordedStrengthCards(summary){
  const g=summary?.strengthVolume;
  if(!g?.eligibleSessions)return [];
  const v=g.volumeEvidence;
  const coverage=`${g.measuredSets} de ${g.plannedSets} series de fuerza con carga total y repeticiones`;
  return [{label:'Volumen medio de fuerza medido',value:Number.isFinite(g.volume)?`${g.volume} kg·rep`:'Sin datos',note:coverage},
    {label:'Comparación de fuerza',value:Number.isFinite(g.volumeDelta)?`${g.volumeDelta>0?'+':''}${g.volumeDelta}%`:'Sin comparación suficiente',note:`${v.comparableSessions} de ${g.eligibleSessions} sesiones de fuerza comparables`},
    {label:'Clasificación del historial',value:`${g.unclassifiedSessions}`,note:'Sesiones con modalidad no acreditada completamente'}];
}
export function recordedVolumeCoverageLabel(summary){
  const v=summary?.volumeEvidence;
  if(!v||![v.recordedSessions,v.partialSessions,v.unmeasuredSessions].every(n=>Number.isSafeInteger(n)&&n>=0)||v.partialSessions>v.recordedSessions)return 'Carga × repeticiones registradas';
  return `${v.recordedSessions} de ${v.recordedSessions+v.unmeasuredSessions} sesiones con volumen registrado · registro parcial: ${v.partialSessions}`;
}

export function computeProgressSummary(state,clientId,{now=new Date(),days=28,civilPeriod=false,reportEvidenceOnly=false}={}){
  if(!clientId)return null;
  const window=progressWindow({now,days,civilPeriod}),{start,end}=window;
  const appointments=collection(state,'appointments');
  const appointmentInWindow=item=>withinWindow(first(item,'scheduledAt','scheduled_at','startAt','start_at','date','fecha'),window);
  const reconciliation=reconcileSessionExecutionsForClient(state,clientId);
  const blockedExecutionIds=unconfirmedCompletionIds(state);
  const executionRows=reconciliation.records.map(unwrap)
    .filter((item)=>executionWithinWindow(item,window)||(
      !sessionExecutionCompletionDate(item)&&blockedExecutionIds.has(sessionExecutionId(item))&&withinWindow(dateOf(item),window)
    ));
  const unconfirmedRows=executionRows
    .filter((item)=>!executionIsConfirmed(item,blockedExecutionIds));
  const conflictedRows=reconciliation.conflicts.filter((group)=>group.some(
    (record)=>executionWithinWindow(unwrap(record),window)));
  // A completed but unacknowledged result is pending confirmation, not a
  // completed training. A same-ID/revision contradiction also needs review.
  const pendingConfirmationWorkouts=executionRows.filter((item)=>
    (executionIsCompleted(item,{allowDatedFallback:false})
      ||blockedExecutionIds.has(sessionExecutionId(item)))
      &&!executionIsConfirmed(item,blockedExecutionIds)).length
    +conflictedRows.filter(group=>group.some(record=>
      executionIsCompleted(record,{allowDatedFallback:false}))).length;
  // Reuse the exact canonical reconciliation above rather than rebuilding
  // the same owner/revision/conflict index for every report period.
  const confirmedRecords=reconciliation.records
    .filter(record=>executionIsConfirmed(record,blockedExecutionIds)&&executionIsCompleted(record)&&
      Boolean(sessionExecutionCompletionDate(record))&&executionWithinWindow(record,window));
  const completedExecutions=confirmedRecords.map(unwrap);
  const verifiedAdherence=confirmedAdherenceEvidence({appointments,executions:completedExecutions,clientId,appointmentInWindow});
  const adherenceEvidence=Object.freeze({
    ...verifiedAdherence,
    conflictingExecutions:verifiedAdherence.conflictingExecutions+conflictedRows.length,
  });
  const {plannedSessions:plannedCount,completedSessions:confirmedCompleted,adherence}=adherenceEvidence;
  const rpes=completedExecutions.flatMap(rpeValues);
  const volumeRecords=confirmedRecords.map(item=>{
    const original=readOriginalExecutionPrescription(item),snapshot=original.snapshot;
    const coverage=snapshot?originalSeriesCoverage(item,snapshot):null;
    const points=snapshot?verifiedSportCoordinates(item,snapshot):[];
    const context={original,coverage,points},date=executionTime(item,window);
    return {date,...recordedVolume(item,context),strength:{date,...recordedStrengthVolume(context)}};
  });
  const {volume,volumeDelta,comparableVolumeSeries,volumeEvidence,reportVolumeReadings}=summarizeRecordedVolume(volumeRecords,{reportEvidenceOnly});
  const strengthVolume=summarizeStrengthVolume(volumeRecords.map(item=>item.strength),{reportEvidenceOnly});
  const checkins=confirmedCheckinRecordsForClient(state,clientId).filter(item=>withinWindow(confirmedCheckinDate(item),window)).sort(byDateDesc);
  const wearable=reportEvidenceOnly?null:summarizeWearableData(forClient(state,'wearableDailySummaries',clientId),{now:end,days:Math.min(7,window.days)});
  const checkinSeries=checkins.map(checkinValues);
  const iriBaselineRecordValue=reportEvidenceOnly?null:iriBaselineRecord(state,clientId);
  const iri=iriBaselineRecordValue?[unwrap(iriBaselineRecordValue)]:[];
  const iriCoverage=iri.map(iriDomainCoverage);
  const iriDelta=null;
  const iriBaseline=reportEvidenceOnly?null:iriBaselineProgressSummary(state,clientId);
  const evolution=iriBaseline;
  const iri2=iriBaseline;
  const sortedExecutions=[...completedExecutions].sort((a,b)=>executionTime(b,window)-executionTime(a,window));
  const lastExecution=sortedExecutions[0]||null;
  const lastExecutionRpe=lastExecution?rpeValues(lastExecution):[];
  const latestCheckin=checkins[0]||null;
  const dataPoints=completedExecutions.length+checkinSeries.filter(values=>Object.values(values).some(Number.isFinite)).length;
  const dataQuality=dataPoints>=8?'alta':dataPoints>=3?'media':'limitada';
  return Object.freeze({
    clientId,startAt:start.toISOString(),endAt:end.toISOString(),days:window.days,
    plannedSessions:plannedCount,completedSessions:confirmedCompleted,adherence,
    scheduledCompletedSessions:adherenceEvidence.scheduledCompleted,
    standaloneCompletedSessions:adherenceEvidence.standaloneExecutions,
    confirmedWorkoutExecutions:completedExecutions.length,
    pendingConfirmationWorkouts,
    explicitlyMissedAppointments:adherenceEvidence.missedAppointments,
    evidenceConflicts:conflictedRows.length,
    adherenceEvidence,
    averageRpe:round(average(rpes),1),volume,volumeDelta,
    comparableVolumeSeries,volumeEvidence,strengthVolume,
    ...(!reportEvidenceOnly?{sportSummary:Object.freeze(buildPeriodSportProjection(confirmedRecords,{clientId}).summary)}:{}),
    ...(reportEvidenceOnly?{reportVolumeReadings,reportCheckinReadings:checkins.filter(item=>clientIdOf(item)===clientId).map(item=>({date:reportCivilDate(dateOf(item)),...checkinValues(item)}))}:{}),
    iriCurrent:iri.length?iriCoverage[0]:null,iriPrevious:null,iriDelta:round(iriDelta,1),iriAssessmentCount:iri.length,
    iriBaseline,
    evolution,
    iri2,
    checkins:checkins.length,latestCheckin:latestCheckin?clone(checkinValues(latestCheckin)):null,
    checkinAverage:Object.freeze({
      energy:round(average(checkinSeries.map((x)=>x.energy)),1),sleep:round(average(checkinSeries.map((x)=>x.sleep)),1),
      stress:round(average(checkinSeries.map((x)=>x.stress)),1),pain:round(average(checkinSeries.map((x)=>x.pain)),1),
      fatigue:round(average(checkinSeries.map((x)=>x.fatigue)),1),motivation:round(average(checkinSeries.map((x)=>x.motivation)),1),
    }),
    lastExecutionAt:sessionExecutionCompletionDate(lastExecution)||null,lastExecutionRpe:round(average(lastExecutionRpe),1),
    latestCheckinAt:dateOf(latestCheckin)||null,
    unconfirmedExecutions:unconfirmedRows.length+conflictedRows.length,dataQuality,wearable,
  });
}

// A display projection shared by Client and Coach. Distance includes all valid
// records; pace only uses rows where both observed distance and time exist.
export function recordedSportCards(summary){
 return arr(summary?.sportSummary).filter(g=>Object.hasOwn(SPORT_REPORT_LABELS,g.sport)&&Number.isFinite(g.metres)&&g.metres>0).map(g=>{
  const aquatic=g.sport==='swimming',paceSport=['running','swimming','walking'].includes(g.sport);
  const distance=Number((aquatic?g.metres:g.metres/1000).toFixed(aquatic?1:3))+(aquatic?' m':' km');
  const coverage=`${g.pairedRows} de ${g.rows} registros con distancia y tiempo`;
  const seconds=Math.round(g.pairedSeconds/(g.pairedMetres/(aquatic?100:1000)));
  const pace=paceSport&&Number.isFinite(seconds)&&seconds>0&&seconds<=3600?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} min/${aquatic?'100 m':'km'}`:null;
  const speed=!paceSport&&g.pairedSeconds>0?round(g.pairedMetres*3.6/g.pairedSeconds,2):null;
  return {label:SPORT_REPORT_LABELS[g.sport],value:distance,note:`${coverage}${pace?' · '+pace:speed!==null?' · '+speed+' km/h':''}`};
 });
}

export function progressSummaryHasEvolutionEvidence(summary){
  if(!summary)return false;
  const wearable=summary.wearable||{};
  const metrics=wearable.metrics||{};
  const wearableHasData=
    Number(wearable.daysWithData||0)>0||
    Object.values(metrics).some((value)=>value!==null&&value!==undefined&&value!=='');
  return (
    Number(summary.completedSessions||0)>0||
    Number(summary.checkins||0)>0||
    wearableHasData
  );
}

export function buildProgressTimeline(state,clientId,{now=new Date(),days=90,limit=24,confirmedIriOnly=false}={}){
  if(!clientId)return [];
  const {start,end}=progressWindow({now,days});
  const safeLimit=safePositiveInteger(limit,{fallback:24,min:1,max:200});
  const rows=[];
  // History must apply the SAME owner/ID/revision/conflict truth as progress
  // metrics and Coach; never show duplicate or quarantined workouts.
  const verifiedExecutions=confirmedSessionExecutionsForClient(state,clientId,{requireCompleted:true});
  for(const raw of verifiedExecutions){
    const item=unwrap(raw);
    const completedAt=sessionExecutionCompletionDate(item);
    if(!within(completedAt,start,end))continue;
    rows.push({
      kind:'execution',executionId:sessionExecutionId(item)||null,
      date:completedAt,title:first(item,'title','sessionTitle','session_title')||'Sesión ejecutada',
      status:statusOf(item),
      detail:rpeValues(item).length?`RPE medio ${round(average(rpeValues(item)),1)}`:'Ejecución registrada',
    });
  }
  // Client progress is a confirmed history; Coach still retains access to
  // provisional IRI events in their professional chronology.
  const iriBaseline=iriBaselineRecord(state,clientId,{confirmedOnly:confirmedIriOnly});
  if(iriBaseline){
    const item=unwrap(iriBaseline);
    if(within(dateOf(item),start,end)){
      const coverage=iriDomainCoverage(item);
      rows.push({kind:'iri',date:dateOf(item),title:'Diagnóstico IRI inicial',status:statusOf(item),detail:coverage?`${coverage} de 3 dominios registrados · punto de partida`:'Diagnóstico inicial registrado · sin comparación longitudinal dentro del IRI'});
    }
  }
  for(const item of confirmedCheckinRecordsForClient(state,clientId))if(within(confirmedCheckinDate(item),start,end)){
    const values=checkinValues(item);
    const optional=[];
    if(Number.isFinite(values.fatigue))optional.push(`Fatiga ${values.fatigue}`);
    if(Number.isFinite(values.motivation))optional.push(`Motivación ${values.motivation}`);
    const detail=[`Energía ${values.energy??'—'}`,`Sueño ${values.sleep??'—'}`,`Estrés ${values.stress??'—'}`,`Dolor ${values.pain??'—'}`,...optional].join(' · ');
    rows.push({kind:'checkin',date:dateOf(item),title:'Registro de bienestar',status:'registrado',detail});
  }
  return rows.sort((a,b)=>(safeDate(b.date)?.getTime()||0)-(safeDate(a.date)?.getTime()||0)).slice(0,safeLimit).map(clone);
}

// RC70_2_EXERCISE_PROGRESS_BEGIN
function epFirst(record,...keys){
  for(const key of keys){
    const value=record?.[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
}


function epRound(value,digits=1){
  if(!Number.isFinite(value))return null;
  const power=10**digits;
  return Math.round(value*power)/power;
}

function epAverage(values){
  const valid=values.filter(Number.isFinite);
  return valid.length
    ? valid.reduce((sum,value)=>sum+value,0)/valid.length
    : null;
}

function epExecutionSource(record){
  const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ? record.body
    : null;
  const candidates=[
    record,
    body,
    body?.patch,
    record?.patch,
    record?.progressSnapshot,
    record?.progress_snapshot,
    body?.progressSnapshot,
    body?.progress_snapshot,
  ];
  return candidates.find((item)=>item&&typeof item==='object'&&!Array.isArray(item)&&item.results)||record;
}

function epStatus(record){
  return String(epFirst(record,'status','estado')||'').trim().toLowerCase();
}

function epDate(record){
  return epFirst(
    record,
    'completedAt','completed_at',
    'endedAt','ended_at',
    'recordedAt','recorded_at',
    'createdAt','created_at',
    'date','fecha'
  );
}

function epSafeDate(value){
  const date=value?new Date(value):null;
  return date&&!Number.isNaN(date.getTime())?date:null;
}

function epKnownLoadKg(row){return observedLoadKg(row);}

function epLoadLabel(row){
  const raw=epFirst(
    row,
    'load','weight','carga',
    'loadKg','load_kg',
    'weightKg','weight_kg'
  );

  if(raw===null||raw===undefined||raw==='')return null;

  const unit=String(epFirst(
    row,
    'loadUnit','load_unit',
    'weightUnit','weight_unit',
    'unit'
  )||'').trim();

  const value=String(raw).trim();

  if(!value)return null;

  if(unit&&!value.toLowerCase().includes(unit.toLowerCase())){
    return `${value} ${unit}`.trim();
  }

  const knownKg=epKnownLoadKg(row);

  if(Number.isFinite(knownKg)&&/^\d+(?:[.,]\d+)?$/.test(value)){
    return `${value} kg`;
  }

  return value;
}

function epSessionMap(state,clientId){
  const map=new Map();
  for(const session of Array.isArray(state?.collections?.sessions)?state.collections.sessions:[]){
    if(unambiguousTrainingRecordOwner(session)!==clientId)continue;
    const id=epFirst(session,'id','sessionId','session_id');
    if(id)map.set(String(id),unwrap(session));
  }
  return map;
}

function epExerciseMeta(session,exerciseId){
  if(!session||!exerciseId)return null;

  for(const block of Array.isArray(session.blocks)?session.blocks:[]){
    if(
      String(epFirst(block,'exerciseId','exercise_id')||'')===String(exerciseId)
    ){
      return {
        id:String(exerciseId),
        name:String(epFirst(
          block,
          'exerciseName','exercise_name',
          'name','nombre',
          'title','titulo'
        )||exerciseId),
      };
    }

    const nested=[
      ...(Array.isArray(block.exercises)?block.exercises:[]),
      ...(Array.isArray(block.items)?block.items:[]),
    ];

    for(const item of nested){
      if(
        String(epFirst(item,'exerciseId','exercise_id','id')||'')===String(exerciseId)
      ){
        return {
          id:String(exerciseId),
          name:String(epFirst(
            item,
            'exerciseName','exercise_name',
            'name','nombre',
            'title','titulo'
          )||exerciseId),
        };
      }
    }
  }

  return null;
}

function epExecutionPlanSnapshotForSession(source,original,sessionId){
  const expectedSessionId=String(sessionId||'').trim();
  if(!expectedSessionId)return null;
  const historical=readOriginalExecutionPrescription(original);
  if(historical.kind==='invalid')return null;
  if(historical.snapshot)return String(historical.snapshot.sessionId??historical.snapshot.session_id??'')===expectedSessionId?historical.snapshot:null;
  // Historical nested progress snapshots remain descriptive legacy metadata.
  for(const candidate of [source,original]){
    const item=unwrap(candidate)||{};
    const snapshot=epFirst(item,'planSnapshot','plan_snapshot');

    if(
      !snapshot||
      typeof snapshot!=='object'||
      Array.isArray(snapshot)
    ){
      continue;
    }

    const snapshotSessionId=String(
      epFirst(snapshot,'sessionId','session_id')||''
    ).trim();

    if(snapshotSessionId===expectedSessionId){
      return snapshot;
    }
  }

  return null;
}

function epExerciseMetaForRow(plan,exerciseId,row){
  if(!plan||!exerciseId)return null;

  const blockId=String(
    epFirst(row,'blockId','block_id')||''
  ).trim();

  if(!blockId){
    return epExerciseMeta(plan,exerciseId);
  }

  const block=(
    Array.isArray(plan.blocks)?plan.blocks:[]
  ).find(
    (candidate)=>String(
      epFirst(candidate,'id','blockId','block_id')||''
    )===blockId
  );

  return block
    ?epExerciseMeta({blocks:[block]},exerciseId)
    :null;
}

function epExerciseWasLiveOverride(source,original,exerciseId){
  const expected=String(exerciseId||'');
  if(!expected)return false;

  for(const candidate of [source,original]){
    const item=unwrap(candidate)||{};

    for(const entry of Array.isArray(item.events)?item.events:[]){
      const type=String(entry?.type||'').trim().toUpperCase();
      const payload=
        entry?.payload&&
        typeof entry.payload==='object'&&
        !Array.isArray(entry.payload)
          ?entry.payload
          :entry;

      if(
        type==='EXERCISE_SUBSTITUTED'&&
        String(
          epFirst(
            payload,
            'toExerciseId','to_exercise_id',
            'exerciseId','exercise_id'
          )||''
        )===expected
      ){
        return true;
      }

      if(
        type==='EXERCISE_ADDED'&&
        String(
          epFirst(
            payload,
            'exerciseId','exercise_id'
          )||''
        )===expected
      ){
        return true;
      }
    }
  }

  return false;
}

function epResultRows(source){
  const candidates=[
    source?.results,
    source?.setResults,
    source?.set_results,
    source?.progressSnapshot?.results,
    source?.progress_snapshot?.results,
  ];

  for(const candidate of candidates){
    if(Array.isArray(candidate)){
      return candidate.filter(
        (row)=>row&&typeof row==='object'&&!Array.isArray(row)
      );
    }

    if(candidate&&typeof candidate==='object'){
      return Object.values(candidate).filter(
        (row)=>row&&typeof row==='object'&&!Array.isArray(row)
      );
    }
  }

  return [];
}

function epTrend(current,previous,{unit='',percent=false}={}){
  if(!Number.isFinite(current)||!Number.isFinite(previous)){
    return Object.freeze({
      direction:'indeterminate',
      delta:null,
      label:'Sin comparación suficiente',
    });
  }

  const rawDelta=current-previous;
  const stable=Math.abs(rawDelta)<0.000001;
  const direction=stable?'stable':rawDelta>0?'up':'down';

  let delta=epRound(rawDelta,1);
  let label;

  if(percent&&previous!==0){
    delta=epRound((rawDelta/Math.abs(previous))*100,1);
    label=stable
      ? 'Estable'
      : `${delta>0?'+':''}${delta}%`;
  }else{
    label=stable
      ? 'Estable'
      : `${delta>0?'+':''}${delta}${unit}`;
  }

  return Object.freeze({
    direction,
    delta,
    label,
  });
}

function epLatestValidTrend(points,selectValue,options={}){
  const contributing=points.filter(point=>Number.isFinite(selectValue(point)));
  const current=contributing.at(-1),previous=contributing.at(-2);
  if(!current||!previous||!current.comparisonKey||current.comparisonKey!==previous.comparisonKey||current.at<=previous.at||
    (options.volume&&(!current.volumeCoverage.complete||!previous.volumeCoverage.complete||current.setCount!==previous.setCount)))
    return epTrend(null,null,options);
  return epTrend(selectValue(current),selectValue(previous),options);
}

function epPoint(execution,rows,meta,completionDate){
  const reps=rows
    .map((row)=>observedMetricNumber(row,['reps','actualReps','actual_reps',
      'repetitions','repeticiones'],{min:0,max:10000,integer:true}))
    .filter(Number.isFinite);

  const seconds=rows
    .map((row)=>observedMetricNumber(row,['seconds','actualSeconds','actual_seconds',
      'durationSeconds','duration_seconds'],{min:0,max:86400}))
    .filter(Number.isFinite);

  const rpes=rows
    .map((row)=>observedMetricNumber(row,['rpe','actualRpe','actual_rpe'],{min:1,max:10}))
    .filter(Number.isFinite);

  const rirs=rows
    .map((row)=>observedMetricNumber(row,['rir','actualRir','actual_rir'],{min:0,max:10}))
    .filter(Number.isFinite);

  const knownLoads=rows
    .map(epKnownLoadKg)
    .filter(Number.isFinite);

  const loadLabels=[
    ...new Set(
      rows.map(epLoadLabel).filter(Boolean)
    ),
  ];

  const knownVolumes=rows
    .map((row)=>{
      const load=epKnownLoadKg(row);
      const rowReps=observedMetricNumber(row,['reps','actualReps','actual_reps',
        'repetitions','repeticiones'],{min:0,max:10000,integer:true});

      return Number.isFinite(load)&&Number.isFinite(rowReps)
        ? load*rowReps
        : null;
    })
    .filter(Number.isFinite);

  const at=epSafeDate(completionDate);
  const contexts=rows.map(observedExerciseContext);
  const firstContext=contexts[0];
  const key=firstContext?stableEvidenceJson(firstContext):null;
  const comparisonKey=key&&contexts.every(context=>context&&stableEvidenceJson(context)===key)?key:null;
  const comparisonContextComplete=Boolean(comparisonKey&&firstContext.variantId&&firstContext.equipmentId&&
    ['bilateral','left','right','alternating'].includes(firstContext.side)&&
    ['total','per-hand','per-side','per-implement','per-dumbbell','assistance','bodyweight'].includes(firstContext.loadBasis));


  return Object.freeze({
    executionId:String(epFirst(execution,'id','executionId','execution_id')||''),
    sessionId:String(epFirst(execution,'sessionId','session_id')||''),
    exerciseId:meta.id,
    exerciseName:meta.name,
    at:at?at.toISOString():null,
    setCount:rows.length,
    comparisonKey,comparisonContextComplete,
    measuredRepsSets:reps.length,
    volumeCoverage:Object.freeze({complete:knownVolumes.length===rows.length,coveredSets:knownVolumes.length,totalSets:rows.length}),
    totalReps:reps.length?reps.reduce((a,b)=>a+b,0):null,
    bestReps:reps.length?Math.max(...reps):null,
    totalSeconds:seconds.length?seconds.reduce((a,b)=>a+b,0):null,
    maxLoadKg:knownLoads.length?Math.max(...knownLoads):null,
    loadLabels:Object.freeze(loadLabels),
    averageRpe:epRound(epAverage(rpes),1),
    averageRir:epRound(epAverage(rirs),1),
    volumeKgReps:knownVolumes.length
      ? epRound(knownVolumes.reduce((a,b)=>a+b,0),1)
      : null,
    knownLoadSets:knownLoads.length,
  });
}

export function buildExerciseLongitudinalProgress(
  state,
  clientId,
  {limitPerExercise=36,now=new Date()}={}
){
  if(!clientId){
    return Object.freeze({
      clientId:null,
      exercises:Object.freeze([]),
      totalExercises:0,
      totalExecutions:0,
      coverageStartAt:null,
      coverageEndAt:null,
    });
  }

  const executions=confirmedSessionExecutionsForClient(
    state,
    clientId,
    {
      requireCompleted:true,
      requireDate:false,
    }
  );

  const sessions=epSessionMap(state,clientId);
  const byExercise=new Map();
  let acceptedExecutions=0;

  for(const original of executions){
    const completionDate=sessionExecutionCompletionDate(original);
    if(!isWithinCivilPeriod(completionDate,'0001-01-01',reportCivilDate(now),now))continue;
    const source=epExecutionSource(original);
    const rows=epResultRows(source).filter(observedSet);

    if(!rows.length)continue;

    acceptedExecutions+=1;

    const sessionId=epFirst(
      source,
      'sessionId','session_id'
    )||epFirst(
      original,
      'sessionId','session_id'
    );

    const session=sessionId
      ? sessions.get(String(sessionId))
      : null;

    const planSnapshot=epExecutionPlanSnapshotForSession(
      source,
      original,
      sessionId
    );

    const grouped=new Map();

    for(const row of rows){
      const exerciseId=epFirst(
        row,
        'exerciseId','exercise_id',
        'exerciseKey','exercise_key',
        'movementId','movement_id'
      );

      if(!exerciseId)continue;

      const id=String(exerciseId);

      const snapshotMeta=epExerciseWasLiveOverride(
        source,
        original,
        id
      )
        ?null
        :epExerciseMetaForRow(planSnapshot,id,row);

      const meta=snapshotMeta||epExerciseMeta(session,id)||{
        id,
        name:String(epFirst(
          row,
          'exerciseName','exercise_name',
          'movementName','movement_name',
          'name','nombre'
        )||id),
      };

      if(!grouped.has(id)){
        grouped.set(id,{
          meta,
          rows:[],
        });
      }

      grouped.get(id).rows.push(row);
    }

    for(const group of grouped.values()){
      const point=epPoint(source,group.rows,group.meta,completionDate);

      if(!byExercise.has(group.meta.id)){
        byExercise.set(group.meta.id,{
          id:group.meta.id,
          name:group.meta.name,
          points:[],
        });
      }

      byExercise.get(group.meta.id).points.push(point);
    }
  }

  const exercises=[];

  for(const item of byExercise.values()){
    const allPoints=item.points
      .filter((point)=>point.at)
      .sort(
        (a,b)=>new Date(a.at).getTime()-new Date(b.at).getTime()
      );

    if(!allPoints.length)continue;

    const latest=allPoints.at(-1);
    const knownLoadPoints=allPoints.filter(
      (point)=>Number.isFinite(point.maxLoadKg)
    );

    const knownVolumePoints=allPoints.filter(
      (point)=>Number.isFinite(point.volumeKgReps)
    );

    const bestLoadKg=knownLoadPoints.length
      ? Math.max(...knownLoadPoints.map((point)=>point.maxLoadKg))
      : null;

    const bestVolumeKgReps=knownVolumePoints.length
      ? Math.max(...knownVolumePoints.map((point)=>point.volumeKgReps))
      : null;

    const totalSets=allPoints.reduce(
      (sum,point)=>sum+Number(point.setCount||0),
      0
    );

    const totalKnownLoadSets=allPoints.reduce(
      (sum,point)=>sum+Number(point.knownLoadSets||0),
      0
    );

    const quality=allPoints.length>=6
      ? 'alta'
      : allPoints.length>=2
        ? 'media'
        : 'limitada';

    exercises.push(Object.freeze({
      exerciseId:item.id,
      exerciseName:latest.exerciseName||item.name,
      sessions:allPoints.length,
      totalSets,
      firstAt:allPoints[0].at,
      lastAt:latest.at,
      latest,
      bestLoadKg,
      bestVolumeKgReps,
      loadCoverage:totalSets
        ? epRound(totalKnownLoadSets/totalSets,2)
        : null,
      dataQuality:quality,
      loadTrend:epLatestValidTrend(
        allPoints,
        (point)=>point.maxLoadKg,
        {unit:' kg'}
      ),
      repsTrend:epLatestValidTrend(
        allPoints,
        (point)=>point.bestReps,
        {unit:' reps'}
      ),
      volumeTrend:epLatestValidTrend(
        allPoints,
        (point)=>point.volumeKgReps,
        {percent:true,volume:true}
      ),
      rpeTrend:epLatestValidTrend(
        allPoints,
        (point)=>point.averageRpe,
        {unit:' RPE'}
      ),
      rirTrend:epLatestValidTrend(
        allPoints,
        (point)=>point.averageRir,
        {unit:' RIR'}
      ),
      history:Object.freeze(
        allPoints.slice(-Math.max(2,Math.min(
          Number(limitPerExercise)||36,
          100
        )))
      ),
    }));
  }

  exercises.sort((a,b)=>{
    const dateDiff=new Date(b.lastAt).getTime()-new Date(a.lastAt).getTime();
    if(dateDiff!==0)return dateDiff;
    return a.exerciseName.localeCompare(
      b.exerciseName,
      'es',
      {sensitivity:'base'}
    );
  });

  const dates=exercises.flatMap(
    (exercise)=>exercise.history.map((point)=>point.at)
  ).filter(Boolean).sort();

  return Object.freeze({
    clientId,
    exercises:Object.freeze(exercises),
    totalExercises:exercises.length,
    totalExecutions:acceptedExecutions,
    coverageStartAt:dates[0]||null,
    coverageEndAt:dates.at(-1)||null,
    semantics:Object.freeze({
      knownLoad:'Solo se interpreta como kg cuando la unidad kg es explícita.',
      ambiguousLoad:'Las cargas sin unidad se muestran como texto y no generan volumen en kg.',
      effort:'RPE y RIR se muestran como esfuerzo, no como mejora automática.',
      missing:'Dato ausente se conserva como ausente; nunca se convierte en cero.',
    }),
  });
}
// RC70_2_EXERCISE_PROGRESS_END
