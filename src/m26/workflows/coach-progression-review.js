import {assessExercisePerformance} from '../engagement/exercise-performance-engine.js';
import {performanceContextsComparable} from '../engagement/exercise-performance-engine-core.js';
import {exerciseMeasurementProfile} from '../exercises/measurement-profiles.js';

// This is decision support, not a prescription. Only compare complete,
// equivalent strength exposures with explicitly recorded resistance and effort.
function equivalentExposure(exposure){
 const rows=exposure?.sets;
 if(!Array.isArray(rows)||!rows.length||rows.length!==exposure.setCount)return null;
 const first=rows[0]?.load;
 if(!['kg','lb'].includes(first?.comparableKey)||!Number.isFinite(first.value)||first.value<=0)return null;
 if(!rows.every(row=>row?.load?.comparableKey===first.comparableKey&&row.load.value===first.value&&
   Number.isInteger(row.reps)&&row.reps>0&&Number.isFinite(row.rpe)&&row.rpe>=1&&row.rpe<=10&&
   (row.rir==null||(Number.isFinite(row.rir)&&row.rir>=0&&row.rir<=10))))return null;
 return {count:rows.length,unit:first.comparableKey,load:first.value};
}
export function coachProgressionReview(memory,exercise={}){
 if(exerciseMeasurementProfile(exercise).kind!=='strength'||!memory?.latest||!memory?.previous)return null;
 const latest=equivalentExposure(memory.latest),previous=equivalentExposure(memory.previous);
 if(!latest||!previous||latest.count!==previous.count||latest.unit!==previous.unit||latest.load!==previous.load||
   !performanceContextsComparable(memory.latest,memory.previous))return null;
 if(!Number.isFinite(memory.latest.averageRpe)||!Number.isFinite(memory.previous.averageRpe))return null;
 const assessment=assessExercisePerformance(memory,{loadDirection:'unknown'});
 const evidence=assessment.evidence||{};
 // Present only measured evidence. Missing context is not proof that equipment
 // or technique was identical, even when the recorded numeric values match.
 const summarize=exposure=>Object.freeze({
   totalReps:exposure.sets.reduce((sum,row)=>sum+row.reps,0),
   averageRpe:exposure.averageRpe,
 });
 const fields=['variantId','equipmentId','loadBasis','side'];
 const explicitContext=fields.every(field=>[memory.latest,memory.previous].every(exposure=>
   exposure.sets.every(row=>typeof row.observedContext?.[field]==='string'&&row.observedContext[field].trim())));
 const reviewFacts=Object.freeze({
   sets:latest.count,load:latest.load,unit:latest.unit,
   previous:summarize(memory.previous),latest:summarize(memory.latest),
   explicitContext,pointsUsed:2,
 });
 const review=(kind,label,detail,pointsUsed=2)=>Object.freeze({
   kind,label,detail,facts:Object.freeze({...reviewFacts,pointsUsed}),
 });
 // Opposing effort signals are not evidence to change the prescription.
 if(evidence.effortBetter&&evidence.effortWorse)return null;
 if(assessment.status==='progress'&&assessment.confidence!=='low'&&
   evidence.longitudinalConfirmation==='confirmed'&&
   Array.isArray(memory.history)&&memory.history.length>=3&&
   memory.history.slice(0,evidence.longitudinalPointsUsed).every(item=>{
     const reference=equivalentExposure(item);
     return reference&&reference.count===latest.count&&reference.unit===latest.unit&&reference.load===latest.load&&
       performanceContextsComparable(memory.latest,item);
   })){
  return review('progress-review','Valorar progresión','Mejora comparable respaldada por la tendencia reciente. Revisa técnica, recuperación y objetivo antes de ajustar.',evidence.longitudinalPointsUsed);
 }
 if(assessment.status==='regression'&&assessment.confidence!=='low'&&evidence.effortWorse){
  return review('recovery-review','Revisar recuperación y exigencia','El esfuerzo observado aumentó sin una mejora clara del rendimiento. Revisa el contexto antes de ajustar.');
 }
 if(assessment.status==='stable'&&!evidence.effortWorse){
  return review('maintain-review','Valorar mantener la prescripción','Rendimiento comparable sin cambios relevantes. Mantener puede ser adecuado según el objetivo.');
 }
 return null;
}

function explicitScopedStrengthExposure(memory,exposure){
 const fields=['variantId','equipmentId','loadBasis','side'];
 return Boolean(exposure?.clientId===memory.clientId&&exposure.exerciseId===memory.exerciseId&&
   typeof exposure.executionId==='string'&&exposure.executionId.trim()&&
   typeof exposure.completedAt==='string'&&Number.isFinite(Date.parse(exposure.completedAt))&&
   Array.isArray(exposure.sets)&&exposure.sets.length&&
   exposure.sets.every(row=>row.exerciseId===memory.exerciseId&&fields.every(field=>
      typeof row.observedContext?.[field]==='string'&&row.observedContext[field].trim())));
}
// Descriptive best observed repetition total at the latest recorded load.
// Require known context and equivalent complete observed exposures; never
// infer equipment, calculate a new load, or treat a bounded sample as a PR.
export function bestComparableStrengthExposure(memory,exercise={}){
 if(exerciseMeasurementProfile(exercise).kind!=='strength'||memory?.source!=='sessionExecutions.results'||
    !memory.clientId||!memory.exerciseId||!memory.latest||!Array.isArray(memory.history))return null;
 const latest=memory.latest,reference=equivalentExposure(latest);
 const valid=exposure=>explicitScopedStrengthExposure(memory,exposure);
 if(!reference||!valid(latest))return null;
 const latestAt=Date.parse(latest.completedAt),seen=new Set();
 let best=null,count=0;
 for(const item of [latest,...memory.history.slice(0,500)]){
  const observed=equivalentExposure(item);
  if(!observed||!valid(item)||Date.parse(item.completedAt)>latestAt||
     observed.count!==reference.count||observed.unit!==reference.unit||observed.load!==reference.load||
     !performanceContextsComparable(latest,item)||seen.has(item.executionId))continue;
  seen.add(item.executionId);
  const totalReps=item.sets.reduce((sum,row)=>sum+row.reps,0);
  count++;
  if(!best||totalReps>best.totalReps||
     (totalReps===best.totalReps&&Date.parse(item.completedAt)>Date.parse(best.completedAt)))
   best={completedAt:item.completedAt,totalReps,averageRpe:item.averageRpe??null};
 }
 if(count<2||!best)return null;
 return Object.freeze({...best,sets:reference.count,load:reference.load,unit:reference.unit,pointsUsed:count});
}

// Conservative draft-review aid. A repetition target can move within the
// Coach's existing range; an unknown load increment must never be invented.
export function coachStrengthRangeProposal(memory,exercise={},prescription={}){
 if(memory?.source!=='sessionExecutions.results'||!memory.clientId||!memory.exerciseId||
    exerciseMeasurementProfile(exercise).kind!=='strength'||!Array.isArray(memory.history)||
    memory.excludedUnconfirmedExposures!==0||memory.excludedConflictingExposures!==0||
    (exercise.id!=null&&exercise.id!==memory.exerciseId))return null;
 const review=coachProgressionReview(memory,exercise);
 if(review?.kind!=='progress-review'||!review.facts.explicitContext)return null;
 const count=review.facts.pointsUsed;
 if(!Number.isSafeInteger(count)||count<3||count>memory.history.length)return null;
 const exposures=memory.history.slice(0,count);
 if(exposures[0]!==memory.latest||exposures[1]!==memory.previous||
    new Set(exposures.map(item=>item?.executionId)).size!==count||
    !exposures.every(item=>explicitScopedStrengthExposure(memory,item)&&
      item.sets.every((row,index)=>row.strictStrengthEvidence===true&&row.setNumber===index+1&&row.seconds==null&&
        row.distanceM==null&&row.distanceKm==null&&row.paceMinPerKm==null&&row.pacePer100M==null&&
        row.observedContext.loadUnit===row.load.comparableKey&&
        ['bilateral','left','right','alternating'].includes(row.observedContext.side)&&
        row.observedContext.variantId.length<=80&&row.observedContext.equipmentId.length<=80&&
        ['total','per-hand','per-side','per-implement'].includes(row.observedContext.loadBasis))))return null;
 if(exposures.some((item,index)=>index>0&&Date.parse(item.completedAt)>=Date.parse(exposures[index-1].completedAt)))return null;
 const range=String(prescription.reps??'').trim().match(/^(\d{1,3})\s*[-–—]\s*(\d{1,3})$/u);
 const load=String(prescription.plannedLoad??'').trim().match(/^(\d{1,6}(?:[.,]\d{1,3})?)\s*(kg|lb)$/iu);
 if(!range||!load||prescription.alternativeId||Number(prescription.sets)!==review.facts.sets)return null;
 const [low,high]=range.slice(1).map(Number);
 const weight=Number(load[1].replace(',','.'));
 if(low<1||high<=low||high>100||weight!==review.facts.load||load[2].toLowerCase()!==review.facts.unit)return null;
 const rpe=prescription.targetRpe,rir=prescription.targetRir;
 if(typeof rpe!=='number'||!Number.isFinite(rpe)||rpe<1||rpe>10||
    typeof rir!=='number'||!Number.isFinite(rir)||rir<0||rir>9)return null;
 const rows=memory.latest.sets,observedReps=rows[0].reps;
 if(observedReps<low||observedReps>=high||
    !rows.every(row=>row.reps===observedReps&&row.seconds==null&&
      ['total','per-hand','per-side','per-implement'].includes(row.observedContext.loadBasis)&&
      row.rpe<=rpe&&Number.isFinite(row.rir)&&row.rir>=rir+1))return null;
 return Object.freeze({sets:review.facts.sets,reps:observedReps+1,load:weight,unit:review.facts.unit,
    priorReps:observedReps,minRir:Math.min(...rows.map(row=>row.rir)),
    targetRir:rir,pointsUsed:count,range:Object.freeze({low,high})});
}

// Exact, bounded decision evidence, not an authorization token. The controller
// rebuilds the memory from the current scoped state on explicit acceptance.
// Never include free-text notes or transmit this transient key to the server.
export function coachStrengthDraftDecision(memory,exercise,prescription){
 const proposal=coachStrengthRangeProposal(memory,exercise,prescription);
 if(!proposal||proposal.pointsUsed>20||proposal.sets>100)return null;
 const context=memory.latest.sets[0].observedContext;
 const key=JSON.stringify([memory.clientId,memory.exerciseId,prescription.reps,prescription.plannedLoad,
   prescription.sets,prescription.targetRpe,prescription.targetRir,prescription.restSeconds??null,prescription.tempo??null,
   context.variantId,context.equipmentId,context.loadBasis,context.side,context.loadUnit,
   ...memory.history.slice(0,proposal.pointsUsed).map(item=>[item.executionId,item.completedAt,
     item.sets.map(row=>[row.reps,row.rpe,row.rir])])]);
 if(key.length>16000)return null;
 return Object.freeze({proposal,key,context:Object.freeze({variantId:context.variantId,equipmentId:context.equipmentId,loadBasis:context.loadBasis,side:context.side})});
}

// A preparation cue is intentionally stricter than descriptive historical
// memory. Only the same explicitly recorded resistance/context and the same
// number of recorded sets as the upcoming individual strength prescription.
// This is not evidence that the historical prescription was fully completed,
// nor that the upcoming equipment, technique or recovery is equivalent.
export function coachPreparationProgression(memory,prescription){
 if(prescription?.type!=='exercise'||prescription.measurementProfile!=='strength'||
    prescription.exerciseId!==memory?.exerciseId||prescription.alternativeId||
    memory?.source!=='sessionExecutions.results'||!memory.clientId||!memory.exerciseId||
    memory.excludedUnconfirmedExposures!==0||memory.excludedConflictingExposures!==0||
    !Array.isArray(memory.history)||memory.history[0]!==memory.latest||memory.history[1]!==memory.previous)return null;
 const load=typeof prescription.plannedLoad==='string'&&prescription.plannedLoad.trim().match(/^(\d{1,6}(?:[.,]\d{1,3})?)\s*(kg|lb)$/iu);
 if(!load)return null;
 const review=coachProgressionReview(memory,{measurementProfile:'strength'});
 if(!review?.facts.explicitContext||Number(prescription.sets)!==review.facts.sets||
    Number(load[1].replace(',','.'))!==review.facts.load||load[2].toLowerCase()!==review.facts.unit)return null;
 const count=review.facts.pointsUsed;
 if(!Number.isSafeInteger(count)||count<2||count>memory.history.length||count>12)return null;
 const exposures=memory.history.slice(0,count);
 if(new Set(exposures.map(item=>item?.executionId)).size!==count||
    !exposures.every((item,index)=>explicitScopedStrengthExposure(memory,item)&&
      (!index||Date.parse(item.completedAt)<Date.parse(exposures[index-1].completedAt))&&
      item.sets.every((row,i)=>row.strictStrengthEvidence===true&&row.setNumber===i+1&&row.seconds==null&&row.distanceM==null&&row.distanceKm==null&&
        row.paceMinPerKm==null&&row.pacePer100M==null&&row.observedContext.loadUnit===row.load.comparableKey&&
        ['total','per-hand','per-side','per-implement'].includes(row.observedContext.loadBasis)&&
        ['bilateral','left','right','alternating'].includes(row.observedContext.side))))return null;
 return Object.freeze({kind:review.kind,sets:review.facts.sets,load:review.facts.load,unit:review.facts.unit,
   pointsUsed:count,previous:Object.freeze({...review.facts.previous,completedAt:memory.previous.completedAt}),
   latest:Object.freeze({...review.facts.latest,completedAt:memory.latest.completedAt})});
}

// Descriptive recent observations, not a prescription or a total workload.
// Only the contiguous, comparable prefix is used; never bridge a context change.
export function coachPreparationStrengthHistory(memory,prescription){
 if(prescription?.type!=='exercise'||prescription.measurementProfile!=='strength'||
    prescription.exerciseId!==memory?.exerciseId||prescription.alternativeId||
    memory?.source!=='sessionExecutions.results'||!memory.clientId||!memory.exerciseId||
    memory.excludedUnconfirmedExposures!==0||memory.excludedConflictingExposures!==0||
    !Array.isArray(memory.history)||memory.history[0]!==memory.latest||memory.history[1]!==memory.previous||
    !memory.latest||!memory.previous)return null;
 const rows=[],seen=new Set();let previousTime=Infinity;
 for(const exposure of memory.history.slice(0,6)){
  if(!explicitScopedStrengthExposure(memory,exposure)||seen.has(exposure.executionId)||
     Date.parse(exposure.completedAt)>=previousTime)return null;
  if(!performanceContextsComparable(memory.latest,exposure)||exposure.sets.length!==exposure.setCount||
     exposure.sets.length>100||!exposure.sets.every((row,i)=>
       row.strictStrengthEvidence===true&&row.setNumber===i+1&&row.load?.comparableKey==='kg'&&
       Number.isFinite(row.load.value)&&row.load.value>0&&row.load.value<=100000&&
       Number.isSafeInteger(row.reps)&&row.reps>0&&row.reps<=10000&&Number.isFinite(row.rpe)&&row.rpe>=1&&row.rpe<=10&&
       row.observedContext.loadUnit==='kg'&&row.observedContext.loadBasis==='total'&&row.observedContext.side==='bilateral'&&
       row.seconds==null&&row.distanceKm==null&&row.distanceM==null&&row.paceMinPerKm==null&&row.pacePer100M==null))break;
  const sum=fn=>exposure.sets.reduce((n,row)=>n+fn(row),0);
  const round=n=>Math.round(n*100)/100;
  rows.push(Object.freeze({completedAt:exposure.completedAt,sets:exposure.setCount,
    reps:sum(row=>row.reps),minKg:Math.min(...exposure.sets.map(row=>row.load.value)),
    maxKg:Math.max(...exposure.sets.map(row=>row.load.value)),volumeKg:round(sum(row=>row.reps*row.load.value)),
    averageRpe:round(sum(row=>row.rpe)/exposure.setCount)}));
  seen.add(exposure.executionId);previousTime=Date.parse(exposure.completedAt);
 }
 return rows.length>=3?Object.freeze(rows):null;
}
