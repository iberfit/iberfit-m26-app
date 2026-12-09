import {createM26Id} from '../platform/id.js';
import {normalizeAppointmentModality} from '../domain/modality.js';
import {
  isClientVisibleAppointment,
  normalizeAppointmentStatus,
  normalizeAppointmentRecord,
} from '../domain/appointment.js';

function validDate(value){const time=new Date(value).getTime();return Number.isFinite(time)?time:null;}
export function validateAppointmentDraft(draft={}){
  const errors=[];
  for(const key of ['clientId','startAt','endAt','modality'])if(!draft[key])errors.push(key);
  const start=validDate(draft.startAt),end=validDate(draft.endAt);
  if(draft.startAt&&start===null)errors.push('startAt');
  if(draft.endAt&&end===null)errors.push('endAt');
  if(start!==null&&end!==null&&end<=start)errors.push('endAt');
  const modality=normalizeAppointmentModality(draft.modality);
  if(draft.modality&&!modality)errors.push('modality');
  if(modality==='presencial'&&!String(draft.location||'').trim())errors.push('location');

  const requestedStatus=normalizeAppointmentStatus(draft.status);
  const status=draft.id?(requestedStatus||'propuesta'):'propuesta';
  const visibleToClient=isClientVisibleAppointment({
    status,
    visibleToClient:draft.visibleToClient,
  });

  return {
    ok:errors.length===0,
    errors:[...new Set(errors)],
    normalized:{
      ...draft,
      modality,
      location:String(draft.location||'').trim().slice(0,300),
      status,
      visibleToClient,
    },
  };
}
export function buildAppointmentCommand(draft,revision=0){
  const validation=validateAppointmentDraft(draft);
  if(!validation.ok)throw new Error(`M26_APPOINTMENT_INVALID:${validation.errors.join(',')}`);
  const normalized=validation.normalized;
  return {type:normalized.id?'CITA_REPROGRAMAR':'CITA_CREAR',entityType:'appointment',entityId:normalized.id||createM26Id(),clientId:normalized.clientId,baseRevision:revision,reason:normalized.id?(normalized.reason||'Reprogramación solicitada'):null,payload:{appointment:structuredClone(normalized)}};
}
export function buildCancelAppointmentCommand({clientId,appointmentId,reason},revision=0){
  const clean=String(reason||'').trim().replace(/\s+/gu,' ').slice(0,1000);
  if(!clientId||!appointmentId||clean.length<3||
    !Number.isSafeInteger(revision)||revision<0)
    throw new Error('M26_APPOINTMENT_CANCEL_CONTEXT_REQUIRED');
  return {type:'CITA_CANCELAR',entityType:'appointment',entityId:appointmentId,
    clientId,baseRevision:revision,reason:clean,
    payload:{patch:{cancellationReason:clean}}};
}

// The published prescription survives appointment cancellation. Check the
// latest authorized read before issuing CITA_CANCELAR: a concurrent dated
// execution or linked U60 occurrence must be closed on its own CAS path.
export function appointmentCancellationDecision({
  appointment,clientId,appointments=[],occurrences=[],executions=[],
}={}){
  const source=appointment&&typeof appointment==='object'?appointment:null;
  const field=(row,...keys)=>{
    const body=row?.body&&typeof row.body==='object'?row.body:{};
    for(const key of keys){
      const value=row?.[key]??body[key];
      if(value!==null&&value!==undefined&&value!=='')return String(value).trim();
    }
    return '';
  };
  const id=field(source,'id','entityId','entity_id');
  const owner=field(source,'clientId','client_id','clienteId','cliente_id');
  const desired=String(clientId||'').trim();
  if(!id||!owner||!desired||owner!==desired)
    throw new Error('M26_APPOINTMENT_CANCEL_SCOPE_FORBIDDEN');
  const status=normalizeAppointmentStatus(field(source,'status','estado'));
  if(!['propuesta','pendiente','confirmada','reprogramada'].includes(status))
    return Object.freeze({ok:false,code:'M26_APPOINTMENT_CANCEL_NOT_PENDING'});
  // A stale appointment may omit its sessionId even though an independent
  // occurrence still references it. That cannot authorize legacy cancel.
  const linked=(Array.isArray(occurrences)?occurrences:[]).some(row=>
    field(row,'appointmentId','appointment_id')===id&&
    (!field(row,'clientId','client_id')||field(row,'clientId','client_id')===owner));
  if(linked)return Object.freeze({ok:false,code:'M26_APPOINTMENT_OCCURRENCE_REQUIRES_TRANSITION'});
  const sessionId=field(source,'sessionId','session_id');
  if(sessionId){
    // Owner hints missing on a matching session are not evidence of safety.
    // Preserve the ambiguous row and block until an authorized review.
    const same=(row)=>field(row,'sessionId','session_id')===sessionId&&
      (!field(row,'clientId','client_id')||
        field(row,'clientId','client_id')===owner);
    const repeats=(Array.isArray(appointments)?appointments:[])
      .filter(row=>same(row)&&field(row,'id','entityId','entity_id')!==id);
    if(repeats.length)return Object.freeze({ok:false,code:'M26_APPOINTMENT_DATED_EXECUTOR_REQUIRED'});
    const active=(Array.isArray(executions)?executions:[]).some(row=>{
      if(!same(row))return false;
      const state=field(row,'executionStatus','execution_status','status').toLowerCase();
      return !['completed','completada','completado','cancelled','cancelada','cancelado',
        'realizada','realizado','withdrawn','retirado'].includes(state);
    });
    if(active)return Object.freeze({ok:false,code:'M26_APPOINTMENT_SESSION_EXECUTION_OPEN'});
  }
  return Object.freeze({ok:true,code:null});
}


// Read only explicit instants. Never interpret a zone-less persisted date
// in the device timezone or treat a partial agenda as an availability check.
function explicitAppointmentInstant(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/u.test(value))return null;
  return validDate(value);
}

// Advisory only: a client can have multiple legitimate activities. Count
// known overlapping active appointments once; do not expose foreign clients
// or infer availability from absent/cancelled/invalid records.
export function appointmentOverlapCount({clientId,startAt,endAt,appointments=[],excludeId=null}={}){
  const start=explicitAppointmentInstant(startAt),end=explicitAppointmentInstant(endAt);
  if(!clientId||start===null||end===null||end<=start)return 0;
  const matches=new Set();
  for(const record of Array.isArray(appointments)?appointments:[]){
    if(!record||typeof record!=='object')continue;
    const row=normalizeAppointmentRecord(record);
    if(!row.id||row.id===excludeId||row.clientId!==clientId||
      !['propuesta','pendiente','confirmada','reprogramada'].includes(row.status))continue;
    const a=explicitAppointmentInstant(row.startAt),b=explicitAppointmentInstant(row.endAt);
    if(a!==null&&b!==null&&b>a&&a<end&&start<b)matches.add(row.id);
  }
  return matches.size;
}

// An ACK alone is not evidence that Agenda reflects this exact proposal.
// Both free and linked appointments need an authoritative matching readback.
export function appointmentProposalReadback(record,command){
  if(!record||command?.type!=='CITA_CREAR')return false;
  const expected=command.payload?.appointment;
  if(!expected)return false;
  const row=normalizeAppointmentRecord(record);
  const start=explicitAppointmentInstant(expected.startAt),end=explicitAppointmentInstant(expected.endAt);
  return start!==null&&end!==null&&end>start&&row.id===command.entityId&&
    row.clientId===command.clientId&&row.sessionId===(expected.sessionId||null)&&
    explicitAppointmentInstant(row.startAt)===start&&explicitAppointmentInstant(row.endAt)===end&&
    row.modality===normalizeAppointmentModality(expected.modality)&&Boolean(row.modality)&&
    ['propuesta','pendiente'].includes(row.status)&&row.visibleToClient!==true;
}

export function buildConfirmAppointmentCommand({clientId,appointmentId},revision=0){
  if(!clientId||!appointmentId)throw new Error('M26_APPOINTMENT_CONFIRM_CONTEXT_REQUIRED');
  return {type:'CITA_CONFIRMAR',entityType:'appointment',entityId:appointmentId,clientId,baseRevision:revision,payload:{patch:{status:'confirmada',visibleToClient:true,confirmedAt:new Date().toISOString()}}};
}

// B19. Single eligibility contract shared by Coach Agenda projections and
// the actual CITA_CREAR write. A visible option is NEVER an authorization.
const LINKABLE_STATES=new Set(['publicada','publicado','published','disponible','habilitado']);
function sessionField(record,...keys){
  const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?record.body:{};
  for(const key of keys){
    const value=record?.[key]??body[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
}
export function linkableSessionsForCoachAgenda(state,visibleClientIds=[]){
  const visible=new Set((Array.isArray(visibleClientIds)?visibleClientIds:[])
    .map(x=>String(x||'').trim()).filter(Boolean));
  if(!visible.size)return Object.freeze([]);
  const latest=new Map();
  for(const record of state?.collections?.sessions||[]){
    const clientId=String(sessionField(record,'clientId','client_id')||'').trim();
    const id=String(sessionField(record,'id')||'').trim();
    if(!visible.has(clientId)||!id)continue;
    const revision=Number(sessionField(record,'revision')||0);
    const previous=latest.get(id);
    if(previous&&previous.revision>revision)continue;
    latest.set(id,{record,id,clientId,revision});
  }
  return Object.freeze([...latest.values()]
    .filter(({record})=>LINKABLE_STATES.has(
      String(sessionField(record,'status','estado')||'').trim().toLowerCase()))
    .map(({record,id,clientId})=>{
      const rawMinutes=sessionField(record,'durationMinutes','duration_minutes');
      const minutes=rawMinutes==null?NaN:Number(rawMinutes);
      const mode=String(sessionField(record,'deliveryModality','delivery_modality')||'').trim();
      return Object.freeze({id,clientId,
        title:String(sessionField(record,'title','name')||'').trim().slice(0,120),
        deliveryModality:['presencial','guiada_en_app'].includes(mode)?mode:'',
        durationMinutes:Number.isFinite(minutes)&&minutes>=10&&minutes<=240
          ?minutes:null,
      });
    })
    .sort((a,b)=>a.clientId.localeCompare(b.clientId)||
      a.title.localeCompare(b.title)||a.id.localeCompare(b.id)));
}
export function resolveCoachAppointmentSessionLink(state,{clientId,sessionId}={}){
  const owner=String(clientId||'').trim(),id=String(sessionId||'').trim();
  if(!owner)throw new Error('M26_APPOINTMENT_CLIENT_REQUIRED');
  if(!id)return null;
  const linked=linkableSessionsForCoachAgenda(state,[owner])
    .find(item=>item.id===id);
  if(!linked)throw new Error('M26_APPOINTMENT_LINKED_SESSION_NOT_AVAILABLE');
  return linked;
}

// IBERFIT appointments are always civil times in America/Santiago, NOT the
// browser's machine timezone. DST gaps/folds fail closed instead of silently
// shifting a session by an hour on travel, refresh or another device.
const SANTIAGO_FORMATTER=new Intl.DateTimeFormat('en-GB',{
  timeZone:'America/Santiago',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});
export function santiagoAppointmentInstant(value){
  const match=String(value||'').match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u
  );
  if(!match)throw new Error('M26_APPOINTMENT_DATE_INVALID');
  const [year,month,day,hour,minute]=match.slice(1).map(Number);
  const naive=Date.UTC(year,month-1,day,hour,minute);
  const clock=new Date(naive);
  if(clock.getUTCFullYear()!==year||clock.getUTCMonth()+1!==month||
    clock.getUTCDate()!==day||clock.getUTCHours()!==hour||
    clock.getUTCMinutes()!==minute)
    throw new Error('M26_APPOINTMENT_DATE_INVALID');
  const wanted=[year,month,day,hour,minute].join('|');
  const matches=[];
  for(let offset=-14*60;offset<=14*60;offset+=15){
    const candidate=naive+offset*60000;
    const parts=Object.fromEntries(
      SANTIAGO_FORMATTER.formatToParts(new Date(candidate))
        .filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)])
    );
    if([parts.year,parts.month,parts.day,parts.hour,parts.minute].join('|')===wanted)
      matches.push(candidate);
  }
  if(matches.length!==1)
    throw new Error(matches.length
      ?'M26_APPOINTMENT_DST_AMBIGUOUS':'M26_APPOINTMENT_DST_GAP');
  return new Date(matches[0]).toISOString();
}

// EX51: a local, read-only review of a change to one specific appointment.
// Never produces a command, implies availability, or retires the original.
export function appointmentReplanSource(record){
  if(!record||typeof record!=='object')return null;
  const row=normalizeAppointmentRecord(record);
  const revision=record.revision??record.body?.revision;
  const start=explicitAppointmentInstant(row.startAt),end=explicitAppointmentInstant(row.endAt);
  const minutes=(end-start)/60000;
  if(!row.id||!row.clientId||!row.modality||!Number.isSafeInteger(revision)||revision<0||
    !['propuesta','pendiente','confirmada','reprogramada'].includes(row.status)||
    start===null||end===null||!Number.isInteger(minutes)||minutes<10||minutes>240)return null;
  // Include the schedule and linkage, not just the revision. A projection can
  // be stale or malformed even if its revision appears unchanged.
  const signature=JSON.stringify([row.id,row.clientId,row.sessionId,revision,row.status,row.modality,start,end]);
  return Object.freeze({id:row.id,clientId:row.clientId,sessionId:row.sessionId,
    startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),minutes,signature});
}
export function previewAppointmentReplan({record,expectedSignature,localStart,appointments=[]}={}){
  const source=appointmentReplanSource(record);
  if(!source||source.signature!==expectedSignature)return Object.freeze({kind:'stale'});
  if(!localStart)return Object.freeze({kind:'empty'});
  let startAt;
  try{startAt=santiagoAppointmentInstant(localStart);}catch{return Object.freeze({kind:'invalid'});}
  if(startAt===source.startAt)return Object.freeze({kind:'unchanged'});
  // Preserve elapsed minutes even across midnight / a clock transition.
  const endAt=new Date(Date.parse(startAt)+source.minutes*60000).toISOString();
  return Object.freeze({kind:'preview',startAt,endAt,minutes:source.minutes,
    overlaps:appointmentOverlapCount({clientId:source.clientId,startAt,endAt,appointments,excludeId:source.id})});
}
