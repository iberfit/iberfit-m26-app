import {appointmentReplanSource} from '../workflows/agenda-workflow.js';
import {prioritizeClientSessionItems} from './client-session-priority.js';
import {parseCivilDate,reportCivilDate,parseDateValue} from '../domain/civil-date.js';
import {normalizeAppointmentStatus} from '../domain/appointment.js';
import {appointmentCalendarEvent,googleCalendarUrl} from './calendar.js';
import {renderCompletedSessionHistory} from './completed-session-history.js';
import {renderPeriodizationBoard} from '../planning/periodization-workbench.js';
import {renderCoachPlanFinder} from '../planning/coach-plan-finder.js';
import {isVisibleClientCycle} from '../security/role-projection.js';
import {clientModalityLabel,normalizeClientModality,resolveSessionExperience} from '../domain/modality.js';
import {getIberfitLanguage} from '../ui/i18n.js';
import {coachAvailabilityClock,COACH_AVAILABILITY_DAYS} from '../admin/coach-capacity.js';
import {coachLaunchSelfCopy} from './view-model.js';
import {renderExerciseMedia,renderExerciseMediaCredit} from '../library/exercise-media-ui.js';
import {isPublishedSession,sessionHasExecutableBlocks,sessionReadyToStart,sessionRequiresConfirmedAppointment,actorCanExecuteSession,sessionIdOf} from './session-policy.js';

const escape=(value)=>String(value??'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#039;');
const formatDate=(value,options={})=>{
  if(!value)return 'Fecha por definir';
  const civil=parseCivilDate(value);
  if(civil)return new Intl.DateTimeFormat('es-CL',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(civil.iso+'T12:00:00Z'));
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return 'Fecha por definir';
  return new Intl.DateTimeFormat('es-CL',{
    weekday:'long',day:'numeric',month:'long',
    hour:'2-digit',minute:'2-digit',
    timeZone:'America/Santiago',
    ...options,
  }).format(date);
};
const ownershipLabel=(value)=>({
  coach_led:'Presencial con Coach',
  client_autonomous:'Sesión autónoma',
  guided_in_app:'Guiada en la aplicación',
  live_online:'Online en directo',
})[value]||'Sesión IBERFIT';
const modalityLabel=(value)=>({
  presencial:'Presencial',
  guiada_en_app:'Guiada en la aplicación',
  online:'En línea',
})[value]||'Modalidad por definir';
const statusBadge=(text,kind='neutral')=>`<span class="m26-badge is-${escape(kind)}">${escape(text)}</span>`;
const contractModalityOf=(vm)=>vm?.selectedClient?.modality||null;
const publishedBody=(session)=>session?.body&&typeof session.body==='object'&&!Array.isArray(session.body)?session.body:session||{};
const modalityIntro=(role,value)=>{
  const modality=normalizeClientModality(value);
  if(role==='client'){
    if(modality==='presencial')return 'Tus sesiones presenciales muestran horario, asistencia y contexto. La ejecución principal la dirige tu Coach; solo una sesión publicada expresamente como autónoma abre entrenamiento guiado.';
    if(modality==='hibrido')return 'Tu plan híbrido comparte una sola progresión: cada sesión indica si hoy entrenas presencialmente con tu Coach o de forma autónoma, guiado desde la app.';
    if(modality==='online')return 'Tu experiencia online prioriza las sesiones autónomas guiadas desde IBERFIT, con RIR/RPE, descansos, historial y revisión posterior del Coach.';
    return 'Cada sesión respeta su forma real de entrega, visibilidad y permisos antes de permitir la ejecución.';
  }
  if(role==='coach')return 'La experiencia del cliente cambia según su servicio y la entrega real de cada sesión. El Coach mantiene el control de las sesiones supervisadas y la progresión compartida.';
  return 'Supervisión de sesiones por modalidad contractual y tipo real de entrega, sin alterar ownership, visibilidad ni permisos de ejecución.';
};
const experienceFor=(item,role,contractModality)=>resolveSessionExperience({
  contractModality,
  deliveryModality:item.modality,
  ownership:item.ownership,
  clientCanExecute:Boolean(item.canClientExecute),
  role,
  hasFullContent:sessionHasExecutableBlocks(item.session),
  isPublished:Boolean(item.visible||item.canClientExecute),
});
const experiencePanel=(experience,role)=>{
  const caps=experience.capabilities.map((label)=>`<span class="m26-session-experience__capability">${escape(label)}</span>`).join('');
  const roleNote=role==='coach'
    ? `<p class="m26-session-experience__role-note">Vista Coach · ${escape(experience.clientLiveWorkout?'el cliente puede realizar esta sesión con la guía de la aplicación':'la ejecución permanece supervisada')}</p>`
    : role==='admin'
      ? '<p class="m26-session-experience__role-note">Vista Admin · supervisión sin cambiar la propiedad de ejecución</p>'
      : '';
  return `<section class="m26-session-experience" data-session-experience="${escape(experience.kind)}" aria-label="Contexto de sesión ${escape(experience.contractLabel)}">
    <div class="m26-session-experience__copy"><p class="m26-session-experience__eyebrow">${escape(experience.eyebrow)}</p><h4>${escape(experience.headline)}</h4><p>${escape(experience.description)}</p>${roleNote}</div>
    <div class="m26-session-experience__capabilities" aria-label="Capacidades de esta sesión">${caps}</div>
  </section>`;
};
// All start entry points (card and route header) share the same effective
// authorization. Stale projections must never resurrect a hidden/supervised CTA.
const clientCanStartProjection=(item)=>Boolean(item?.visible===true&&item?.visibility==='full'&&
  item?.canClientExecute===true&&item?.canClientStart===true&&
  sessionIdOf(item?.session)===String(item?.id||'')&&
  actorCanExecuteSession({role:'client',session:item?.session,appointment:item?.appointment})&&
  sessionReadyToStart(item?.session)&&
  sessionHasExecutableBlocks(item?.session));
// In-progress work is actionable as a RECOVERY, never another start.
const clientCanResumeProjection=(item)=>Boolean(item?.canClientResume===true&&item?.visible===true&&
  item?.visibility==='full'&&item?.canClientExecute===true&&
  String(publishedBody(item?.session).status||item?.session?.status||'').toLowerCase()==='en_curso'&&
  sessionIdOf(item?.session)===String(item?.id||'')&&
  actorCanExecuteSession({role:'client',session:item?.session,appointment:item?.appointment})&&
  sessionHasExecutableBlocks(item?.session));
const clientSessionActionable=(item)=>clientCanStartProjection(item)||clientCanResumeProjection(item);
const cardActions=(item,role,experience,{serviceActive=true}={})=>{
  const actions=[];
  const appointmentBody=item.appointment?.body&&typeof item.appointment.body==='object'
    ?item.appointment.body
    :item.appointment||{};
  const appointmentStatus=String(
    item.appointment?.status||
    appointmentBody.status||
    appointmentBody.estado||
    ''
  ).trim().toLowerCase();
  if(['coach','admin'].includes(role)&&item.appointmentId&&['propuesta','pendiente','proposal','pending'].includes(appointmentStatus)){
    actions.push(`<button type="button" class="m26-primary-action" data-workflow-action="confirm-appointment" data-entity-id="${escape(item.appointmentId)}">Confirmar cita</button>`);
  }
  if(item.calendarVisible&&item.appointment){
    let event=null;
    try{event=appointmentCalendarEvent(item.appointment);}catch{}
    if(event){
      actions.push(`<a class="m26-rc39-button" href="${escape(googleCalendarUrl(event))}" target="_blank" rel="noopener noreferrer">Google Calendar</a>`);
      actions.push(`<button type="button" class="m26-rc39-button" data-rc39-action="download-calendar" data-appointment-id="${escape(item.appointmentId)}">Añadir a calendario</button>`);
    }
  }
  if(role==='client'&&item.confirmation?.canConfirm){
    actions.push(`<button type="button" class="m26-primary-action" data-rc39-action="confirm-attendance" data-appointment-id="${escape(item.appointmentId)}">Confirmar asistencia</button>`);
    if(item.changeRequestAvailable){
      actions.push(`<button type="button" class="m26-rc39-button" data-rc39-action="open-change-request" data-appointment-id="${escape(item.appointmentId)}">Solicitar cambio</button>`);
    }
  }
  if(role==='client'&&!experience.clientLiveWorkout&&['coach_led','live_online'].includes(item.ownership)){
    actions.push(`<span class="m26-session-supervised-state" aria-label="Sesión supervisada">${escape(experience.primaryLabel)}</span>`);
  }
  if(role==='coach'){
    const isAppointmentConfirmed=!item.appointment||['confirmada','confirmado','confirmed'].includes(appointmentStatus);
    const needsAppointment=sessionRequiresConfirmedAppointment({role,session:item.session,appointment:item.appointment});
    if(serviceActive&&!item.recurringAwaitingActivation&&sessionReadyToStart(item.session)&&(!needsAppointment||(Boolean(item.appointmentId)&&isAppointmentConfirmed))){
      actions.push(`<button type="button" class="m26-primary-action" data-workflow-action="start-published-session" data-entity-id="${escape(item.id)}">Comenzar con Coach</button>`);
    }
    if(item.appointment?.changeRequest?.status==='pending'){
      actions.push(`<button type="button" class="m26-rc39-button" data-rc39-action="resolve-change-request" data-appointment-id="${escape(item.appointmentId)}" data-request-id="${escape(item.appointment.changeRequest.id)}" data-resolution="accepted">Aceptar solicitud</button>`);
      actions.push(`<button type="button" class="m26-rc39-button" data-rc39-action="resolve-change-request" data-appointment-id="${escape(item.appointmentId)}" data-request-id="${escape(item.appointment.changeRequest.id)}" data-resolution="rejected">No aceptar</button>`);
    }
  }
  return actions.length?`<div class="m26-rc39-card-actions">${actions.join('')}</div>`:'';
};
const previewGroupLabels=Object.freeze({
  biserie:'Biserie',triserie:'Triserie',circuito:'Circuito',amrap:'AMRAP',tabata:'Tabata',
});
const previewNumber=(value,{min=0,max=100000}={})=>{
  if(value===null||value===undefined||value==='')return null;
  const number=Number(value);
  return Number.isFinite(number)&&number>=min&&number<=max?number:null;
};
const previewName=(id,source={},catalog=new Map())=>{
  const exercise=catalog.get(String(id||''))||{};
  return String(exercise.name_es||exercise.name||source.name||source.title||id||'Ejercicio');
};
// A Client needs practical goals, not internal training shorthand.
// Values remain exactly the Coach's targets, never actual results.
const previewFacts=(plan={},role='coach')=>{
  if(role==='client'){
    const sets=previewNumber(plan.sets,{min:1,max:100});
    const effort=previewNumber(plan.targetRpe,{min:1,max:10});
    const reserve=previewNumber(plan.targetRir,{max:10});
    const rest=previewNumber(plan.restSeconds,{max:3600});
    const duration=previewNumber(plan.plannedDurationMinutes,{min:1,max:1440});
    const pace=String(plan.plannedPace||plan.plannedPacePer100M||'').trim();
    const plainPace=/^\d{1,2}:\d{2}$/.test(pace);
    const paceSuffix=plan.plannedPace?' min/km':plan.plannedPacePer100M?' min/100 m':'';
    const facts=[
      [sets===1&&duration&&!plan.reps?null:sets,'Series'],
      [plan.reps||null,'Repeticiones o tiempo'],
      [rest===null?null:rest+' s','Descanso'],
      [effort===null?null:effort+' de 10','Esfuerzo orientativo'],
      [reserve===null?null:reserve+' '+(reserve===1?'repetición':'repeticiones'),'Repeticiones en reserva'],
      [plan.tempo||null,'Ritmo del movimiento'],
      [plan.plannedLoad||plan.load||null,'Carga orientativa'],
      [duration===null?null:duration+' min','Tiempo de trabajo'],
      [plan.plannedDistanceKm||null,'Distancia (km)'],
      [plan.plannedDistanceM||null,'Distancia (m)'],
      [pace?(plainPace?pace+paceSuffix:pace):null,'Ritmo orientativo'],
      [plan.targetHeartRateZone||null,'Zona de pulso'],
    ].filter(([value])=>value!==null&&value!==undefined&&String(value).trim()!=='');
    return facts.length?'<dl class="m26-session-preview-facts" aria-label="Objetivos de tu entrenamiento">'+facts.map(([value,label])=>'<div><dt>'+escape(label)+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl>':'';
  }
  const facts=[
    [previewNumber(plan.sets,{min:1,max:100}),'Series'],
    [plan.reps||null,'Repeticiones / tiempo'],
    [previewNumber(plan.restSeconds,{max:3600})===null?null:`${plan.restSeconds} s`,'Descanso'],
    [previewNumber(plan.targetRpe,{min:1,max:10}),'RPE'],
    [previewNumber(plan.targetRir,{max:10}),'RIR'],
    [plan.tempo||null,'Ritmo'],
    [plan.plannedLoad||plan.load||null,'Carga prevista'],
    [plan.plannedDurationMinutes||null,'Duración (min)'],
    [plan.plannedDistanceKm||null,'Distancia (km)'],
    [plan.plannedDistanceM||null,'Distancia (m)'],
    [plan.plannedPace||plan.plannedPacePer100M||null,'Ritmo objetivo'],
    [plan.targetHeartRateZone||null,'Zona de FC'],
  ].filter(([value])=>value!==null&&value!==undefined&&String(value).trim()!=='');
  return facts.length?`<dl class="m26-session-preview-facts">${facts.map(([value,label])=>`<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>`:'';
};
const renderPreviewExercise=(id,plan,{catalog,mediaMap,role})=>{
  const exercise=catalog.get(String(id||''))||{};
  const name=previewName(id,plan,catalog);
  const tech=[...(Array.isArray(exercise.instructions_es)?exercise.instructions_es:[]),
    ...(Array.isArray(exercise.cues)?exercise.cues:[])].slice(0,7)
    .map((value)=>String(value||'').trim()).filter(Boolean);
  const precautions=(Array.isArray(exercise.precautions)?exercise.precautions:[]).slice(0,3);
  const alternative=plan.alternativeId?previewName(plan.alternativeId,{},catalog):'';
  const media=renderExerciseMedia({manifest:mediaMap,exercise:{...exercise,id,name_es:name},role,compact:true,fallback:true,priority:false});
  return `<div class="m26-session-preview-exercise">
    <div class="m26-session-preview-media">${media}</div>
    <div class="m26-session-preview-exercise-body"><h5>${escape(name)}</h5>
      ${exercise.equipment?`<p class="m26-session-preview-equipment">${escape(exercise.equipment)}</p>`:''}
      ${previewFacts(plan,role)}
      ${plan.prescriptionNotes?`<p class="m26-session-preview-cue">${escape(plan.prescriptionNotes)}</p>`:''}
      ${alternative?`<p class="m26-session-preview-cue"><strong>Alternativa:</strong> ${escape(alternative)}</p>`:''}
      ${tech.length||precautions.length?`<details class="m26-session-preview-technique"><summary>Cómo realizarlo</summary>
      ${tech.length?`<ul>${tech.map((x)=>`<li>${escape(x)}</li>`).join('')}</ul>`:''}
      ${precautions.length?`<p><strong>Precauciones:</strong> ${precautions.map(escape).join(' · ')}</p>`:''}</details>`:''}
    </div></div>`;
};
function renderRc39SessionPreview(record,{catalog=[],mediaMap=null,role='client'}={}){
  const source=publishedBody(record);
  // A malformed legacy block must not break the entire Client/Coach route.
  // Keep valid prescription blocks in order; ignore null, sparse or array entries.
  // Iterate only until we collect 120 valid blocks: a large imported list
  // must not allocate a second unbounded array or slow down session opening.
  const blocks=[];
  if(Array.isArray(source.blocks)){
    for(const block of source.blocks){
      if(!block||typeof block!=='object'||Array.isArray(block))continue;
      blocks.push(block);
      if(blocks.length===120)break;
    }
  }
  if(!blocks.length)return '<p class="m26-rc39-summary-copy">Los ejercicios estarán disponibles cuando el entrenador complete la planificación.</p>';
  const byId=new Map((Array.isArray(catalog)?catalog:[]).filter((x)=>x?.id).map((x)=>[String(x.id),x]));
  const rows=blocks.map((block,index)=>{
    const group=previewGroupLabels[String(block?.type||'').toLowerCase()];
    const ids=group&&Array.isArray(block.exerciseIds)?block.exerciseIds.slice(0,12):[];
    const list=ids.length?ids:[block.exerciseId||block.id||''];
    const label=group?`${group}${previewNumber(block.rounds,{min:1,max:100})?` · ${block.rounds} rondas`:''}`:`Ejercicio ${index+1}`;
    return `<li class="m26-session-preview-block"><h4>${escape(label)}</h4>${list.map((id)=>{
      const individual=ids.length?(block.prescriptions?.[id]||{}):block;
      return renderPreviewExercise(id,individual,{catalog:byId,mediaMap,role});
    }).join('')}</li>`;
  }).join('');
  return `<ol class="m26-session-preview-blocks">${rows}</ol>${mediaMap?renderExerciseMediaCredit({compact:true}):''}`;
}
// R49 · The visual hero reads the exact authorized prescription, never DEMO
// values or recorded results. No launch eligibility or command logic lives here.
const clientEditorialSessionFacts=(record)=>{
  const body=publishedBody(record);
  const blocks=Array.isArray(body.blocks)?body.blocks.filter(b=>b&&typeof b==='object'&&!Array.isArray(b)):[];
  const total=previewNumber(body.durationMinutes,{min:1,max:1440});
  const result=[];
  if(total!==null)result.push(['Duración total',total+' min']);
  if(blocks.length===1&&String(blocks[0].type||'').toLowerCase()==='exercise'){
    const plan=blocks[0];
    const work=previewNumber(plan.plannedDurationMinutes,{min:1,max:1440});
    const rpe=previewNumber(plan.targetRpe,{min:1,max:10});
    const pace=String(plan.plannedPace||plan.plannedPacePer100M||'').trim();
    if(work!==null)result.push(['Tiempo de trabajo',work+' min']);
    if(/^\d{1,2}:\d{2}$/.test(pace))
      result.push(['Ritmo orientativo',pace+(plan.plannedPace?' min/km':' min/100 m')]);
    if(rpe!==null)result.push(['Esfuerzo orientativo',rpe+' de 10']);
  }else if(blocks.length>1){
    result.push(['Bloques de trabajo',String(blocks.length)]);
  }
  if(!result.length)return '';
  return '<dl class="m26-client-session-goals" aria-label="Objetivos previstos de tu sesión">'+
    result.slice(0,4).map(([label,value])=>'<div><dt>'+escape(label)+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl>';
};
const sessionCard=(item,role,contractModality=null,{serviceActive=true,catalog=[],mediaMap=null,agendaReplanReview='',finder=false}={})=>{
  const kind=item.ownership==='coach_led'?'coach':item.ownership==='live_online'?'online':'autonomous';
  const visibility=item.visibility==='summary_only'?'Solo resumen':item.visibility==='full'?'Contenido completo':'Oculta';
  const experience=experienceFor(item,role,contractModality);
  const supervised=item.ownership==='coach_led'||item.ownership==='live_online';
  const canInspect=role!=='client'||(item.visible===true&&!supervised&&item.visibility==='full'&&
    item.canClientExecute===true&&sessionIdOf(item.session)===String(item.id||'')&&
    actorCanExecuteSession({role:'client',session:item.session,appointment:item.appointment}));
  const detailAvailable=canInspect&&sessionHasExecutableBlocks(item.session);
  const canResume=role==='client'&&serviceActive&&experience.clientLiveWorkout&&clientCanResumeProjection(item);
  const inPreviewStart=canResume
    ?`<div class="m26-session-preview-actions" data-client-session-primary><button type="button" class="m26-primary-action m26-live-workout-action" data-workflow-action="start-published-session" data-entity-id="${escape(item.id)}">Continuar entrenamiento</button></div>`
    :role==='client'&&serviceActive&&experience.clientLiveWorkout&&clientCanStartProjection(item)
      ?`<div class="m26-session-preview-actions" data-client-session-primary><button type="button" class="m26-primary-action m26-live-workout-action" data-workflow-action="start-published-session" data-entity-id="${escape(item.id)}">Preparar entrenamiento</button></div>`:'';
  const content=detailAvailable
    ? `<details class="m26-rc39-session-content m26-session-preview-disclosure"><summary>${role==='client'?'Ver sesión':'Revisar prescripción y vista del cliente'}</summary><div class="m26-session-preview-body">${role!=='client'?`<p class="m26-session-preview-client-note">${supervised?'Cliente: título, duración y cita; sin prescripción ni inicio autónomo.':'Cliente: ficha completa de ejercicios y comienzo autónomo habilitado según permisos.'}</p>`:''}${renderRc39SessionPreview(item.session,{catalog,mediaMap,role})}</div></details>`
    : `<p class="m26-rc39-summary-copy">${supervised
       ?(item.ownership==='coach_led'?'Esta sesión la dirige tu Coach.':'La sesión se realiza en directo con tu Coach.')
       :'El detalle de esta sesión estará disponible cuando tu Coach lo habilite.'}</p>`;
  const clientEditorial=role==='client'&&!supervised&&Boolean(inPreviewStart)&&detailAvailable;
  const editorialFacts=clientEditorial?clientEditorialSessionFacts(item.session):'';
  const duration=previewNumber(publishedBody(item.session).durationMinutes??item.session?.durationMinutes,{min:1,max:1440});
  const summaryMeta=role==='client'&&supervised?`<p class="m26-session-supervised-duration">${duration?`${escape(duration)} min · `:''}Con tu entrenador</p>`:'';
  const experienceHtml=role==='client'&&supervised?'':experiencePanel(experience,role);
  // Keep every informational capability, but move the secondary explanation
  // below the actionable session and its exercise details for Cliente.
  const contextHtml=clientEditorial
    ?'<details class="m26-client-session-context"><summary>Cómo se realiza esta sesión</summary>'+experienceHtml+'</details>'
    :'';
  const contractLabel=clientModalityLabel(contractModality);
  return `<article class="m26-rc39-session-card is-${kind}" data-rc39-session="${escape(item.id)}"${role==="coach"&&finder?` data-plan-finder-record data-plan-finder-date="${escape(item.startAt||"")}" data-plan-finder-date-label="${escape(formatDate(item.startAt))}" data-plan-finder-label="${escape(ownershipLabel(item.ownership)+" · "+modalityLabel(item.modality))}"`:""} data-appointment-card="${escape(item.appointmentId||'')}" data-client-modality="${escape(normalizeClientModality(contractModality)||'unknown')}" data-session-experience-card="${escape(experience.kind)}"${role==='client'?` data-client-session-card-state="${supervised?'supervised':inPreviewStart?'ready':'published'}"${clientEditorial?' data-client-session-editorial="true"':''}`:''} tabindex="-1">
    <header><div><p class="m26-eyebrow">${escape(clientEditorial?(canResume?'Entrenamiento en curso':String(publishedBody(item.session).status||item.session?.status||'').toLowerCase()==='disponible'?'Disponible para entrenar':'Tu sesión guiada'):ownershipLabel(item.ownership))}</p><h3>${escape(item.title)}</h3>${item.startAt?`<p>${escape(formatDate(item.startAt))}</p>`:clientEditorial?'':`<p>${escape(formatDate(item.startAt))}</p>`}${summaryMeta}</div><div>${clientEditorial?'':`${normalizeClientModality(contractModality)?statusBadge(contractLabel,'neutral'):''}${statusBadge(modalityLabel(item.modality),kind==='autonomous'?'success':'neutral')}${role==='client'&&item.visibility==='full'?'':statusBadge(visibility,'neutral')}`}</div></header>
    ${inPreviewStart}
    ${item.recurringAwaitingActivation
      ?`<p class="m26-rc39-occurrence-pending" role="status">${escape(role==='client'
        ?'Este entrenamiento tiene varias fechas. El inicio independiente por fecha estará disponible cuando se habilite su ejecución.'
        :'Hay varias fechas vinculadas a esta prescripción. El inicio independiente aún no está habilitado; la sesión original permanece intacta.')}</p>`
      :''}
    ${editorialFacts}
    ${clientEditorial?'':experienceHtml}
    ${item.location?`<p class="m26-rc39-location"><strong>Lugar:</strong> ${escape(item.location)}</p>`:''}
    ${item.confirmation?`<p class="m26-rc39-confirmation is-${escape(item.confirmation.state)}">${escape(item.confirmation.label)}</p>`:''}
    ${item.appointment?.changeRequest?.status==='pending'?`<aside class="m26-notice is-warning"><strong>Cambio solicitado por el cliente</strong><p>${escape(item.appointment.changeRequest.reason||'Sin motivo registrado')}</p></aside>`:''}
    ${content}
    ${contextHtml}
    ${cardActions(item,role,experience,{serviceActive})}
    ${role==='coach'?agendaReplanReview:''}
    ${role==='client'&&item.confirmation?.canRequestChange&&item.changeRequestAvailable?`<form class="m26-rc39-change-form" data-rc39-change-form="${escape(item.appointmentId)}" hidden><label>Motivo o alternativa horaria<textarea name="reason" maxlength="500" required></textarea></label><div><button type="submit" class="m26-primary-action">Enviar solicitud</button><button type="button" data-rc39-action="close-change-request">Cancelar</button></div></form>`:''}
  </article>`;
};
function renderCoachLaunchSelf(vm){
  const journey=vm?.rc39?.coachLaunchJourney||vm?.coachLaunchJourney;
  if(!journey)return '';
  const copy=coachLaunchSelfCopy(getIberfitLanguage());
  const milestoneRows=(journey.milestones||[]).map((item)=>{
    const text=copy.milestones?.[item.id]||{label:item.label,done:item.evidence,pending:item.evidence};
    const tone=item.complete?'success':item.id==='profile'?'warning':'neutral';
    return `<article class="m26-list-card" data-coach-launch-milestone="${escape(item.id)}" data-coach-launch-complete="${item.complete?'true':'false'}"><div><p class="m26-eyebrow">${escape(text.label)}</p><h3>${escape(item.complete?text.done:text.pending)}</h3></div>${statusBadge(item.complete?'✓':'—',tone)}</article>`;
  }).join('');
  const status=journey.ready?copy.ready:copy.pending;
  const action=journey.nextCoachAction;
  const actionLabel=action?copy.actions?.[action.labelKey]||action.labelKey:null;
  const actionMarkup=action&&action.area
    ? `<div class="m26-list-card-actions"><button type="button" class="m26-primary-action" data-m26-area="${escape(action.area)}">${escape(actionLabel)}</button></div>`
    : `<p>${escape(copy.noAction)}</p>`;
  const nextLabel=actionLabel
    ?`${copy.nextTitle}: ${actionLabel}`
    :journey.ready?copy.ready
      :!journey.profileVerified||!journey.accountStatusVerified?copy.adminTitle
        :copy.noAction;
  const operationalStarted=(journey.milestones||[]).some((item)=>['client','planning','session'].includes(item?.id)&&item?.complete===true);
  const launchExpanded=!journey.ready&&!operationalStarted;
  const progressCopy=copy.progress(journey.completedCount,journey.total);
  return `<details class="m26-panel m26-panel-soft m26-coach-launch-self" data-coach-launch-self="${escape(journey.stage||'pending')}" data-coach-launch-density="${launchExpanded?'guided':'compact'}"${launchExpanded?' open':''}>
    <summary class="m26-coach-launch-summary" aria-labelledby="m26-coach-launch-title">
      <div class="m26-coach-launch-summary-copy"><p class="m26-eyebrow">${escape(copy.eyebrow)}</p><h2 id="m26-coach-launch-title">${escape(copy.title)}</h2><p>${escape(progressCopy)}</p><p class="m26-coach-launch-summary-next" data-coach-launch-next-label>${escape(nextLabel)}</p></div>
      <div class="m26-coach-launch-summary-status"><strong>${escape(`${journey.percent}%`)}</strong>${statusBadge(status,journey.ready?'success':'pending')}<span class="m26-coach-launch-toggle" aria-hidden="true">＋</span></div>
    </summary>
    <div class="m26-coach-launch-body">
      <p class="m26-coach-launch-intro">${escape(copy.intro)}</p>
      <div class="m26-coach-launch-overview">
        <article class="m26-stat"><span>${escape(progressCopy)}</span><strong>${escape(`${journey.percent}%`)}</strong><meter min="0" max="100" value="${escape(journey.percent)}" aria-label="${escape(progressCopy)}">${escape(`${journey.percent}%`)}</meter></article>
        <article class="m26-stat"><span>${escape(copy.evidenceTitle)}</span><strong>${escape(journey.clientEvidenceCount)}</strong><small>${escape(copy.evidenceCopy)}</small></article>
        <div class="m26-coach-launch-next"><p class="m26-eyebrow">${escape(copy.nextTitle)}</p>${actionMarkup}</div>
      </div>
      <details class="m26-coach-launch-evidence"><summary>Ver hitos y evidencia</summary><div class="m26-stack">${milestoneRows}</div></details>
      ${!journey.profileVerified||!journey.accountStatusVerified?`<aside class="m26-notice is-warning" role="status"><strong>${escape(copy.adminTitle)}</strong><p>${escape(copy.adminCopy)}</p></aside>`:''}
    </div>
  </details>`;
}
export function enhanceCoachLaunchSelfMarkup(markup,vm){
  const base=String(markup||'');
  if(base.includes('data-coach-launch-self='))return base;
  const panel=renderCoachLaunchSelf(vm);
  if(!panel)return base;
  const slot='<!-- m26-coach-launch-self-slot -->';
  if(base.includes(slot))return base.replace(slot,panel);
  return base.replace(/<div class="m26-route m26-hoy-route(?: [^"]+)?">/u,(root)=>`${root}${panel}`);
}
// The active Client must not have to open historical archives to discover
// an authorised workout. Up to 24 ready workouts are immediately actionable;
// additional ready sessions have their OWN explicitly labelled disclosure,
// separate from non-actionable history. The small visible historical preview
// is preserved when there are few ready workouts.
const MAX_CLIENT_READY_FOREGROUND=24;
function clientSessionDisplayBuckets(ordered,actionable){
  const ready=ordered.filter(actionable);
  const other=ordered.filter((item)=>!actionable(item));
  const primaryReady=ready.slice(0,MAX_CLIENT_READY_FOREGROUND);
  const additionalReady=ready.slice(MAX_CLIENT_READY_FOREGROUND);
  const historyPreviewCount=ordered.length>6?Math.max(0,4-primaryReady.length):other.length;
  const foreground=[...primaryReady,...other.slice(0,historyPreviewCount)];
  return Object.freeze({
    foreground,
    additionalReady,
    history:other.slice(historyPreviewCount),
    readyCount:ready.length,
  });
}
// One canonical, permission-aware ordering rule for both Cliente routes.
// The helper never modifies source prescription, role, or publication state.
export function prioritizeClientPublishedSessions(items=[],{serviceActive=true,contractModality=null}={}){
  const permitted=(item)=>serviceActive&&clientSessionActionable(item)&&
    experienceFor(item,'client',contractModality).clientLiveWorkout;
  const ordered=prioritizeClientSessionItems(items,permitted);
  // Reconnecting an already ACKed training takes priority over new Starts:
  // never bury an in-progress execution inside the 24-item overflow.
  const recovering=ordered.filter(item=>permitted(item)&&clientCanResumeProjection(item));
  const ids=new Set(recovering);
  return [...recovering,...ordered.filter(item=>!ids.has(item))];
}
// Multi-date navigation is additive. Preserve R50's first-action and archive
// semantics for every ordinary or legacy single-date session.
function clientHasDatedRepeats(items=[]){
  const appointmentsBySession=new Map();
  for(const item of items){
    const id=String(item?.id||'').trim();
    const appointment=String(item?.appointmentId||'').trim();
    if(!id||!appointment)continue;
    if(!appointmentsBySession.has(id))appointmentsBySession.set(id,new Set());
    const ids=appointmentsBySession.get(id);
    ids.add(appointment);
    if(ids.size>1)return true;
  }
  return false;
}
// Date-only values are already Chilean civil days, not UTC instants.
export function clientPlanningCalendarModel(items=[],now=new Date()){
  const dates=new Map();
  for(const item of items){
    const day=reportCivilDate(item.startAt)||'unscheduled';
    if(!dates.has(day))dates.set(day,[]);
    dates.get(day).push(item);
  }
  const today=reportCivilDate(now);
  const calendarDays=[...dates.keys()].filter(key=>key!=='unscheduled').sort((a,b)=>a<b?-1:a>b?1:0);
  const primaryDay=(today&&dates.has(today)?today:null)
    ||calendarDays.find(key=>today&&key>=today)
    ||(dates.has('unscheduled')?'unscheduled':null)
    ||calendarDays[calendarDays.length-1]||null;
  // Preserve the chronological calendar index, but put the actionable reading
  // order first. Previous published dates are not proof of completed sessions.
  const upcoming=today?calendarDays.filter(key=>key>=today):[];
  const previous=calendarDays.filter(key=>!today||key<today).reverse();
  const navigationDays=[...upcoming,...(dates.has('unscheduled')?['unscheduled']:[]),...previous];
  return {dates,today,calendarDays,navigationDays,primaryDay,
    useCalendar:calendarDays.length>1||(calendarDays.length>0&&dates.has('unscheduled'))||clientHasDatedRepeats(items)};
}
function renderClientDatedPlanning(items,options){
  const {dates,today,calendarDays,navigationDays,primaryDay}=clientPlanningCalendarModel(items,options.now);
  const calendarNav=calendarDays.length?`<nav class="m26-rc39-date-navigation" aria-label="Fechas de entrenamiento programadas">
    <p class="m26-eyebrow">Calendario de entrenamientos</p>
    <div class="m26-rc39-date-links">${navigationDays.map((key)=>{
      const dayItems=dates.get(key)||[];
      const label=key==='unscheduled'?'Sin fecha asignada':key===today?'Hoy':new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',day:'numeric',month:'short',...(today&&key.slice(0,4)!==today.slice(0,4)?{year:'numeric'}:{})}).format(new Date(key+'T12:00:00Z'));
      const previous=today&&key!=='unscheduled'&&key<today;
      return `<a href="#m26-plan-day-${escape(key)}" data-rc39-date-target="${escape(key)}" ${key===today?'data-rc39-today="true"':''} ${key===primaryDay?`aria-current="${key===today?'date':'location'}"`:''}><strong>${escape(label)}</strong><small>${escape(dayItems.length)} ${dayItems.length===1?'sesión':'sesiones'}</small>${previous?'<small>Fecha anterior</small>':''}</a>`;
    }).join('')}</div>
  </nav>`:'';
  // The DOM order matches the date navigation and starts at the useful dates.
  const groups=navigationDays.map(key=>{
    const dayItems=dates.get(key)||[];
    const dated=key!=='unscheduled';
    const label=dated
      ?key===today?'Hoy':new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',...(today&&key.slice(0,4)!==today.slice(0,4)?{year:'numeric'}:{})}).format(new Date(key+'T12:00:00Z'))
      :'Sesiones sin fecha asignada';
    const isPrimary=key===primaryDay;
    // In Sessions, hiding the preview behind a second date disclosure
    // blocks the workout on touch screens. Planning still expands one day.
    const expand=options.expandAll===true||isPrimary;
    return `<details class="m26-rc39-day-group" id="m26-plan-day-${escape(key)}" data-training-date="${escape(key)}" ${expand?'open':''} ${isPrimary?'data-rc39-primary-day="true"':''}>
      <summary class="m26-rc39-day-heading"><h3>${escape(label)}</h3><span>${escape(dayItems.length)} ${dayItems.length===1?'sesión':'sesiones'}</span></summary>
      <div class="m26-rc39-week">${renderClientSessionsProgressive(dayItems,options.contractModality,{serviceActive:options.serviceActive,...options.assets})}</div>
    </details>`;
  }).join('');
  return calendarNav+'<div class="m26-rc39-date-groups" data-rc39-date-mode="'+
    (options.expandAll===true?'all':'single')+'">'+groups+'</div>';
}
// U60: display only server-scoped dates with verified independent executions.
// This surface makes no new network request and never authorizes a workout.
function renderTraining360DecisionSummary(vm,{coach=false}={}){
  const data=vm.rc39?.training360;
  const metrics=data?.summary;
  if(!metrics||metrics.scheduledDates<1)return '';
  const completed=metrics.completedDue;
  const due=metrics.dueDates;
  const ratio=metrics.verifiedAdherencePct;
  const next=data.nextDecision;
  const main=coach
    ?`${completed} ejecuciones confirmadas de ${due} fechas vencidas`
    :due?`${completed} de ${due} entrenamientos previstos hasta hoy, registrados y verificados`
      :`${metrics.scheduledDates} fechas de entrenamiento programadas`;
  return `<aside class="m26-rc39-training360-summary" data-training360-evidence="server-scoped"
    aria-label="Seguimiento de entrenamiento por fecha">
    <p class="m26-eyebrow">Seguimiento por fecha</p>
    <p><strong>${escape(main)}</strong>${ratio!==null
      ?`<span> · ${escape(ratio)}% de fechas vencidas verificadas</span>`:''}</p>
    ${next?`<p>${escape(next.label)}: ${escape(next.reason)}</p>`:''}
  </aside>`;
}
// Planning is a published collection, not a weekly measurement window.
export function clientPlanningFocusModel(items=[],{serviceActive=true,contractModality=null}={}){
  const actionable=item=>serviceActive!==false&&clientSessionActionable(item)&&
    experienceFor(item,'client',contractModality).clientLiveWorkout;
  const ordered=prioritizeClientPublishedSessions(items,{serviceActive,contractModality});
  const available=ordered.filter(actionable);
  const item=available[0]||null;
  // Repeated dates of one prescription remain separate choices; duplicate
  // projections of the same appointment do not create extra choices.
  const choiceCount=new Set(available.map(row=>JSON.stringify([row.id,row.appointmentId||null]))).size;
  return Object.freeze({kind:serviceActive===false?'paused':item?(clientCanResumeProjection(item)?'resume':'ready'):'review',item,choiceCount});
}
function renderClientPlanning(vm){
  const items=vm.rc39?.planningItems||[];
  // Client-only appointments were scoped by ownership, publication and time in the view model.
  const clientAppointments=Array.isArray(vm.clientAppointments)?vm.clientAppointments:[];
  const contractModality=contractModalityOf(vm);
  // Availability is a permission and session-readiness decision, not a modality badge.
  const distinctSessionCount=new Set(items.map(item=>String(item.id||''))).size;
  const scheduledDates=items.filter(item=>Boolean(item.appointmentId)).length;
  const appExecutable=vm.serviceActive!==false?new Set(items.filter((item)=>
    experienceFor(item,'client',contractModality).clientLiveWorkout&&clientSessionActionable(item))
    .map(item=>item.id)).size:0;
  const supervised=new Set(items.filter((item)=>['coach_led','live_online'].includes(item.ownership))
    .map(item=>item.id)).size;
  const sessionCountLabel=distinctSessionCount===1?'1 sesión publicada':`${distinctSessionCount} sesiones publicadas`;
  const sessionCountShort=scheduledDates?`${scheduledDates} fechas programadas`:distinctSessionCount===1?'1 sesión':`${distinctSessionCount} sesiones`;
  const hasPublished=items.length>0;
  const planningClock=vm.rc39?.generatedAt||new Date();
  const multipleDates=clientPlanningCalendarModel(items,planningClock).useCalendar;
  const actionable=(item)=>vm.serviceActive!==false&&clientSessionActionable(item)&&
    experienceFor(item,'client',contractModality).clientLiveWorkout;
  const prioritizedItems=prioritizeClientPublishedSessions(items,{serviceActive:vm.serviceActive!==false,contractModality});
  const focusModel=clientPlanningFocusModel(prioritizedItems,{serviceActive:vm.serviceActive!==false,contractModality});
  const nearestAppointment=clientAppointments[0]||null;
  const focus=focusModel.kind==='resume'
    ?`<section class="m26-signature-task-focus is-ready" data-signature-planning-focus="resume" aria-label="Siguiente acción de entrenamiento"><div><p class="m26-eyebrow">Entrenamiento en curso</p><h3>${escape(focusModel.item.title)}</h3><p>Recupera el entrenamiento que ya habías iniciado y revisa su estado antes de continuar.</p></div><button type="button" class="m26-primary-action" data-m26-area="sesion">Recuperar entrenamiento</button></section>`
    :focusModel.kind==='ready'&&focusModel.choiceCount>1
      ?'<section class="m26-signature-task-focus is-ready" data-signature-planning-focus="choose" aria-label="Siguiente acción de entrenamiento"><div><p class="m26-eyebrow">Listo para ti</p><h3>Entrenamientos disponibles</h3><p>Elige la sesión que quieres realizar.</p></div><button type="button" class="m26-primary-action" data-m26-area="sesion">Elegir entrenamiento</button></section>'
    :focusModel.kind==='ready'
      ?`<section class="m26-signature-task-focus is-ready" data-signature-planning-focus="ready" aria-label="Siguiente acción de entrenamiento"><div><p class="m26-eyebrow">Listo para ti</p><h3>${escape(focusModel.item.title)}</h3><p>Tu Coach ha publicado una sesión que puedes revisar y realizar en la aplicación.</p></div><button type="button" class="m26-primary-action" data-m26-area="sesion">Ver entrenamiento</button></section>`
    :focusModel.kind==='paused'
      ?'<section class="m26-signature-task-focus" data-signature-planning-focus="paused" aria-label="Siguiente acción de entrenamiento"><div><p class="m26-eyebrow">Tu entrenamiento</p><h3>Entrenamiento en pausa</h3><p>Puedes consultar tu planificación y tus registros, pero no iniciar otra sesión mientras el servicio esté en pausa.</p></div><button type="button" class="m26-rc39-button" data-m26-area="sesion">Ver mis sesiones</button></section>'
    :nearestAppointment
      ?`<section class="m26-signature-task-focus" data-signature-planning-focus="appointment" aria-label="Próxima cita confirmada"><div><p class="m26-eyebrow">Lo próximo</p><h3>${escape(nearestAppointment.title||'Tu próxima cita')}</h3><p>${escape(nearestAppointment.dateLabel||'Consulta la fecha en tu agenda')}. Tu Coach dirige las sesiones supervisadas.</p></div><a class="m26-rc39-button" href="#m26-client-next-appointment">Consultar cita</a></section>`
      :'';
  // Available training is distinct from historical/review-only records.
  // Never bury one of the first 24 ready sessions inside the history disclosure.
  const makePlanningCard=(item)=>sessionCard(item,'client',contractModality,{serviceActive:vm.serviceActive!==false,...(vm.sessionPreviewAssets||{})});
  const display=clientSessionDisplayBuckets(prioritizedItems,actionable);
  const cards=hasPublished
    ?multipleDates
      ?renderClientDatedPlanning(prioritizedItems,{contractModality,serviceActive:vm.serviceActive!==false,
        assets:vm.sessionPreviewAssets||{},expandAll:false,now:planningClock})
      :`${display.foreground.map(makePlanningCard).join('')}${display.additionalReady.length
        ?`<details class="m26-signature-ready-overflow" data-signature-ready-overflow><summary>Ver otros ${display.additionalReady.length} entrenamientos disponibles</summary><div class="m26-signature-archive-list">${display.additionalReady.map(makePlanningCard).join('')}</div></details>`:''}${display.history.length
        ?`<details class="m26-signature-session-archive" data-signature-planning-archive><summary>Ver otras ${display.history.length} sesiones publicadas</summary><div class="m26-signature-archive-list">${display.history.map(makePlanningCard).join('')}</div></details>`:''}`
    :'';
  const completedHistory=renderCompletedSessionHistory(vm,{hideEmpty:true});
  // The Client sees the published goal and confirmed weekly evidence only after
  // available workouts and appointments. Never expose a private draft or add
  // a parallel start path. The same authorized projection feeds Evolution.
  const cycleBoard=vm.serviceKind==='training'&&vm.clientId&&vm.periodization?.clientId===vm.clientId&&isVisibleClientCycle(vm.currentCycle,vm.clientId)
    ?renderPeriodizationBoard(vm.periodization,{role:'client',compact:true}):'';
  const overview=`<section class="m30-planning-overview${hasPublished?'':' is-pending'}" data-m30-planning-overview data-m30-planning-state="${hasPublished?'published':'pending'}" aria-label="Resumen de tu planificación">
    <div class="m30-planning-overview-copy">
      <p class="m26-eyebrow">Tu planificación de un vistazo</p>
      <h3>${hasPublished?escape(sessionCountLabel):'Planificación pendiente'}</h3>
      <p>${hasPublished?'Consulta qué sesiones dirige tu Coach y cuáles puedes realizar en la aplicación. Revisa la fecha y el estado de cada entrenamiento.':'Aún no hay sesiones publicadas en tu plan. Cuando tu Coach las publique, aparecerán aquí.'}</p>
      ${hasPublished?'':`<div class="m30-planning-pending-actions"><button type="button" data-m26-area="actividad">Registrar cómo estoy</button><button type="button" data-m26-area="progreso">Ver mi evolución</button></div>`}
      ${completedHistory?'<div class="m26-inline-actions"><a class="m26-rc39-button" href="#m26-planning-completed">Ver entrenamientos realizados</a></div>':''}
    </div>
    ${hasPublished?`<div class="m30-planning-overview-metrics" aria-label="Sesiones publicadas por modalidad">
      <div><span>Total</span><strong>${escape(distinctSessionCount)}</strong><small>sesiones</small></div>
      <div><span>Con Coach</span><strong>${escape(supervised)}</strong><small>supervisadas</small></div>
      <div><span>En app</span><strong>${escape(appExecutable)}</strong><small>para iniciar o recuperar</small></div>
    </div>`:''}
  </section>`;
  const training360Summary=renderTraining360DecisionSummary(vm);
  const nextAppointmentPanel=`<section id="m26-client-next-appointment" class="m26-panel m30-planning-appointments${clientAppointments.length?'':' is-empty'}" aria-label="Tus próximas citas confirmadas">
    <div class="m26-panel-heading"><div><p class="m26-eyebrow">Agenda confirmada</p><h3>Próximas citas</h3>${clientAppointments.length?'<p>Consulta fecha, modalidad y lugar de tus citas confirmadas.</p>':''}</div></div>
    ${clientAppointments.length?`<div class="m26-stack">${clientAppointments.map((item)=>`<article class="m26-list-card m30-planning-appointment"><div><p class="m26-eyebrow">${escape(item.dateLabel||'Por confirmar')}</p><h4>${escape(item.title||'Sesión IBERFIT')}</h4><p>${escape([item.modality,item.location].filter(Boolean).join(' · ')||'Modalidad pendiente de definir')}</p></div>${statusBadge(item.status||'Confirmada','success')}</article>`).join('')}</div>`:`<div class="m30-planning-appointment-empty"><strong>Sin próximas citas confirmadas</strong><p>Cuando tu Coach confirme una cita, aparecerá aquí.</p></div>`}
  </section>`;
  const modalityLabel=clientModalityLabel(contractModality);
  const planningTitle=modalityLabel==='Sin modalidad'?'Tu planificación':`Planificación · ${modalityLabel}`;
  const planningIntro=hasPublished
    ?'Consulta tus sesiones publicadas, cuándo realizarlas y cuáles puedes iniciar desde la aplicación.'
    :'Aquí tendrás tus sesiones y próximas citas cuando estén confirmadas.';
  return `<div class="m26-route m26-rc39-planning" data-m27-session-surface="planning"><section class="m26-route-intro"><div><p class="m26-eyebrow">Tu plan IBERFIT</p><h2>${escape(planningTitle)}</h2><p>${escape(planningIntro)}</p></div>${hasPublished?statusBadge(sessionCountShort,'neutral'):''}</section>${focus}${overview}${training360Summary}${nextAppointmentPanel}${hasPublished?`<section class="m26-rc39-week">${cards}</section>`:''}${cycleBoard}${completedHistory?`<div id="m26-planning-completed" class="m26-planning-completed" tabindex="-1">${completedHistory}</div>`:''}</div>`;
}
function renderCoachToday(vm){
  const items=vm.rc39?.sessionProjections||[];
  const appointments=vm.rc39?.appointments||[];
  const contractModality=contractModalityOf(vm);
  const today=new Date();
  const todayKey=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago'}).format(today);
  const todayAppointments=appointments.filter((item)=>{
    if(!item.startAt)return false;
    return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago'}).format(new Date(item.startAt))===todayKey;
  });
  const training360Summary=renderTraining360DecisionSummary(vm,{coach:true});
  const list=todayAppointments.length?todayAppointments.map((appointment)=>{
    const projection=items.find((item)=>item.appointmentId===appointment.id&&(vm.role!=='client'||item.visible===true));
    return projection?sessionCard(projection,vm.role,contractModality,vm.sessionPreviewAssets||{}):`<article class="m26-list-card"><div><h3>${escape(appointment.title)}</h3><p>${escape(formatDate(appointment.startAt))}</p></div>${statusBadge(appointment.status||'Sin estado','neutral')}</article>`;
  }).join(''):`<section class="m26-empty"><h3>Sin citas para hoy</h3><p>La agenda no contiene sesiones programadas para este día.</p></section>`;
  return `<div class="m26-route m26-rc39-coach-today"><section class="m26-hero-panel"><div><p class="m26-eyebrow">Centro operativo</p><h2>${vm.role==='admin'?'Operación administrativa y soporte':'Hoy en IBERFIT'}</h2><p>Confirmaciones, sesiones y acciones pendientes en una sola vista.</p></div><div class="m26-hero-signal"><span>Hoy</span><strong>${escape(String(todayAppointments.length))} citas</strong></div></section>${training360Summary}<section class="m26-stat-grid"><article class="m26-stat"><span>Confirmaciones abiertas</span><strong>${escape(vm.rc39?.confirmationOpen||0)}</strong><small>Ventana de 48 horas</small></article><article class="m26-stat"><span>Cambios solicitados</span><strong>${escape(vm.rc39?.changeRequests||0)}</strong><small>Requieren respuesta</small></article><article class="m26-stat"><span>Sesiones sin contenido</span><strong>${escape(vm.rc39?.needsPreparation||0)}</strong><small>Preparar antes de la cita</small></article></section><section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Agenda de hoy</p><h2>Orden operativo</h2></div></div><div class="m26-stack">${list}</div></section></div>`;
}
function agendaAppointmentStatus(appointment={}){
  return String(appointment.status||'').trim().toLowerCase();
}

function agendaClientOptions(vm={}){
  return (vm.clients||[]).map((item)=>{
    const profile=item.profile||{};
    const address=[profile.trainingAddress,profile.commune].filter(Boolean).join(' · ');
    return `<option
      value="${escape(item.id)}"
      data-training-address="${escape(address)}"
      data-client-modality="${escape(profile.modality||item.modality||'')}"
      data-session-duration="${escape(profile.sessionDurationMinutes??'')}"
      ${item.id===vm.selectedClientId?'selected':''}
    >${escape(item.name||'Cliente')}</option>`;
  }).join('');
}

function renderAgendaProposalForm(vm,role){
  if(!['coach','admin'].includes(role))return '';
  const options=agendaClientOptions(vm);
  const activeClientId=(vm.clients||[]).some(c=>c.id===vm.selectedClientId)
    ?vm.selectedClientId:vm.clients?.[0]?.id||'';
  const sessionOptions=(vm.linkableSessions||[]).map(item=>
    `<option value="${escape(item.id)}" data-client-id="${escape(item.clientId)}" data-modality="${escape(item.deliveryModality||'')}" data-session-duration="${escape(item.durationMinutes??'')}"${item.clientId===activeClientId?'':' disabled'}>${escape(item.title||'Sesión publicada')}</option>`
  ).join('');
  return `<form
    id="m26-agenda-proposal-form"
    class="m26-panel m26-panel-soft m30-agenda-proposal"
    data-workflow-form="appointment"
    data-guided-required-form
    aria-labelledby="m26-agenda-proposal-title"
  >
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Nueva propuesta</p>
        <h2 id="m26-agenda-proposal-title">Crear propuesta de cita</h2>
        <p>La propuesta permanece interna hasta que la cita sea confirmada.</p>
      </div>
      ${statusBadge('Privada hasta confirmar','neutral')}
    </div>
    <ol class="m26-agenda-composer-steps" aria-label="Etapas de la programación">
      <li>Cliente</li><li>Entrenamiento</li><li>Horario</li><li>Confirmación posterior</li>
    </ol>
    <div class="m26-field-grid">
      <label>Cliente
        <select name="clientId" required>
          ${options||'<option value="">Sin clientes disponibles</option>'}
        </select>
      </label>
      <label class="m26-wide m26-agenda-linked-field">Entrenamiento de esta cita
        <select name="sessionId" aria-describedby="m26-linked-session-help">
          <option value="">Sin entrenamiento vinculado</option>
          ${sessionOptions}
        </select>
        <small id="m26-linked-session-help">Selecciona una sesión publicada de este Cliente o deja la cita sin entrenamiento.</small>
      </label>
      <label>Modalidad de esta cita
        <select name="modality" required aria-describedby="m26-appointment-guidance">
          <option value="" disabled selected>Seleccionar modalidad</option>
          <option value="presencial">Presencial</option>
          <option value="guiada_en_app">Guiada en la aplicación</option>
          <option value="online">En línea</option>
        </select>
      </label>
      <label>Inicio
        <input type="datetime-local" name="startAt" required>
      </label>
      <label>Fin
        <input type="datetime-local" name="endAt" required>
      </label>
      <label class="m26-wide">Ubicación
        <input name="location" maxlength="300" autocomplete="street-address" aria-describedby="m26-location-help">
      </label>
      <p class="m26-field-help m26-wide m26-agenda-timezone">Horario de Chile continental · America/Santiago. La cita solo será visible al confirmar.</p>
      <p id="m26-appointment-guidance" class="m26-field-help m26-wide" role="status">Elige primero Cliente y entrenamiento; revisa horario y modalidad antes de crear la propuesta.</p>
      <p id="m26-location-help" class="m26-field-help m26-wide">La dirección habitual del expediente se propone automáticamente para citas presenciales.</p>
      <p class="m26-field-help m26-wide" data-appointment-overlap role="status" hidden></p>
    </div>
    <div class="m26-inline-actions">
      <button type="submit" class="m26-primary-action" data-workflow-action="create-appointment">Crear propuesta de cita</button>
    </div>
    <div data-workflow-status="appointment" aria-live="polite"></div>
  </form>`;
}

function renderAgendaReplanReview(appointment,role){
  if(role!=='coach')return '';
  const source=appointmentReplanSource(appointment.raw||appointment);
  if(!source)return '';
  return `<details class="m26-publication-confirm" data-appointment-replan-review
    data-appointment-id="${escape(source.id)}" data-client-id="${escape(source.clientId)}"
    data-source-signature="${escape(source.signature)}">
    <summary>Revisar otro horario</summary>
    <p class="m26-field-help">Solo una vista previa. La cita original y el entrenamiento no se modifican.</p>
    <p><strong>Horario actual</strong> · ${escape(formatDate(source.startAt))} — ${escape(formatDate(source.endAt))}</p>
    <p><strong>Duración</strong> · ${source.minutes} min</p>
    <label>Nuevo inicio (hora de Chile continental)<input type="datetime-local" data-appointment-replan-start></label>
    <p role="status" aria-live="polite" data-appointment-replan-status></p>
    <p hidden data-appointment-replan-result><strong>Nuevo fin previsto</strong> · <span data-appointment-replan-end></span></p>
  </details>`;
}

function renderAgendaStandaloneCard(appointment,role){
  const status=agendaAppointmentStatus(appointment);
  const confirmable=['coach','admin'].includes(role)&&
    ['propuesta','pendiente','proposal','pending'].includes(status);
  const detail=[
    modalityLabel(appointment.modality),
    appointment.location,
  ].filter(Boolean).join(' · ');
  const primary=confirmable
    ?`<div class="m26-rc39-card-actions">
        <button type="button" class="m26-primary-action"
          data-workflow-action="confirm-appointment"
          data-entity-id="${escape(appointment.id)}">Confirmar cita</button>
        <small>Al confirmar será visible para el cliente.</small>
      </div>`
    :'';
  const cancellable=role==='coach'&&
    ['propuesta','pendiente','confirmada','reprogramada'].includes(status);
  const cancellation=cancellable
    ?`<details class="m26-publication-confirm" data-appointment-cancel>
      <summary>Cancelar esta cita</summary>
      <label>Motivo de cancelación<textarea data-appointment-cancel-reason maxlength="1000" minlength="3" required></textarea></label>
      <button type="button" data-workflow-action="cancel-appointment"
        data-entity-id="${escape(appointment.id)}">Confirmar cancelación</button>
      <small>La cancelación conserva el historial y no modifica otras fechas.</small>
    </details>`
    :'';
  const controls=primary+cancellation;
  return `<article
    class="m26-rc39-session-card m30-agenda-appointment-card"
    data-appointment-card="${escape(appointment.id)}"
    tabindex="-1"
  >
    <header>
      <div>
        <p class="m26-eyebrow">${appointment.sessionId?'Entrenamiento vinculado':'Cita sin sesión enlazada'}</p>
        <h3>${escape(appointment.title)}</h3>
        <p>${escape(formatDate(appointment.startAt))}</p>
      </div>
      ${statusBadge(appointment.status||'Sin estado',/confirm|realiz|complet/i.test(status)?'success':'neutral')}
    </header>
    ${detail?`<p class="m26-rc39-location">${escape(detail)}</p>`:''}
    ${controls}
    ${renderAgendaReplanReview(appointment,role)}
  </article>`;
}

// Presentation only: every authorized appointment remains available once.
export function coachAgendaSections(appointments=[],now=new Date()){
  const clock=parseDateValue(now)?.getTime();
  const buckets={pending:[],today:[],future:[],review:[],history:[]};
  for(const [index,item] of (Array.isArray(appointments)?appointments:[]).entries()){
    const status=normalizeAppointmentStatus(item?.status);
    const day=reportCivilDate(item?.startAt);
    const start=day&&!parseCivilDate(item.startAt)?parseDateValue(item.startAt)?.getTime():null;
    const end=reportCivilDate(item?.endAt)&&!parseCivilDate(item.endAt)?parseDateValue(item.endAt)?.getTime():null;
    const valid=Number.isFinite(start)&&Number.isFinite(end)&&end>start;
    const terminal=['cancelada','realizada','ausencia_cliente','ausencia_coach'].includes(status);
    const section=terminal?'history':
      ['propuesta','pendiente'].includes(status)?'pending':
      !valid||!Number.isFinite(clock)||!['confirmada','reprogramada'].includes(status)?'review':
      end<=clock?'history':start<=clock||day===reportCivilDate(new Date(clock))?'today':'future';
    buckets[section].push({item,index,time:Number.isFinite(start)?start:null});
  }
  const labels={pending:'Propuestas por resolver',today:'Resto de hoy',future:'Próximas citas',review:'Citas por revisar',history:'Historial de citas'};
  return Object.freeze(Object.entries(buckets).filter(([,rows])=>rows.length).map(([key,rows])=>Object.freeze({
    key,label:labels[key],items:Object.freeze(rows.sort((a,b)=>{
      if(a.time===null||b.time===null)return a.time===b.time?a.index-b.index:a.time===null?1:-1;
      return (key==='history'?b.time-a.time:a.time-b.time)||a.index-b.index;
    }).map(row=>row.item))
  })));
}

function renderCoachAgendaSections(appointments,renderCard,now){
  return coachAgendaSections(appointments,now).map(group=>{
    const count=group.items.length;
    const title=escape(group.label)+' · '+count;
    const body='<div class="m26-agenda-section-cards">'+group.items.map(appointment=>renderCard(appointment)).join('')+'</div>';
    return group.key==='history'
      ?'<details class="m26-agenda-section" data-coach-agenda-group="history"><summary>'+title+'</summary>'+body+'</details>'
      :'<section class="m26-agenda-section" data-coach-agenda-group="'+escape(group.key)+'"'+(group.key==='pending'?' id="m26-coach-agenda-pending" tabindex="-1"':'')+'><h3>'+title+'</h3>'+body+'</section>';
  }).join('');
}

function renderOwnAgendaCapacity(vm,role){
  const m=vm.rc39?.coachWeeklyCapacity;
  if(role!=='coach'||vm.rc39?.role!=='coach'||!m)return '';
  const duration=value=>Number.isFinite(value)?`${Math.floor(Math.round(value)/60)} h ${String(Math.round(value)%60).padStart(2,'0')} min`:'—';
  const date=value=>`${value.slice(8,10)}/${value.slice(5,7)}/${value.slice(0,4)}`;
  const metric=(label,value)=>`<div><dt>${escape(label)}</dt><dd>${escape(duration(value))}</dd></div>`;
  const modes={presencial:'Presencial',guiada_en_app:'Guiada en app',videollamada:'Videollamada'};
  const alerts=[];
  if(m.outsideScheduleMinutes>0)alerts.push(metric('Fuera de tramos configurados',m.outsideScheduleMinutes));
  if(m.overlapMinutes>0)alerts.push(metric('Citas coincidentes',m.overlapMinutes));
  if(m.scheduleUnclassifiedMinutes>0)alerts.push(metric('Tiempo sin clasificación horaria',m.scheduleUnclassifiedMinutes));
  const uncertain=m.uncertain+m.unattributed>0;
  const days=m.days.map(day=>`<li><header><strong>${escape(COACH_AVAILABILITY_DAYS[day.weekday])}</strong><time datetime="${escape(day.date)}">${escape(date(day.date))}</time></header>
    ${m.capacityMinutes!==null?`<div data-coach-schedule-slots>${day.slots.length?day.slots.map(slot=>`<span>${escape(coachAvailabilityClock(slot.startMinute))}–${escape(coachAvailabilityClock(slot.endMinute))} · <span>${escape(modes[slot.mode])}</span></span>`).join(''):'<span>Sin tramos configurados</span>'}</div>`:''}
    <dl>${metric('Ocupación identificada',day.occupiedMinutes)}${metric('Propuestas sin confirmar',day.proposedMinutes)}${day.outsideScheduleMinutes>0?metric('Fuera de tramos configurados',day.outsideScheduleMinutes):''}${day.overlapMinutes>0?metric('Citas coincidentes',day.overlapMinutes):''}${day.scheduleUnclassifiedMinutes>0?metric('Tiempo sin clasificación horaria',day.scheduleUnclassifiedMinutes):''}</dl></li>`).join('');
  return `<section class="m26-panel m26-coach-weekly-capacity" data-coach-weekly-capacity aria-labelledby="m26-coach-capacity-title">
    <header><div><p class="m26-eyebrow">Semana actual</p><h2 id="m26-coach-capacity-title">Mi horario semanal</h2></div><span class="m26-coach-capacity-dates"><time datetime="${escape(m.week.from)}">${escape(date(m.week.from))}</time> – <time datetime="${escape(m.week.through)}">${escape(date(m.week.through))}</time></span></header>
    ${m.capacityMinutes===null?'<p class="m26-field-help">Horario semanal no acreditado</p>':'<p class="m26-field-help">Horario recurrente configurado por Administración.</p>'}
    <dl class="m26-coach-capacity-metrics">${metric('Capacidad nominal',m.capacityMinutes)}${metric('Ocupación identificada',m.occupiedMinutes)}${metric('Propuestas sin confirmar',m.proposedMinutes)}</dl>
    ${alerts.length?`<dl class="m26-coach-capacity-alerts">${alerts.join('')}</dl>`:''}
    ${uncertain?'<p class="m26-field-help">Citas sin atribución fiable</p>':''}
    <details><summary>Ver tramos y ocupación por día</summary><ul>${days}</ul></details>
    <p class="m26-field-help">No certifica huecos libres ni horas trabajadas.</p><p class="m26-field-help">La semana actual no cambia al navegar por el calendario.</p>
  </section>`;
}
function renderAgenda(vm){
  const role=vm.role||vm.rc39?.role;
  const isClient=role==='client';
  const canManage=['coach','admin'].includes(role);
  const contractModality=contractModalityOf(vm);
  const projections=isClient&&clientHasDatedRepeats(vm.rc39?.planningItems||[])
    ?(vm.rc39?.planningItems||[]):(vm.rc39?.sessionProjections||[]);
  const appointments=vm.rc39?.appointments||[];

  const proposedCount=appointments.filter((item)=>role==='coach'
    ?['propuesta','pendiente'].includes(normalizeAppointmentStatus(item?.status))
    :['propuesta','pendiente','proposal','pending'].includes(agendaAppointmentStatus(item))
  ).length;
  const confirmationOpen=Number(vm.rc39?.confirmationOpen||0);
  const changeRequests=Number(vm.rc39?.changeRequests||0);
  const needsPreparation=Number(vm.rc39?.needsPreparation||0);
  const linkedCount=appointments.filter(item=>Boolean(item.sessionId)).length;
  // Historical and cancelled entries remain in the full agenda but never masquerade
  // as the Client's next confirmed booking. Invalid dates fail closed, not the route.
  const nowMs=Date.now();
  const nextAppointment=isClient?[...appointments]
    .filter((item)=>{
      const when=Date.parse(String(item?.startAt||''));
      const status=agendaAppointmentStatus(item);
      return Number.isFinite(when)&&when>=nowMs&&
        ['confirmada','confirmado','confirmed'].includes(status);
    })
    .sort((a,b)=>Date.parse(a.startAt)-Date.parse(b.startAt))[0]||null
    :appointments[0]||null;

  // Index projections once; the old per-appointment find was quadratic.
  const projectionByAppointment=new Map();
  for(const projection of projections){
    if(!projection?.appointmentId||(isClient&&projection.visible!==true))continue;
    if(!projectionByAppointment.has(projection.appointmentId))
      projectionByAppointment.set(projection.appointmentId,projection);
  }
  const renderCard=appointment=>{
    const item=projectionByAppointment.get(appointment.id);
    return item
      ?sessionCard(item,role,contractModality,{...(vm.sessionPreviewAssets||{}),agendaReplanReview:renderAgendaReplanReview(appointment,role)})
      :renderAgendaStandaloneCard(appointment,role);
  };
  const cards=appointments.length
    ?role==='coach'?renderCoachAgendaSections(appointments,renderCard,new Date(nowMs)):appointments.map(appointment=>renderCard(appointment)).join('')
    :'<section class="m26-empty"><h3>Agenda vacía</h3><p>No hay citas dentro del alcance actual.</p></section>';

  const calendar=role==='coach'?`<section class="m26-panel m26-rc62-agenda-calendar-panel m30-agenda-calendar" aria-labelledby="m26-rc62-agenda-title">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Vista operativa</p>
            <h2 id="m26-rc62-agenda-title">Semana y día</h2>
            <p>Explora la distribución horaria. Las acciones y el detalle completo permanecen en las tarjetas de agenda.</p>
          </div>
        </div>
        <div class="m26-rc62-agenda-calendar-shell" data-rc62-agenda-calendar role="region" aria-label="Calendario operativo del Coach"></div>
      </section>`
    :'';

  const decisionStrip=canManage
    ?`<section class="m30-agenda-decision-strip" aria-label="Estado operativo de la agenda">
        <div>
          <p class="m26-eyebrow">Siguiente decisión</p>
          <h3>${proposedCount?'Revisar propuestas':'Preparar la próxima cita'}</h3>
          <p>${proposedCount
            ?'Las propuestas permanecen internas hasta confirmación.'
            :'Crea una propuesta sin hacerla visible al cliente hasta que la confirmes.'}</p>
        </div>
        <div class="m30-agenda-decision-metrics">
          <span><small>Propuestas</small><strong>${escape(proposedCount)}</strong></span>
          <span><small>Confirmaciones abiertas</small><strong>${escape(confirmationOpen)}</strong></span>
          <span><small>Cambios solicitados</small><strong>${escape(changeRequests)}</strong></span>
          <span><small>Por preparar</small><strong>${escape(needsPreparation)}</strong></span>
          <span><small>Con entrenamiento</small><strong>${escape(linkedCount)}</strong></span>
        </div>
        <div class="m26-inline-actions">
          ${role==='coach'&&proposedCount>0
            ?'<a class="m26-primary-action" href="#m26-coach-agenda-pending">Revisar propuestas</a><a class="m26-rc39-button" href="#m26-agenda-proposal-form">Nueva propuesta</a>'
            :'<a class="m26-primary-action" href="#m26-agenda-proposal-form">Nueva propuesta</a>'}
        </div>
      </section>`
    :'';

  const clientNext=isClient&&nextAppointment
    ?`<section class="m30-agenda-client-next" aria-label="Próxima cita">
        <div>
          <p class="m26-eyebrow">Próxima cita</p>
          <h3>${escape(nextAppointment.title||'Sesión IBERFIT')}</h3>
          <p>${escape(formatDate(nextAppointment.startAt))}</p>
        </div>
        ${statusBadge(nextAppointment.status||'Confirmada','success')}
      </section>`
    :'';

  const listHeading=`<div class="m30-agenda-list-heading">
    <div>
      <p class="m26-eyebrow">${isClient?'Tus citas':'Operación'}</p>
      <h2>Citas y sesiones</h2>
      <p>${isClient
        ?'Aquí aparecen únicamente las citas disponibles para ti.'
        :'Confirma propuestas, atiende cambios y prepara sesiones sin salir de la agenda.'}</p>
    </div>
    ${statusBadge(String(appointments.length),'neutral')}
  </div>`;

  return `<div
    class="m26-route m26-rc39-agenda m30-agenda-route m30-agenda-workbench-v2"
    data-m27-session-surface="agenda"
    data-agenda-role="${escape(role||'unknown')}"
    data-agenda-workbench-v2
  >
    <section class="m26-route-intro m30-agenda-intro">
      <div>
        <p class="m26-eyebrow">${isClient?'Tu agenda':'Agenda operativa'}</p>
        <h2>${isClient?'Tus próximas sesiones':'Agenda y citas'}</h2>
        <p>${escape(modalityIntro(role,contractModality))}</p>
      </div>
      ${canManage?'<a class="m26-primary-action" href="#m26-agenda-proposal-form">Crear cita</a>':''}
    </section>
    ${decisionStrip}
    ${clientNext}
    ${renderOwnAgendaCapacity(vm,role)}
    ${calendar}
    <section class="m26-panel m30-agenda-list-panel">
      ${listHeading}
      <div class="m26-rc39-week m30-agenda-list" aria-label="Sesiones y citas de la agenda">${cards}</div>
    </section>
    ${renderAgendaProposalForm(vm,role)}
  </div>`;
}
// Coach needs an actionable first screen even with years of prescribed workouts.
// Keep all cards and their actions in the document; native disclosure prevents
// a many-thousand-pixel page from overwhelming mobile session navigation.
export const COACH_SESSIONS_FIRST_PAGE=6;
// Entire Coach archive, grouped without hiding or dropping canonical actions.
export const COACH_SESSIONS_ARCHIVE_BATCH=18;
// Visual priority only. Sessions retain IDs, permissions, source objects and
// original relative order when no reliable date is available.
export function prioritizeCoachSessions(items=[],now=new Date()){
  const clock=now instanceof Date?now.getTime():new Date(now).getTime();
  const present=Number.isFinite(clock)?clock:Date.now();
  const mapped=(items||[]).map((item,index)=>{
    const at=item?.startAt?new Date(item.startAt).getTime():NaN;
    const dated=Number.isFinite(at);
    const section=!dated?1:at>=present?0:2;
    const time=section===0?at:section===2?-at:0;
    const body=item?.session?.body&&typeof item.session.body==='object'?item.session.body:item?.session||{};
    const published=body.publishedAt||body.published_at||item?.publishedAt||item?.published_at;
    const recent=typeof published==='string'?Date.parse(published):NaN;
    return {item,index,section,time,recent:Number.isFinite(recent)?recent:null};
  });
  mapped.sort((a,b)=>a.section-b.section||a.time-b.time||
    (a.section===1&&b.section===1&&a.recent!==null&&b.recent!==null?b.recent-a.recent:0)||
    (a.section===1&&b.section===1&&a.recent!==null?-1:a.section===1&&b.section===1&&b.recent!==null?1:0)||
    a.index-b.index);
  return mapped.map(({item})=>item);
}
export function renderCoachSessionsProgressive(items=[],contractModality,options={}){
  const ordered=prioritizeCoachSessions(items);
  const renderCard=(item)=>sessionCard(item,'coach',contractModality,{...options,finder:true});
  const finder=renderCoachPlanFinder('session',ordered.length,{publicationFilters:false});
  const first=ordered.slice(0,COACH_SESSIONS_FIRST_PAGE).map(renderCard).join('');
  const remaining=ordered.slice(COACH_SESSIONS_FIRST_PAGE);
  if(!remaining.length)return finder+first;
  const more=remaining.length<=COACH_SESSIONS_ARCHIVE_BATCH
    ?remaining.map(renderCard).join('')
    :Array.from({length:Math.ceil(remaining.length/COACH_SESSIONS_ARCHIVE_BATCH)},(_,batch)=>{
      const offset=batch*COACH_SESSIONS_ARCHIVE_BATCH;
      const slice=remaining.slice(offset,offset+COACH_SESSIONS_ARCHIVE_BATCH);
      const from=COACH_SESSIONS_FIRST_PAGE+offset+1;
      const to=from+slice.length-1;
      return '<details class="m26-rc39-coach-batch" data-coach-sessions-batch>'+
        '<summary class="m26-rc39-coach-batch-toggle"><span>Sesiones '+escape(String(from))+'–'+escape(String(to))+'</span><span aria-hidden="true">+</span></summary>'+
        '<div class="m26-rc39-week m26-rc39-coach-batch-body">'+slice.map(renderCard).join('')+'</div></details>';
    }).join('');
  return `${finder}${first}<details class="m26-rc39-coach-more" data-coach-sessions-more>
    <summary class="m26-rc39-coach-more-toggle">
      <span><strong>Ver otras ${escape(String(remaining.length))} sesiones</strong>
      <small>Consulta, reutiliza o prepara entrenamientos anteriores sin perder ninguna sesión.</small></span>
      <span class="m26-rc39-coach-more-indicator" aria-hidden="true">+</span>
    </summary>
    <div class="m26-rc39-week m26-rc39-coach-more-grid">${more}</div>
  </details>`;
}
// SIGNATURE B32: one clearly actionable surface first; other records remain
// accessible without an unbounded vertical scroll or duplicated start controls.
function renderClientSessionsProgressive(items,contractModality,options={}){
  const actionable=(item)=>options.serviceActive!==false&&clientSessionActionable(item)&&
    experienceFor(item,'client',contractModality).clientLiveWorkout;
  const ordered=prioritizeClientPublishedSessions(items,{serviceActive:options.serviceActive!==false,contractModality});
  const display=clientSessionDisplayBuckets(ordered,actionable);
  const render=(item)=>sessionCard(item,'client',contractModality,options);
  return `${display.readyCount>1?`<p class="m26-session-available-summary" data-session-available-count="${display.readyCount}">${display.readyCount} entrenamientos disponibles</p>`:''}${display.foreground.map(render).join('')}${display.additionalReady.length?`<details class="m26-signature-ready-overflow" data-signature-ready-overflow><summary>Ver otros ${display.additionalReady.length} entrenamientos disponibles</summary><div class="m26-signature-archive-list">${display.additionalReady.map(render).join('')}</div></details>`:''}${display.history.length?`<details class="m26-signature-session-archive" data-signature-session-archive><summary>Ver otras ${display.history.length} sesiones para consultar</summary><div class="m26-signature-archive-list">${display.history.map(render).join('')}</div></details>`:''}`;
}
function renderSessions(vm,{renderCoachPreparation=null}={}){
  const role=vm.role||vm.rc39?.role;
  const contractModality=contractModalityOf(vm);
  const items=(role==='client'&&clientHasDatedRepeats(vm.rc39?.planningItems||[])
    ?(vm.rc39?.planningItems||[]):(vm.rc39?.sessionProjections||[])).filter((item)=>role!=='client'||item.visible);
  // Client follows one deliberate path: Ver sesión -> Comenzar entrenamiento.
  // Never infer client permissions from badges, modality or a convenient CTA.
  const routePrimary=['coach','admin'].includes(role)
    ?'<button type="button" class="m26-primary-action" data-workflow-action="open-session-builder">Crear sesión</button>'
    :'';
  const client=role==='client';
  const multipleDates=client&&clientHasDatedRepeats(items);
  const ready=client&&vm.serviceActive!==false&&items.some((item)=>
    experienceFor(item,role,contractModality).clientLiveWorkout&&clientSessionActionable(item));
  const clientState=!items.length?'empty':vm.serviceActive===false&&client?'paused':ready?'ready':'published';
  // One purpose per message. A ready Client sees the authorized session and
  // its CTA immediately; no three competing explanatory boxes before it.
  const clientBrief=clientState==='paused'?[
    'Entrenamiento en pausa',
    'Puedes consultar tus sesiones, pero todavía no puedes comenzar una nueva.',
  ]:null;
  const sessionJourney=client&&clientState==='published'
    ?'<p class="m26-signature-client-session-guidance" data-signature-session-guidance="published">Consulta tus sesiones. Las dirigidas por tu Coach se realizan con su supervisión.</p>'
    :'';
  const clientBriefMarkup=clientBrief?'<aside class="m26-client-sessions-brief" data-client-sessions-brief="paused" aria-label="Estado de tus sesiones"><span class="m26-eyebrow">Tu entrenamiento</span><strong>'+clientBrief[0]+'</strong><p>'+clientBrief[1]+'</p></aside>':'';
  const empty=client
    ?'<section class="m26-empty m26-client-sessions-empty" data-client-session-empty><p class="m26-eyebrow">A tu ritmo, con criterio</p><h3>Sin sesiones</h3><p>Tu Coach todavía no ha publicado sesiones para ti. Puedes consultar tu planificación o registrar cómo te encuentras, sin esperar a tener un entrenamiento disponible.</p><div class="m26-inline-actions"><button type="button" class="m26-primary-action" data-m26-area="actividad">Registrar cómo estoy</button><button type="button" data-m26-area="planificacion">Revisar mi planificación</button></div></section>'
    :'<section class="m26-empty"><h3>Sin sesiones</h3><p>No hay sesiones dentro del expediente activo.</p></section>';
  const introLabel=client&&normalizeClientModality(contractModality)===null
    ?'Sesiones · IBERFIT'
    :`Sesiones · ${escape(clientModalityLabel(contractModality))}`;
  const sessionCards=items.length
    ?role==='coach'
      ?renderCoachSessionsProgressive(items,contractModality,{serviceActive:vm.serviceActive!==false,...(vm.sessionPreviewAssets||{})})
      :client
        ?multipleDates
          ?renderClientDatedPlanning(items,{contractModality,serviceActive:vm.serviceActive!==false,assets:vm.sessionPreviewAssets||{},expandAll:true,now:vm.rc39?.generatedAt||new Date()})
          :renderClientSessionsProgressive(items,contractModality,{serviceActive:vm.serviceActive!==false,...(vm.sessionPreviewAssets||{})})
        :items.map((item)=>sessionCard(item,role,contractModality,{serviceActive:vm.serviceActive!==false,...(vm.sessionPreviewAssets||{})})).join('')
    :empty;
  const preparation=role==='coach'&&typeof renderCoachPreparation==='function'?renderCoachPreparation(vm):'';
  return `<div class="m26-route m26-rc39-sessions" data-m27-session-surface="sessions" data-client-session-state="${client?clientState:'professional'}" data-client-modality="${escape(normalizeClientModality(contractModality)||'unknown')}"><section class="m26-route-intro"><div><p class="m26-eyebrow">${introLabel}</p><h2>${client?'Tu entrenamiento':'Preparación y ejecución'}</h2>${client?'':`<p>${escape(modalityIntro(role,contractModality))}</p>`}</div>${routePrimary}</section>${sessionJourney}${clientBriefMarkup}${preparation}<section class="m26-rc39-week"${role==='coach'?' id="m26-coach-session-cards" data-plan-finder-scope':''}>${sessionCards}</section>${client?renderCompletedSessionHistory(vm,{hideEmpty:!items.length}):''}${client&&typeof vm.qaDatedPanel==='string'?vm.qaDatedPanel:''}</div>`;
}
export function renderRc39Route(vm,options={}){
  if(!vm?.rc39)return null;
  if(vm.kind==='planificacion'&&vm.role==='client')return renderClientPlanning(vm);
  if(vm.kind==='agenda')return renderAgenda(vm);
  if(vm.kind==='sesion')return renderSessions(vm,options);
  return null;
}