import { confirmedSessionExecutionsForClient,sessionExecutionCompletionDate } from '../domain/session-execution-truth.js';
import { computeProgressSummary,deriveAdherenceAlerts } from '../engagement/index.js';
import {reusableConfirmedSummary,adherenceDecisionContext,confirmedScheduledCompletion} from '../engagement/progress-continuity.js';
import {reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {observedSet,observedLoadKg,observedMetricNumber,observedExerciseContext} from '../domain/evidence-signal.js';

import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {classifyPreparationCheckin} from './session-adjustment-cues.js';

function arr(value){return Array.isArray(value)?value:[];}
function first(record,...keys){for(const key of keys){const value=record?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
function dateOf(record){return first(record,'completedAt','completed_at','endedAt','ended_at','updatedAt','updated_at','createdAt','created_at');}
function safeDate(value){const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date:null;}
function unwrap(record){return record?.body&&typeof record.body==='object'?{...record,...record.body}:record;}
function rows(value){if(Array.isArray(value))return value;if(value&&typeof value==='object')return Object.values(value).filter((row)=>row&&typeof row==='object');return [];}
function setRows(execution){
  const source=unwrap(execution)||{};
  const candidates=[source.results,source.setResults,source.set_results,source.progressSnapshot?.results,source.progress_snapshot?.results];
  for(const candidate of candidates){const normalized=rows(candidate);if(normalized.length)return normalized;}
  return [];
}
function exerciseId(row){
  let id=null;
  const explicit=['exerciseId','exercise_id','idEjercicio'];
  const keys=explicit.some(key=>row?.[key]!=null&&row[key]!=='')?explicit:['exercise'];
  for(const key of keys){
    const value=row?.[key];
    if(value==null||value==='')continue;
    if(typeof value!=='string'&&!(Number.isSafeInteger(value)&&value>0))return null;
    const candidate=String(value).trim();
    if(!candidate||candidate.length>200||/[\u0000-\u001f\u007f]/u.test(candidate)||
      candidate==='prototype'||Object.hasOwn(Object.prototype,candidate))return null;
    if(id!==null&&id!==candidate)return null;
    id=candidate;
  }
  return id;
}
function numeric(value,min=-Infinity,max=Infinity){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  const raw=String(value).trim().replace(',','.');
  if(!raw||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(raw))return null;
  const n=Number(raw);
  return Number.isFinite(n)&&n>=min&&n<=max?n:null;
}
function metric(row,min,max,...keys){return observedMetricNumber(row,keys,{min,max});}
function latestExecutions(state,clientId,now,limit=8){
  const today=reportCivilDate(now);
  if(!today)return [];
  // Keep the bounded most recent history, preserving stable ties. Do not
  // sort or copy the entire archive for every planning render.
  const selected=[];
  for(const record of confirmedSessionExecutionsForClient(state,clientId,{
    requireCompleted:true,
    requireDate:false,
  })){
    const completedAt=sessionExecutionCompletionDate(record);
    if(!isWithinCivilPeriod(completedAt,'0001-01-01',today,now))continue;
    const stamp=safeDate(completedAt)?.getTime()||0;
    const index=selected.findIndex(item=>stamp>item.stamp);
    const at=index<0?selected.length:index;
    if(at>=limit)continue;
    selected.splice(at,0,{record,stamp});
    if(selected.length>limit)selected.pop();
  }
  return selected.map(item=>unwrap(item.record));
}
function exposureFor(execution,id,exerciseRows){
  let loadKg=null,rpeSum=0,rpeCount=0,rirSum=0,rirCount=0,repsSum=0,repsCount=0;
  let comparisonContext=null,comparable=true,comparisonLoad=null;
  const setNumbers=new Set();
  for(const row of exerciseRows){
    const load=observedLoadKg(row,{max:1500});
    if(load!==null)loadKg=loadKg===null?load:Math.max(loadKg,load);
    const rpe=metric(row,1,10,'rpe','RPE','actualRpe','actual_rpe');
    if(rpe!==null){rpeSum+=rpe;rpeCount++;}
    const rir=metric(row,0,10,'rir','RIR','actualRir','actual_rir');
    if(rir!==null){rirSum+=rir;rirCount++;}
    const reps=metric(row,0,10000,'reps','repetitions','actualReps','actual_reps');
    if(reps!==null){repsSum+=reps;repsCount++;}
    const context=observedExerciseContext(row);
    const number=observedMetricNumber(row,['setNumber','set_number'],{min:1,max:100,integer:true});
    const timed=['seconds','actualSeconds','actual_seconds','distanceKm','distance_km','distanceM','distance_m','intervalsCompleted','intervals_completed','duration','durationSeconds','duration_seconds','actualDurationSeconds','actual_duration_seconds','distance','distanceMeters','distance_meters','actualDistanceMeters','actual_distance_meters'].some(key=>row[key]!=null&&row[key]!=='');
    if(!context||!context.variantId||!context.equipmentId||context.side!=='bilateral'||context.loadBasis!=='total'||context.loadUnit!=='kg'||load===null||load<=0||(comparisonLoad!==null&&load!==comparisonLoad)||rpe===null||rir===null||!Number.isInteger(reps)||reps<=0||number===null||setNumbers.has(number)||timed)comparable=false;
    if(comparisonContext&&context&&Object.keys(comparisonContext).some(key=>comparisonContext[key]!==context[key]))comparable=false;
    if(!comparisonContext&&context)comparisonContext=context;
    if(comparisonLoad===null)comparisonLoad=load;
    setNumbers.add(number);
  }
  const completedAt=sessionExecutionCompletionDate(execution);
  return Object.freeze({
    exerciseId:id,
    loadKg,
    averageRpe:rpeCount?rpeSum/rpeCount:null,
    averageRir:rirCount?rirSum/rirCount:null,
    totalReps:repsCount?repsSum:null,
    completedAt:completedAt||null,
    setCount:exerciseRows.length,
    ...(comparable&&comparisonContext&&Array.from({length:exerciseRows.length},(_,i)=>i+1).every(number=>setNumbers.has(number))?{comparisonContext}:{}),
  });
}
export function extractSessionHistory(executions=[]){
  const previousLoads=new Map();
  const performanceHistory=new Map();
  for(const raw of arr(executions)){
    const execution=unwrap(raw);
    const grouped=new Map();
    for(const row of setRows(execution)){
      if(!observedSet(row))continue;
      const id=exerciseId(row);
      if(!id)continue;
      if(!grouped.has(id))grouped.set(id,[]);
      grouped.get(id).push(row);
    }
    for(const [id,exerciseRows] of grouped){
      if(!performanceHistory.has(id))performanceHistory.set(id,[]);
      const history=performanceHistory.get(id);
      // Once the three most recent exposures and last known load are known,
      // older rows cannot improve this bounded projection.
      if(history.length>=3&&previousLoads.has(id))continue;
      const exposure=exposureFor(execution,id,exerciseRows);
      if(!previousLoads.has(id)&&exposure.loadKg!==null)previousLoads.set(id,exposure.loadKg);
      if(history.length<3)history.push(exposure);
    }
  }
  // Preserve the public plain-object contract, including JSON serialization.
  // Map avoids collisions; reserved names are excluded before export.
  return Object.freeze({
    previousLoads:Object.freeze(Object.fromEntries(previousLoads)),
    recentExerciseIds:Object.freeze([...performanceHistory.keys()]),
    performanceHistory:Object.freeze(Object.fromEntries([...performanceHistory].map(([id,list])=>[id,Object.freeze(list)]))),
  });
}
function deriveDecision(summary,alerts,now){
  const checkin=summary?.latestCheckin||{};
  const pain=numeric(checkin.pain,0,10),sleep=numeric(checkin.sleep,0,10),energy=numeric(checkin.energy,0,10),stress=numeric(checkin.stress,0,10);
  const criticalPain=Number.isFinite(pain)&&pain>=7;
  const limitedRecovery=(Number.isFinite(sleep)&&sleep<=4)||(Number.isFinite(energy)&&energy<=4)||(Number.isFinite(stress)&&stress>=8)||(Number.isFinite(pain)&&pain>=5);
  const adherence=adherenceDecisionContext(summary);
  const scheduled=confirmedScheduledCompletion(summary);
  const freshness=classifyPreparationCheckin({progress:summary,generatedAt:new Date(now).toISOString()});
  const lowAdherence=adherence.ready&&scheduled.planned>=3&&scheduled.adherence<0.6;
  const rapidLoad=Number.isFinite(summary?.volumeDelta)&&summary.volumeDelta>15;
  if(criticalPain)return {level:'hold',reason:freshness==='recent'?'pain_review':'historical_pain_review',reviewRequired:true,progressionAllowed:false,setAdjustment:-1,rpeAdjustment:-2,restAdjustment:30,durationFactor:0.75,patternLimit:4,structure:'series'};
  if(freshness!=='recent'&&limitedRecovery)return {level:'normal',reason:'historical_recovery_review',reviewRequired:true,progressionAllowed:false,setAdjustment:0,rpeAdjustment:0,restAdjustment:0,durationFactor:1,patternLimit:6,structure:null};
  if(limitedRecovery||(rapidLoad&&lowAdherence))return {level:'reduced',reason:limitedRecovery?'recovery_context':'load_and_adherence',progressionAllowed:false,setAdjustment:-1,rpeAdjustment:-1,restAdjustment:15,durationFactor:0.85,patternLimit:5,structure:'series'};
  if(adherence.uncertain)return {level:'normal',reason:'adherence_evidence_pending',reviewRequired:true,progressionAllowed:false,setAdjustment:0,rpeAdjustment:0,restAdjustment:0,durationFactor:1,patternLimit:6,structure:null};
  if(lowAdherence)return {level:'simplified',reason:'adherence_context',progressionAllowed:false,setAdjustment:0,rpeAdjustment:0,restAdjustment:10,durationFactor:0.85,patternLimit:4,structure:'series'};
  const good=adherence.ready&&scheduled.adherence>=0.8&&!alerts.some((item)=>['critical','warning'].includes(item.severity));
  return {level:'normal',reason:good?'stable_progression':'insufficient_or_neutral_data',progressionAllowed:good,setAdjustment:0,rpeAdjustment:0,restAdjustment:0,durationFactor:1,patternLimit:6,structure:null};
}
function list(value){if(Array.isArray(value))return value.map((x)=>String(x||'').trim()).filter(Boolean);if(typeof value==='string')return value.split(/[,;\n]/).map((x)=>x.trim()).filter(Boolean);return [];}
function mergeLists(...sources){return [...new Set(sources.flatMap(list))];}
function clientProfile(state,clientId){
  return arr(state?.collections?.clientProfiles).filter(item=>unambiguousTrainingRecordOwner(item)===String(clientId)).map(unwrap)[0]||null;
}
function latestIri(state,clientId){
  return arr(state?.collections?.iriAssessments).filter((item)=>unambiguousTrainingRecordOwner(item)===String(clientId)).map(unwrap).sort((a,b)=>(safeDate(dateOf(b))?.getTime()||0)-(safeDate(dateOf(a))?.getTime()||0))[0]||null;
}
function profileContext(state,clientId){
  const profile=clientProfile(state,clientId)||{};
  return Object.freeze({
    equipment:Object.freeze(mergeLists(profile.equipment,profile.availableEquipment,profile.available_equipment,profile.material)),
    restrictions:Object.freeze(mergeLists(profile.restrictions,profile.medicalRestrictions,profile.medical_restrictions,profile.limitations,profile.injuries)),
    painAreas:Object.freeze(mergeLists(profile.painAreas,profile.pain_areas)),
    contraindications:Object.freeze(mergeLists(profile.contraindications,profile.contra_indications)),
  });
}
export function buildAdaptiveSessionContext(state,clientId,{now=new Date(),summary:providedSummary=null,alerts:providedAlerts=null}={}){
  if(!clientId)throw new Error('M26_ADAPTIVE_CLIENT_REQUIRED');
  // Never reuse a different Client's, stale-window or unconfirmed projection.
  // Without valid same-owner 28d evidence, recompute from canonical state.
  const reused=reusableConfirmedSummary(providedSummary,clientId,28,{now});
  const summary=reused??computeProgressSummary(state,clientId,{now,days:28});
  const alerts=reused&&Array.isArray(providedAlerts)
    ?providedAlerts
    :deriveAdherenceAlerts(state,clientId,{now,summary});
  const executions=latestExecutions(state,clientId,now);
  const history=extractSessionHistory(executions);
  const decision=deriveDecision(summary,alerts,now);
  const profile=profileContext(state,clientId);
  const iri=latestIri(state,clientId);
  const exposureCount=Object.values(history.performanceHistory).reduce((sum,list)=>sum+list.length,0);
  return Object.freeze({
    clientId,
    generatedAt:new Date(now).toISOString(),
    summary,
    alerts:Object.freeze(alerts),
    decision:Object.freeze(decision),
    previousLoads:history.previousLoads,
    recentExerciseIds:history.recentExerciseIds,
    performanceHistory:history.performanceHistory,
    profile,
    evidence:Object.freeze({
      adherence:summary?.adherence??null,
      adherenceDecisionReady:adherenceDecisionContext(summary).ready,
      checkinFreshness:classifyPreparationCheckin({progress:summary,generatedAt:new Date(now).toISOString()}),
      averageRpe:summary?.averageRpe??null,
      volumeDelta:summary?.volumeDelta??null,
      latestCheckin:summary?.latestCheckin??null,
      dataQuality:summary?.dataQuality||'limitada',
      historyExerciseCount:Object.keys(history.performanceHistory).length,
      historyExposureCount:exposureCount,
      iriAvailable:Boolean(iri),
      iriStatus:first(iri,'status','estado')||null,
      iriDate:dateOf(iri)||null,
    }),
  });
}
export function applyAdaptiveContext(input,state,clientId=input?.clientId,{now=new Date()}={}){
  // A draft may contain owner-specific history, restrictions and pain context.
  // Never relabel a draft or its previous adaptive context as another client.
  // Ownerless templates remain supported; explicit contradictions fail closed.
  const expected=String(clientId??'').trim();
  for(const owner of [input?.clientId,input?.adaptiveContext?.clientId]){
    if(owner==null||owner==='')continue;
    if((typeof owner!=='string'&&!(Number.isSafeInteger(owner)&&owner>0))||
      !String(owner).trim()||String(owner).trim()!==expected){
      throw new Error('M26_ADAPTIVE_INPUT_CLIENT_MISMATCH');
    }
  }
  const adaptiveContext=buildAdaptiveSessionContext(state,clientId,{now});
  const profile=adaptiveContext.profile||{};
  return Object.freeze({
    ...structuredClone(input),
    clientId,
    equipment:input?.equipmentScope==='session'?list(input.equipment):mergeLists(input?.equipment,profile.equipment),
    restrictions:mergeLists(input?.restrictions,profile.restrictions),
    painAreas:mergeLists(input?.painAreas,profile.painAreas),
    contraindications:mergeLists(input?.contraindications,profile.contraindications),
    adaptiveContext,
    previousLoads:{...adaptiveContext.previousLoads,...(input?.previousLoads||{})},
    performanceHistory:{...adaptiveContext.performanceHistory,...(input?.performanceHistory||{})},
    recentExerciseIds:[...new Set([...(adaptiveContext.recentExerciseIds||[]),...(input?.recentExerciseIds||[])])],
  });
}
