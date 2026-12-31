import {evidenceNumber} from '../domain/evidence-signal.js';
import {exerciseMeasurementProfile,metricValueValid} from '../exercises/measurement-profiles.js';
const finite=(value,min,max,integer=false)=>evidenceNumber(typeof value==='string'?value.replace(',','.'):value,{min,max,integer});
const explicit=(value,min,max,integer=false)=>{
  if(value===null||value===undefined||(typeof value==='string'&&!value.trim()))return null;
  return finite(value,min,max,integer);
};
// Counts only time components with unambiguous, explicitly prescribed meaning.
// Not an ETA, physiological judgement, implied rest, or estimate from reps/pace.
export function buildSessionTimeBudget(draft,catalog){
  if(draft?.status!=='draft'||!Array.isArray(draft.blocks)||!draft.blocks.length||draft.blocks.length>100||
    typeof catalog?.get!=='function')return null;
  const allocatedMinutes=explicit(draft.durationMinutes,10,240,true);
  if(allocatedMinutes===null)return null;
  const ids=new Set(),rows=[],issues=[];
  let seconds=0,knownBlocks=0,partialBlocks=0,unknownBlocks=0;
  for(const [index,block] of draft.blocks.entries()){
    if(!block?.id||ids.has(block.id))return null;
    ids.add(block.id);
    let value=null,kind='unknown',reason='none',exerciseId=null;
    if(block.type==='exercise'){
      exerciseId=block.exerciseId;
      const exercise=catalog.get(exerciseId);
      if(!exercise)return null;
      const sets=explicit(block.sets,1,100,true);
      if(sets===null)return null;
      const catalogProfile=exerciseMeasurementProfile(exercise);
      const profile=exerciseMeasurementProfile({...exercise,measurementProfile:block.measurementProfile});
      const duration=explicit(block.plannedDurationMinutes,0,1440);
      // For cardio or a timed isometric/mobility objective, only a single
      // prescribed set/block supplies an unambiguous duration. Never multiply
      // a possibly already-totalled metric by sets.
      const timeProfile=profile.cardio||['isometric','mobility'].includes(profile.kind);
      let intervalSeconds=null,intervalWork=null,intervalRest=null,intervalReps=null;
      if(profile.kind==='intervals'&&sets===1){
        intervalReps=explicit(block.intervalRepetitions,1,1000,true);
        intervalWork=explicit(block.intervalWorkSeconds,0,86400);
        intervalRest=explicit(block.intervalRecoverySeconds,0,86400);
        if(intervalReps!==null&&intervalWork!==null&&intervalWork>0)
          intervalSeconds=intervalReps*intervalWork+(intervalReps-1)*(intervalRest??0);
      }
      if(timeProfile&&sets===1&&duration!==null&&duration>0&&metricValueValid('plannedDurationMinutes',block.plannedDurationMinutes)){
        value=duration*60;kind='explicit-duration';reason='duration';
        if(intervalSeconds!==null&&intervalSeconds>value+1e-7)issues.push(Object.freeze({code:'intervals-exceed-duration',index,blockId:block.id,exerciseId,durationSeconds:value,intervalSeconds}));
      }else if(intervalSeconds!==null){
        value=intervalSeconds;kind='partial-intervals';reason=intervalRest===null?'interval-work-only':'interval-work-and-between';
      }else if(profile.kind==='strength'&&catalogProfile.kind==='strength'&&sets>1){
        const rest=explicit(block.restSeconds,0,3600);
        if(rest!==null){value=(sets-1)*rest;kind='partial-rest';reason='between-sets-only';}
      }else reason=sets>1&&timeProfile?'multi-set-ambiguous':'no-explicit-time';
    }else{
      // Existing group labels do not define duration/order at the time scale.
      // Never invent an EMOM/Tabata/AMRAP budget from rounds or exercise notes.
      if(!['biserie','triserie','circuito','amrap','tabata'].includes(block.type)||!Array.isArray(block.exerciseIds)||!block.exerciseIds.length)return null;
      reason='group-time-not-defined';
    }
    if(value!==null&&(!Number.isFinite(value)||value<0))return null;
    if(value===null)unknownBlocks++;
    else{
      seconds+=value;knownBlocks++;
      if(kind!=='explicit-duration')partialBlocks++;
    }
    rows.push(Object.freeze({index,blockId:block.id,exerciseId,type:block.type,kind,reason,seconds:value}));
  }
  const allocatedSeconds=allocatedMinutes*60;
  const over=seconds>allocatedSeconds+1e-7;
  return Object.freeze({allocatedSeconds,knownSeconds:seconds,knownBlocks,partialBlocks,unknownBlocks,
    totalBlocks:rows.length,unaccountedBlocks:unknownBlocks+partialBlocks,overBudget:over,
    differenceSeconds:Math.abs(allocatedSeconds-seconds),rows:Object.freeze(rows),issues:Object.freeze(issues)});
}
