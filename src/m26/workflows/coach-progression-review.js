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

// Descriptive best observed repetition total at the latest recorded load.
// Require known context and equivalent complete observed exposures; never
// infer equipment, calculate a new load, or treat a bounded sample as a PR.
export function bestComparableStrengthExposure(memory,exercise={}){
 if(exerciseMeasurementProfile(exercise).kind!=='strength'||memory?.source!=='sessionExecutions.results'||
    !memory.clientId||!memory.exerciseId||!memory.latest||!Array.isArray(memory.history))return null;
 const latest=memory.latest,reference=equivalentExposure(latest);
 const fields=['variantId','equipmentId','loadBasis','side'];
 const valid=exposure=>Boolean(exposure?.clientId===memory.clientId&&exposure.exerciseId===memory.exerciseId&&
   typeof exposure.executionId==='string'&&exposure.executionId.trim()&&
   typeof exposure.completedAt==='string'&&Number.isFinite(Date.parse(exposure.completedAt))&&
   exposure.sets?.every(row=>row.exerciseId===memory.exerciseId&&fields.every(field=>
      typeof row.observedContext?.[field]==='string'&&row.observedContext[field].trim())));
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
