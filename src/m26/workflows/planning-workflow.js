function required(v,c){if(!v)throw new Error(c);}
import {createM26Id} from '../platform/id.js';
import {reportCivilDate} from '../domain/civil-date.js';
import {validateGoalMeasurement} from '../planning/goal-measurement.js';
import {evidenceNumber,stableEvidenceJson} from '../domain/evidence-signal.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
export function cycleCivilDate(value){
  if(value instanceof Date){
    if(!Number.isFinite(value.getTime()))return null;
    return Date.UTC(value.getUTCFullYear(),value.getUTCMonth(),value.getUTCDate());
  }
  if(typeof value!=='string')return null;
  const source=value.trim();
  // Preserve historical ISO timestamp inputs while enforcing a real civil date.
  const match=source.match(/^(\d{4}-\d{2}-\d{2})(?:T.*)?$/);
  if(!match)return null;
  if(source.length>10&&!Number.isFinite(new Date(source).getTime()))return null;
  const civil=match[1];
  const parsed=new Date(`${civil}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===civil
    ?parsed.getTime():null;
}
// Draft seeding must never depend on the arbitrary order in a remote collection.
// Only the matching client's live civil-date cycle (or undated legacy cycle) is
// eligible. Past, future, closed and archived cycles cannot silently prescribe.
const INELIGIBLE_CYCLE_STATUSES=new Set([
  'archived','archivado','cancelled','canceled','cancelado',
  'deleted','eliminado','completed','completado','completada','closed','cerrado','finalizado',
  'withdrawn','retirado','retirada','cancelada','anulado','anulada',
]);
function unwrappedCycle(record){
  if(!record||typeof record!=='object')return null;
  return record.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?{...record,...record.body}:record;
}
function cycleSortTimestamp(record){
  const data=unwrappedCycle(record)||{};
  const source=data.updatedAt??data.updated_at??data.createdAt??data.created_at;
  const ms=Date.parse(String(source||''));
  return Number.isFinite(ms)?ms:0;
}
// Inspect declared aliases before flattening: merging the body can conceal a
// contradictory identifier, revision, retirement or civil boundary.
function cycleFields(record,keys){
  return [record,record?.body].filter(row=>row&&typeof row==='object'&&!Array.isArray(row))
    .flatMap(row=>keys.map(key=>row[key])).filter(value=>value!==null&&value!==undefined&&value!=='');
}
function consistentCycleField(values,normalize){
  const normalized=values.map(normalize);
  return normalized.length&&normalized[0]!==null&&normalized.every(value=>value===normalized[0])?normalized[0]:null;
}
export function selectCurrentTrainingCycle(records=[],{clientId,now=new Date(),futureOnly=false}={}){
  const expected=String(clientId||'').trim();
  const today=cycleCivilDate(reportCivilDate(now));
  if(!expected||today===null)return null;
  const current=[],legacy=[],future=[],revisions=new Map(),unidentified=[],ambiguous=new Set();
  for(const original of Array.isArray(records)?records:[]){
    const cycle=unwrappedCycle(original);
    if(!cycle)continue;
    const owners=cycleFields(original,['clientId','client_id','clienteId','cliente_id']);
    if(!owners.some(value=>String(value).trim()===expected))continue;
    const ids=cycleFields(original,['id','entityId','entity_id']);
    const id=consistentCycleField(ids,value=>typeof value==='string'&&value.trim()?value.trim():null);
    const revisionsFound=cycleFields(original,['revision','remoteRevision','remote_revision']);
    const revision=revisionsFound.length?consistentCycleField(revisionsFound,value=>evidenceNumber(value,{min:0,integer:true})):0;
    if(unambiguousTrainingRecordOwner(original)!==expected||(ids.length&&!id)||revision===null){
      // Do not resurrect an older copy of a potentially superseded cycle.
      for(const candidate of ids)if(typeof candidate==='string'&&candidate.trim())ambiguous.add(candidate.trim());
      continue;
    }
    if(!id){unidentified.push(original);continue;}
    const signature=stableEvidenceJson(original),previous=revisions.get(id);
    if(!previous||revision>previous.revision)revisions.set(id,{original,revision,signature,conflict:false});
    else if(revision===previous.revision&&signature!==previous.signature)previous.conflict=true;
  }
  for(const original of [...unidentified,...[...revisions.entries()].filter(([id,row])=>!ambiguous.has(id)&&!row.conflict).map(([,row])=>row.original)]){
    const cycle=unwrappedCycle(original);
    const statuses=cycleFields(original,['status','estado']).map(value=>String(value).trim().toLowerCase());
    if(statuses.some(status=>INELIGIBLE_CYCLE_STATUSES.has(status)))continue;
    const starts=cycleFields(original,['startDate','start_date']);
    const ends=cycleFields(original,['endDate','end_date']);
    const start=consistentCycleField(starts,cycleCivilDate);
    const end=consistentCycleField(ends,cycleCivilDate);
    if(starts.length||ends.length){
      if(start===null||end===null||end<start||today>end)continue;
      (today<start?future:current).push({original,start,updated:cycleSortTimestamp(original)});
    }else{
      legacy.push({original,start:-1,updated:cycleSortTimestamp(original)});
    }
  }
  const eligible=futureOnly?future:current.length?current:legacy;
  eligible.sort((a,b)=>(futureOnly?a.start-b.start:b.start-a.start)||b.updated-a.updated||
    String(unwrappedCycle(a.original)?.id||'').localeCompare(String(unwrappedCycle(b.original)?.id||'')));
  return eligible[0]?.original||null;
}
export function validateCycleDraft(d={}){
  const errors=[];
  for(const key of ['clientId','name','startDate','endDate','goal']){
    const value=d[key];
    const present=key==='startDate'||key==='endDate'
      ?cycleCivilDate(value)!==null
      :typeof value==='string'&&Boolean(value.trim());
    if(!present)errors.push(key);
  }
  if(typeof d.name==='string'&&d.name.trim().length>120)errors.push('name');
  if(typeof d.goal==='string'&&d.goal.trim().length>500)errors.push('goal');
  const start=cycleCivilDate(d.startDate),end=cycleCivilDate(d.endDate);
  if(d.startDate&&start===null)errors.push('startDate');
  if(d.endDate&&end===null)errors.push('endDate');
  if(start!==null&&end!==null&&end<start)errors.push('endDate');
  if(d.modality!==undefined&&d.modality!==null&&d.modality!==''&&
     !['presencial','hibrido','online'].includes(String(d.modality).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')))errors.push('modality');
  for(const [field,min,max] of [['weeklyFrequency',1,14],['sessionDurationMinutes',20,240]]){
    const value=d[field];
    if(value===undefined||value===null||value==='')continue; // optional in historic command format
    if(evidenceNumber(value,{min,max,integer:true})===null)errors.push(field);
  }
  const measured=validateGoalMeasurement(d.goalMeasurement,{startDate:d.startDate,endDate:d.endDate});
  if(!measured.ok)errors.push(...measured.errors);
  return {ok:!errors.length,errors:[...new Set(errors)]};
}
export function buildCycleCommand(draft,revision=0){ const v=validateCycleDraft(draft); if(!v.ok) throw new Error(`M26_CYCLE_INVALID:${v.errors.join(',')}`); const body=structuredClone(draft); if(Object.hasOwn(draft,'goalMeasurement'))body.goalMeasurement=validateGoalMeasurement(draft.goalMeasurement,{startDate:draft.startDate,endDate:draft.endDate}).value; return {type:'PLAN_VALIDAR',entityType:'planning',entityId:draft.id||createM26Id(),clientId:draft.clientId,baseRevision:revision,payload:{draft:body}}; }
export function buildPlanCommand(draft,revision=0){ required(draft?.clientId,'M26_PLAN_CLIENT_REQUIRED'); required(draft?.cycleId,'M26_PLAN_CYCLE_REQUIRED'); if(!Array.isArray(draft.sessions)||!draft.sessions.length) throw new Error('M26_PLAN_SESSIONS_REQUIRED'); return {type:'PLAN_VALIDAR',entityType:'planning',entityId:draft.cycleId,clientId:draft.clientId,baseRevision:revision,payload:{draft:structuredClone(draft)}}; }
export function buildPublishPlanCommand({clientId,planId,previewAccepted},revision=0){ if(!previewAccepted) throw new Error('M26_PLAN_PREVIEW_REQUIRED'); return {type:'PLAN_PUBLICAR',entityType:'planning',entityId:planId,clientId,baseRevision:revision,previewAccepted:true,payload:{patch:{publishedAt:new Date().toISOString()}}}; }
