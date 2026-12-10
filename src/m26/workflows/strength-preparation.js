// Shared read-only projection of the canonical preparation note. The note
// remains the only published source of truth until the backend is extended.
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {strengthWarmupMinutes} from '../exercises/measurement-profiles.js';
export const PREPARATION_ROW_LIMIT=4;
export const PREPARATION_LABEL='Series de aproximación';
export const preparationLabels=()=>['es','en','fr','pt'].map(language=>iberfitSurfaceTranslate(PREPARATION_LABEL,{language}));
export function validPreparationLoad(load){return Boolean(load)&&load.length<=48&&!/[\u0000-\u001f\u007f\u2028\u2029<>;]/u.test(load);}
// A reversible presentation of a single canonical final line only. Never
// infer structure from arbitrary historical instructions or change them on read.
export function readSavedPreparationLine(value){
 const notes=String(value??'').trim(),lines=notes.split('\n'),labels=preparationLabels();
 const matches=lines.filter(line=>labels.some(label=>line.trim().startsWith(label+':')));
 if(matches.length!==1||matches[0]!==lines.at(-1))return null;
 const line=matches[0],label=labels.find(text=>line.startsWith(text+': '));
 if(!label||!line.endsWith('.'))return null;
 const parts=line.slice(label.length+2,-1).split('; ');
 if(!parts.length||parts.length>PREPARATION_ROW_LIMIT)return null;
 const rows=[];
 for(const part of parts){
  const match=/^([1-9][0-9]{0,2}) × (.+)$/u.exec(part);
  if(!match||Number(match[1])>100||match[2]!==match[2].trim()||!validPreparationLoad(match[2]))return null;
  rows.push(Object.freeze({reps:match[1],load:match[2]}));
 }
 return Object.freeze({line,label,rows:Object.freeze(rows),prefix:lines.slice(0,-1).join('\n')});
}

// Do not promote free-form, ambiguous, overlong or non-strength notes.
// A structured projection is only appropriate with an explicit duration.
export function readPrescribedPreparation(p,profile){
 const notes=p?.prescriptionNotes;
 if(typeof notes!=='string'||notes.length>1000||strengthWarmupMinutes(p,profile)===null)return null;
 return readSavedPreparationLine(notes);
}

// EX40 staged local contract. Observations are deliberately not effective
// set results, events or prescription fields. No UI may enable this writer
// until BOTH server write/read contracts and their ACKs are certified.
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const safeId=value=>typeof value==='string'&&value.length>0&&value.length<=200&&value.trim()===value&&!/[\u0000-\u001f\u007f]/u.test(value);
const sameTarget=(a,b)=>a?.blockId===b?.blockId&&a?.exerciseId===b?.exerciseId;
function originalPreparation(execution,target){
 const plan=execution?.planSnapshot;
 if(!safeId(target?.blockId)||!safeId(target?.exerciseId)||plan?.sessionId!==execution?.sessionId||!Array.isArray(plan?.queue))return null;
 const matches=plan.queue.filter(item=>sameTarget(item,target));
 if(matches.length!==1)return null;
 const p=matches[0].prescription;
 return readPrescribedPreparation(p,{kind:p?.measurementProfile});
}
export function hasPreparationObservations(execution){
 // Malformed explicit values also fail closed, rather than silently dropping data.
 return Boolean(execution&&own(execution,'preparationResults')&&(!Array.isArray(execution.preparationResults)||execution.preparationResults.length));
}
export function assertPreparationTransportReady(execution){
 if(hasPreparationObservations(execution))throw new Error('M26_PREPARATION_TRANSPORT_NOT_CERTIFIED');
}
export function validPreparationObservation(row){
 return row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length===5&&['blockId','exerciseId','number','reps','load'].every(k=>own(row,k))&&safeId(row.blockId)&&safeId(row.exerciseId)&&Number.isInteger(row.number)&&row.number>=1&&row.number<=PREPARATION_ROW_LIMIT&&Number.isInteger(row.reps)&&row.reps>=1&&row.reps<=100&&typeof row.load==='string'&&row.load.trim()===row.load&&validPreparationLoad(row.load);
}
export function validatePreparationObservations(execution){
 if(!execution||!own(execution,'preparationResults'))return true;
 const rows=execution.preparationResults;
 if(!Array.isArray(rows)||rows.length>4000)return false;
 const seen=new Set();
 return rows.every(row=>{
  if(!validPreparationObservation(row))return false;
  const target=originalPreparation(execution,row);
  if(!target||row.number>target.rows.length)return false;
  const key=JSON.stringify([row.blockId,row.exerciseId,row.number]);
  if(seen.has(key))return false;
  seen.add(key);return true;
 });
}
// Derive eligibility from the current position and frozen prescription, never
// from a caller's supplied prescription or a later substituted exercise.
export function recordPreparationObservation(execution,input,{hasResolvedWork}={}){
 const fail=code=>{throw new Error('M26_PREPARATION_'+code);};
 if(execution?.status!=='active'||execution.setIndex!==0||execution.reviewingHistory||typeof hasResolvedWork!=='function')fail('NOT_AVAILABLE');
 const item=execution.queue?.[execution.index];
 if(!item||!sameTarget(item,input)||item.substitutedFromExerciseId||hasResolvedWork(item))fail('TARGET_CHANGED');
 const plan=originalPreparation(execution,item);
 if(!plan||!validatePreparationObservations(execution))fail('INVALID_PLAN_OR_RECORDS');
 const current=readPrescribedPreparation(item.prescription,{kind:item.prescription?.measurementProfile});
 if(!current||JSON.stringify(current.rows)!==JSON.stringify(plan.rows))fail('TARGET_CHANGED');
 const row={blockId:input.blockId,exerciseId:input.exerciseId,number:input.number,reps:input.reps,load:typeof input.load==='string'?input.load.trim():input.load};
 if(!validPreparationObservation(row)||row.number>plan.rows.length)fail('INVALID_RESULT');
 const rows=execution.preparationResults||[];
 const index=rows.findIndex(r=>sameTarget(r,row)&&r.number===row.number);
 // Repeating an identical input is idempotent; different observations require
 // explicit correction against the exact previously displayed value.
 if(index>=0){
  const prior=rows[index];
  if(prior.reps===row.reps&&prior.load===row.load)return execution;
  if(!input.expected||input.expected.reps!==prior.reps||input.expected.load!==prior.load)fail('STALE_RESULT');
 }else if(input.expected!=null)fail('STALE_RESULT');
 if(index<0&&rows.length>=4000)fail('LIMIT');
 execution.preparationResults=index<0?[...rows,row]:rows.map((r,i)=>i===index?row:r);
 return execution;
}

// EX41 staged readback contract for the future ordinary and dated adapters.
// This is a verification predicate, NOT authorization or transport negotiation.
// The caller must obtain persisted from an independently authorized private
// read, and expectedRevision from the matching server receipt. Never use a
// submitted command, cached body or caller-supplied plan as server evidence.
export function preparationReadbackMatches({execution,persisted,expectedRevision,occurrenceId=null}={}){
 if(!execution||!persisted||!hasPreparationObservations(execution)||!validatePreparationObservations(execution))return false;
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1||persisted.revision!==expectedRevision)return false;
 if(!['id','clientId','sessionId'].every(key=>safeId(execution[key])&&persisted[key]===execution[key]))return false;
 if(occurrenceId===null){if(execution.occurrenceId!=null||persisted.occurrenceId!=null)return false;}
 else if(!safeId(occurrenceId)||persisted.occurrenceId!==occurrenceId||(execution.occurrenceId!=null&&execution.occurrenceId!==occurrenceId))return false;
 if(!own(persisted,'preparationResults')||!Array.isArray(persisted.preparationResults)||persisted.preparationResults.length!==execution.preparationResults.length)return false;
 // Anchor validation to the original local frozen prescription, not the
 // potentially altered plan returned in a private response.
 if(!validatePreparationObservations({...execution,preparationResults:persisted.preparationResults}))return false;
 const key=row=>JSON.stringify([row.blockId,row.exerciseId,row.number]);
 const actual=new Map(persisted.preparationResults.map(row=>[key(row),row]));
 return execution.preparationResults.every(row=>{
  const stored=actual.get(key(row));return stored?.reps===row.reps&&stored?.load===row.load;
 });
}
