import {parseCivilDate,reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {evidenceNumber,observedSet,observedLoadKg} from '../domain/evidence-signal.js';
import {confirmedSessionExecutionsForClient,sessionExecutionCompletionDate,sessionExecutionId} from '../domain/session-execution-truth.js';
import {recordsForClient} from '../modules/domain-selectors.js';
import {normalizeAppointmentStatus} from '../domain/appointment.js';
import {readGoalMeasurement,GOAL_UNITS} from './goal-measurement.js';
import {buildGoalMeasurementReview,goalReviewText} from './goal-review.js';
const unwrap=x=>x?.body&&typeof x.body==='object'&&!Array.isArray(x.body)?{...x,...x.body}:x||{};
const val=(x,...fields)=>fields.map(k=>x?.[k]).find(v=>v!==null&&v!==undefined&&v!=='')??null;
const scopes=x=>[x,x?.body].filter(v=>v&&typeof v==='object'&&!Array.isArray(v));
const declared=(rows,keys)=>rows.flatMap(row=>keys.map(k=>row?.[k])).filter(v=>v!==null&&v!==undefined&&v!=='');
function consistentEvidence(rows,keys,normalize){
  const values=declared(rows,keys).map(normalize);
  return values.length&&values[0]!==null&&values.every(v=>v===values[0])?values[0]:null;
}
const measured=(rows,keys,options)=>consistentEvidence(rows,keys,v=>evidenceNumber(typeof v==='string'?v.trim().replace(',','.'):v,options));
const dayMs=iso=>{const d=parseCivilDate(iso);return d?Date.UTC(d.year,d.month-1,d.day):null;};
const isoOf=x=>reportCivilDate(x);
const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const fmt=(n,{decimals=0}={})=>n===null||!Number.isFinite(n)?'—':new Intl.NumberFormat('es-CL',{maximumFractionDigits:decimals}).format(n);
function volumeOf(execution){
  const record=unwrap(execution);
  // A results array or an explicitly skipped set is not a verified measured set.
  const rows=record.results&&typeof record.results==='object'&&!Array.isArray(record.results)
    ?Object.values(record.results):[];
  let known=0,valid=0,observed=0;
  for(const row of rows){
    if(!observedSet(row))continue;
    observed+=1;
    const reps=measured([row],['reps','actualReps','actual_reps','repeticiones'],{min:0,max:10000,integer:true});
    const kg=observedLoadKg(row);
    if(reps!==null&&kg!==null){known+=kg*reps;valid+=1;}
  }
  // Coverage is of observed result rows, not the original prescribed series.
  return {kgReps:known,sets:valid,observedSets:observed};
}
function recordId(x){return String(val(unwrap(x),'id','entityId','entity_id')||'').trim();}
function appointmentDate(x){return val(unwrap(x),'startAt','start_at','scheduledAt','scheduled_at');}
// Select one revision for each booking before filtering by status or week.
// Equal-revision contradictions must not silently count in either week.
function currentPeriodAppointments(rows,clientId){
  const entries=new Map();
  for(const row of rows){
    const data=unwrap(row),id=recordId(row);
    const owners=[row,row?.body].filter(Boolean).flatMap(x=>['clientId','client_id','clienteId','cliente_id'].map(k=>x[k])).filter(v=>v!=null&&v!=='');
    if(!id||!owners.length||owners.some(v=>String(v)!==clientId))continue;
    const revision=evidenceNumber(val(data,'revision','remoteRevision','remote_revision'),{min:0,integer:true})??0;
    const date=isoOf(appointmentDate(row));
    const status=normalizeAppointmentStatus(val(data,'status','estado'));
    const signature=JSON.stringify([date,status]);
    const prev=entries.get(id);
    if(!prev||revision>prev.revision)entries.set(id,{id,date,status,revision,signature,conflict:false});
    else if(revision===prev.revision&&signature!==prev.signature)prev.conflict=true;
  }
  return [...entries.values()].filter(x=>!x.conflict&&x.status==='confirmada'&&x.date);
}
export function buildPeriodizationSnapshot(state,clientId,{cycle,now=new Date()}={}){
  const safeId=String(clientId||'').trim(),c=unwrap(cycle);
  const cycleRows=scopes(cycle);
  const owners=declared(cycleRows,['clientId','client_id','clienteId','cliente_id']);
  if(!safeId||!owners.length||owners.some(v=>typeof v!=='string'||v!==safeId))return null;
  const today=isoOf(now);
  if(!today)return null;
  const weeklyFrequency=consistentEvidence(cycleRows,['weeklyFrequency','weekly_frequency'],v=>evidenceNumber(v,{min:1,max:14,integer:true}));
  const civilBoundary=v=>typeof v==='string'?dayMs(v.slice(0,10)):null;
  const start=consistentEvidence(cycleRows,['startDate','start_date'],civilBoundary);
  const end=consistentEvidence(cycleRows,['endDate','end_date'],civilBoundary);
  if(start===null||end===null||end<start)return null;
  const span=Math.ceil((end-start+86400000)/604800000);
  if(span<1||span>104)return null;
  const weeks=Array.from({length:span},(_,i)=>({
    index:i+1,start:new Date(start+i*604800000).toISOString().slice(0,10),
    end:new Date(Math.min(end,start+(i+1)*604800000-86400000)).toISOString().slice(0,10),
    scheduledIds:new Set(),executedIds:new Set(),rpes:[],volumes:[],knownSets:0,observedSets:0,
  }));
  const weekOf=date=>{const ms=dayMs(date);if(ms===null||ms<start||ms>end)return null;return weeks[Math.floor((ms-start)/604800000)]??null;};
  for(const appointment of currentPeriodAppointments(recordsForClient(state,'appointments',safeId),safeId)){
    const w=weekOf(appointment.date);
    if(w)w.scheduledIds.add(appointment.id);
  }
  for(const execution of confirmedSessionExecutionsForClient(state,safeId,{requireDate:false})){
    const item=unwrap(execution),id=sessionExecutionId(item),completedAt=sessionExecutionCompletionDate(item),date=reportCivilDate(completedAt),w=weekOf(date);
    if(!isWithinCivilPeriod(completedAt,'0001-01-01',today,now))continue;
    if(!w||!id||w.executedIds.has(id))continue;
    w.executedIds.add(id);
    const rpe=measured(scopes(execution).map(row=>row.feedback),['sessionRpe','session_rpe'],{min:1,max:10});
    if(rpe!==null)w.rpes.push(rpe);
    const volume=volumeOf(item);
    w.observedSets+=volume.observedSets;
    if(volume.sets){w.volumes.push(volume.kgReps);w.knownSets+=volume.sets;}
  }
  const finalized=weeks.map(w=>Object.freeze({
    index:w.index,start:w.start,end:w.end,
    phase:w.start>today?'future':w.end<today?'elapsed':'current',
    // A partial calendar week has no invented fractional target.
    agreedFrequency:dayMs(w.end)-dayMs(w.start)===6*86400000?weeklyFrequency:null,
    scheduled:w.scheduledIds.size,completed:w.executedIds.size,
    rpe:w.rpes.length?Math.round(w.rpes.reduce((a,b)=>a+b,0)/w.rpes.length*10)/10:null,
    rpeSamples:w.rpes.length,
    strengthVolume:w.knownSets?Math.round(w.volumes.reduce((a,b)=>a+b,0)):null,
    strengthSets:w.knownSets,
    observedSets:w.observedSets,
    strengthCoverage:w.knownSets===0?'missing':w.knownSets===w.observedSets?'all-observed-rows':'partial',
  }));
  const blocks=[];
  for(let i=0;i<finalized.length;i+=4){
    const group=finalized.slice(i,i+4);
    blocks.push(Object.freeze({
      index:blocks.length+1,start:group[0].start,end:group.at(-1).end,
      weeks:Object.freeze(group),
      scheduled:group.reduce((n,w)=>n+w.scheduled,0),
      completed:group.reduce((n,w)=>n+w.completed,0),
    }));
  }
  const week=weekOf(today)?.index??null;
  return Object.freeze({
    clientId:safeId,cycleName:String(val(c,'name','nombre')||'Ciclo de entrenamiento').slice(0,120),
    goal:String(val(c,'goal','objetivo')||'').slice(0,500),start:new Date(start).toISOString().slice(0,10),
    end:new Date(end).toISOString().slice(0,10),currentWeek:week,
    weeklyFrequency,
    goalMeasurement:readGoalMeasurement(cycle,{clientId:safeId,now}),
    goalReview:buildGoalMeasurementReview(state,safeId,cycle,{now}),
    weeks:Object.freeze(finalized),blocks:Object.freeze(blocks),
    completed:finalized.reduce((n,w)=>n+w.completed,0),
    scheduled:finalized.reduce((n,w)=>n+w.scheduled,0),
    evidence:'confirmed-only',chartMetric:'completedExecutions',
  });
}
function renderMeasurableGoalSummary(goal){
  if(!goal||!Object.hasOwn(GOAL_UNITS,goal.unit))return '';
  const unit=GOAL_UNITS[goal.unit];
  return '<div class="m28-cycle-goal" data-m26-measurable-goal-summary><strong>'+escape(goal.metric)+'</strong>'
    +'<p>'+escape(String(goal.baseline)+' '+unit)+' · '+escape(goal.baselineDate)+' → '+escape(String(goal.target)+' '+unit)+'</p>'
    +'<p>'+escape(goal.direction==='increase'?'Aumentar':'Reducir')+' · '+escape('Plazo: '+goal.deadline)+'</p>'
    +'<p>'+escape('Protocolo: '+goal.protocol)+'</p><small>Línea base declarada. Logro pendiente de revisión profesional.</small></div>';
}
function renderGoalReview(review){
  const text=goalReviewText(review);
  return text?'<p class="m26-data-footnote" data-m26-goal-review>'+escape(text)+'</p>':'';
}
/** A client goal is a confirmed coaching intention, never a calculated achievement. */
export function renderClientCycleGoal(snapshot){
  if(!snapshot||typeof snapshot!=='object')return '';
  const title=String(snapshot.goal||'').trim();
  if(!title||!snapshot.clientId)return '';
  const week=Number.isInteger(snapshot.currentWeek)&&snapshot.currentWeek>0
    ?'Semana '+snapshot.currentWeek+' de '+snapshot.weeks.length
    :'Periodo del ciclo: '+snapshot.start+' — '+snapshot.end;
  return '<section class="m26-panel m26-client-cycle-goal" data-m26-client-cycle-goal aria-label="Objetivo acordado del ciclo">'
    +'<div class="m26-panel-heading"><div><p class="m26-eyebrow">Tu objetivo actual</p><h2>'+escape(title)+'</h2></div></div>'
    +'<p>'+escape(snapshot.cycleName)+' · '+escape(week)+'</p>'
    +renderMeasurableGoalSummary(snapshot.goalMeasurement)
    +renderGoalReview(snapshot.goalReview)
    +'<small>Objetivo acordado con tu entrenador. El progreso se evalúa con sesiones y mediciones confirmadas; no se supone alcanzado por el paso del tiempo.</small>'
    +'<div class="m26-inline-actions"><button type="button" data-m26-area="planificacion">Ver mi planificación</button></div>'
    +'</section>';
}
export function renderPeriodizationBoard(snapshot,{role='coach',compact=false}={}){
  if(!snapshot)return '';
  const coach=['coach','admin'].includes(String(role||'').trim().toLowerCase());
  const max=Math.max(1,...snapshot.weeks.map(w=>w.completed));
  const bars=snapshot.weeks.map(w=>'<div class="m28-week'+(w.phase==='future'?' is-future':w.phase==='current'?' is-current':'')+'" aria-label="Semana '+w.index+': '+(w.phase==='future'?'Pendiente de comenzar':w.completed+' sesiones confirmadas')+'; '+w.scheduled+' citas confirmadas">'
    +'<span class="m28-week-bar m28-week-bar-level-'+Math.max(0,Math.min(10,Math.round(10*w.completed/max)))+'" aria-hidden="true"></span>'
    +'<small>'+w.index+'</small></div>').join('');
  const parts=snapshot.blocks.map(b=>'<div class="m28-block"><strong>Bloque '+b.index+'</strong>'
    +'<span>'+escape(b.start)+' — '+escape(b.end)+'</span>'
    +'<small>'+b.completed+' sesiones realizadas · '+b.scheduled+' citas confirmadas</small></div>').join('');
  const weekly=snapshot.currentWeek?snapshot.weeks[snapshot.currentWeek-1]:null;
  const selected=weekly?'<span>Semana actual '+weekly.index+' de '+snapshot.weeks.length+'</span>'
    :'<span>Fuera de las fechas del ciclo</span>';
  const totals='<div class="m28-period-stats"><span><strong>'+fmt(snapshot.completed)+'</strong> sesiones realizadas</span>'
    +'<span><strong>'+fmt(snapshot.scheduled)+'</strong> citas confirmadas</span>'
    +'<span><strong>'+snapshot.weeks.length+'</strong> semanas</span></div>';
  const frequency=Number.isSafeInteger(snapshot.weeklyFrequency)
    ?'<p class="m28-frequency"><strong>Frecuencia acordada:</strong> '+fmt(snapshot.weeklyFrequency)+' / semana'
      +(weekly&&Number.isSafeInteger(weekly.agreedFrequency)?'<span>'+fmt(weekly.completed)+' sesiones confirmadas esta semana</span>':'')+'</p>':'';
  const actions=coach&&!compact?'<div class="m26-inline-actions"><button type="button" data-m26-area="sesion">Preparar sesión</button><button type="button" data-m26-area="agenda">Asignar en agenda</button><button type="button" data-m26-area="progreso">Ver evolución</button></div>':'';
  const overview=compact?'':'<div class="m28-block-grid">'+parts+'</div>';
  const detailed=coach&&!compact?'<details class="m28-period-week-detail"><summary>Cargas y RPE por semana · evidencias confirmadas</summary>'
    +'<div class="m28-week-rows">'+snapshot.weeks.map(w=>'<div><strong>S'+w.index+'</strong><span>'+(w.phase==='future'?'Pendiente de comenzar':w.completed+' sesiones')+'</span>'
      +'<span>RPE '+(w.rpe===null?'—':fmt(w.rpe,{decimals:1}))+'<small>'+ (Number.isSafeInteger(w.rpeSamples)&&w.completed>0?' · '+fmt(w.rpeSamples)+' de '+fmt(w.completed)+' sesiones con RPE':'')+'</small></span>'
      +'<span>Volumen registrado '+(w.strengthVolume===null?'Sin kg verificables':fmt(w.strengthVolume)+' kg·rep'+(w.strengthCoverage==='partial'?' (parcial)':''))+'<small> · '+ (Number.isSafeInteger(w.observedSets)&&w.observedSets>0?fmt(w.strengthSets)+' de '+fmt(w.observedSets)+' registros con kg y repeticiones':'Sin registros de series medidos')+'</small></span></div>').join('')+'</div></details>':'';
  return '<section class="m26-panel m28-periodization" data-m28-periodization aria-label="Periodización del ciclo">'
    +'<div class="m26-panel-heading"><div><p class="m26-eyebrow">Planificación por bloques</p><h2>'+escape(snapshot.cycleName)+'</h2>'
    +'<p>'+escape(snapshot.start)+' — '+escape(snapshot.end)+' · '+selected+'</p></div></div>'
    +(snapshot.goal?'<p class="m28-cycle-goal"><strong>Objetivo acordado:</strong> '+escape(snapshot.goal)+'</p>':'')
    +renderMeasurableGoalSummary(snapshot.goalMeasurement)
    +renderGoalReview(snapshot.goalReview)
    +totals+frequency+'<div class="m28-week-chart" role="img" aria-label="Sesiones terminadas y confirmadas por semana">'
    +bars+'</div><p class="m26-data-footnote">Cada bloque contiene hasta cuatro semanas desde el inicio del ciclo. Barras: sesiones ejecutadas y confirmadas, no carga fisiológica. Las semanas futuras se muestran con trazo discontinuo; la frecuencia acordada no es una tasa de adherencia. Citas y ejecuciones son conteos independientes dentro de las fechas del ciclo, no una atribución a la prescripción. El volumen suma únicamente registros con kg y repeticiones verificables; no equivale a la carga externa total ni permite comparar bases de carga distintas.</p>'
    +overview+detailed+actions+'</section>';
}
