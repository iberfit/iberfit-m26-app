// Versioned temporal authoring contract. This compiles a hypothetical pacing
// schedule from an existing block, NEVER makes a legacy block timed by itself.
// Persistence/publication of the new protocol is intentionally disabled until
// the backend, occurrence executor and native message contract are migrated.
import {intervalClockConfig} from './interval-clock.js';
import {readOriginalExecutionPrescription} from '../domain/session-execution-truth.js';
import {executionResultForStep,skippedSetForStep,executionOccurrenceOverview} from './session-execution.js';
import {observedSet} from '../domain/evidence-signal.js';

export const INTERVAL_PRESCRIPTION_SCHEMA='iberfit.interval-prescription.v1';
const GROUPS=Object.freeze({biserie:[2,2],triserie:[3,3],circuito:[2,12],amrap:[1,12],tabata:[1,12]});
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(v);
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const failure=code=>Object.freeze({ok:false,code});
const success=value=>Object.freeze({ok:true,value});
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function positiveInteger(v,max){
  if(typeof v==='string'&&!/^[1-9]\d{0,2}$/u.test(v))return null;
  if(!['string','number'].includes(typeof v))return null;
  const n=Number(v);return Number.isSafeInteger(n)&&n>=1&&n<=max?n:null;
}
// One representation for the ordered block shape: a round is one pass over
// its exercises, whereas a temporal window is ONE exercise occurrence.
export function intervalBlockShape(block){
  if(!obj(block)||!safeId(block.id))return null;
  const individual=block.type==='exercise';
  if(!individual&&!has(GROUPS,block.type))return null;
  const ids=individual?[block.exerciseId]:block.exerciseIds;
  const cycles=positiveInteger(individual?block.sets:block.rounds,100);
  const bounds=individual?[1,1]:GROUPS[block.type];
  if(!Array.isArray(ids)||ids.length<bounds[0]||ids.length>bounds[1]||
    cycles===null||[...ids].some(id=>!safeId(id))||new Set(ids).size!==ids.length)return null;
  return Object.freeze({blockId:block.id,sourceType:block.type,exerciseIds:Object.freeze([...ids]),cycles,windowCount:cycles*ids.length});
}
function shapeSource(shape){
  if(!obj(shape)||!Array.isArray(shape.exerciseIds))return null;
  const block=shape.sourceType==='exercise'
    ?{id:shape.blockId,type:shape.sourceType,exerciseId:shape.exerciseIds[0],sets:shape.cycles}
    :{id:shape.blockId,type:shape.sourceType,exerciseIds:shape.exerciseIds,rounds:shape.cycles};
  const parsed=intervalBlockShape(block);
  if(!parsed||parsed.windowCount!==shape.windowCount||parsed.exerciseIds.length!==shape.exerciseIds.length)return null;
  return parsed;
}
export function compileIntervalSchedule(shape,settings={}){
  if(!obj(settings))return failure('invalid-timing');
  const {mode,workSeconds,restSeconds}=settings;
  const source=shapeSource(shape);
  if(!source)return failure('invalid-block');
  if(source.windowCount>60)return failure('too-many-windows');
  if(mode==='tabata'&&source.windowCount!==8)return failure('tabata-eight-windows');
  const timing=intervalClockConfig({mode,rounds:source.windowCount,workSeconds,restSeconds});
  if(!timing)return failure('invalid-timing');
  const windows=[];
  for(let cycle=1;cycle<=source.cycles;cycle++){
    for(const [exerciseIndex,exerciseId] of source.exerciseIds.entries()){
      const ordinal=windows.length+1,startSeconds=(ordinal-1)*timing.roundMs/1000;
      windows.push(Object.freeze({
        // No tuple aliases, even if an exercise appears in another block.
        key:JSON.stringify([source.blockId,exerciseId,cycle]),
        ordinal,cycle,exerciseIndex,exerciseId,setNumber:cycle,startSeconds,
        // EMOM is an open work/recovery window, not 60 seconds of prescribed effort.
        workEndSeconds:mode==='emom'?null:startSeconds+timing.workSeconds,
        endSeconds:startSeconds+timing.roundMs/1000,
      }));
    }
  }
  return success(Object.freeze({
    schema:INTERVAL_PRESCRIPTION_SCHEMA,mode,source,
    timing:Object.freeze({windowSeconds:timing.roundMs/1000,workSeconds:mode==='emom'?null:timing.workSeconds,
      recoverySeconds:mode==='emom'?null:timing.restSeconds,totalSeconds:timing.totalMs/1000}),
    windows:Object.freeze(windows),
  }));
}
// JSON-only canonical source; compare exact content including prescriptions,
// target load and notes. Never clone unbounded or executable input.
function canonical(value,limits={nodes:0},depth=0){
  if(++limits.nodes>6000||depth>14)throw Error('INTERVAL_SOURCE_BOUNDED');
  if(value===null||typeof value==='boolean')return value;
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value==='string'&&value.length<=5000)return value;
  if(Array.isArray(value)){
    if(value.length>200)throw Error('INTERVAL_SOURCE_BOUNDED');
    if(Reflect.ownKeys(value).length!==value.length+1)throw Error('INTERVAL_SOURCE_INVALID');
    const result=[];
    for(let i=0;i<value.length;i++){
      const d=Object.getOwnPropertyDescriptor(value,String(i));
      if(!d?.enumerable||!has(d,'value'))throw Error('INTERVAL_SOURCE_INVALID');
      result.push(canonical(d.value,limits,depth+1));
    }
    return Object.freeze(result);
  }
  if(obj(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value))){
    const descriptors=Object.getOwnPropertyDescriptors(value),keys=Object.keys(descriptors).sort();
    if(Reflect.ownKeys(descriptors).length!==keys.length)throw Error('INTERVAL_SOURCE_INVALID');
    if(keys.length>240||keys.some(k=>k.length>200||['__proto__','constructor','prototype'].includes(k)))throw Error('INTERVAL_SOURCE_INVALID');
    const entries=[];
    for(const k of keys){
      const descriptor=descriptors[k];
      if(!descriptor.enumerable||!has(descriptor,'value'))throw Error('INTERVAL_SOURCE_INVALID');
      // JSON snapshots omit undefined own properties; reject undefined array
      // members and other non-JSON values instead of inventing a null target.
      if(descriptor.value===undefined)continue;
      entries.push([k,canonical(descriptor.value,limits,depth+1)]);
    }
    return Object.freeze(Object.fromEntries(entries));
  }
  throw Error('INTERVAL_SOURCE_INVALID');
}
function json(value){const serialized=JSON.stringify(canonical(value));if(serialized.length>160000)throw Error('INTERVAL_SOURCE_BOUNDED');return serialized;}
export function buildIntervalPrescription(block,settings){
  try{
    const source=canonical(block),shape=intervalBlockShape(source);
    const compiled=compileIntervalSchedule(shape,settings);
    if(!compiled.ok)return compiled;
    if(source.type!=='exercise'&&(!obj(source.prescriptions)||shape.exerciseIds.some(id=>!has(source.prescriptions,id)||!obj(source.prescriptions[id]))))
      return failure('invalid-targets');
    json(source);
    return success(Object.freeze({...compiled.value,sourceBlock:source}));
  }catch{return failure('invalid-source');}
}
export function validateIntervalPrescription(protocol,block){
  try{
    if(!obj(protocol)||protocol.schema!==INTERVAL_PRESCRIPTION_SCHEMA)return false;
    const candidate=buildIntervalPrescription(block,{
      mode:protocol.mode,workSeconds:protocol.timing?.workSeconds,restSeconds:protocol.timing?.recoverySeconds,
    });
    return candidate.ok&&json(candidate.value)===json(protocol);
  }catch{return false;}
}
// Read-only bridge: the frozen original prescription and current queue must
// both agree. No substitution, extra round, removed exercise or reordered
// group is quietly counted as the old temporal schedule.
export function bindIntervalPrescription(protocol,execution){
  try{
    if(!safeId(execution?.id)||!safeId(execution?.clientId)||!safeId(execution?.sessionId)||
      !Array.isArray(execution.queue)||!execution.queue.length||execution.queue.length>500)return failure('invalid-execution');
    const original=readOriginalExecutionPrescription(execution);
    if(!['legacy','dated'].includes(original.kind))return failure('missing-original');
    const blocks=original.snapshot.blocks.filter(b=>b.id===protocol?.source?.blockId);
    if(blocks.length!==1||!validateIntervalPrescription(protocol,blocks[0]))return failure('prescription-drift');
    const source=protocol.source,indices=[];
    const originalQueue=original.snapshot.queue;
    if(!Array.isArray(originalQueue)||originalQueue.length>500)return failure('missing-original-queue');
    const originalItems=originalQueue.filter(item=>item?.blockId===source.blockId);
    if(originalItems.length!==source.exerciseIds.length)return failure('prescription-drift');
    for(const [index,item] of execution.queue.entries())if(item?.blockId===source.blockId)indices.push(index);
    if(indices.length!==source.exerciseIds.length)return failure('queue-drift');
    for(const [order,index] of indices.entries()){
      const item=execution.queue[index],individual=source.sourceType==='exercise';
      if(index!==indices[0]+order||item.exerciseId!==source.exerciseIds[order]||item.sets!==source.cycles||
        (item.groupType??null)!==(individual?null:source.sourceType)||
        (item.groupOrder??null)!==(individual?null:order)||
        (item.groupSize??null)!==(individual?null:indices.length)||
        !obj(originalItems[order]?.prescription)||json(item.prescription)!==json(originalItems[order].prescription)||
        originalItems[order].exerciseId!==item.exerciseId||originalItems[order].sets!==item.sets)return failure('queue-drift');
    }
    if(!executionOccurrenceOverview(execution))return failure('ambiguous-execution');
    return success(Object.freeze({
      executionId:execution.id,clientId:execution.clientId,sessionId:execution.sessionId,
      windows:Object.freeze(protocol.windows.map(window=>Object.freeze({...window,queueIndex:indices[window.exerciseIndex]}))),
    }));
  }catch{return failure('invalid-execution');}
}
// Evidence of the set at the matching coordinate is NOT evidence of working
// inside the projected time window. Keep those dimensions entirely separate.
export function projectIntervalSetEvidence(protocol,execution){
  const bound=bindIntervalPrescription(protocol,execution);
  if(!bound.ok)return bound;
  const totals={recorded:0,omitted:0,unresolved:0,conflicted:0};
  const rows=bound.value.windows.map(({queueIndex,...window})=>{
    const step=execution.queue[queueIndex],result=executionResultForStep(execution,step,window.setNumber);
    const skipped=skippedSetForStep(execution,step,window.setNumber);
    const state=result&&skipped?'conflicted':result?observedSet(result)?'recorded':'unresolved':skipped?'omitted':'unresolved';
    totals[state]++;
    return Object.freeze({...window,queueIndex,state,timingEvidence:'unavailable'});
  });
  return success(Object.freeze({scope:bound.value.executionId,totals:Object.freeze(totals),rows:Object.freeze(rows),timingConfirmed:false,
    syncStatus:['clean','pending','conflict','rejected'].includes(execution.syncStatus)?execution.syncStatus:'unknown'}));
}
