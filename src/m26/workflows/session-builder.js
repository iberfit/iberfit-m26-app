import { validateSessionProposal } from '../intelligence/session-engine.js';
import {selectCurrentTrainingCycle} from './planning-workflow.js';
import {createM26Id} from '../platform/id.js';
import {normalizeAppointmentModality} from '../domain/modality.js';
import {EXERCISE_METRIC_KEYS,exerciseMeasurementProfile,initialExercisePrescription,metricValueValid,hasCardioPrescription,exerciseAlternativeCompatibility} from '../exercises/measurement-profiles.js';
import {evidenceNumber,observedSet} from '../domain/evidence-signal.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {runningPrescriptionAdvisories} from '../exercises/running-prescription-feedback.js';
import {swimmingPrescriptionAdvisories} from '../exercises/swimming-prescription-feedback.js';
const GROUP_TYPES=new Set(['biserie','triserie','circuito','amrap','tabata']);
function positiveInt(value,fallback,{min=1,max=100}={}){
  return evidenceNumber(value,{min,max,integer:true})??fallback;}
function boundedNumber(value,fallback,{min=0,max=10}={}){
  return evidenceNumber(value,{min,max})??fallback;}
function text(value,fallback='',max=120){const out=String(value??fallback).trim();return out.slice(0,max)||String(fallback);}
function optionalText(input,fallback='',max=500){
  const candidate=input===undefined||input===null?fallback:input;
  return String(candidate??'').trim().slice(0,max);
}
function normalizePrescription(input={},fallback={},exercise={}){const resolvedExercise={...exercise,measurementProfile:input.measurementProfile||fallback.measurementProfile||exercise?.measurement_profile||exercise?.measurementProfile||undefined};const defaults=initialExercisePrescription(resolvedExercise);return {
  measurementProfile:exerciseMeasurementProfile(resolvedExercise).kind,
  ...Object.fromEntries(EXERCISE_METRIC_KEYS.map((key)=>[key,optionalText(input[key],fallback[key]??'',24)])),
  reps:optionalText(input.reps,fallback.reps??defaults.reps,40),
  plannedLoad:optionalText(input.plannedLoad,fallback.plannedLoad||'',80),
  restSeconds:positiveInt(input.restSeconds,fallback.restSeconds??defaults.restSeconds,{min:0,max:3600}),
  tempo:text(input.tempo,fallback.tempo??defaults.tempo??'controlado',40),
  targetRpe:boundedNumber(input.targetRpe,fallback.targetRpe??defaults.targetRpe??7,{min:1,max:10}),
  targetRir:boundedNumber(input.targetRir,fallback.targetRir??defaults.targetRir??3,{min:0,max:10}),
  prescriptionNotes:optionalText(input.prescriptionNotes,fallback.prescriptionNotes||'',1000),
  progression:optionalText(input.progression,fallback.progression||'',500),
  // Undefined leaves an existing choice unchanged; empty or null explicitly clears it.
  alternativeId:(input.alternativeId===undefined?fallback.alternativeId:input.alternativeId)||null,
};}
function draftSeedRecord(record){
  return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?{...record,...record.body}
    :record||{};
}
function confirmedSessionDuration(record){
  const values=[record,record?.body].filter(row=>row&&typeof row==='object'&&!Array.isArray(row))
    .flatMap(row=>[row.sessionDurationMinutes,row.session_duration_minutes])
    .filter(value=>value!==null&&value!==undefined&&value!=='')
    .map(value=>evidenceNumber(value,{min:10,max:240,integer:true}));
  return values.length&&values[0]!==null&&values.every(value=>value===values[0])?values[0]:null;
}
export function sessionDraftDefaultsFromState(state,clientId,{now=new Date()}={}){
  const safeClientId=String(clientId||'').trim();
  if(!safeClientId)throw new Error('M26_SESSION_CLIENT_REQUIRED');
  const collections=state?.collections||{};
  const record=selectCurrentTrainingCycle(collections.trainingCycles,{clientId:safeClientId,now});
  // One stable pass: only a profile belonging to this client may seed a
  // session. Invalid newer durations never displace an older confirmed one.
  let profileDuration=null,profileTime=-Infinity;
  for(const raw of Array.isArray(collections.clientProfiles)?collections.clientProfiles:[]){
    const profile=draftSeedRecord(raw);
    if(unambiguousTrainingRecordOwner(raw)!==safeClientId)continue;
    const duration=confirmedSessionDuration(raw);
    if(duration===null)continue;
    const stamp=Date.parse(String(
      profile.updatedAt??profile.updated_at??profile.createdAt??profile.created_at??'',
    ));
    const time=Number.isFinite(stamp)?stamp:0;
    if(profileDuration===null||time>profileTime){
      profileDuration=duration;profileTime=time;
    }
  }
  const cycleDuration=confirmedSessionDuration(record);
  return Object.freeze({
    clientId:safeClientId,
    durationMinutes:cycleDuration??profileDuration??50,
    source:cycleDuration!==null?'cycle':profileDuration!==null?'profile':'default',
  });
}
export function createSessionDraft({clientId,title='Sesión IBERFIT',durationMinutes=50,deliveryModality='guiada_en_app'}={}){if(!clientId)throw new Error('M26_SESSION_CLIENT_REQUIRED');const delivery=normalizeAppointmentModality(deliveryModality);if(!['presencial','guiada_en_app'].includes(delivery))throw new Error('M28_SESSION_DELIVERY_INVALID');return {id:createM26Id(),clientId,title:text(title,'Sesión IBERFIT',120),durationMinutes:positiveInt(durationMinutes,50,{min:10,max:240}),deliveryModality:delivery,status:'draft',previewAccepted:false,blocks:[],revision:0};}
function hasObservedQuantity(value,{integer=false}={}){
  return evidenceNumber(value,{min:0,integer})!==null;
}
function memoryReferenceLoad(value){
  return typeof value==='string'&&value.trim().length<=80&&!/[\u0000-\u001f\u007f]/u.test(value)?value.trim():'';
}
export function exerciseMemoryDraftSuggestion(memory){
  const latest=memory?.latest;
  if(!observedSet(latest))return null;
  const rows=Array.isArray(latest.sets)?latest.sets:[];
  const observed=rows.filter(observedSet);
  if(rows.length&&!observed.length)return null;
  // A summary containing explicitly unconfirmed rows cannot establish a set count.
  const sets=observed.length===rows.length?positiveInt(latest.setCount,null,{min:1,max:100}):null;
  const reference=observed.reverse().find((row)=>
    hasObservedQuantity(row.reps,{integer:true})||
    hasObservedQuantity(row.seconds)||
    memoryReferenceLoad(row.load?.raw)
  )||null;
  const reps=hasObservedQuantity(reference?.reps,{integer:true})
    ?String(evidenceNumber(reference.reps,{min:0,integer:true}))
    :hasObservedQuantity(reference?.seconds)
      ?`${evidenceNumber(reference.seconds,{min:0})} s`
      :'';
  // Reuse one observed set. Never combine values from different sets,
  // or manufacture a load from malformed or explicitly unconfirmed rows.
  const plannedLoad=memoryReferenceLoad(reference?reference.load?.raw:rows.length?null:latest.lastLoad?.raw);
  if(!sets&&!reps&&!plannedLoad)return null;
  return Object.freeze({sets,reps,plannedLoad});
}
export function applyExerciseMemorySuggestion(draft,{blockId,exerciseId=null,memory,suggestion:providedSuggestion=null}={}){
  const raw=providedSuggestion??exerciseMemoryDraftSuggestion(memory);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('M26_SESSION_MEMORY_REFERENCE_UNAVAILABLE');
  const sets=raw.sets==null||raw.sets===''?null:evidenceNumber(raw.sets,{min:1,max:100,integer:true});
  const validText=(value,max)=>value==null||typeof value==='string'&&value.trim().length<=max&&!/[\u0000-\u001f\u007f]/u.test(value);
  if((raw.sets!=null&&raw.sets!==''&&sets===null)||!validText(raw.reps,40)||!validText(raw.plannedLoad,80))
    throw new Error('M26_SESSION_MEMORY_REFERENCE_UNAVAILABLE');
  const suggestion={sets,reps:raw.reps?.trim()||'',plannedLoad:raw.plannedLoad?.trim()||''};
  const block=draft?.blocks?.find((item)=>item.id===blockId);
  if(!block)throw new Error('M26_SESSION_BLOCK_MISSING');
  // Legacy ownerless summaries remain supported; canonical evidence must
  // agree at both summary and exposure levels before it can seed a draft.
  if(memory){
    const canonical=memory.source==='sessionExecutions.results';
    const target=String(exerciseId??(block.type==='exercise'?block.exerciseId:'')??'').trim();
    const owner=String(draft.clientId??'').trim();
    const matches=row=>Boolean(row&&(row.clientId==null?!canonical:row.clientId===owner)&&
      (row.exerciseId==null?!canonical:row.exerciseId===target));
    if(!matches(memory)||(memory.latest?!matches(memory.latest):canonical))
      throw new Error('M26_SESSION_MEMORY_REFERENCE_MISMATCH');
  }
  if(!suggestion.reps&&!suggestion.plannedLoad&&(block.type!=='exercise'||!suggestion.sets))
    throw new Error('M26_SESSION_MEMORY_REFERENCE_UNAVAILABLE');
  if(block.type==='exercise'){
    if(exerciseId&&block.exerciseId!==exerciseId)throw new Error('M26_SESSION_MEMORY_REFERENCE_MISMATCH');
    if(suggestion.sets)block.sets=suggestion.sets;
    if(suggestion.reps)block.reps=suggestion.reps;
    if(suggestion.plannedLoad)block.plannedLoad=suggestion.plannedLoad;
  }else{
    if(!exerciseId||!block.exerciseIds?.includes(exerciseId))throw new Error('M26_SESSION_GROUP_EXERCISE_MISSING');
    block.prescriptions=block.prescriptions||{};
    const current=block.prescriptions[exerciseId]||normalizePrescription({});
    block.prescriptions[exerciseId]=normalizePrescription({
      ...(suggestion.reps?{reps:suggestion.reps}:{}),
      ...(suggestion.plannedLoad?{plannedLoad:suggestion.plannedLoad}:{}),
    },current);
  }
  return invalidateSessionPreview(draft);
}
export function invalidateSessionPreview(draft){draft.previewAccepted=false;return draft;}
export function addCatalogExercise(draft,exerciseId,catalog,prescription={}){
  const ex=catalog.get(exerciseId);
  if(!ex)throw new Error('M26_SESSION_EXERCISE_NOT_IN_CATALOG');
  if(draft.activeGroupId){
    const group=draft.blocks.find((b)=>b.id===draft.activeGroupId);
    if(!group)throw new Error('M26_SESSION_ACTIVE_GROUP_MISSING');
    if(!GROUP_TYPES.has(group.type)||!Array.isArray(group.exerciseIds))throw new Error('M26_SESSION_GROUP_INVALID');
    const limit=group.type==='biserie'?2:group.type==='triserie'?3:12;
    if(!group.exerciseIds.includes(exerciseId)){
      if(group.exerciseIds.length>=limit)throw new Error('M26_SESSION_GROUP_LIMIT_REACHED');
      group.prescriptions=group.prescriptions||{};
      group.exerciseIds.push(exerciseId);
      group.prescriptions[exerciseId]=normalizePrescription(prescription,{},ex);
    }
    if(group.exerciseIds.length>=limit)delete draft.activeGroupId;
    return invalidateSessionPreview(draft);
  }
  draft.blocks.push({id:createM26Id(),type:'exercise',exerciseId,name:ex.name_es,sets:positiveInt(prescription.sets,initialExercisePrescription(ex).sets),...normalizePrescription(prescription,{},ex)});
  return invalidateSessionPreview(draft);
}
export function addTrainingGroup(draft,type,exerciseIds=[]){
  if(!GROUP_TYPES.has(type))throw new Error('M26_SESSION_GROUP_INVALID');
  // Never orphan an unfinished group by overwriting its active identifier.
  if(draft.activeGroupId)throw new Error('M26_SESSION_ACTIVE_GROUP_OPEN');
  if(!Array.isArray(exerciseIds))throw new Error('M26_SESSION_GROUP_EXERCISES_INVALID');
  const unique=[...new Set(exerciseIds)];
  const limit=type==='biserie'?2:type==='triserie'?3:12;
  if(unique.length>limit)throw new Error('M26_SESSION_GROUP_LIMIT_REACHED');
  const id=createM26Id();
  draft.blocks.push({id,type,exerciseIds:unique,rounds:type==='tabata'?8:3,prescriptions:Object.fromEntries(unique.map((exerciseId)=>[exerciseId,normalizePrescription({})]))});
  if(unique.length<limit)draft.activeGroupId=id;
  return invalidateSessionPreview(draft);
}
export function closeTrainingGroup(draft){
  if(!draft.activeGroupId)return draft;
  const groupIndex=draft.blocks.findIndex((b)=>b.id===draft.activeGroupId);
  const group=draft.blocks[groupIndex];
  if(!group){delete draft.activeGroupId;return invalidateSessionPreview(draft);}
  const minimum=group.type==='biserie'?2:group.type==='triserie'?3:group.type==='circuito'?2:1;
  const exerciseIds=group.exerciseIds||[];
  if(exerciseIds.length<minimum){
    const individual=exerciseIds.map((exerciseId)=>({id:createM26Id(),type:'exercise',exerciseId,sets:positiveInt(group.rounds,3),...normalizePrescription(group.prescriptions?.[exerciseId]||{})}));
    draft.blocks.splice(groupIndex,1,...individual);
  }
  delete draft.activeGroupId;
  return invalidateSessionPreview(draft);
}
export function duplicateSessionBlock(draft,blockId){
  const index=draft.blocks.findIndex((block)=>block.id===blockId);
  if(index<0)throw new Error('M26_SESSION_BLOCK_MISSING');
  const copy=structuredClone(draft.blocks[index]);
  copy.id=createM26Id();
  draft.blocks.splice(index+1,0,copy);
  return invalidateSessionPreview(draft);
}
export function sessionBlockRemovalSnapshot(draft,blockId){const index=draft?.blocks?.findIndex((block)=>block.id===blockId)??-1;if(index<0)throw new Error('M26_SESSION_BLOCK_MISSING');return Object.freeze({draftId:String(draft?.id||''),index,block:structuredClone(draft.blocks[index]),wasActiveGroup:draft.activeGroupId===blockId});}
export function restoreSessionBlock(draft,snapshot={}){const block=snapshot?.block;if(!block?.id)throw new Error('M26_SESSION_BLOCK_UNDO_INVALID');if(snapshot?.draftId&&String(snapshot.draftId)!==String(draft?.id||''))throw new Error('M26_SESSION_BLOCK_UNDO_SCOPE_MISMATCH');if(draft.blocks.some((item)=>item.id===block.id))throw new Error('M26_SESSION_BLOCK_ALREADY_PRESENT');const rawIndex=Number(snapshot.index),index=Number.isInteger(rawIndex)?Math.max(0,Math.min(draft.blocks.length,rawIndex)):draft.blocks.length;draft.blocks.splice(index,0,structuredClone(block));if(snapshot.wasActiveGroup===true&&!draft.activeGroupId&&GROUP_TYPES.has(block.type))draft.activeGroupId=block.id;return invalidateSessionPreview(draft);}
export function removeSessionBlock(draft,blockId){draft.blocks=draft.blocks.filter((block)=>block.id!==blockId);if(draft.activeGroupId===blockId)delete draft.activeGroupId;return invalidateSessionPreview(draft);}
export function moveSessionBlock(draft,blockId,direction){const index=draft.blocks.findIndex((block)=>block.id===blockId);if(index<0)throw new Error('M26_SESSION_BLOCK_MISSING');const delta=direction==='up'?-1:direction==='down'?1:0;if(!delta)throw new Error('M26_SESSION_MOVE_INVALID');const target=index+delta;if(target<0||target>=draft.blocks.length)return draft;[draft.blocks[index],draft.blocks[target]]=[draft.blocks[target],draft.blocks[index]];return invalidateSessionPreview(draft);}
export function updateSessionDraft(draft,field,value){if(field==='title')draft.title=text(value,'Sesión IBERFIT',120);else if(field==='durationMinutes')draft.durationMinutes=positiveInt(value,draft.durationMinutes||50,{min:10,max:240});else if(field==='deliveryModality'){const mode=normalizeAppointmentModality(value);if(!['presencial','guiada_en_app'].includes(mode))throw new Error('M28_SESSION_DELIVERY_INVALID');draft.deliveryModality=mode;}else throw new Error('M26_SESSION_DRAFT_FIELD_INVALID');return invalidateSessionPreview(draft);}
export function updateSessionBlock(draft,{blockId,field,value,exerciseId=null,catalog}={}){const block=draft.blocks.find((item)=>item.id===blockId);if(!block)throw new Error('M26_SESSION_BLOCK_MISSING');if(block.type==='exercise'){
  if(field==='sets')block.sets=positiveInt(value,block.sets||3);
  else if(['reps','tempo'].includes(field))block[field]=optionalText(value,block[field],40);
  else if(EXERCISE_METRIC_KEYS.includes(field))block[field]=optionalText(value,block[field]||'',24);
  else if(field==='plannedLoad')block.plannedLoad=optionalText(value,block.plannedLoad||'',80);
  else if(field==='prescriptionNotes')block.prescriptionNotes=optionalText(value,block.prescriptionNotes||'',1000);
  else if(field==='progression')block.progression=optionalText(value,block.progression||'',500);
  else if(field==='restSeconds')block.restSeconds=positiveInt(value,block.restSeconds??60,{min:0,max:3600});
  else if(field==='targetRpe')block.targetRpe=boundedNumber(value,block.targetRpe||7,{min:1,max:10});
  else if(field==='targetRir')block.targetRir=boundedNumber(value,block.targetRir??3,{min:0,max:10});
  else if(field==='alternativeId'){if(value&&!catalog?.has(value))throw new Error('M26_SESSION_ALTERNATIVE_NOT_IN_CATALOG');block.alternativeId=value||null;}
  else throw new Error('M26_SESSION_BLOCK_FIELD_INVALID');
 }else{
  if(field==='rounds')block.rounds=positiveInt(value,block.rounds||3,{min:1,max:100});
  else {if(!exerciseId||!block.exerciseIds?.includes(exerciseId))throw new Error('M26_SESSION_GROUP_EXERCISE_MISSING');if(field==='alternativeId'&&value&&!catalog?.has(value))throw new Error('M26_SESSION_ALTERNATIVE_NOT_IN_CATALOG');block.prescriptions=block.prescriptions||{};const current=block.prescriptions[exerciseId]||normalizePrescription({});if(!['reps','plannedLoad','restSeconds','tempo','targetRpe','targetRir','prescriptionNotes','progression','alternativeId',...EXERCISE_METRIC_KEYS].includes(field))throw new Error('M26_SESSION_GROUP_FIELD_INVALID');block.prescriptions[exerciseId]=normalizePrescription({[field]:value},current,catalog?.get?.(exerciseId));}
 }
 return invalidateSessionPreview(draft);}
// Bounded, local-only bulk editing of explicitly selected individual strength blocks.
export function strengthBulkTargets(draft,catalog){
  if(draft?.status!=='draft'||draft.previewAccepted||draft.activeGroupId||!Array.isArray(draft.blocks)||draft.blocks.length>100)return [];
  const ids=new Set();
  for(const block of draft.blocks){if(typeof block?.id!=='string'||!block.id||ids.has(block.id))return [];ids.add(block.id);}
  return draft.blocks.filter(block=>{
    const exercise=catalog?.get?.(block.exerciseId);
    return block.type==='exercise'&&exercise&&exerciseMeasurementProfile(exercise).kind==='strength'&&
      exerciseMeasurementProfile({...exercise,measurementProfile:block.measurementProfile}).kind==='strength'&&
      Number.isInteger(block.sets)&&block.sets>=1&&block.sets<=100&&
      Number.isInteger(block.restSeconds)&&block.restSeconds>=0&&block.restSeconds<=3600;
  });
}
// Explicit integer repetitions or simple ranges only; never erase complex per-side/time prescriptions.
function simpleStrengthReps(value){
  if(typeof value!=='string'&&typeof value!=='number')return null;
  const match=String(value).trim().match(/^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/u);
  if(!match)return null;
  const first=Number(match[1]),last=match[2]===undefined?first:Number(match[2]);
  return first>=1&&last>=first&&last<=100?first===last?String(first):`${first}-${last}`:null;
}
// Deliberately narrow quick-entry options: both values are chosen explicitly, not predicted.
export const STRENGTH_BULK_EFFORT_PAIRS=Object.freeze(['6/4','7/3','8/2','9/1','10/0']);
function bulkEffort(block){
  const {targetRpe:rpe,targetRir:rir}=block;
  return typeof rpe==='number'&&Number.isFinite(rpe)&&rpe>=1&&rpe<=10&&typeof rir==='number'&&Number.isFinite(rir)&&rir>=0&&rir<=10?`${rpe}/${rir}`:null;
}
export function previewStrengthBulkEdit(draft,catalog,{ids,field,value}={}){
  if(!Array.isArray(ids)||ids.length<2||ids.length>25||new Set(ids).size!==ids.length||!['number','string'].includes(typeof value))return null;
  let next;
  if(field==='reps'){next=simpleStrengthReps(value);if(next===null)return null;}
  else if(field==='effort'){if(!STRENGTH_BULK_EFFORT_PAIRS.includes(value))return null;next=value;}
  else {
    const limits=field==='sets'?[1,100]:field==='restSeconds'?[0,3600]:null;
    if(!limits||!/^\d{1,4}$/u.test(String(value)))return null;
    next=Number(value);if(next<limits[0]||next>limits[1])return null;
  }
  const selected=new Set(ids),targets=strengthBulkTargets(draft,catalog).filter(block=>selected.has(block.id));
  if(targets.length!==ids.length)return null;
  const previous=block=>field==='effort'?bulkEffort(block):field==='reps'?simpleStrengthReps(block.reps):block[field];
  if(targets.some(block=>previous(block)===null))return null;
  const changes=targets.filter(block=>previous(block)!==next).map(block=>Object.freeze({blockId:block.id,exerciseId:block.exerciseId,before:field==='reps'?block.reps:previous(block),after:next}));
  if(changes.length<2)return null;
  return Object.freeze({draftId:draft.id,clientId:draft.clientId,field,value:next,ids:Object.freeze(targets.map(b=>b.id)),changes:Object.freeze(changes),snapshot:JSON.stringify(draft)});
}
export function applyStrengthBulkEdit(draft,catalog,preview){
  if(!preview||preview.draftId!==draft?.id||preview.clientId!==draft?.clientId||preview.snapshot!==JSON.stringify(draft))return false;
  const current=previewStrengthBulkEdit(draft,catalog,preview);
  if(!current||JSON.stringify(current.changes)!==JSON.stringify(preview.changes))return false;
  // Prepare on a copy, then swap the complete block list once. No partial updates.
  const next=structuredClone(draft);
  for(const row of current.changes){
    if(current.field==='effort'){
      const [rpe,rir]=current.value.split('/').map(Number);
      updateSessionBlock(next,{blockId:row.blockId,field:'targetRpe',value:rpe,catalog});
      updateSessionBlock(next,{blockId:row.blockId,field:'targetRir',value:rir,catalog});
    }else updateSessionBlock(next,{blockId:row.blockId,field:current.field,value:current.value,catalog});
  }
  draft.blocks=next.blocks;
  invalidateSessionPreview(draft);
  return true;
}
export function acceptSessionPreview(draft,catalog){const check=validateSessionDraft(draft,catalog);if(!check.ok)throw new Error(`M26_SESSION_DRAFT_INVALID:${check.errors.join(',')}`);draft.previewAccepted=true;return draft;}
function metricErrors(p,exercise){
 const profile=exerciseMeasurementProfile(exercise);
 const invalid=EXERCISE_METRIC_KEYS.filter((key)=>!metricValueValid(key,p?.[key]));
 if(profile.cardio&&!hasCardioPrescription(p))invalid.push('cardio_goal_missing');
 if(profile.kind==='carry'&&!String(p?.reps||'').trim()&&!hasCardioPrescription(p))invalid.push('carry_goal_missing');
 if(profile.kind==='intervals'&&p?.intervalRepetitions&&!p?.intervalWorkSeconds)invalid.push('interval_work_missing');
 return invalid;
}
function hasValidExerciseGoal(prescription,exercise){
 const profile=exerciseMeasurementProfile(exercise);
 if(['endurance','intervals','carry'].includes(profile.kind))return true;
 if(['isometric','mobility'].includes(profile.kind)){
   const duration=Number(String(prescription?.plannedDurationMinutes??'').replace(',','.'));
   if(String(prescription?.plannedDurationMinutes??'').trim()&&Number.isFinite(duration)&&duration>0)return true;
 }
 return Boolean(String(prescription?.reps??'').trim());
}
export function validateSessionDraft(draft,catalog){
 const errors=[],seenBlocks=new Set();
 if(!draft?.clientId)errors.push('clientId');
 if(!String(draft?.title||'').trim()||String(draft.title).length>120)errors.push('title');
 const duration=evidenceNumber(draft?.durationMinutes,{min:10,max:240,integer:true});if(duration===null)errors.push('durationMinutes');
 if(draft?.deliveryModality===null||(draft?.deliveryModality!==undefined&&!['presencial','guiada_en_app'].includes(normalizeAppointmentModality(draft.deliveryModality))))errors.push('deliveryModality');
 if(!Array.isArray(draft?.blocks)||!draft.blocks.length||draft.blocks.length>100)errors.push('blocks');
 for(const b of Array.isArray(draft?.blocks)?draft.blocks:[]){
  if(!b?.id||seenBlocks.has(b.id)){errors.push(`blockId:${b?.id||'missing'}`);continue;}seenBlocks.add(b.id);
  if(b.type==='exercise'){
   const sets=evidenceNumber(b.sets,{min:1,max:100,integer:true}),rest=evidenceNumber(b.restSeconds,{min:0,max:3600}),rpe=evidenceNumber(b.targetRpe,{min:1,max:10}),rir=evidenceNumber(b.targetRir,{min:0,max:10});
   if(!catalog.has(b.exerciseId))errors.push(`exercise:${b.exerciseId}`);
   if(sets===null||(!hasValidExerciseGoal(b,{...catalog.get?.(b.exerciseId),measurementProfile:b.measurementProfile}))||String(b.reps||'').length>40||String(b.plannedLoad||'').length>80||rest===null||rpe===null||rir===null||String(b.tempo||'').length>40||String(b.prescriptionNotes||'').length>1000||String(b.progression||'').length>500)errors.push(`prescription:${b.exerciseId}`);
   if(metricErrors(b,{...catalog.get?.(b.exerciseId),measurementProfile:b.measurementProfile}).length)errors.push(`metrics:${b.exerciseId}`);
   if(b.alternativeId&&(!catalog.has(b.alternativeId)||b.alternativeId===b.exerciseId))errors.push(`alternative:${b.exerciseId}`);
  }else{
   if(!GROUP_TYPES.has(b.type)){errors.push(`groupType:${b.id}`);continue;}
   const ids=Array.isArray(b.exerciseIds)?b.exerciseIds:[],unique=[...new Set(ids)];
   const min=b.type==='biserie'?2:b.type==='triserie'?3:b.type==='circuito'?2:1;const max=b.type==='biserie'?2:b.type==='triserie'?3:12;
   if(ids.length!==unique.length||ids.length<min||ids.length>max)errors.push(`group:${b.id}`);
   const rounds=evidenceNumber(b.rounds,{min:1,max:100,integer:true});if(rounds===null)errors.push(`rounds:${b.id}`);
   for(const id of ids){
    if(!catalog.has(id))errors.push(`exercise:${id}`);
    const p=b.prescriptions?.[id],rest=evidenceNumber(p?.restSeconds,{min:0,max:3600}),rpe=evidenceNumber(p?.targetRpe,{min:1,max:10}),rir=evidenceNumber(p?.targetRir,{min:0,max:10});
    if(!p||(!hasValidExerciseGoal(p,{...catalog.get?.(id),measurementProfile:p?.measurementProfile}))||String(p.reps||'').length>40||String(p.plannedLoad||'').length>80||rest===null||rpe===null||rir===null||String(p.tempo||'').length>40||String(p.prescriptionNotes||'').length>1000||String(p.progression||'').length>500)errors.push(`prescription:${id}`);
    if(metricErrors(p,{...catalog.get?.(id),measurementProfile:p?.measurementProfile}).length)errors.push(`metrics:${id}`);
    if(p?.alternativeId&&(!catalog.has(p.alternativeId)||p.alternativeId===id))errors.push(`alternative:${id}`);
   }
  }
 }
 return {ok:errors.length===0,errors:[...new Set(errors)]};
}
// EX55: read-only review of the exact draft. Counts are prescribed, not achieved.
// Do not estimate rep speed, infer a safe volume or sum ambiguous group/interval times.
export function reviewSessionPrescription(draft,catalog){
 const unavailable=()=>({available:false,notices:[]});
 if(draft?.status!=='draft'||!Array.isArray(draft.blocks)||draft.blocks.length<1||draft.blocks.length>100||typeof catalog?.has!=='function'||typeof catalog?.get!=='function')return unavailable();
 if(draft.blocks.some(b=>!b||typeof b!=='object'||(b.type!=='exercise'&&(!Array.isArray(b.exerciseIds)||b.exerciseIds.length>12))))return unavailable();
 try{if(!validateSessionDraft(draft,catalog).ok)return unavailable();}catch{return unavailable();}
 const duration=Number(draft.durationMinutes),notices=[];
 let strengthSets=0,individualRestSeconds=0,timedMinutes=0,timedBlocks=0,groups=0,exercisePositions=0;
 const number=(value,min,max)=>evidenceNumber(typeof value==='string'?value.replace(',','.'):value,{min,max});
 const add=(code,blockIndex,exerciseId,extra={})=>notices.push({code,blockIndex,exerciseId,...extra});
 for(const [index,b] of draft.blocks.entries()){
  const individual=b.type==='exercise';
  if(!individual)groups++;
  for(const id of individual?[b.exerciseId]:b.exerciseIds){
   const exercise=catalog.get(id),p=individual?b:b.prescriptions?.[id];
   if(!exercise||!p)return unavailable();
   const profile=exerciseMeasurementProfile({...exercise,measurementProfile:p.measurementProfile});
   const catalogProfile=exerciseMeasurementProfile(exercise);
   exercisePositions++;
   if(individual&&profile.kind==='strength'&&catalogProfile.kind==='strength'){
    strengthSets+=Number(b.sets);
    const rest=number(p.restSeconds,0,3600);
    if(rest!==null)individualRestSeconds+=(Number(b.sets)-1)*rest;
   }
   const minutes=number(p.plannedDurationMinutes,0,1440);
   // Only explicit cardio duration; phases may already be included. Count
   // only once for standalone single-block goals, never multiply by rounds.
   if(profile.cardio&&minutes!==null&&minutes>0){
    if(minutes>duration)add('exercise-duration',index,id,{minutes});
    if(individual&&Number(b.sets)===1){timedMinutes+=minutes;timedBlocks++;}
   }
   if(profile.kind==='strength'&&catalogProfile.kind==='strength'){
    const rpe=number(p.targetRpe,6,10),rir=number(p.targetRir,0,10);
    // RIR-based strength RPE is approximate; only flag marked discrepancies,
    // as a question about the intended scale, not an invalid prescription.
    if(rpe!==null&&rir!==null&&Math.abs(rpe+rir-10)>=2)add('effort-scale',index,id,{rpe,rir});
   }
   if(p.alternativeId){
    const alternative=catalog.get(p.alternativeId);
    if(alternative&&!exerciseAlternativeCompatibility({...exercise,measurementProfile:p.measurementProfile},alternative))add('alternative-profile',index,id);
   }
   const sportReview=profile.sport==='running'?runningPrescriptionAdvisories:profile.sport==='swimming'?swimmingPrescriptionAdvisories:null;
   if(sportReview)for(const advice of sportReview(p,{...exercise,measurementProfile:p.measurementProfile})){
    if(advice.level==='review')add('sport-target',index,id,{adviceCode:advice.code,message:advice.message});
   }
  }
 }
 if(timedBlocks>1&&timedMinutes>duration+1e-8)add('timed-total',null,null,{minutes:timedMinutes});
 if(individualRestSeconds>duration*60)add('rest-total',null,null,{seconds:individualRestSeconds});
 return {available:true,durationMinutes:duration,strengthSets,exercisePositions,groups,notices};
}
export function buildPublishSessionCommand(draft,catalog,baseRevision=0){
 const check=validateSessionDraft(draft,catalog);if(!check.ok)throw new Error(`M26_SESSION_DRAFT_INVALID:${check.errors.join(',')}`);
 if(draft.previewAccepted!==true)throw new Error('M26_SESSION_PREVIEW_REQUIRED');
 const patch=structuredClone(draft);delete patch.activeGroupId;
 const delivery=normalizeAppointmentModality(patch.deliveryModality||'guiada_en_app');
 if(!['presencial','guiada_en_app'].includes(delivery))throw new Error('M28_SESSION_DELIVERY_INVALID');
 patch.deliveryModality=delivery;
 patch.deliveryOwnership=delivery==='presencial'?'coach_led':'guided_in_app';
 patch.clientVisibilityLevel=delivery==='presencial'?'summary_only':'full';
 patch.status='published';patch.visibleToClient=true;patch.publishedAt=new Date().toISOString();
 return {type:'SESION_PUBLICAR',entityType:'session',entityId:draft.id,clientId:draft.clientId,baseRevision,previewAccepted:true,payload:{patch}};
}
export function importAiProposalAsDraft(proposal,catalog){
 const check=validateSessionProposal(proposal,catalog);if(!check.ok)throw new Error(`M26_AI_PROPOSAL_INVALID:${check.errors.join(',')}`);
 const draft=createSessionDraft({clientId:proposal.clientId,title:'Propuesta de entrenamiento',durationMinutes:proposal.estimatedMinutes});
 const items=proposal.exercises,type=proposal.structure?.type||'series';
 const prescription=item=>({...item,plannedLoad:'',progression:item.loadInstruction});
 const addGroup=(groupType,group)=>{
  if(group.length<2||new Set(group.map(x=>x.exerciseId)).size!==group.length||group.some(x=>x.sets!==group[0].sets))throw new Error('M26_AI_PROPOSAL_STRUCTURE_INVALID');
  addTrainingGroup(draft,groupType);const block=draft.blocks.at(-1);block.rounds=group[0].sets;
  for(const item of group)addCatalogExercise(draft,item.exerciseId,catalog,prescription(item));
  closeTrainingGroup(draft);
 };
 if(type==='circuito'){
  if(items.length>12||items.some(x=>x.sets!==proposal.structure.rounds))throw new Error('M26_AI_PROPOSAL_STRUCTURE_INVALID');
  addGroup('circuito',items);
 }else if(type==='biseries'){
  if(items.length%2)throw new Error('M26_AI_PROPOSAL_STRUCTURE_INVALID');
  for(let i=0;i<items.length;i+=2)addGroup('biserie',items.slice(i,i+2));
 }else if(type==='series')for(const item of items)addCatalogExercise(draft,item.exerciseId,catalog,prescription(item));
 else throw new Error('M26_AI_PROPOSAL_STRUCTURE_INVALID');
 return draft;
}
