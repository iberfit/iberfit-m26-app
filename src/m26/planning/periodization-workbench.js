import {parseCivilDate,reportCivilDate,isWithinCivilPeriod} from '../domain/civil-date.js';
import {evidenceNumber,observedSet,observedLoadKg} from '../domain/evidence-signal.js';
import {confirmedSessionExecutionsForClient,sessionExecutionCompletionDate,sessionExecutionId} from '../domain/session-execution-truth.js';
import {recordsForClient} from '../modules/domain-selectors.js';
import {normalizeAppointmentStatus} from '../domain/appointment.js';
import {readGoalMeasurement,GOAL_UNITS} from './goal-measurement.js';
import {buildGoalMeasurementReview,goalReviewText} from './goal-review.js';
import {buildReportCycleObjective} from '../workflows/report-cycle-objective.js';
import {cycleCivilDate} from '../workflows/planning-workflow.js';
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
function bookingInstant(value){
  if(typeof value!=='string')return null;
  const day=reportCivilDate(value);
  if(!day)return null;
  if(parseCivilDate(value))return day;
  const ms=Date.parse(value);
  return Number.isFinite(ms)?new Date(ms).toISOString():null;
}
// Resolve the exact current revision before filtering by status or week.
// Ambiguous aliases, including a malformed revision, cannot certify a booking.
function currentPeriodAppointments(rows,clientId){
  const entries=new Map(),ambiguous=new Set();
  for(const row of rows){
    const source=scopes(row);
    const ids=declared(source,['id','entityId','entity_id']);
    const id=consistentEvidence(source,['id','entityId','entity_id'],v=>typeof v==='string'&&v.trim()?v.trim():null);
    const owners=declared(source,['clientId','client_id','clienteId','cliente_id']);
    if(!owners.length||!owners.includes(clientId))continue;
    if(!id||owners.some(v=>v!==clientId)){
      for(const candidate of ids)if(typeof candidate==='string'&&candidate.trim())ambiguous.add(candidate.trim());
      continue;
    }
    const revisions=declared(source,['revision','remoteRevision','remote_revision']);
    const revision=revisions.length?consistentEvidence(source,['revision','remoteRevision','remote_revision'],v=>evidenceNumber(v,{min:0,integer:true})):0;
    if(revision===null){ambiguous.add(id);continue;}
    const instant=consistentEvidence(source,['startAt','start_at','scheduledAt','scheduled_at'],bookingInstant);
    const date=isoOf(instant);
    const status=consistentEvidence(source,['status','estado'],normalizeAppointmentStatus);
    const signature=JSON.stringify([instant,status]);
    const prev=entries.get(id);
    const conflict=!date||!status;
    if(!prev||revision>prev.revision)entries.set(id,{id,date,status,revision,signature,conflict});
    else if(revision===prev.revision&&(conflict||signature!==prev.signature))prev.conflict=true;
  }
  return [...entries.values()].filter(x=>!ambiguous.has(x.id)&&!x.conflict&&x.status==='confirmada'&&x.date);
}
export function buildPeriodizationSnapshot(state,clientId,{cycle,now=new Date()}={}){
  const safeId=String(clientId||'').trim(),c=unwrap(cycle);
  const cycleRows=scopes(cycle);
  const owners=declared(cycleRows,['clientId','client_id','clienteId','cliente_id']);
  if(!safeId||!owners.length||owners.some(v=>typeof v!=='string'||v!==safeId))return null;
  const today=isoOf(now);
  if(!today)return null;
  const weeklyFrequency=consistentEvidence(cycleRows,['weeklyFrequency','weekly_frequency'],v=>evidenceNumber(v,{min:1,max:14,integer:true}));
  // Match cycle validation, including historical ISO timestamps and Date values.
  const civilBoundary=cycleCivilDate;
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
  // Share the existing report review, never infer cycle attribution from the
  // date-only chart. The Client projection deliberately omits private lineage.
  const objective=state?.identity?.role!=='client'&&weeklyFrequency!==null&&week!==null
    ?buildReportCycleObjective(state,safeId,{start:new Date(start).toISOString().slice(0,10),end:today,now,expectedCycle:cycle}):null;
  return Object.freeze({
    clientId:safeId,asOfLocalDate:today,cycleName:String(val(c,'name','nombre')||'Ciclo de entrenamiento').slice(0,120),
    goal:String(val(c,'goal','objetivo')||'').slice(0,500),start:new Date(start).toISOString().slice(0,10),
    end:new Date(end).toISOString().slice(0,10),currentWeek:week,
    weeklyFrequency,frequencyReview:objective?.frequencyReview??null,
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
    +(Number.isSafeInteger(snapshot.weeklyFrequency)&&snapshot.weeklyFrequency>=1&&snapshot.weeklyFrequency<=14?'<p class="m28-frequency"><strong>Frecuencia acordada:</strong> '+fmt(snapshot.weeklyFrequency)+' / semana</p>':'')
    +'<small>Objetivo acordado con tu entrenador. El progreso se evalúa con sesiones y mediciones confirmadas; no se supone alcanzado por el paso del tiempo.</small>'
    +'<div class="m26-inline-actions"><button type="button" data-m26-area="planificacion">Ver mi planificación</button></div>'
    +'</section>';
}
// Use the already authorized dated-workout projection, never count raw occurrences
// or manufacture a booking for an autonomous session. A partial/ambiguous
// projection is not zero, and cannot establish complete calendar coverage.
function datedWeekCounts(snapshot,decision){
  if(decision?.schema!=='iberfit.training360.decision.v1'||decision.clientId!==snapshot.clientId||
    decision.asOfLocalDate!==snapshot.asOfLocalDate||decision.summary?.insufficientEvidence!==false||!Array.isArray(decision.days))return null;
  const counts=new Map(),seen=new Set();
  let total=0;
  for(const day of decision.days){
    if(typeof day?.date!=='string'||parseCivilDate(day.date)?.iso!==day.date||counts.has(day.date)||!Array.isArray(day.items)||!day.items.length)return null;
    let confirmed=0;
    for(const item of day.items){
      if(typeof item?.id!=='string'||!item.id||seen.has(item.id)||item.localDate!==day.date||item.visible!==true||
        !['planificada','confirmada','en_curso','completada','cancelada'].includes(item.status)||typeof item.canRequestStartHint!=='boolean'||
        (item.canRequestStartHint&&item.status!=='confirmada'))return null;
      seen.add(item.id);total+=1;
      if(item.status==='confirmada'&&item.canRequestStartHint===true)confirmed+=1;
    }
    counts.set(day.date,confirmed);
  }
  if(total!==decision.summary.scheduledDates)return null;
  return counts;
}
// Keep the weekly total intact; the breakdown is not another workload or
// adherence metric. Dates without a positive observation are not rest days.
function renderDatedWeekDetail(entries,week,today){
  if(entries===null)return '';
  const previous=entries.reduce((n,[date,value])=>n+(date<today?value:0),0);
  const todayCount=entries.find(([date])=>date===today)?.[1]??0;
  const upcoming=entries.reduce((n,[date,value])=>n+(date>today?value:0),0);
  const row=(key,label,value)=>'<div><dt>'+label+'</dt><dd data-m28-dated-'+key+'>'+fmt(value)+'</dd></div>';
  const breakdown='<dl class="m28-dated-breakdown">'+(week.phase==='current'?row('previous','Fechas anteriores por revisar',previous)+row('today','Fechas de hoy',todayCount):'')+row('upcoming','Próximas fechas',upcoming)+'</dl>';
  const days=entries.filter(([,value])=>value>0);
  return breakdown+(days.length?'<details class="m28-dated-days"><summary>Detalle por fecha</summary><dl>'+days.map(([date,value])=>'<div data-m28-dated-day="'+escape(date)+'"><dt><time datetime="'+escape(date)+'">'+escape(date)+'</time></dt><dd>'+fmt(value)+'</dd></div>').join('')+'</dl></details>':'<p class="m26-data-footnote">Sin fechas guiadas visibles para revisar.</p>');
}
function renderWeeklyPlanningReview(snapshot,counts){
  const current=snapshot.weeks.findIndex(w=>w.phase==='current');
  const first=current>=0?current:snapshot.weeks.findIndex(w=>w.phase==='future');
  if(first<0)return '';
  const rows=snapshot.weeks.slice(first,first+2).map((week,i)=>{
    const entries=counts===null?null:[...counts].filter(([date])=>date>=week.start&&date<=week.end).sort(([a],[b])=>a.localeCompare(b));
    const confirmed=entries===null?null:entries.reduce((n,[,value])=>n+value,0);
    const title=week.phase==='current'?'Semana actual':i===0?'Próxima semana del ciclo':'Semana siguiente';
    const frequency=Number.isSafeInteger(week.agreedFrequency)
      ?'<p><span>Frecuencia acordada:</span> <strong>'+fmt(week.agreedFrequency)+'</strong></p>'
      :'<p class="m26-data-footnote">'+(dayMs(week.end)-dayMs(week.start)!==6*86400000?'Semana parcial: sin objetivo semanal calculado.':'Frecuencia semanal sin definir.')+'</p>';
    return '<section class="m28-week-review" data-m28-week-review="'+week.index+'"><h3><span>'+title+'</span> · '+week.index+'</h3><p class="m28-week-review-dates">'+escape(week.start)+' — '+escape(week.end)+'</p>'
      +frequency+'<dl><div><dt>Citas confirmadas visibles</dt><dd>'+fmt(week.scheduled)+'</dd></div>'
      +'<div><dt>Sesiones realizadas y confirmadas</dt><dd>'+fmt(week.completed)+'</dd></div>'
      +(confirmed===null?'<div><dt>Fechas de entrenamiento sin evidencia suficiente</dt><dd>—</dd></div>':'<div><dt>Fechas guiadas confirmadas sin ejecución vinculada</dt><dd data-m28-dated-confirmed>'+fmt(confirmed)+'</dd></div>')+'</dl>'+renderDatedWeekDetail(entries,week,snapshot.asOfLocalDate)+'</section>';
  }).join('');
  return '<section class="m28-week-review-group" aria-label="Revisión semanal"><h3>Revisión semanal</h3><div class="m28-week-review-grid">'+rows+'</div><p class="m26-data-footnote">No se suman las citas, fechas guiadas y ejecuciones: pueden corresponder al mismo entrenamiento. Son registros visibles, no una garantía de cobertura ni una tasa de adherencia.</p>'+(counts!==null?'<p class="m26-data-footnote">Se muestran solo fechas con entrenamientos guiados confirmados sin ejecución vinculada. Una fecha anterior requiere revisión, no demuestra una ausencia.</p><p class="m26-data-footnote">Cada entrenamiento cuenta una vez, incluso si comparte día.</p>':'')+'</section>';
}
// Calendar blocks are a review aid, not editable or prescribed mesocycles.
// Reuse the existing reconciled counts and never infer attendance from dates.
function renderCoachBlockReview(snapshot,counts){
  const today=snapshot.asOfLocalDate;
  const current=snapshot.blocks.find(b=>b.start<=today&&today<=b.end);
  const next=snapshot.blocks.find(b=>b.start>today);
  const last=snapshot.blocks.at(-1);
  if(!last||dayMs(today)===null)return '';
  const summary=(block,heading,active=false)=>{
    const days=dayMs(block.end)-dayMs(block.start);
    const partial=days!==27*86400000;
    const count=counts===null?null:[...counts].reduce((n,[date,value])=>n+(date>=block.start&&date<=block.end&&date>=today?value:0),0);
    const currentWeek=active?block.weeks.find(w=>w.phase==='current'):null;
    const position=currentWeek?'<div><dt>Semana dentro del bloque</dt><dd>'+fmt(block.weeks.indexOf(currentWeek)+1)+' / '+fmt(block.weeks.length)+'</dd></div>':'';
    const remaining=active?'<div><dt>Días hasta el cierre del bloque</dt><dd>'+fmt((dayMs(block.end)-dayMs(today))/86400000)+'</dd></div>':'';
    return '<section class="m28-week-review m28-block-review" data-m28-block-review="'+block.index+'"'+(active?' aria-current="true"':'')+'><h3>'+heading+' · '+fmt(block.index)+'</h3><p class="m28-week-review-dates"><time datetime="'+escape(block.start)+'">'+escape(block.start)+'</time> — <time datetime="'+escape(block.end)+'">'+escape(block.end)+'</time></p>'
      +'<dl>'+position+remaining+'<div><dt>Semanas del bloque</dt><dd>'+fmt(block.weeks.length)+'</dd></div><div><dt>Sesiones realizadas y confirmadas</dt><dd>'+fmt(block.completed)+'</dd></div><div><dt>Citas confirmadas visibles</dt><dd>'+fmt(block.scheduled)+'</dd></div>'
      +(count===null?'<div><dt>Fechas de entrenamiento sin evidencia suficiente</dt><dd>—</dd></div>':'<div><dt>Fechas guiadas visibles pendientes desde hoy</dt><dd data-m28-block-dated>'+fmt(count)+'</dd></div>')+'</dl>'
      +(partial?'<p class="m26-data-footnote">Bloque de calendario de menos de cuatro semanas.</p>':'')+'</section>';
  };
  const body=(current?summary(current,'Bloque actual',true):'')+(next?summary(next,'Próximo bloque'):'');
  const context=current&&!next?'Último bloque del ciclo. Valora la revisión de objetivos al cierre.':!current&&!next?'El periodo del ciclo ha terminado. Revisa los objetivos antes de preparar otro ciclo.':!current?'El ciclo aún no ha comenzado.':'';
  return '<section class="m28-week-review-group" data-m28-block-review-group aria-label="Revisión de bloques"><h3>Revisión de bloques</h3>'
    +(body?'<div class="m28-week-review-grid">'+body+'</div>':'')
    +(context?'<p class="m26-data-footnote">'+context+'</p>':'')
    +'<p class="m26-data-footnote">Bloques de calendario para orientar la revisión profesional; no son mesociclos prescritos. Las fechas guiadas pendientes, citas y ejecuciones no se suman. Son registros visibles, no una garantía de cobertura.</p></section>';
}
function renderCycleFrequencyReview(review){
  if(!review||!Number.isSafeInteger(review.total)||review.total<1||!Array.isArray(review.weeks)||review.weeks.length!==review.total)return '';
  const linked=review.weeks.some(w=>w.linkedCount>0);
  return '<section class="m28-week-review" data-m26-cycle-frequency-review aria-label="Frecuencia del ciclo · evidencia disponible">'
    +'<h3>Frecuencia del ciclo · evidencia disponible</h3><dl><div><dt>Semanas completas con frecuencia acreditada</dt><dd>'+fmt(review.met)+' / '+fmt(review.total)+'</dd></div>'
    +'<div><dt>Con vínculo explícito al ciclo</dt><dd>'+fmt(review.linkedMet)+' / '+fmt(review.total)+'</dd></div></dl>'
    +(linked?'':'<p class="m26-data-footnote">Sin ejecuciones vinculadas registradas</p>')
    +'<p class="m26-data-footnote">Frecuencia vigente aplicada a semanas completas posteriores a la publicación, según el historial disponible. No acredita la frecuencia histórica.</p>'
    +'<p class="m26-data-footnote">No demuestra incumplimiento ni logro deportivo.</p></section>';
}
export function renderPeriodizationBoard(snapshot,{role='coach',compact=false,datedDecision=null}={}){
  if(!snapshot)return '';
  const coach=['coach','admin'].includes(String(role||'').trim().toLowerCase());
  // Keep the same scale across the entire cycle, but focus the chart on the
  // current week (or the first/last weeks outside the cycle). Every exact
  // observation remains available in a native, keyboard-accessible disclosure.
  const max=Math.max(1,...snapshot.weeks.map(w=>w.completed));
  const windowSize=8;
  const focus=snapshot.currentWeek??(snapshot.asOfLocalDate<snapshot.start?1:snapshot.weeks.length);
  const first=Math.max(0,Math.min(snapshot.weeks.length-windowSize,focus-4));
  const chartWeeks=snapshot.weeks.slice(first,first+windowSize);
  const bars=chartWeeks.map(w=>'<li class="m28-week'+(w.phase==='future'?' is-future':w.phase==='current'?' is-current':'')+'" data-m28-chart-week="'+w.index+'"'+(w.phase==='current'?' aria-current="true"':'')+'>'
    +(w.phase==='future'?'<span class="m28-week-value" data-m28-week-future title="Sin comenzar"><span aria-hidden="true">—</span><span class="m28-week-label">Sin comenzar</span></span>':'<span class="m28-week-value" data-m28-week-value>'+fmt(w.completed)+'</span>')
    +'<span class="m28-week-bar m28-week-bar-level-'+Math.max(w.completed>0?1:0,Math.min(10,Math.round(10*w.completed/max)))+'" aria-hidden="true"></span>'
    +'<small><span class="m28-week-label">Semana </span>'+w.index+'</small></li>').join('');
  const chart='<div class="m28-week-figure"><div class="m28-week-chart-heading"><h3>Sesiones confirmadas por semana</h3><p data-m28-chart-range><span>Semanas mostradas</span> '+chartWeeks[0].index+'–'+chartWeeks.at(-1).index+' / '+snapshot.weeks.length+'</p></div>'
    +'<ol class="m28-week-chart" aria-label="Sesiones confirmadas por semana">'+bars+'</ol>'
    +'<p class="m26-data-footnote">Las barras muestran sesiones confirmadas; las semanas futuras no tienen resultados. Las citas son un conteo independiente.</p></div>';
  const parts=snapshot.blocks.map(b=>'<div class="m28-block"><strong>Bloque '+b.index+'</strong>'
    +'<span>'+escape(b.start)+' — '+escape(b.end)+'</span>'
    +'<small>'+b.completed+' sesiones realizadas · '+b.scheduled+' citas confirmadas</small></div>').join('');
  const weekly=snapshot.currentWeek?snapshot.weeks[snapshot.currentWeek-1]:null;
  const selected=weekly?'<span>Semana actual</span> '+weekly.index+' / '+snapshot.weeks.length
    :'<span>Fuera de las fechas del ciclo</span>';
  const totals='<div class="m28-period-stats"><span><strong>'+fmt(snapshot.completed)+'</strong><small>Sesiones realizadas</small></span>'
    +'<span><strong>'+fmt(snapshot.scheduled)+'</strong><small>Citas confirmadas</small></span>'
    +'<span><strong>'+snapshot.weeks.length+'</strong><small>Semanas</small></span></div>';
  const frequency=Number.isSafeInteger(snapshot.weeklyFrequency)
    ?'<p class="m28-frequency"><strong>Frecuencia acordada:</strong> '+fmt(snapshot.weeklyFrequency)+' <span class="m28-frequency-unit">/ semana</span>'
      +(weekly&&Number.isSafeInteger(weekly.agreedFrequency)?'<span>'+fmt(weekly.completed)+' <span class="m28-frequency-label">sesiones confirmadas esta semana</span></span>':'')+'</p>':'';
  const actions=coach&&!compact?'<div class="m26-inline-actions"><button type="button" data-m26-area="sesion">Preparar sesión</button><button type="button" data-m26-area="agenda">Asignar en agenda</button><button type="button" data-m26-area="progreso">Ver evolución</button></div>':'';
  const professionalBlockReview=String(role||'').trim().toLowerCase()==='coach'&&!compact;
  const datedCounts=coach&&!compact?datedWeekCounts(snapshot,datedDecision):null;
  const allBlocks='<div class="m28-block-grid">'+parts+'</div>';
  const overview=compact?'':professionalBlockReview?'<details class="m28-dated-days m28-all-blocks"><summary>Ver todos los bloques del ciclo</summary>'+allBlocks+'</details>':allBlocks;
  const detailed='<details class="m28-period-week-detail"><summary>Ver detalle de todas las semanas</summary>'
    +'<div class="m28-week-rows">'+snapshot.weeks.map(w=>'<section class="m28-week-record" data-m28-week-record="'+w.index+'"'+(w.phase==='current'?' aria-current="true"':'')+'><header><h4><span>Semana</span> '+w.index+'</h4><p><time datetime="'+escape(w.start)+'">'+escape(w.start)+'</time> — <time datetime="'+escape(w.end)+'">'+escape(w.end)+'</time></p>'+(w.phase==='current'?'<small>Semana actual</small>':w.phase==='future'?'<small>Pendiente de comenzar</small>':'')+'</header>'
      +'<dl><div><dt>Sesiones confirmadas</dt><dd>'+(w.phase==='future'?'—':fmt(w.completed))+'</dd></div><div><dt>Citas confirmadas visibles</dt><dd>'+fmt(w.scheduled)+'</dd></div>'
      +(coach&&!compact?'<div><dt>RPE</dt><dd>'+(w.rpe===null?'—':fmt(w.rpe,{decimals:1}))+'<small>'+ (Number.isSafeInteger(w.rpeSamples)&&w.completed>0?' · '+fmt(w.rpeSamples)+' de '+fmt(w.completed)+' sesiones con RPE':'')+'</small></dd></div>'
      +'<div><dt>Volumen registrado</dt><dd>'+(w.strengthVolume===null?'Sin kg verificables':fmt(w.strengthVolume)+' kg·rep'+(w.strengthCoverage==='partial'?' (parcial)':''))+'<small> · '+ (Number.isSafeInteger(w.observedSets)&&w.observedSets>0?fmt(w.strengthSets)+' de '+fmt(w.observedSets)+' registros con kg y repeticiones':'Sin registros de series medidos')+'</small></dd></div>':'')+'</dl></section>').join('')+'</div></details>';
  return '<section class="m26-panel m28-periodization" data-m28-periodization aria-label="'+(coach?'Periodización del ciclo':'Tu ciclo de entrenamiento')+'">'
    +'<div class="m26-panel-heading"><div><p class="m26-eyebrow">'+(coach?'Planificación por bloques':'Tu ciclo de entrenamiento')+'</p><h2>'+escape(snapshot.cycleName)+'</h2>'
    +'<p>'+escape(snapshot.start)+' — '+escape(snapshot.end)+' · '+selected+'</p></div></div>'
    +(snapshot.goal?'<p class="m28-cycle-goal"><strong>Objetivo acordado:</strong> '+escape(snapshot.goal)+'</p>':'')
    +renderMeasurableGoalSummary(snapshot.goalMeasurement)
    +renderGoalReview(snapshot.goalReview)
    +totals+frequency+(coach?renderCycleFrequencyReview(snapshot.frequencyReview):'')+chart
    +'<p class="m26-data-footnote">Cada bloque contiene hasta cuatro semanas desde el inicio del ciclo. La frecuencia acordada no es una tasa de adherencia. Citas y ejecuciones son conteos independientes dentro de las fechas del ciclo, no una atribución a la prescripción.</p>'+(coach&&!compact?'<p class="m26-data-footnote">El volumen suma únicamente registros con kg y repeticiones verificables; no equivale a la carga externa total ni permite comparar bases de carga distintas.</p>':'')
    +(coach&&!compact?renderWeeklyPlanningReview(snapshot,datedCounts):'')+(professionalBlockReview?renderCoachBlockReview(snapshot,datedCounts):'')+overview+detailed+actions+'</section>';
}
