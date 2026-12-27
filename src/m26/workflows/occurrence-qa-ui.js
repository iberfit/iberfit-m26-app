// IBERFIT UNIVERSAL 360 · occurrence-scoped Coach/Client player.
// QA canary is always isolated; PROD requires a separate protected release.
// Neither a calendar row nor an optimistic local draft starts a workout.
// All writes use U60 authenticated private read + U40 idempotent journal,
// encrypted U51 checkpoint and the independent U31/U32 CAS executor.
// A frontend switch is NEVER an alternative to backend JWT/ACL/RLS + M44.
import {buildDatedSessionPdfModel,downloadSessionPdf,sessionPdfErrorMessage} from './session-pdf.js';
import {createOccurrencePrivateReader} from './occurrence-private-reader.js';
import {renderExerciseMedia} from '../library/exercise-media-ui.js';
import {exerciseMeasurementProfile,metricPrescriptionSummary} from '../exercises/measurement-profiles.js';
import {renderStrengthPreparation,renderStrengthPlateTool,calculatePlateTool,clearPlateToolResult,resetPlateToolWeights,capturePlateToolState,restorePlateToolState} from './strength-load-ui.js';
import {createTraining360OccurrenceRuntime} from './occurrence-runtime.js';
import {createOccurrenceOwnerKeyVault} from './occurrence-owner-key.js';
import {createAtomicOccurrenceIndexedDbStore} from './occurrence-indexeddb-store.js';
import {assertNoPendingSessionOccurrences} from './occurrence-session-retirement-gate.js';
import {buildOccurrenceScopedCommand} from '../domain/occurrence-commands.js';
import {resolveSantiagoLocalInstant} from '../domain/dated-training-occurrences.js';
import {executionElapsedMs} from './session-timer.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const ZONE='America/Santiago';
const escape=value=>String(value??'').replaceAll('&','&amp;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#039;');
const field=(row,...keys)=>{
  const body=row?.body&&typeof row.body==='object'&&!Array.isArray(row.body)
    ?row.body:{};
  for(const key of keys){
    const v=row?.[key]??body[key];
    if(v!==undefined&&v!==null&&v!=='')return v;
  }
  return null;
};
const uid=v=>String(v||'').trim().toLowerCase();
export function formatDatedElapsed(milliseconds){
  const ms=Number(milliseconds);
  if(!Number.isFinite(ms)||ms<0)return '00:00';
  const seconds=Math.floor(ms/1000),minutes=Math.floor(seconds/60);
  const hh=Math.floor(minutes/60);
  const digits=v=>String(v).padStart(2,'0');
  return hh?digits(hh)+':'+digits(minutes%60)+':'+digits(seconds%60)
    :digits(minutes)+':'+digits(seconds%60);
}
// Presentation only: the server-confirmed status and timestamps are the
// clock source. Paused/terminal/feedback snapshots never accrue active time.
export function syncDatedClockNode(node,at=Date.now()){
  if(!node)return false;
  const status=node.getAttribute?.('data-u60-execution-status');
  const activeSince=node.getAttribute?.('data-u60-active-since');
  const base=node.getAttribute?.('data-u60-accumulated-ms');
  const accumulatedActiveMs=Number(base);
  if(base===null||base===undefined||base===''||!Number.isFinite(accumulatedActiveMs)||accumulatedActiveMs<0)return false;
  const running=status==='active'&&typeof activeSince==='string'&&Number.isFinite(Date.parse(activeSince));
  const time=formatDatedElapsed(executionElapsedMs({status:running?'active':status,
    activeSince:running?activeSince:null,accumulatedActiveMs},at));
  if(node.textContent!==time)node.textContent=time;
  return running;
}
export function renderDatedActiveClock(view,at=Date.now()){
  return (view?.startedAt&&!(view.phase==='completed'&&view.completionSummary?.activeMs!=null)?'<p class="m26-dated-active-clock"><span>Tiempo activo confirmado</span><strong role="timer" aria-live="off" data-u60-clock-start="'+escape(view.activeSince||view.startedAt)+'" data-u60-active-since="'+escape(view.activeSince||'')+'" data-u60-accumulated-ms="'+escape(view.accumulatedActiveMs||0)+'" data-u60-paused="'+(view.executionStatus==='paused'?'true':'false')+'" data-u60-execution-status="'+escape(view.executionStatus||'')+'">'+escape(formatDatedElapsed(executionElapsedMs({status:view.executionStatus,activeSince:view.activeSince,accumulatedActiveMs:view.accumulatedActiveMs},at)))+'</strong></p>':'');
}
export function renderDatedCompletionSummary(view){
  const summary=view?.completionSummary;
  if(view?.phase!=='completed'||view.busy===true||view.error||view.hasUncertain||view.unsavedWork||!summary)return '';
  if(![summary.total,summary.recorded,summary.omitted,summary.missing].every(n=>Number.isSafeInteger(n)&&n>=0)||summary.total===0||summary.recorded+summary.omitted+summary.missing!==summary.total)return '';
  const cell=(label,value)=>'<div><span>'+escape(label)+'</span><strong>'+escape(value)+'</strong></div>';
  return '<section data-u60-completion-summary aria-label="Resumen del entrenamiento confirmado">'+
    '<h4>Resumen del entrenamiento confirmado</h4><div class="m26-session-completion-grid">'+
    cell('Series registradas',summary.recorded+' / '+summary.total)+
    cell('Series omitidas',summary.omitted)+
    (summary.missing?cell('Series sin registro',summary.missing):'')+
    (summary.activeMs!==null?cell('Tiempo activo',formatDatedElapsed(summary.activeMs)):'')+
    cell('RPE de sesión',summary.sessionRpe!==null?summary.sessionRpe+'/10':'Sin dato registrado')+
    '</div>'+(summary.pain===true?'<p class="m26-field-help">Molestias registradas para seguimiento</p>':
      summary.pain===false?'<p class="m26-field-help">Sin molestias registradas</p>':'')+
    '</section>';
}
const fail=code=>{throw new Error('U60_UI_'+code);};
// A selected date is not a confirmed workout while its private read is in
// flight. Expose that transient state as busy, never as an executable session.
export function datedWorkoutPhaseUiState(view){
  const phase=String(view?.phase||'idle');
  const labels={
    idle:'Comprobando estado privado de la fecha…',
    ready:'Preparada · pendiente de inicio confirmado',
    active:'Entrenamiento en curso',
    completed:'Finalizado y confirmado',
    cancelled:'Fecha cancelada',
    'pending-recovery':'Recuperación pendiente',
    'needs-refresh':'Comprobar última versión del servidor',
  };
  return Object.freeze({
    phase,
    loading:phase==='idle',
    label:labels[phase]||'Comprobando estado privado de la fecha…',
  });
}
// The focus is selected before the private network read. Never paint an
// execution snapshot for a different date or client while it is in flight.
// An exercise selection survives set/revision changes only within the same dated block.
export function datedExerciseMediaScope(view,role){
  const step=view?.currentStep;
  if(!['ready','active'].includes(view?.phase)||!view?.clientId||!view?.occurrenceId||!step?.blockId||!step?.exerciseId||!['coach','client','cliente'].includes(role))return null;
  return JSON.stringify([role,view.clientId,view.occurrenceId,step.blockId,step.exerciseId]);
}
// Local equipment tool, never a permission grant or an execution command.
// Do not restore an inventory across dates, revisions, sets or recovery states.
export function datedPlateToolScope(view,role){
  const step=view?.currentStep;
  if(view?.phase!=='active'||view.executionStatus!=='active'||view.busy!==false||
    view.hasUncertain||view.unsavedWork||view.error||!['coach','client','cliente'].includes(role)||
    !view.clientId||!view.occurrenceId||!view.sessionId||!step?.blockId||!step?.exerciseId||
    !Number.isSafeInteger(view.occurrenceRevision)||view.occurrenceRevision<0||
    !Number.isSafeInteger(view.executionRevision)||view.executionRevision<0||
    !Number.isSafeInteger(step.setNumber)||step.setNumber<1)return null;
  return JSON.stringify([role,view.clientId,view.occurrenceId,view.sessionId,
    view.occurrenceRevision,view.executionRevision,step.blockId,step.exerciseId,
    step.roundNumber??null,step.setNumber]);
}
export function renderDatedPlateTool(view,role,exercise){
  if(!datedPlateToolScope(view,role))return '';
  return renderStrengthPlateTool(exercise,exerciseMeasurementProfile({...exercise,
    measurementProfile:view.currentStep.prescription?.measurementProfile}));
}
export function datedWorkoutViewForFocus(view,focus){
  if(!focus)return null;
  if(view?.clientId!==focus.clientId||view?.occurrenceId!==focus.occurrenceId)
    return Object.freeze({phase:'idle'});
  return view;
}
// A settled service view is not necessarily a successful server ACK.
export function requireDatedWorkoutReceipt(view,{phases=['active'],allowUnsaved=false}={}){
  if(!view||!phases.includes(view.phase)||view.busy!==false||
    view.hasUncertain||view.error||(!allowUnsaved&&view.unsavedWork))
    fail('RECOVERY_REQUIRED');
  return view;
}
const localDate=date=>{
  const f=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,
    year:'numeric',month:'2-digit',day:'2-digit'});
  const p=Object.fromEntries(f.formatToParts(date)
    .filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
};
// Present the same prescription evidence as the standard guided player.
// Preserve zero as an explicit value; missing metrics are never fabricated.
export function datedPrescriptionSummary(step,exercise={}){
  const p=step?.prescription;
  if(!p||typeof p!=='object'||Array.isArray(p))return '';
  const profile=exerciseMeasurementProfile({...exercise,id:step.exerciseId,measurementProfile:p.measurementProfile});
  const present=v=>v!==undefined&&v!==null&&String(v).trim()!=='';
  const bounded=(v,min,max)=>present(v)&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max;
  const parts=[];
  if(profile.cardio||profile.kind==='carry'){
    const summary=metricPrescriptionSummary(p,{...exercise,id:step.exerciseId,measurementProfile:profile.kind});
    if(summary!=='Objetivo por concretar')parts.push(summary);
  }else if(present(p.reps)||present(p.duration)){
    const target=String(p.reps??'').trim()||String(p.duration??'').trim();
    parts.push(profile.kind==='isometric'?'Sostén '+target:target);
  }
  if(!profile.cardio&&present(p.plannedLoad))parts.push('Carga '+String(p.plannedLoad));
  if(bounded(p.restSeconds,0,3600))parts.push('Descanso '+p.restSeconds+' s');
  if(!profile.cardio&&present(p.tempo))parts.push('Tempo '+String(p.tempo));
  if(bounded(p.targetRpe,1,10))parts.push('RPE objetivo '+p.targetRpe);
  if(!profile.cardio&&bounded(p.targetRir,0,10))parts.push('RIR objetivo '+p.targetRir);
  if(profile.kind==='intervals'){
    if(bounded(p.intervalWorkSeconds,1,86400))parts.push('Trabajo '+p.intervalWorkSeconds+' s');
    if(bounded(p.intervalRecoverySeconds,0,86400))parts.push('Recuperación '+p.intervalRecoverySeconds+' s');
  }
  return parts.join(' · ');
}

// Explicit editing aid: only unambiguous prescription values may be copied.
// This never creates a performed set, RPE/RIR observation, or remote write.
export function plannedDatedSetDraft(step){
  const p=step?.prescription;
  if(!p||typeof p!=='object'||Array.isArray(p))return Object.freeze({});
  const result={};
  const repetitions=String(p.reps??'').trim();
  if(/^(?:0|[1-9][0-9]{0,4})$/u.test(repetitions)&&Number(repetitions)<=10000)
    result.reps=repetitions;
  const rawWeight=String(p.plannedLoad??'').trim();
  // Suffix test is linear even on adversarial runs of whitespace.
  const weight=(rawWeight.slice(-2).toLowerCase()==='kg'
    ?rawWeight.slice(0,-2):rawWeight).trim();
  if(/^(?:0|[1-9][0-9]{0,4})(?:[.,][0-9]{1,2})?$/u.test(weight)&&
    Number(weight.replace(',','.'))<=10000)
    result.load=weight.replace(',','.');
  return Object.freeze(result);
}
export function applyPlannedDatedSetDraft(step,panel){
  if(typeof panel?.querySelector!=='function')return 0;
  const values=plannedDatedSetDraft(step);
  let filled=0;
  for(const [key,name] of [['reps','u60Reps'],['load','u60Load']]){
    if(values[key]===undefined)continue;
    const input=panel.querySelector('[name="'+name+'"]');
    if(input&&typeof input.value==='string'&&input.value.trim()===''){
      input.value=values[key];filled++;
    }
  }
  // No RPE/RIR inferred. The real observed series is saved only on ACK.
  return filled;
}
// Show relevant observation inputs first; all previous metrics remain available.
// The presentation never changes readResult, permissions, or persisted observations.
const DATED_OBSERVATION_MARKUP=Object.freeze({
  "u60Reps": "<label>Repeticiones<input name=\"u60Reps\" type=\"number\" min=\"0\" max=\"10000\" inputmode=\"decimal\"></label>",
  "u60Seconds": "<label>Tiempo (segundos)<input name=\"u60Seconds\" type=\"number\" min=\"0\" max=\"86400\" inputmode=\"decimal\"></label>",
  "u60DistanceKm": "<label>Distancia running (km)<input name=\"u60DistanceKm\" type=\"number\" step=\"0.01\" min=\"0\" max=\"1000\" inputmode=\"decimal\"></label>",
  "u60DistanceM": "<label>Distancia natación (m)<input name=\"u60DistanceM\" type=\"number\" min=\"0\" max=\"100000\" inputmode=\"decimal\"></label>",
  "u60Load": "<label>Carga (kg)<input name=\"u60Load\" maxlength=\"80\"></label>",
  "u60Rir": "<label>RIR<input name=\"u60Rir\" type=\"number\" min=\"0\" max=\"10\" step=\"0.5\" inputmode=\"decimal\"></label>",
  "u60Pace": "<label>Ritmo running (min/km)<input name=\"u60Pace\" placeholder=\"5:30\" pattern=\"[0-9]{1,2}:[0-5][0-9]\"></label>",
  "u60PaceSwim": "<label>Ritmo natación (min/100m)<input name=\"u60PaceSwim\" placeholder=\"2:15\"></label>"
});
export function datedObservationMetricGroups(step,exercise={}){
  const profile=exerciseMeasurementProfile({...exercise,id:step?.exerciseId??exercise.id,
    measurementProfile:step?.prescription?.measurementProfile??exercise.measurementProfile});
  let primary;
  if(profile.cardio){
    if(profile.sport==='swimming')primary=['u60DistanceM','u60Seconds','u60PaceSwim'];
    else if(profile.sport==='running'||profile.sport==='walking')primary=['u60DistanceKm','u60Seconds','u60Pace'];
    else primary=['u60Seconds','u60DistanceKm','u60DistanceM'];
  }else if(profile.kind==='carry')primary=['u60DistanceM','u60Load','u60Seconds'];
  else if(profile.kind==='isometric')primary=['u60Seconds','u60Load'];
  else if(profile.kind==='mobility')primary=['u60Reps','u60Seconds'];
  else primary=['u60Reps','u60Load','u60Rir'];
  // A numeric rep range is a prescription too, but is never copied as an
  // observed value. Time-based reps such as "30 s" are not a repetition count.
  const planned=plannedDatedSetDraft(step);
  const repRange=/^\d{1,5}\s*[-–]\s*\d{1,5}$/u.test(String(step?.prescription?.reps??'').trim());
  if((planned.reps!==undefined||repRange)&&!primary.includes('u60Reps'))primary.push('u60Reps');
  if(planned.load!==undefined&&!primary.includes('u60Load'))primary.push('u60Load');
  return Object.freeze({primary:Object.freeze(primary),
    additional:Object.freeze(Object.keys(DATED_OBSERVATION_MARKUP).filter(name=>!primary.includes(name)))});
}
export function renderDatedObservationMetrics(step,exercise={}){
  const {primary,additional}=datedObservationMetricGroups(step,exercise);
  const fields=names=>names.map(name=>DATED_OBSERVATION_MARKUP[name]).join('');
  return fields(primary)+(additional.length
    ?'<details class="m26-wide" data-u60-additional-metrics><summary>Otras métricas</summary><div class="m26-field-grid">'+fields(additional)+'</div></details>':'');
}

export function qaDatedCalendarRange(now=new Date()){
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))
    fail('CLOCK_INVALID');
  const today=localDate(now);
  const t=Date.parse(today+'T12:00:00.000Z');
  const at=delta=>new Date(t+delta*86400000).toISOString().slice(0,10);
  return Object.freeze({startDate:at(-14),endDate:at(77)});
}
// Calendar windows are independently requested and fully paginated by U40.
// No hidden 50-date ceiling, and no broad bootstrap polling for historical dates.
export function shiftedDatedCalendarRange(offset=0,now=new Date()){
  if(!Number.isInteger(offset)||Math.abs(offset)>24)fail('CALENDAR_OFFSET_INVALID');
  const original=qaDatedCalendarRange(now);
  const at=(date)=>new Date(Date.parse(date+'T12:00:00.000Z')+
    offset*92*86400000).toISOString().slice(0,10);
  return Object.freeze({startDate:at(original.startDate),endDate:at(original.endDate)});
}
// Read-only planning aid. Requires existing authorized, confirmed appointments
// with exact server timestamps; never manufactures appointments or executes SQL.
export function suggestedConfirmedDatedAppointments(appointments,{
  clientId,sessionId,durationMinutes,range=qaDatedCalendarRange(),now=new Date(),
}={}){
  if(!Array.isArray(appointments)||!UUID.test(uid(clientId))||!UUID.test(uid(sessionId))
    ||!Number.isInteger(durationMinutes)||durationMinutes<10||durationMinutes>240
    ||!(now instanceof Date)||!Number.isFinite(now.getTime()))return Object.freeze([]);
  const seen=new Map(),ambiguous=new Set();
  const formatter=new Intl.DateTimeFormat('en-US',{
    timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  });
  const strictTimestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/iu;
  for(const item of appointments){
    if(uid(field(item,'clientId','client_id'))!==uid(clientId)
      ||uid(field(item,'sessionId','session_id'))!==uid(sessionId)
      ||String(field(item,'status')||'').trim().toLowerCase()!=='confirmada')continue;
    const startRaw=String(field(item,'startAt','start_at')||'');
    const endRaw=String(field(item,'endAt','end_at')||'');
    if(!strictTimestamp.test(startRaw)||!strictTimestamp.test(endRaw))continue;
    const start=Date.parse(startRaw),end=Date.parse(endRaw);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<now.getTime()
      ||end-start!==durationMinutes*60000)continue;
    const parts=Object.fromEntries(formatter.formatToParts(new Date(start))
      .filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
    const date=parts.year+'-'+parts.month+'-'+parts.day;
    const time=parts.hour+':'+parts.minute;
    if(date<range.startDate||date>range.endDate)continue;
    try{
      // A DST-ambiguous or non-existent clock is never guessed for the Coach.
      if(Date.parse(resolveSantiagoLocalInstant(date,time))!==start)continue;
    }catch{continue;}
    if(seen.has(date))ambiguous.add(date);
    else seen.set(date,date+' '+time);
  }
  return Object.freeze([...seen.entries()].filter(([day])=>!ambiguous.has(day))
    .map(([,label])=>label).sort((a,b)=>a<b?-1:a>b?1:0).slice(0,52));
}
export function datedCoachPreviewMatchesForm(preview,{role,clientId,sessionId,datesInput}={}){
  return Boolean(preview&&role==='coach'&&
    preview.roleScope==='coach|'+uid(clientId)&&
    preview.clientId===uid(clientId)&&preview.sessionId===uid(sessionId)&&
    preview.datesInput===String(datesInput??'').trim());
}
function parseCoachDates(value){
  const lines=String(value||'').trim().split(/\r?\n/gu).filter(Boolean);
  if(!lines.length||lines.length>52)fail('DATES_REQUIRED');
  return lines.map(line=>{
    // Date-only = asynchronous guided training; a clock is optional.
    const match=line.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/u);
    if(!match)fail('DATE_FORMAT_INVALID');
    return {localDate:match[1],localTime:match[2]??null};
  });
}
// Coach-only local date picker: never schedules or writes until the signed
// preview and the atomic U32 batch both confirm this exact list of dates.
export function appendCoachDatedDateLine(current,date,time){
  const day=String(date??'').trim(),clock=String(time??'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/u.test(day)||
    (clock&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(clock)))fail('DATE_FORMAT_INVALID');
  if(clock){
    try{resolveSantiagoLocalInstant(day,clock);}
    catch{fail('DATE_TIME_INVALID');}
  }else{
    // Validate civil-day existence even without a clock.
    const calendarDay=Date.parse(day+'T12:00:00.000Z');
    if(!Number.isFinite(calendarDay)||new Date(calendarDay).toISOString().slice(0,10)!==day)
      fail('DATE_FORMAT_INVALID');
  }
  const old=String(current??'').trim();
  const previous=old?parseCoachDates(old):[];
  if(previous.length>=52)fail('DATE_LIMIT');
  // U30/U32 authorizes one independent occurrence per Client and civil day.
  // Another hour on the same day must not masquerade as a second date.
  if(previous.some(item=>item.localDate===day))fail('DATE_DUPLICATE');
  const next=[...previous,{localDate:day,localTime:clock||null}]
    .map(item=>item.localDate+(item.localTime?' '+item.localTime:'')).join('\n');
  if(next.length>1500)fail('DATE_LIMIT');
  return next;
}
function formValue(target,name){
  return String(target?.closest?.('[data-u60-panel]')?.querySelector?.(
    '[name="'+name+'"]')?.value||'').trim();
}
function humanError(error){
  const code=String(error?.message||'');
  if(/DATE_SCOPE_CHANGED/u.test(code))return 'La fecha o su prescripción ha cambiado. Consulta el calendario y vuelve a intentarlo.';
  if(/M26_SESSION_PDF_|PRESCRIPTION_DRIFT/u.test(code))return sessionPdfErrorMessage(error);
  if(/EXECUTION_PAUSED|WORKOUT_PAUSED/u.test(code))
    return 'Entrenamiento en pausa. Reanúdalo antes de registrar nuevas series.';
  if(/NEW_STARTS_PAUSED/u.test(code))
    return 'Temporalmente no se admiten nuevos inicios. Puedes recuperar, guardar y finalizar un entrenamiento que ya esté en curso.';
  if(/RPE_REQUIRED|RPE_INVALID/u.test(code))
    return 'Registra el RPE real de esta serie, entre 1 y 10, en pasos de 0,5. Puedes seleccionarlo o escribirlo.';
  if(/METRIC_INVALID/u.test(code))
    return 'Revisa las repeticiones, el tiempo, la distancia o el RIR. Deben ser cantidades válidas y dentro de sus límites.';
  if(/SKIP_REASON_REQUIRED/u.test(code))
    return 'Para omitir una serie debes registrar un motivo de al menos tres caracteres.';
  if(/OWNER_KEY_(LOCKED|RECOVERY_PHRASE_REQUIRED)/u.test(code))
    return 'Introduce tu clave privada de recuperación (mínimo 16 caracteres). No es la contraseña de tu cuenta.';
  if(/SCOPE|ROLE|FORBIDDEN|DENIED|PRIVACY|AUTH/u.test(code))
    return 'Esta operación no está autorizada para tu cuenta, cliente o modalidad.';
  if(/RECOVERY|JOURNAL|CHECKPOINT|CONFLICT|CAS|UNCERTAIN/u.test(code))
    return 'Hay una operación o copia cifrada pendiente. Conserva este dispositivo y recupera antes de repetir la acción.';
  if(/PREVIEW_FORM_CHANGED/u.test(code))
    return 'Has cambiado la sesión o las fechas después de verificarlas. Repite la verificación antes de confirmar.';
  if(/DATE_DUPLICATE/u.test(code))
    return 'Esa fecha ya figura en la programación. Puedes elegir otro día o editar la lista.';
  if(/DATE_LIMIT/u.test(code))
    return 'Se permiten hasta 52 fechas distintas por programación.';
  if(/DATE_TIME_INVALID/u.test(code))
    return 'La fecha u hora no existe o es ambigua en Chile. Elige otro horario.';
  if(/APPOINTMENT_MATCH_REQUIRED/u.test(code))
    return 'La cita vinculada debe estar confirmada y coincidir exactamente con la hora y la duración de la sesión.';
  if(/APPOINTMENT|DATE|CYCLE|PREVIEW|FORMAT|WINDOW/u.test(code))
    return 'Revisa fechas y ciclo publicado. Las fechas autónomas no necesitan cita; las citas vinculadas deben coincidir.';
  return 'No se pudo confirmar el cambio. El progreso local cifrado se conserva; comprueba la conexión y reintenta.';
}
// DOM drafts are newer than persisted checkpoints. An exit action must not
// discard a typed set or final feedback before it is explicitly submitted.
export function datedHasUnsubmittedInputs(panel){
  const selector='[data-u60-entry] input, [data-u60-entry] textarea, '+
    '[data-u60-feedback-entry] input, [data-u60-feedback-entry] textarea';
  const inputs=panel?.querySelectorAll?.(selector);
  if(!inputs)return false;
  return [...inputs].some(input=>input?.type==='checkbox'
    ?input.checked===true
    :String(input?.value??'').trim().length>0);
}

// An invalid observation must not erase a typed set, Coach schedule or
// final feedback merely because the error banner rerenders the player.
// This is a small in-memory *UI-only* snapshot; never journal credentials,
// generate a server ACK, or persist data before the user submits the form.
const DATED_DRAFT_FIELDS=Object.freeze([
  'u60Reps','u60Seconds','u60DistanceKm','u60DistanceM','u60Load',
  'u60Rpe','u60Rir','u60Pace','u60PaceSwim','u60Notes','u60SkipReason',
  'u60FinalRpe','u60FinalComment','u60Pain','u60PainNotes',
  'u60Session','u60Dates','u60AddDate','u60AddTime',
]);
// A remote workout ACK is asynchronous. Re-rendering an enabled action while
// busy makes a rapid second touch silently disappear. Disable every dated
// action until the exact command has resolved, including after re-renders.
export function guardDatedBusyActions(markup,busy=false){
  return busy===true
    ?String(markup).replaceAll('<button type="button"', '<button type="button" disabled aria-disabled="true"')
    :String(markup);
}
export function captureDatedUnsubmittedFields(panel){
  const values=Object.create(null);
  for(const name of DATED_DRAFT_FIELDS){
    const element=panel?.querySelector?.('[name="'+name+'"]');
    if(!element||element.type==='password')continue;
    if(element.type==='checkbox')values[name]=element.checked===true;
    else if(typeof element.value==='string')values[name]=element.value.slice(0,2048);
  }
  return values;
}
// Keep the quick selection visually and semantically in sync with the
// actual editable RPE, including fractional or invalid manual values.
export function syncDatedQuickRpe(panel){
  const input=panel?.querySelector?.('[name="u60Rpe"]');
  const raw=String(input?.value??'').trim();
  const value=raw?Number(raw):NaN;
  for(const button of panel?.querySelectorAll?.('[data-u60-quick-rpe]')||[]){
    const candidate=Number(button.getAttribute?.('data-u60-quick-rpe'));
    button.setAttribute?.('aria-pressed',Number.isFinite(value)&&[6,7,8,9,10].includes(candidate)&&candidate===value?'true':'false');
  }
}
export function restoreDatedUnsubmittedFields(panel,values){
  if(!values||typeof values!=='object'||Array.isArray(values))return 0;
  let count=0;
  for(const name of DATED_DRAFT_FIELDS){
    if(!Object.hasOwn(values,name))continue;
    const element=panel?.querySelector?.('[name="'+name+'"]');
    if(!element||element.type==='password')continue;
    if(element.type==='checkbox'&&typeof values[name]==='boolean'){
      element.checked=values[name];count++;
    }else if(element.type!=='checkbox'&&typeof values[name]==='string'){
      element.value=values[name].slice(0,2048);count++;
      // Reopen supplementary fields containing a restored draft after an error.
      const details=element.closest?.('[data-u60-additional-metrics]')||
        element.closest?.('[data-u60-skip-details]');
      if(details&&element.value.trim())details.open=true;
    }
  }
  syncDatedQuickRpe(panel);
  return count;
}

export function createDatedOccurrenceQaUi({
  enabled=false,productionReleased=false,newStartsEnabled=true,
  root,ownerId,projectRef,transport,getAuthContext,
  getState,onRender=()=>{},cryptoImpl=globalThis.crypto,
  getMediaMap=()=>null,getCatalogExercise=()=>null,
}={}){
  if(enabled!==true)return Object.freeze({
    enabled:false,mount:()=>{},destroy:()=>{},renderPanel:()=>'',hasBlockingWorkout:()=>false,
  });
  // Production requires an explicit second decision independent of enabled.
  // A mismatched project must fail before any owner-key/network activity.
  if(productionReleased===true&&projectRef!=='pjhmrhejsoofmouedavw')
    fail('PRODUCTION_PROJECT_MISMATCH');
  if(productionReleased!==true&&projectRef!=='gjztkdwfmunnzhtvxrsu')
    fail('QA_PROJECT_REQUIRED');
  // Distinct machine-readable validation errors prevent masking a broken
  // DOM harness as a backend permission problem. Never report user IDs.
  if(typeof root?.addEventListener!=='function'||
    typeof root?.removeEventListener!=='function')fail('ROOT_REQUIRED');
  if(!UUID.test(String(ownerId||'')))fail('OWNER_ID_REQUIRED');
  if(!transport||typeof getAuthContext!=='function')fail('TRANSPORT_AUTH_REQUIRED');
  if(typeof getState!=='function')fail('STATE_REQUIRED');
  if(typeof onRender!=='function')fail('RENDER_REQUIRED');
  const owner=uid(ownerId);
  const vault=createOccurrenceOwnerKeyVault({ownerId:owner,projectRef,cryptoImpl});
  const persistence=createAtomicOccurrenceIndexedDbStore();
  const runtime=createTraining360OccurrenceRuntime({
    enabled:true,ownerId:owner,transport,getAuthContext,
    keyProvider:()=>vault.getKey(),store:persistence,cryptoImpl,
    createId:()=>cryptoImpl.randomUUID(),
  });
  let mounted=false,disposed=false,busy=false,ticker=null,loadedFor='',rows=[],
    focus=null,preview=null,coachDraft=null,message='',failure='',generation=0,visibleScopeKey='',
    calendarOffset=0,mediaSelection=null,plateSelection=null,plateNode=null;
  const clockTarget=root.ownerDocument?.defaultView||globalThis;
  const visibilityTarget=root.ownerDocument||globalThis.document;
  const repaint=()=>{if(!disposed)onRender();};
  // The U33 calendar differs by signed-in role, even for one client UUID.
  // A Coach projection must never be reused by Client after changing area.
  const roleScope=scope=>scope.role+'|'+scope.clientId;
  function identity(){
    const state=getState()||{},i=state.identity||{};
    const role=String(i.role||'').trim().toLowerCase();
    if(!['coach','client','cliente'].includes(role))fail('ROLE_FORBIDDEN');
    const clientId=uid(role==='coach'?state.selectedClientId:i.clientId);
    if(!UUID.test(clientId))fail('CLIENT_REQUIRED');
    if(role==='coach'&&!(state.collections?.clients||[])
      .some(c=>uid(c.id)===clientId))fail('CLIENT_NOT_VISIBLE');
    if(role!=='coach'&&uid(i.clientId)!==clientId)fail('CLIENT_SCOPE_FORBIDDEN');
    return {role,clientId,state};
  }
  async function authenticated(){
    const actor=await getAuthContext();
    const scope=identity();
    if(uid(actor?.userId)!==owner||String(actor?.role||'').toLowerCase()!==scope.role
      ||(scope.role!=='coach'&&uid(actor?.clientId)!==scope.clientId))
      fail('AUTH_CHANGED');
    return scope;
  }
  function visibleOwner(){
    let scope=null;
    try{scope=identity();}catch{}
    const key=scope?roleScope(scope):'';
    if(key!==visibleScopeKey){
      visibleScopeKey=key;
      generation++; // invalidate any calendar or preview started in an older role
      // Read-only in-memory projection only. Never delete encrypted recovery
      // journals/checkpoints or active workouts when a workspace changes.
      loadedFor='';rows=[];preview=null;coachDraft=null;message='';failure='';
      calendarOffset=0;mediaSelection=null;plateSelection=null;plateNode=null; // never carry browsing or media choice across owner/role
    }
    return scope;
  }
  function workoutView(){
    return datedWorkoutViewForFocus(runtime.workout.view(),focus);
  }
  // Restoration is permitted only for the SAME authenticated role/client,
  // occurrence and exact server-derived execution step/revisions. Never
  // resurrect stale inputs after an ACK, role switch or recovery conflict.
  function draftScopeSignature(){
    const scope=visibleOwner();
    const v=scope&&focus?.clientId===scope.clientId&&focus.role===scope.role
      ?workoutView():null;
    const step=v?.currentStep;
    return JSON.stringify([
      generation,scope?.role,scope?.clientId,focus?.occurrenceId,
      v?.phase,v?.occurrenceRevision,v?.executionRevision,v?.executionStatus,
      v?.unsavedWork,step?.blockId,step?.exerciseId,step?.setNumber,
    ]);
  }
  function hasBlockingWorkout(){
    if(!focus)return false;
    const v=workoutView();
    return Boolean(busy||v?.busy||v?.hasUncertain||v?.unsavedWork||
      ['ready','active','pending-recovery'].includes(v?.phase));
  }
  function dateRows(scope){
    return loadedFor===roleScope(scope)?rows:[];
  }
  async function verifySessionRetirement({clientId,sessionId}={}){
    if(disposed)fail('DESTROYED');
    const auth=await authenticated();
    if(auth.role!=='coach'||auth.clientId!==uid(clientId))
      fail('COACH_RETIRE_SCOPE_FORBIDDEN');
    // This read checks the full published cycle, not a cached/screen-limited
    // collection. A failed/incomplete scan cannot authorize withdrawal.
    const verdict=await assertNoPendingSessionOccurrences({
      state:getState(),clientId,sessionId,
      readCalendar:range=>runtime.calendar(range),
    });
    await authenticated();
    if(roleScope(identity())!==roleScope(auth))fail('COACH_RETIRE_SCOPE_CHANGED');
    return verdict;
  }
  function renderPanel(){
    if(disposed)return '';
    const scope=visibleOwner();
    if(!scope)return '';
    const coach=scope.role==='coach';
    const canStartNew=productionReleased!==true||newStartsEnabled===true;
    const isCurrent=loadedFor===roleScope(scope);
    const entries=dateRows(scope);
    const view=focus?.clientId===scope.clientId&&focus?.role===scope.role
      ?workoutView():null;
    const mediaScope=datedExerciseMediaScope(view,scope.role);
    if(!mediaScope||mediaSelection?.key!==mediaScope)mediaSelection=null;
    const locked=!vault.isUnlocked();
    const plateKey=busy||locked?null:datedPlateToolScope(view,scope.role);
    if(!plateKey||plateSelection?.key!==plateKey){plateSelection=null;plateNode=null;}
    const status=failure
      ?'<p role="alert" class="m26-form-status is-error">'+escape(failure)+'</p>'
      :message?'<p role="status" class="m26-form-status">'+escape(message)+'</p>':'';
    const lockedMarkup=locked
      ?'<div class="m26-field-grid"><label class="m26-wide">Clave privada de recuperación (no es tu contraseña IBERFIT)<input name="u60Phrase" type="password" minlength="16" maxlength="256" autocomplete="off" spellcheck="false"></label>'+
       '<button type="button" data-iberdates-action="u60-unlock">Desbloquear recuperación cifrada</button>'+
       '<p class="m26-field-help">Guarda esta frase por tu cuenta: se pedirá de nuevo al volver a entrar y nunca se almacena. Si la pierdes, una operación local aún no confirmada puede quedar bloqueada.</p></div>'
      :'<p class="m26-field-help">Recuperación cifrada desbloqueada para esta cuenta y dispositivo.</p>';
    const controls=view?'':'<div class="m26-inline-actions"><button type="button" data-iberdates-action="u60-calendar">Consultar fechas confirmadas</button></div>';
    let body='';
    if(view&&focus?.clientId===scope.clientId){
      const phaseState=datedWorkoutPhaseUiState(view);
      const phase=phaseState.phase;
      const step=view.currentStep;
      const catalogExercise=step?.exerciseId?getCatalogExercise(step.exerciseId):null;
      const stepLabel=step?.exercise?.nameEs||step?.exercise?.name_es||step?.exercise?.name||catalogExercise?.name_es||step?.exerciseId||'Ejercicio';
      const exercise={...catalogExercise,...step?.exercise,id:step?.exerciseId,name_es:stepLabel};
      const objective=datedPrescriptionSummary(step,exercise);
      const coachingNote=String(step?.prescription?.prescriptionNotes||'').trim().slice(0,1000);
      // The dated player step is reconstructed from the frozen occurrence prescription.
      const preparation=step&&['ready','active'].includes(phase)?renderStrengthPreparation(step,exerciseMeasurementProfile({...exercise,measurementProfile:step.prescription?.measurementProfile})):'';
      const stepUnit=step?.roundNumber!=null?'ronda':'serie';
      const summary='<p'+(phaseState.loading?' role="status" aria-live="polite"':'')+
        '><strong>'+escape(phaseState.label)+'</strong>'+
        (view.localDate?' · '+escape(view.localDate):'')+'</p>';
      const stepMarkup=step
        ?'<div class="m26-dated-exercise-context"><h4>'+escape(stepLabel)+'</h4><p>'+stepUnit+' '+escape(step.setNumber)+' de '+escape(step.totalSets)+'</p></div>'+
         (['ready','active'].includes(phase)
           ?'<div data-u60-prescription class="m26-panel-soft m26-dated-prescription"><p><strong>Objetivo prescrito</strong> · '+escape(objective||'Según indicación del Coach')+'</p>'+
             (preparation|| (coachingNote?'<p class="m26-field-help">Indicaciones del Coach: '+escape(coachingNote)+'</p>':''))+
             '<p class="m26-field-help">Registra el resultado real, no el objetivo.</p></div>':'')
        :view.executionStatus==='awaiting_feedback'
          ?'<p>Series registradas. Añade el feedback antes de finalizar.</p>'
          :'';
      const stepMedia=step?.exerciseId&&['ready','active'].includes(phase)
        ?renderExerciseMedia({manifest:getMediaMap(),exercise:{...exercise,id:step.exerciseId},
          role:scope.role,showCredit:true,fallback:false,enableViewer:true,initialMode:mediaSelection?.mode??null})
        :'';
      const plannedDraft=coach?plannedDatedSetDraft(step):{};
      const hasPlannedDraft=Object.keys(plannedDraft).length>0;
      const recordForm=phase==='active'&&view.executionStatus==='active'&&step
        ?'<div class="m26-field-grid" data-u60-entry>'+
         (coach&&hasPlannedDraft
           ?'<div class="m26-wide"><button type="button" data-u60-copy-plan aria-label="Copiar objetivo prescrito a los campos vacíos">Usar objetivo como borrador</button>'+
            '<p class="m26-field-help">No es un resultado real. Revisa cada valor, registra el esfuerzo observado y confirma la serie.</p></div>':'')+
         renderDatedObservationMetrics(step,exercise)+
         '<label>RPE de la serie (1–10)<input name="u60Rpe" type="number" min="1" max="10" step="0.5" required inputmode="decimal"></label>'+
         (coach?'<div class="m26-session-coach-rpe-quick" role="group" aria-label="Seleccionar RPE real de la serie"><span>RPE real</span>'+
           [6,7,8,9,10].map(value=>'<button type="button" data-u60-quick-rpe="'+value+'" aria-label="RPE '+value+'" aria-pressed="false">'+value+'</button>').join('')+
           '</div>':'')+
         '<label class="m26-wide">Observación<input name="u60Notes" maxlength="1000"></label>'+
         '<button type="button" class="m26-primary-action m26-wide" data-iberdates-action="u60-record">Registrar serie, avanzar y sincronizar</button>'+
         '<details class="m26-wide m26-session-options" data-u60-skip-details><summary>Omitir esta serie</summary>'+
         '<div class="m26-field-grid"><label class="m26-wide">Motivo para omitir<input name="u60SkipReason" maxlength="300"></label>'+
         '<button type="button" class="m26-wide" data-iberdates-action="u60-skip">Omitir serie y sincronizar</button></div></details></div>'
        :'';
      const feedbackForm=phase==='active'&&view.executionStatus==='awaiting_feedback'
        ?'<div class="m26-field-grid" data-u60-feedback-entry><label>RPE de la sesión<input name="u60FinalRpe" type="number" min="1" max="10" step="0.5" required></label>'+
         '<label class="m26-wide">Comentario final<textarea name="u60FinalComment" maxlength="2000" required></textarea></label>'+
         '<label>¿Hubo dolor?<input type="checkbox" name="u60Pain"></label>'+
         '<label>Detalles si hubo dolor<input name="u60PainNotes" maxlength="1000"></label>'+
         '<button type="button" data-iberdates-action="u60-complete">Finalizar y confirmar en servidor</button></div>'
        :'';
      const buttons=phase==='ready'
        ?(canStartNew
          ?'<button type="button" class="m26-primary-action" data-iberdates-action="u60-start">Comenzar fecha confirmada</button>'
          :'<p role="status" class="m26-field-help">Los nuevos inicios están temporalmente pausados. Puedes seguir guardando y recuperar sesiones ya iniciadas.</p>')
        :phase==='pending-recovery'
          ?'<button type="button" data-iberdates-action="u60-reconcile">Recuperar operación original</button>'
          :phase==='needs-refresh'
            ?'<button type="button" data-iberdates-action="u60-reopen">Leer versión autorizada</button>'
            :'';
      const pauseControls=phase==='active'
        ?view.executionStatus==='paused'
          ?'<button type="button" class="m26-primary-action" data-iberdates-action="u60-resume">Reanudar entrenamiento</button>'
          :view.executionStatus==='active'
            ?'<button type="button" data-iberdates-action="u60-pause">Pausar entrenamiento</button>'
            :''
        :'';
      const save=phase==='active'&&view.executionStatus==='active'&&view.unsavedWork
        ?'<button type="button" data-iberdates-action="u60-save">Sincronizar progreso pendiente</button>':'';
      const retryComplete=phase==='active'&&view.executionStatus==='completed'
        ?'<button type="button" class="m26-primary-action" data-iberdates-action="u60-retry-complete">Confirmar finalización pendiente en servidor</button>':'';
      body='<section class="m26-panel" data-u60-workout data-u60-phase="'+escape(phase)+'"'+
        (phaseState.loading?' aria-busy="true"':'')+'><h3>Fecha independiente</h3>'+
        '<div class="m26-dated-workout-status">'+summary+renderDatedActiveClock(view)+'</div>'+(phaseState.loading?'<p class="m26-field-help">Verificando autorización, fecha y estado con el servidor. Todavía no se ha iniciado ningún entrenamiento.</p>':'')+
        renderDatedCompletionSummary(view)+stepMarkup+stepMedia+buttons+pauseControls+recordForm+
        (plateKey?renderDatedPlateTool(view,scope.role,exercise):'')+feedbackForm+save+retryComplete+
        '<p role="alert" data-u60-input-warning hidden></p>'+
        (phase==='active'&&['active','awaiting_feedback','paused'].includes(view.executionStatus)
          ?'<button type="button" data-iberdates-action="u60-save-close">Guardar y salir</button>'
          :phaseState.loading?''
          :'<button type="button" data-iberdates-action="u60-close">Volver al calendario</button>')+
        '</section>';
    }else{
      const cards=isCurrent?entries.map(row=>{
        const canConfirm=coach&&canStartNew&&row.status==='planificada';
        const dateReady=['confirmada','en_curso','completada','cancelada'].includes(row.status);
        const autonomous=dateReady&&row.appointmentId===null&&row.appointmentStatus===null;
        const canOpen=dateReady&&(coach||autonomous||Boolean(row.appointmentId&&row.appointmentStatus));
        return '<article class="m26-list-card"><div><p class="m26-eyebrow">'+
          escape(row.localDate)+(row.localTime?' · '+escape(row.localTime):'')+
          '</p><h3>'+escape(row.title||'Entrenamiento')+'</h3><p>'+
          escape(row.status)+'</p></div><div class="m26-inline-actions">'+
          (canConfirm?'<button type="button" data-iberdates-action="u60-confirm" data-u60-id="'+escape(row.id)+'">Confirmar fecha</button>':'')+
          (coach&&['planificada','confirmada'].includes(row.status)
            ?'<details data-u60-date-cancel><summary>Cancelar esta fecha</summary><button type="button" data-iberdates-action="u60-cancel" data-u60-id="'+escape(row.id)+'">Confirmar cancelación</button></details>':'')+
          (canOpen?'<button type="button" data-iberdates-action="u60-open" data-u60-id="'+escape(row.id)+'">Abrir esta fecha</button>':'')+
          (coach&&['confirmada','en_curso','completada'].includes(row.status)?'<button type="button" data-iberdates-action="u60-download-pdf" data-u60-id="'+escape(row.id)+'">Descargar sesión en PDF</button><small>Incluye las indicaciones previstas. Revisa el PDF antes de compartirlo.</small>':'')+
          (coach&&vault.isUnlocked()?'<button type="button" data-iberdates-action="u60-retry-date" data-u60-id="'+escape(row.id)+'">Recuperar cambio pendiente</button>':'')+
          '</div></article>';
      }).join(''):'';
      const activePreview=preview?.clientId===scope.clientId&&
        preview?.roleScope===roleScope(scope)?preview:null;
      // Volatile, role/client-scoped Coach edits survive route repaints.
      // Never serialize drafts, recovery secrets or server acknowledgements.
      const activeDraft=coach&&coachDraft?.roleScope===roleScope(scope)?coachDraft:null;
      const selectedDraftSession=activeDraft?.selectedSession||activePreview?.sessionId;
      const sessions=coach?(scope.state.collections?.sessions||[])
        .filter(s=>uid(field(s,'clientId','client_id'))===scope.clientId
          &&String(field(s,'status')||'').toLowerCase()==='disponible'
          &&String(field(s,'deliveryModality')||'')==='guiada_en_app')
        .map(s=>'<option value="'+escape(field(s,'id'))+'"'+
          (selectedDraftSession===uid(field(s,'id'))?' selected':'')+'>'+
          escape(String(field(s,'title')||'Entrenamiento').slice(0,90))+'</option>').join(''):'';
      const publisher=coach&&canStartNew&&sessions
        ?'<details class="m26-panel"><summary>Programar varias fechas de una sesión publicada</summary>'+
         '<label>Sesión publicada<select name="u60Session">'+sessions+'</select></label>'+
         '<div class="m26-field-grid" data-u60-coach-date-picker>'+
         '<label>Elegir día<input type="date" name="u60AddDate" min="2020-01-01" max="2100-12-31" value="'+escape(activeDraft?.day||'')+'"></label>'+
         '<label>Hora en Chile (opcional)<input type="time" name="u60AddTime" step="60" value="'+escape(activeDraft?.time||'')+'"></label>'+
         '<div class="m26-wide m26-inline-actions"><button type="button" data-u60-add-date>Añadir fecha a esta sesión</button></div></div>'+
         '<label>Fechas seleccionadas (una por línea, hasta 52)'+
         '<textarea name="u60Dates" rows="4" maxlength="1500" placeholder="2026-12-01&#10;2026-12-05 09:00">'+escape(activeDraft?.datesInput??activePreview?.datesInput??'')+'</textarea></label>'+
         '<div class="m26-inline-actions"><button type="button" data-u60-use-appointments>Usar citas confirmadas</button></div>'+
         '<p class="m26-field-help">Para entrenamientos autónomos, elige solo el día o añade una hora orientativa: no necesitas crear una cita. Si la fecha coincide con una cita confirmada de esa sesión, se vincula automáticamente. Cada fecha se confirma por separado y conserva su historial.</p>'+
         '<p class="m26-field-help" role="status" aria-live="polite" data-u60-appointment-hint></p>'+
         '<button type="button" data-iberdates-action="u60-preview">Verificar planificación</button>'+
         '<button type="button" data-iberdates-action="u60-retry-publish">Recuperar una programación pendiente</button>'+
         (activePreview
           ?'<p role="status">'+escape(activePreview.preview.count)+' fechas verificadas · revisión requerida</p>'+
            '<button type="button" class="m26-primary-action" data-iberdates-action="u60-publish">Confirmar programación</button>'
           :'')+'</details>':'';
      const windowRange=shiftedDatedCalendarRange(calendarOffset);
      const calendarNavigator='<div class="m26-inline-actions" aria-label="Navegar por las fechas">'+
        '<button type="button" data-iberdates-action="u60-prev-period"'+(calendarOffset<=-24?' disabled':'')+'>Fechas anteriores</button>'+
        '<span class="m26-field-help">'+escape(windowRange.startDate)+' a '+escape(windowRange.endDate)+'</span>'+
        '<button type="button" data-iberdates-action="u60-next-period"'+(calendarOffset>=24?' disabled':'')+'>Fechas siguientes</button>'+
        '</div>';
      body=calendarNavigator+(isCurrent?(cards||'<p class="m26-empty-copy">No hay fechas dentro del periodo consultado.</p>')
        :'<p class="m26-empty-copy">Consulta el calendario autorizado para elegir una fecha.</p>')+
        publisher;
    }
    return '<section class="m26-panel" data-u60-panel data-u60-qa-only="'+(!productionReleased)+'"'+
      (busy?' aria-busy="true"':'')+'><div class="m26-panel-heading"><div>'+
      '<p class="m26-eyebrow">'+(productionReleased?'Training360 · Entrenamiento':'Training360 · Canary')+'</p>'+
      '<h2>Entrenamiento por fechas independientes</h2>'+
      '<p>Cada fecha tiene su ejecución y confirmación propias. Nunca se reutiliza el inicio de la sesión original.</p>'+
      '</div></div>'+status+
      (busy?'<p class="m26-field-help" role="status" aria-live="polite" data-u60-saving>Confirmando operación en el servidor. No repitas la acción.</p>':'')+
      guardDatedBusyActions(lockedMarkup+controls+body,busy)+'</section>';
  }
  // Calendar rows are not a live execution receipt. If the private date
  // changed, invalidate the projection rather than resurrect a stale start
  // button or invent a linked appointment's state. No automatic extra RPC.
  function invalidateChangedWorkoutCalendar(view){
    const row=rows.find(item=>uid(item.id)===view?.occurrenceId);
    if(!row||view?.phase==='needs-refresh'||view?.phase==='pending-recovery'||
      row.revision!==view?.occurrenceRevision){
      loadedFor='';rows=[];preview=null;
    }
  }
  function verifiedRow(id,scope){
    const rowsFor=dateRows(scope);
    const matches=rowsFor.filter(row=>uid(row.id)===uid(id));
    if(matches.length!==1||!UUID.test(uid(id)))fail('OCCURRENCE_NOT_VERIFIED');
    return matches[0];
  }
  async function load(scope){
    // The first authenticated calendar action can precede the first route
    // paint. Establish the visible owner key before accepting remote rows.
    const visible=visibleOwner();
    if(!visible||roleScope(visible)!==roleScope(scope))fail('ACTOR_CHANGED');
    const range=shiftedDatedCalendarRange(calendarOffset);
    const requestedScope=roleScope(scope),requestedGeneration=generation;
    const output=await runtime.calendar({clientId:scope.clientId,...range,limit:50});
    await authenticated();
    if(roleScope(identity())!==requestedScope||generation!==requestedGeneration)
      fail('ACTOR_CHANGED');
    loadedFor=requestedScope;rows=output.occurrences;preview=null;
    message='Calendario confirmado: '+rows.length+' fecha(s) verificadas.';
  }
  function readResult(button){
    const names={
      reps:'u60Reps',seconds:'u60Seconds',distanceKm:'u60DistanceKm',
      distanceM:'u60DistanceM',load:'u60Load',rpe:'u60Rpe',
      rir:'u60Rir',paceMinPerKm:'u60Pace',pacePer100M:'u60PaceSwim',
      notes:'u60Notes',
    };
    const values={};
    for(const [name,label] of Object.entries(names)){
      const value=formValue(button,label);
      if(value)values[name]=value;
    }
    if(!values.rpe)fail('RPE_REQUIRED');
    const observed=Number(values.rpe);
    if(!Number.isFinite(observed)||observed<1||observed>10||
      !Number.isInteger(observed*2))fail('RPE_INVALID');
    for(const [key,min,max] of [
      ['reps',0,10000],['seconds',0,86400],
      ['distanceKm',0,1000],['distanceM',0,100000],
      ['rir',0,10],
    ]){
      if(!Object.hasOwn(values,key))continue;
      const actual=Number(values[key]);
      if(!Number.isFinite(actual)||actual<min||actual>max)fail('METRIC_INVALID');
    }
    if(values.rir!==undefined&&!Number.isInteger(Number(values.rir)*2))
      fail('METRIC_INVALID');
    return values;
  }
  async function previewDates(scope,payload){
    if(scope.role!=='coach')fail('COACH_REQUIRED');
    if(!vault.isUnlocked())fail('OWNER_KEY_LOCKED');
    if(loadedFor!==roleScope(scope))fail('CALENDAR_REQUIRED');
    const sessionId=uid(payload.selectedSession);
    const session=(scope.state.collections?.sessions||[])
      .find(s=>uid(field(s,'id'))===sessionId
        &&uid(field(s,'clientId','client_id'))===scope.clientId);
    if(!session||String(field(session,'status'))!=='disponible'
      ||field(session,'deliveryModality')!=='guiada_en_app')fail('SESSION_NOT_PUBLISHED');
    const cycleId=uid(field(session,'cycleId'));
    const cycle=(scope.state.collections?.trainingCycles||[])
      .find(c=>uid(field(c,'id'))===cycleId
        &&uid(field(c,'clientId','client_id'))===scope.clientId);
    const cycleStart=field(cycle,'startDate','start_date');
    const cycleEnd=field(cycle,'endDate','end_date');
    if(!cycle||!cycleStart||!cycleEnd||
      !['publicado','published'].includes(String(field(cycle,'status'))))
      fail('PUBLISHED_CYCLE_REQUIRED');
    const minutes=Number(field(session,'durationMinutes'));
    if(!Number.isInteger(minutes)||minutes<10||minutes>240)
      fail('DURATION_INVALID');
    const dates=parseCoachDates(payload.plannedDates);
    const appointments=scope.state.collections?.appointments||[];
    const appointmentIdsByDate={};
    for(const date of dates){
      // A date without time is truly autonomous. A timed date is autonomous
      // unless an EXACT confirmed appointment exists for that session.
      if(!date.localTime)continue;
      const start=resolveSantiagoLocalInstant(date.localDate,date.localTime);
      const end=new Date(Date.parse(start)+minutes*60000).toISOString();
      const match=appointments.filter(row=>
        uid(field(row,'clientId','client_id'))===scope.clientId
        &&uid(field(row,'sessionId','session_id'))===sessionId
        &&String(field(row,'status'))==='confirmada'
        &&Date.parse(String(field(row,'startAt','start_at')) )===Date.parse(start)
        &&Date.parse(String(field(row,'endAt','end_at')) )===Date.parse(end)
      );
      if(match.length>1)fail('APPOINTMENT_MATCH_REQUIRED');
      if(match.length===1){
        if(!UUID.test(uid(field(match[0],'id'))))fail('APPOINTMENT_MATCH_REQUIRED');
        appointmentIdsByDate[date.localDate]=uid(field(match[0],'id'));
      }
    }
    const excluded=new Set(Object.values(appointmentIdsByDate));
    const revision=Number(field(session,'revision'));
    const options={
      sessionId,clientId:scope.clientId,sourceRevision:revision,
      sourceSnapshot:{clientId:scope.clientId,sessionId,
        blocks:field(session,'blocks')||[]},
      cycleStartDate:String(cycleStart),cycleEndDate:String(cycleEnd),
      dates,durationMinutes:minutes,
      existingOccurrences:dateRows(scope),
      existingAppointments:appointments.filter(ap=>!excluded.has(uid(field(ap,'id')))),
    };
    const startedAtGeneration=generation;
    const verified=await runtime.previewDates(options);
    await authenticated();
    if(roleScope(identity())!==roleScope(scope)||generation!==startedAtGeneration)
      fail('ACTOR_CHANGED');
    preview={clientId:scope.clientId,roleScope:roleScope(scope),sessionId,revision,
      datesInput:payload.plannedDates,preview:verified,appointmentIdsByDate};
    message='Planificación y prescripción verificadas. Las fechas sin cita quedan listas para confirmar individualmente.';
  }
  async function perform(action,button,payload){
    if(disposed)fail('DESTROYED');
    const scope=await authenticated();
    // Operational two-stage rollback: stop admission first while keeping
    // private read, recovery, save and completion reachable for active dates.
    if(productionReleased===true&&newStartsEnabled!==true
      &&['u60-preview','u60-publish','u60-confirm','u60-start'].includes(action))
      fail('NEW_STARTS_PAUSED');
    if(action==='u60-unlock'){
      await vault.unlock(payload.phrase);
      message='Clave privada desbloqueada. No se ha almacenado.';
      return;
    }
    if(action==='u60-calendar'){
      if(focus?.clientId===scope.clientId&&focus?.role===scope.role)
        fail('ACTIVE_WORKOUT_NAVIGATION_FORBIDDEN');
      await load(scope);return;
    }
    // A read-only export neither opens an execution nor uses recovery keys.
    if(action==='u60-download-pdf'){
      if(scope.role!=='coach'||focus)fail('COACH_REQUIRED');
      const row=verifiedRow(payload.id,scope);
      if(!['confirmada','en_curso','completada'].includes(row.status))fail('DATE_SCOPE_CHANGED');
      const requestedGeneration=generation;
      const verified=await createOccurrencePrivateReader({enabled:true,transport,getAuthContext}).read({clientId:scope.clientId,occurrenceId:row.id});
      const latest=await authenticated();
      if(disposed||focus||generation!==requestedGeneration||roleScope(latest)!==roleScope(scope)||verifiedRow(row.id,latest)!==row)fail('ACTOR_CHANGED');
      // Resolve only the exercise names/measurement profiles needed by the
      // frozen prescription, including explicitly prescribed alternatives.
      const catalog=new Map();
      const include=id=>{if(typeof id==='string'&&!catalog.has(id)){const ex=getCatalogExercise(id);if(ex)catalog.set(id,ex);}};
      for(const block of verified.prescriptionSnapshot.blocks){
        if(block.type==='exercise'){include(block.exerciseId);include(block.alternativeId);}
        else for(const id of block.exerciseIds||[]){include(id);include(block.prescriptions?.[id]?.alternativeId);}
      }
      const model=buildDatedSessionPdfModel(verified,catalog,{row,clientId:scope.clientId});
      downloadSessionPdf(model,{scope:clockTarget});
      message='PDF preparado. Comprueba la descarga en tu dispositivo.';
      return;
    }
    if(!vault.isUnlocked())fail('OWNER_KEY_LOCKED');
    if(action==='u60-prev-period'||action==='u60-next-period'){
      if(focus)fail('ACTIVE_WORKOUT_NAVIGATION_FORBIDDEN');
      const before=calendarOffset;
      const next=before+(action==='u60-next-period'?1:-1);
      if(Math.abs(next)>24)fail('CALENDAR_OFFSET_INVALID');
      calendarOffset=next;
      try{await load(scope);}catch(error){calendarOffset=before;throw error;}
      return;
    }
    if(action==='u60-preview'){await previewDates(scope,payload);return;}
    if(action==='u60-retry-publish'){
      if(scope.role!=='coach')fail('COACH_REQUIRED');
      const id=uid(formValue(button,'u60Session'));
      if(!UUID.test(id)||!(await runtime.hasPendingDates({
        clientId:scope.clientId,sessionId:id,
      })))fail('NO_PENDING_BATCH');
      const receipt=await runtime.retryDates({clientId:scope.clientId,sessionId:id});
      if(receipt.kind!=='ack'||receipt.localRecoveryPending)
        fail('RECOVERY_REQUIRED');
      coachDraft=null;
      await load(scope);message='Programación pendiente reconciliada con su operación original.';
      return;
    }
    if(action==='u60-publish'){
      if(scope.role!=='coach'||!preview||preview.clientId!==scope.clientId||
        preview.roleScope!==roleScope(scope))fail('PREVIEW_REQUIRED');
      const pending=preview;
      if(!datedCoachPreviewMatchesForm(pending,{
        role:scope.role,clientId:scope.clientId,sessionId:payload.selectedSession,
        datesInput:payload.plannedDates,
      }))fail('PREVIEW_FORM_CHANGED');
      const source=(scope.state.collections?.sessions||[])
        .find(s=>uid(field(s,'id'))===pending.sessionId);
      if(!source||Number(field(source,'revision'))!==pending.revision)
        fail('PREVIEW_SOURCE_CHANGED');
      const response=await runtime.publishDates({
        operationId:cryptoImpl.randomUUID(),sessionId:pending.sessionId,
        clientId:scope.clientId,baseRevision:pending.revision,
        preview:pending.preview,confirmed:true,
        appointmentIdsByDate:pending.appointmentIdsByDate,
      });
      if(response.kind!=='ack'||response.localRecoveryPending)
        fail('RECOVERY_REQUIRED');
      preview=null;coachDraft=null;
      await load(scope);
      message='Fechas programadas por el servidor. Confirma cada fecha para que el Cliente pueda iniciarla.';
      return;
    }
    if(action==='u60-confirm'){
      if(scope.role!=='coach')fail('COACH_REQUIRED');
      const row=verifiedRow(payload.id,scope);
      if(row.status!=='planificada')fail('DATE_NOT_PLANNED');
      const command=buildOccurrenceScopedCommand({
        type:'OCURRENCIA_CONFIRMAR',operationId:cryptoImpl.randomUUID(),
        clientId:scope.clientId,occurrenceId:row.id,baseRevision:row.revision,
      });
      const receipt=await runtime.recovery.send(command);
      if(receipt.kind!=='ack'||receipt.localRecoveryPending)
        fail('RECOVERY_REQUIRED');
      await load(scope);
      message='Fecha confirmada por el servidor.';
      return;
    }
    if(action==='u60-retry-date'){
      if(scope.role!=='coach')fail('COACH_REQUIRED');
      const row=verifiedRow(payload.id,scope);
      if(!(await runtime.recovery.hasUncertain({
        clientId:scope.clientId,occurrenceId:row.id,
      })))fail('NO_PENDING_DATE_COMMAND');
      const response=await runtime.recovery.retryUncertain({
        clientId:scope.clientId,occurrenceId:row.id,
      });
      if(response.kind!=='ack'||response.localRecoveryPending)
        fail('RECOVERY_REQUIRED');
      await load(scope);message='Cambio pendiente reconciliado sin duplicar operación.';
      return;
    }
    if(action==='u60-cancel'){
      if(scope.role!=='coach')fail('COACH_REQUIRED');
      const row=verifiedRow(payload.id,scope);
      if(!['planificada','confirmada'].includes(row.status))
        fail('DATE_NOT_CANCELLABLE');
      const receipt=await runtime.recovery.send(buildOccurrenceScopedCommand({
        type:'OCURRENCIA_CANCELAR',operationId:cryptoImpl.randomUUID(),
        clientId:scope.clientId,occurrenceId:row.id,baseRevision:row.revision,
      }));
      if(receipt.kind!=='ack'||receipt.localRecoveryPending)
        fail('RECOVERY_REQUIRED');
      await load(scope);
      message='Fecha cancelada por el servidor sin borrar el historial.';
      return;
    }
    if(action==='u60-open'){
      const row=verifiedRow(payload.id,scope);
      if(!['confirmada','en_curso','completada','cancelada'].includes(row.status))
        fail('DATE_NOT_EXECUTABLE');
      if(scope.role!=='coach'){
        const autonomous=row.appointmentId===null&&row.appointmentStatus===null;
        const linked=Boolean(row.appointmentId)&&
          ['confirmada','cancelada','completada'].includes(row.appointmentStatus);
        if(!autonomous&&!linked)fail('APPOINTMENT_REQUIRED');
      }
      const target={clientId:scope.clientId,occurrenceId:row.id,role:scope.role};
      focus=target;
      // Paint an explicit, non-actionable loading state before asynchronous
      // private authorization, especially important on throttled phones.
      repaint();
      try{await runtime.openWorkout(target);}
      catch(error){
        // When the encrypted journal holds an uncertain remote command,
        // keep the exact date selected so the operator can reconcile it.
        const failedView=workoutView();
        if(!['pending-recovery','needs-refresh'].includes(failedView?.phase))focus=null;
        throw error;
      }
      message='Estado individual verificado mediante lectura privada.';
      return;
    }
    if(!focus||focus.clientId!==scope.clientId||focus.role!==scope.role)
      fail('WORKOUT_SCOPE_CHANGED');
    if(action==='u60-close'){
      if(runtime.workout.view().hasUncertain||
        runtime.workout.view().unsavedWork)fail('UNSAVED_WORKOUT');
      invalidateChangedWorkoutCalendar(workoutView());
      focus=null;message='Calendario disponible.';return;
    }
    if(action==='u60-save-close'){
      const active=runtime.workout.view();
      if(active.phase!=='active'||!['active','awaiting_feedback','paused'].includes(active.executionStatus)
        ||active.busy||active.hasUncertain)fail('RECOVERY_REQUIRED');
      if(active.unsavedWork){
        // Save through the SAME encrypted journal and real server CAS. Never
        // close from a speculative checkpoint or an uncertain server receipt.
        const receipt=await runtime.workout.save();
        if(receipt.phase!=='active'||receipt.hasUncertain||receipt.unsavedWork)
          fail('RECOVERY_REQUIRED');
        requireDatedWorkoutReceipt(receipt);
      }
      invalidateChangedWorkoutCalendar(workoutView());
      focus=null;message='Progreso confirmado en servidor.';return;
    }
    if(action==='u60-start'){
      const reply=await runtime.workout.start();
      if(reply.phase!=='active')fail('START_NOT_ACKNOWLEDGED');
      requireDatedWorkoutReceipt(reply);
      message='Inicio confirmado por el servidor.';
      return;
    }
    if(action==='u60-pause'){
      if(runtime.workout.view().executionStatus!=='active')fail('PAUSE_NOT_ACTIVE');
      const reply=await runtime.workout.pause();
      if(reply.phase!=='active'||reply.executionStatus!=='paused'||
        reply.hasUncertain||reply.unsavedWork)fail('RECOVERY_REQUIRED');
      requireDatedWorkoutReceipt(reply);
      message='Entrenamiento en pausa. Tu progreso está confirmado.';
      return;
    }
    if(action==='u60-resume'){
      if(runtime.workout.view().executionStatus!=='paused')fail('RESUME_NOT_PAUSED');
      const reply=await runtime.workout.resume();
      if(reply.phase!=='active'||reply.executionStatus!=='active'||
        reply.hasUncertain)fail('RECOVERY_REQUIRED');
      requireDatedWorkoutReceipt(reply);
      message='Entrenamiento reanudado y confirmado por el servidor.';
      return;
    }
    if(action==='u60-record'){
      // One encrypted CAS checkpoint for both the observed set and cursor.
      // Never leave a recorded set at an unadvanceable step after a crash.
      await runtime.workout.recordAndAdvance(payload.result);
      const receipt=await runtime.workout.save();
      requireDatedWorkoutReceipt(receipt);
      message='Serie registrada, siguiente paso y progreso confirmados.';
      return;
    }
    if(action==='u60-skip'){
      if(!payload.reason||payload.reason.length<3)fail('SKIP_REASON_REQUIRED');
      await runtime.workout.skip(payload.reason);
      const receipt=await runtime.workout.save();
      requireDatedWorkoutReceipt(receipt);
      message='Omisión con motivo guardada y confirmada.';
      return;
    }
    if(action==='u60-save'){
      const receipt=await runtime.workout.save();
      requireDatedWorkoutReceipt(receipt);
      message='Progreso confirmado en servidor.';
      return;
    }
    if(action==='u60-retry-complete'){
      if(runtime.workout.view().executionStatus!=='completed')
        fail('FEEDBACK_NOT_SAVED');
      const reply=await runtime.workout.complete();
      if(reply.phase!=='completed'||reply.hasUncertain)
        fail('COMPLETION_NOT_CONFIRMED');
      requireDatedWorkoutReceipt(reply,{phases:['completed']});
      message='Entrenamiento de esta fecha finalizado y confirmado.';
      return;
    }
    if(action==='u60-complete'){
      await runtime.workout.finish(payload.feedback);
      const receipt=await runtime.workout.complete();
      if(receipt.phase!=='completed'||receipt.hasUncertain)
        fail('COMPLETION_NOT_CONFIRMED');
      requireDatedWorkoutReceipt(receipt,{phases:['completed']});
      message='Entrenamiento de esta fecha finalizado y confirmado.';
      return;
    }
    if(action==='u60-reconcile'){
      const receipt=await runtime.workout.reconcile();
      requireDatedWorkoutReceipt(receipt,{phases:['ready','active','completed','cancelled'],allowUnsaved:true});
      message=receipt.unsavedWork?'Lectura privada actualizada.':'Operación original reconciliada y estado verificado.';
      return;
    }
    if(action==='u60-reopen'){
      await runtime.openWorkout(focus);
      message='Lectura privada actualizada.';
      return;
    }
    fail('UNKNOWN_ACTION');
  }
  function captureCoachDateDraft(panel,scope){
    const value=name=>String(panel?.querySelector?.('[name="'+name+'"]')?.value??'');
    coachDraft={
      roleScope:roleScope(scope),
      selectedSession:uid(value('u60Session')),
      datesInput:value('u60Dates').slice(0,1500),
      day:value('u60AddDate').slice(0,10),
      time:value('u60AddTime').slice(0,5),
    };
    // Editing a reviewed schedule never leaves a publishable stale snapshot.
    preview=null;
    const confirm=panel?.querySelector?.('[data-iberdates-action="u60-publish"]');
    if(confirm){
      confirm.disabled=true;
      confirm.setAttribute?.('aria-disabled','true');
    }
  }
  function activePlateContext(target){
    if(disposed||busy||!mounted||!vault.isUnlocked())return null;
    const panel=target?.closest?.('[data-strength-plate-tool]');
    if(!panel||!root.contains(panel)||!panel.closest?.('[data-u60-workout]'))return null;
    const scope=visibleOwner();
    const view=scope&&focus?.clientId===scope.clientId&&focus?.role===scope.role?workoutView():null;
    const key=datedPlateToolScope(view,scope?.role);
    return key?{panel,key}:null;
  }
  function rememberPlate({panel,key}){
    const snapshot=capturePlateToolState(panel.closest('[data-u60-workout]'));
    if(snapshot){plateSelection={key,snapshot};plateNode=panel;}
  }
  function restoreDatedPlateSelection(){
    if(!plateSelection||disposed||busy)return;
    const panel=root.querySelector?.('[data-u60-workout] [data-strength-plate-tool]');
    const current=activePlateContext(panel);
    if(!current||current.key!==plateSelection?.key){plateSelection=null;plateNode=null;return;}
    if(panel===plateNode)return;
    // Do not move focus from a newly chosen action during an external render.
    restorePlateToolState(panel.closest('[data-u60-workout]'),{...plateSelection.snapshot,focus:null});
    plateNode=panel;
  }
  function onCoachDateInput(event){
    const plateField=event?.target?.closest?.('[data-plate-field]');
    if(plateField?.hasAttribute?.('data-plate-field')&&plateField.closest?.('[data-u60-workout]')){
      const current=activePlateContext(plateField);
      if(current){
        const key=plateField.getAttribute('data-plate-field');
        // Browsers may emit both input and change on a select. Clear only
        // on the actual unit transition, not twice for the same selection.
        const previous=plateSelection?.key===current.key?plateSelection.snapshot.values.find(x=>x[0]==='unit')?.[1]:null;
        if(key==='unit'&&previous!==plateField.value)resetPlateToolWeights(current.panel);
        else clearPlateToolResult(current.panel);
        rememberPlate(current);
      }
      return;
    }
    if(event?.target?.name==='u60Rpe'&&!disposed){
      const panel=event.target.closest?.('[data-u60-panel]');
      if(panel&&root.contains(panel))syncDatedQuickRpe(panel);
      return;
    }
    if(!['u60Session','u60Dates','u60AddDate','u60AddTime']
      .includes(String(event?.target?.name||''))||disposed)return;
    const panel=event.target.closest?.('[data-u60-panel]');
    if(!panel||!root.contains(panel))return;
    const scope=visibleOwner();
    if(scope?.role!=='coach'||(productionReleased&&newStartsEnabled!==true))return;
    captureCoachDateDraft(panel,scope); // in-memory only, zero network/DB calls
  }
  async function onClick(event){
    const plateButton=event?.target?.closest?.('[data-plate-calculate]');
    if(plateButton?.hasAttribute?.('data-plate-calculate')&&plateButton.closest?.('[data-u60-workout]')){
      event.preventDefault?.();event.stopPropagation?.();
      const current=activePlateContext(plateButton);
      if(current&&!plateButton.disabled){calculatePlateTool(current.panel);rememberPlate(current);}
      return;
    }
    const mediaButton=event?.target?.closest?.('[data-exercise-media-mode]');
    if(mediaButton?.hasAttribute?.('data-exercise-media-mode')&&root.contains(mediaButton)&&!disposed){
      const panel=mediaButton.closest?.('[data-u60-workout]');
      const scope=visibleOwner();
      const view=scope&&focus?.clientId===scope.clientId&&focus?.role===scope.role?workoutView():null;
      const key=datedExerciseMediaScope(view,scope?.role);
      const mode=mediaButton.dataset?.exerciseMediaMode;
      if(panel&&key&&['image','video','both'].includes(mode)&&mediaButton.getAttribute?.('aria-pressed')==='true')mediaSelection={key,mode};
      return; // local preference, never an operation or network mutation
    }
    const addDateButton=event?.target?.closest?.('[data-u60-add-date]');
    if(addDateButton?.hasAttribute?.('data-u60-add-date')&&
      root.contains(addDateButton)&&!disposed&&!busy&&!addDateButton.disabled){
      event.preventDefault?.();
      event.stopPropagation?.();
      const scope=visibleOwner();
      if(scope?.role!=='coach'||(productionReleased===true&&newStartsEnabled!==true))
        return;
      const panel=addDateButton.closest?.('[data-u60-panel]');
      const datesField=panel?.querySelector?.('[name="u60Dates"]');
      const dayField=panel?.querySelector?.('[name="u60AddDate"]');
      const timeField=panel?.querySelector?.('[name="u60AddTime"]');
      const hint=panel?.querySelector?.('[data-u60-appointment-hint]');
      if(!datesField||!dayField||!timeField)return;
      try{
        const next=appendCoachDatedDateLine(datesField.value,dayField.value,timeField.value);
        datesField.value=next;
        dayField.value='';
        captureCoachDateDraft(panel,scope); // local draft + reviewed preview invalidation
        if(hint)hint.textContent='Fechas seleccionadas. Si no hay cita confirmada, se programarán como entrenamiento autónomo.';
      }catch(error){if(hint)hint.textContent=humanError(error);}
      return;
    }
    const appointmentButton=event?.target?.closest?.('[data-u60-use-appointments]');
    if(appointmentButton?.hasAttribute?.('data-u60-use-appointments')&&
      root.contains(appointmentButton)&&!disposed&&!busy&&!appointmentButton.disabled){
      event.preventDefault?.();
      event.stopPropagation?.();
      const scope=visibleOwner();
      if(scope?.role!=='coach')return;
      const panel=appointmentButton.closest?.('[data-u60-panel]');
      const sessionId=uid(panel?.querySelector?.('[name="u60Session"]')?.value);
      const datesField=panel?.querySelector?.('[name="u60Dates"]');
      const hint=panel?.querySelector?.('[data-u60-appointment-hint]');
      const message=value=>{if(hint)hint.textContent=value;};
      if(!datesField)return;
      if(String(datesField.value||'').trim()){
        message('Ya hay fechas escritas. Revísalas antes de reemplazarlas.');
        return;
      }
      const session=(scope.state.collections?.sessions||[]).find(row=>
        uid(field(row,'id'))===sessionId&&
        uid(field(row,'clientId','client_id'))===scope.clientId&&
        String(field(row,'status')||'').toLowerCase()==='disponible'&&
        field(row,'deliveryModality')==='guiada_en_app');
      if(!session)return;
      const dates=suggestedConfirmedDatedAppointments(
        scope.state.collections?.appointments||[],{
          clientId:scope.clientId,sessionId,
          durationMinutes:Number(field(session,'durationMinutes')),
        });
      if(!dates.length){
        message('No hay citas confirmadas compatibles para esta sesión.');
        return;
      }
      datesField.value=dates.join('\n');
      captureCoachDateDraft(panel,scope);
      message('Se han incorporado citas confirmadas. Revisa las fechas y verifica antes de publicar.');
      return; // Only local editing; server publication always needs preview.
    }
    const planButton=event?.target?.closest?.('[data-u60-copy-plan]');
    if(planButton?.hasAttribute?.('data-u60-copy-plan')&&
      root.contains(planButton)&&!disposed&&!busy&&!planButton.disabled){
      event.preventDefault?.();
      event.stopPropagation?.();
      const scope=visibleOwner();
      if(scope?.role!=='coach'||focus?.clientId!==scope.clientId||
        focus.role!==scope.role)return;
      const view=workoutView();
      if(view?.phase!=='active'||view.executionStatus!=='active')return;
      const panel=planButton.closest?.('[data-u60-panel]');
      applyPlannedDatedSetDraft(view.currentStep,panel);
      return; // no automatic save, sync, RPE or DOM rebuild
    }
    // A manual, local Coach shortcut. It never sends a command, records an
    // observation autonomously, or rebuilds the active input surface.
    const quick=event?.target?.closest?.('[data-u60-quick-rpe]');
    const chosen=Number(quick?.getAttribute?.('data-u60-quick-rpe'));
    // A non-shortcut element (including a delegated action with a generic
    // closest() test shim) must still reach the original action handler.
    if(quick&&[6,7,8,9,10].includes(chosen)&&
      root.contains(quick)&&!disposed&&!busy&&!quick.disabled){
      event.preventDefault?.();
      event.stopPropagation?.();
      const panel=quick.closest?.('[data-u60-panel]');
      const input=panel?.querySelector?.('[name="u60Rpe"]');
      if(!input)return;
      input.value=String(chosen);
      syncDatedQuickRpe(panel);
      return;
    }
    const button=event?.target?.closest?.('[data-iberdates-action]');
    if(!button||!root.contains(button)||disposed)return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if(busy||button.disabled)return;
    const action=button.getAttribute('data-iberdates-action');
    // Do not repaint unsubmitted inputs while exiting the active workout.
    if(['u60-close','u60-save-close','u60-pause'].includes(action)){
      const panel=button.closest?.('[data-u60-panel]');
      if(datedHasUnsubmittedInputs(panel)){
        const warning=panel?.querySelector?.('[data-u60-input-warning]');
        if(warning){
          warning.hidden=false;
          warning.textContent='Hay datos escritos sin registrar. Confirma la serie o el feedback antes de salir.';
        }
        return;
      }
    }
    const draftInputs=captureDatedUnsubmittedFields(
      button.closest?.('[data-u60-panel]'));
    const originalDraftScope=draftScopeSignature();
    let failed=false;
    let payload={phrase:''};
    busy=true;failure='';message='';
    const actionGeneration=generation,actionScopeKey=visibleScopeKey;
    try{
      // Validate/capture BEFORE rebuilding the DOM, including sport-specific
      // units, recovery secret and closeout. Even invalid input must be caught.
      const planning=action==='u60-preview'||action==='u60-publish';
      payload={id:button.dataset?.u60Id,
        selectedSession:planning?formValue(button,'u60Session'):'',
        plannedDates:planning?formValue(button,'u60Dates'):'',
        phrase:action==='u60-unlock'?formValue(button,'u60Phrase'):'',
        result:action==='u60-record'?readResult(button):null,
        reason:action==='u60-skip'?formValue(button,'u60SkipReason'):'',
        feedback:action==='u60-complete'?{
          sessionRpe:formValue(button,'u60FinalRpe'),
          comment:formValue(button,'u60FinalComment'),
          pain:button.closest('[data-u60-panel]')?.querySelector('[name="u60Pain"]')?.checked===true,
          painNotes:formValue(button,'u60PainNotes'),
        }:null,
      };
      // Keep the detached form reference alive for preview, but clear the
      // password field before any asynchronous authorization/crypto step.
      if(action==='u60-unlock'){
        const field=button.closest('[data-u60-panel]')?.querySelector('[name="u60Phrase"]');
        if(field)field.value='';
      }
      repaint();
      await perform(action,button,payload);
    }catch(error){failed=true;failure=humanError(error);}
    finally{
      payload.phrase='';busy=false;visibleOwner();
      // Never surface a previous client's asynchronous status in this workspace.
      if(generation!==actionGeneration){
        message='';
        // An ABA return to the original workspace warrants a generic retry
        // notice, never a success or details from the invalidated operation.
        failure=visibleScopeKey===actionScopeKey&&actionScopeKey
          ?humanError(new Error('ACTOR_CHANGED')):'';
      }
      repaint();
      // No cross-owner, stale-step or uncertain-write drafts, and never a
      // recovery phrase. Only restore editable fields after a failed action.
      if(failed&&!disposed&&originalDraftScope===draftScopeSignature())
        restoreDatedUnsubmittedFields(
          root.querySelector?.('[data-u60-panel]'),draftInputs);
    }
  }
  function stopClock(){
    if(ticker!==null)clockTarget.clearInterval?.(ticker);
    ticker=null;
  }
  function tick(){
    if(!mounted||disposed||!focus||visibilityTarget?.visibilityState==='hidden'){
      stopClock();return false;
    }
    const running=syncDatedClockNode(root.querySelector?.('[data-u60-clock-start]'));
    if(!running)stopClock();
    return running;
  }
  function syncClock(event){
    if(event?.type==='m26:shell-rendered')restoreDatedPlateSelection();
    // Shell-rendered and foreground events re-read the current DOM. No
    // polling while idle, hidden or paused, and no server call or mutation.
    if(tick()&&ticker===null&&typeof clockTarget.setInterval==='function')
      ticker=clockTarget.setInterval(tick,1000);
  }
  function mount(){
    if(disposed)fail('DESTROYED');
    if(mounted)return;
    // Establish the visible role/client before any delegated form validation
    // so first-action errors are not lost to a later scope initialization.
    visibleOwner();
    mounted=true;root.addEventListener('click',onClick);
    root.addEventListener('input',onCoachDateInput);
    root.addEventListener('change',onCoachDateInput);
    root.addEventListener('m26:shell-rendered',syncClock);
    visibilityTarget?.addEventListener?.('visibilitychange',syncClock);
    clockTarget.addEventListener?.('pageshow',syncClock);
    clockTarget.addEventListener?.('pagehide',stopClock);
    syncClock();
  }
  function destroy(){
    if(disposed)return;
    disposed=true;generation++;mounted=false;
    stopClock();
    root.removeEventListener('m26:shell-rendered',syncClock);
    visibilityTarget?.removeEventListener?.('visibilitychange',syncClock);
    clockTarget.removeEventListener?.('pageshow',syncClock);
    clockTarget.removeEventListener?.('pagehide',stopClock);
    root.removeEventListener('click',onClick);
    root.removeEventListener('input',onCoachDateInput);
    root.removeEventListener('change',onCoachDateInput);
    vault.destroy();persistence.close();
    rows=[];preview=null;coachDraft=null;focus=null;mediaSelection=null;plateSelection=null;plateNode=null;
  }
  return Object.freeze({enabled:true,mount,destroy,renderPanel,hasBlockingWorkout,verifySessionRetirement});
}
