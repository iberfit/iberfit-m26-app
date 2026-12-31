import {initialIriCompletionReceipt} from '../workflows/iri-2-longitudinal.js';
import {freeActivitySharingHost} from '../activities/free-activity-sharing-route.js';
import {freeActivityPilotHost} from '../activities/free-activity-panel.js';
import {SEGMENTAL_REGIONS,SEGMENTAL_FIELDS,segmentalFieldName} from '../workflows/iri-report-measurements.js';
import {renderProposalRecovery} from '../intelligence/proposal-ui.js';
import {renderProtectedRecoveryReview} from '../workflows/protected-recovery-review-ui.js';
import {renderCommunicationRoute} from '../communication/route-render.js';
import {coachPriorityTaskKey} from '../experience/coach-cockpit.js';
import {projectCoachTodayAgenda} from '../experience/coach-today-agenda.js';
import {areaAllowedForRole} from '../shell/navigation.js';
import {buildCoachFollowUpPlan} from '../engagement/adherence-engine.js';
import {renderAdminRoute} from '../admin/route-render.js';
import {renderRc39Route} from '../rc39/route-render.js';
import {renderCompletedSessionHistory} from '../rc39/completed-session-history.js';
import {sessionHasExecutableBlocks,sessionReadyToStart,actorCanExecuteSession,sessionIdOf,clientIdOf} from '../rc39/session-policy.js';
import {IBERFIT_UI_LOCALE,castilianEntityLabel,castilianOperationDetail,castilianPlatformLabel,castilianSourceLabel,castilianStatusLabel} from '../ui/castellano.js';
import {civilDateInTimeZone,formatIberfitDate,reportCivilDate} from '../domain/civil-date.js';
import {finiteOptionalNumber} from '../domain/optional-number.js';
import {formatSleepDuration} from '../wearables/duration-format.js';
import {renderClientDeviceHub,deviceConfirmedStats} from '../wearables/device-hub.js';
import {clientWearableActivation} from '../wearables/activation-experience.js';
import {renderClientTodayHealth,renderClientTodayActivity} from '../wearables/client-health-snapshot.js';
import {renderClientDayContext} from '../experience/client-day-context.js';
import {buildCoachSessionReviewCues,classifyPreparationCheckin} from '../intelligence/session-adjustment-cues.js';
import {renderPreparedSessionOutline} from '../intelligence/prepared-session-outline.js';
import {renderPeriodizationBoard,renderClientCycleGoal} from '../planning/periodization-workbench.js';
import {renderCoachPlanFinder} from '../planning/coach-plan-finder.js';
export {hydrateCoachPlanningBatchOnToggle} from '../planning/coach-plan-finder.js';
import {GOAL_UNITS,goalMeasurementFormFields} from '../planning/goal-measurement.js';
import {renderExerciseLibraryGroups,renderExerciseMediaCredit} from '../library/exercise-media-ui.js';
import {iriProtocolsForStep} from '../workflows/iri-protocol-catalog.js';
import {renderProfessionalFollowupHost} from '../workflows/professional-followup-ui.js';
import {renderLongitudinalDataExperience,renderProgressDecisionLayer,clientHasLongitudinalObservations,renderDataTrustStrip,wearableSummaryTrust,wearableRecordTrust} from '../data-experience/index.js';
import {renderGuidanceTrigger} from '../guidance/contextual-guidance.js';
import {checkinValues,progressSummaryHasEvolutionEvidence,recordedVolumeCoverageLabel,recordedSportCards,recordedStrengthCards} from '../engagement/progress-engine.js';
import {confirmedScheduledCompletion,scheduledCompletionCopy} from '../engagement/progress-continuity.js';
import {renderIberfitIcon} from '../design/icons.js';
import {renderAthleticClientEvidence} from '../design/athletic-client-evidence.js';
import {renderPosthogConsentPanel} from '../analytics/posthog-manual.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {getIberfitLanguage,getIberfitLocale} from '../ui/i18n.js';
import {renderMotionPreferenceControl} from '../ui/motion-preference-ui.js';
import {professionalAccessTone,professionalServiceTone} from '../ui/professional-status-tone.js';
function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}
function emptyState(title, copy) {
  return `<section class="m26-empty"><div class="m26-empty-mark" aria-hidden="true">I</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(copy)}</p></section>`;
}
function stat(label, value, note = '') {
  return `<article class="m26-stat"><span>${escapeHtml(label)}</span><strong${String(value??"").trim().length>14?' class="is-text"':""}>${escapeHtml(value)}</strong>${note ? `<small>${escapeHtml(note)}</small>` : ''}</article>`;
}
function badge(text, kind = 'neutral') { return `<span class="m26-badge is-${escapeHtml(kind)}">${escapeHtml(text)}</span>`; }
function professionalClientContextBar(clientContext,{activeArea=''}={}){
  if(!clientContext?.id)return '';
  const areas=[
    ['expediente','Expediente'],
    ['planificacion','Planificación'],
    ['sesion','Sesiones'],
    ['progreso','Progreso'],
  ];
  const nav=areas.map(([area,label])=>`<button type="button" data-m26-area="${escapeHtml(area)}"${area===activeArea?' aria-current="page"':''}>${escapeHtml(label)}</button>`).join('');
  return `<section class="m26-professional-client-context" aria-label="Cliente de trabajo activo">
    <div class="m26-professional-client-context-copy">
      <p class="m26-eyebrow">Trabajando con</p>
      <strong>${escapeHtml(clientContext.name||'Cliente')}</strong>
      <small>${escapeHtml(clientContext.modality||'Modalidad por definir')}</small>
    </div>
    <nav class="m26-professional-client-context-nav" aria-label="Ruta de trabajo del cliente">${nav}</nav>
  </section>`;
}
function countLabel(count,singular,plural){const value=Number(count||0);return `${value} ${value===1?singular:(plural||`${singular}s`)}`;}
function hasTrainingSurface(serviceKind){
  const kind=String(serviceKind??'').trim().toLowerCase();
  return kind!=='none'&&kind!=='iri_only';
}
function lacksTrainingSurface(serviceKind){return !hasTrainingSurface(serviceKind);}
function foldSearch(value){return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();}
function guideEventToken(...parts){
  let hash=0x811c9dc5;
  const source=JSON.stringify(parts);
  for(const char of source){
    hash^=char.charCodeAt(0);
    hash=Math.imul(hash,0x01000193);
  }
  return (hash>>>0).toString(16).padStart(8,'0');
}
function operationBanner(operations) {
  if (!operations.pending && !operations.conflicts && !operations.rejected) return '';
  const parts = [];
  if (operations.pending) parts.push(`${operations.pending} pendiente${operations.pending === 1 ? '' : 's'}`);
  if (operations.conflicts) parts.push(`${operations.conflicts} conflicto${operations.conflicts === 1 ? '' : 's'}`);
  if (operations.rejected) parts.push(`${operations.rejected} por revisar`);
  const kind = operations.conflicts ? 'danger' : operations.rejected ? 'warning' : 'pending';
  return `<section class="m26-notice is-${kind}" role="status"><strong>Sincronización protegida</strong><p>${escapeHtml(parts.join(' · '))}. Ningún cambio se muestra como confirmado hasta completar la sincronización segura.</p></section>`;
}

// A progress/recovery count is diagnostic, never a red alarm on the Client
// welcome screen. Preserve access to exact pending/rejected counts inside a
// calm, collapsed disclosure; do not pretend a failed write was confirmed.
function clientOperationNeedsReview(operations={}){
  return [operations.conflicts,operations.rejected].some(value=>Number.isSafeInteger(value)&&value>0);
}
function clientOperationDisclosure(operations={}){
  const pending=Number.isSafeInteger(operations.pending)?Math.max(0,operations.pending):0;
  const conflicts=Number.isSafeInteger(operations.conflicts)?Math.max(0,operations.conflicts):0;
  const rejected=Number.isSafeInteger(operations.rejected)?Math.max(0,operations.rejected):0;
  if(!pending&&!conflicts&&!rejected)return '';
  const issues=clientOperationNeedsReview(operations);
  const tx=value=>iberfitSurfaceTranslate(value,{language:getIberfitLanguage()});
  const count=(n,singular,plural)=>n+' '+tx(n===1?singular:plural);
  const parts=[
    pending?count(pending,'cambio pendiente','cambios pendientes'):null,
    conflicts?count(conflicts,'conflicto','conflictos'):null,
    rejected?count(rejected,'cambio por revisar','cambios por revisar'):null,
  ].filter(Boolean).join(' · ');
  return '<details class="m26-client-sync-disclosure" data-m26-client-sync-disclosure'+(issues?' data-recovery-required="true"':'')+'>'
    +'<summary>'+escapeHtml(tx(issues?'Revisar cambios pendientes':'Estado de tus cambios'))+'</summary>'
    +'<div><p>'+escapeHtml(parts)+'. '+escapeHtml(tx('Los cambios todavía no confirmados no aparecen como completados.'))+'</p>'
    +'<button type="button" data-m26-area="ajustes">'+escapeHtml(tx('Consultar sincronización'))+'</button></div>'
    +'</details>';
}
function appointmentCard(item,{canManage=false,canStartSession=false,canCancel=false,coachTodayPriority=false}={}) {
  const detail=[item.modality,item.location]
    .filter(Boolean)
    .filter((value,index,list)=>list.indexOf(value)===index)
    .join(' · ');
  const confirmable=canManage&&['propuesta','pendiente'].includes(String(item.statusRaw||'').toLowerCase());
  const startable=
    canStartSession&&
    Boolean(item.sessionId)&&
    String(item.statusRaw||'').toLowerCase()==='confirmada';

  const primary=confirmable
    ? `<div class="m26-list-card-actions"><button type="button" class="m26-primary-action" data-workflow-action="confirm-appointment" data-entity-id="${escapeHtml(item.id)}">Confirmar cita</button><small>Al confirmar será visible para el cliente.</small></div>`
    : startable
      ? `<div class="m26-list-card-actions"><button type="button" class="m26-primary-action" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(item.sessionId)}">Comenzar entrenamiento</button><small>Abre la sesión publicada vinculada a esta cita.</small></div>`
      : '';
  const rawStatus=String(item.statusRaw||'').toLowerCase();
  const cancellable=canCancel&&['propuesta','pendiente','confirmada','reprogramada'].includes(rawStatus);
  const cancellation=cancellable
    ?`<details class="m26-publication-confirm" data-appointment-cancel><summary>Cancelar esta cita</summary><label>Motivo de cancelación<textarea data-appointment-cancel-reason maxlength="1000" minlength="3" required></textarea></label><button type="button" data-workflow-action="cancel-appointment" data-entity-id="${escapeHtml(item.id)}">Confirmar cancelación</button><small>La cancelación no borra el historial. Las fechas independientes se gestionan por su ejecución individual.</small></details>`
    :'';
  const controls=primary+cancellation;
  return `<article class="m26-list-card m26-appointment-card"${coachTodayPriority?' data-coach-today-next="true"':''}><div><p class="m26-eyebrow">${escapeHtml(item.dateLabel)}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(detail||'Modalidad pendiente de definir')}</p></div><div class="m26-appointment-state">${badge(item.status,/confirm|realiz|complet/i.test(item.status)?'success':'neutral')}${controls}</div></article>`;
}
function clientIriState(client={}) {
  if (client?.iri?.confirmed===true) return 'completed';
  if (Number(client.iri?.coverageCount || 0) > 0) return 'progress';
  return 'pending';
}
function clientCard(client, selected = false) {
  const noTrainingService=lacksTrainingSurface(client.experience?.serviceKind);
  const iriState = clientIriState(client);
  const iri = client.iri
    ? client.iri.confirmed
      ? 'IRI completado · 7 etapas'
      : client.iri.coverageCount > 0
        ? `IRI en preparación · ${client.iri.coverageLabel}`
        : 'IRI en preparación'
    : 'IRI no iniciado';
  const statusText = /no informado/i.test(client.status || '')
    ? 'Estado por definir'
    : client.status;
  const accessText = client.accessKnown ? (client.access||'Acceso configurado') : 'Acceso no configurado';
  const objective = client.profile?.primaryObjective || 'Objetivo pendiente de registrar';
  const frequency = noTrainingService
    ? 'Sin entrenamiento activo'
    : client.profile?.weeklyFrequency
      ? `${client.profile.weeklyFrequency} sesiones/semana`
      : 'Frecuencia pendiente';
  const nextStep = client.nextAction?.label || 'Revisar seguimiento';
  const experienceLabel =
    client.experience?.stageLabel ||
    'Seguimiento por revisar';
  const experiencePriority =
    Number(client.experience?.priority || 5);
  const experienceStage =
    String(client.experience?.stage || 'unknown');
  const searchable = foldSearch(
    [
      client.name,
      client.modality,
      statusText,
      accessText,
      iri,
      objective,
      frequency,
      experienceLabel,
      client.profile?.email,
      client.profile?.phone,
    ]
      .filter(Boolean)
      .join(' ')
  );
  const accessTone = professionalAccessTone(client);

  return `<article class="m26-client-card${selected ? ' is-selected' : ''}" data-client-text="${escapeHtml(searchable)}" data-client-iri="${iriState}" data-client-modality="${escapeHtml(foldSearch(client.modality))}" data-client-name="${escapeHtml(foldSearch(client.name))}" data-client-priority="${escapeHtml(experiencePriority)}" data-client-stage="${escapeHtml(experienceStage)}">
    <button type="button" data-m26-select-client="${escapeHtml(client.id)}" aria-label="Abrir expediente de ${escapeHtml(client.name)}">
      <div class="m26-client-avatar" data-iberfit-avatar-client="${escapeHtml(client.id)}" aria-hidden="true">${escapeHtml(client.name.slice(0, 1).toUpperCase())}</div>
      <div class="m26-client-copy"><p class="m26-eyebrow">${escapeHtml(client.modality)}</p><h3>${escapeHtml(client.name)}</h3><p>${escapeHtml(iri)} · ${escapeHtml(frequency)}</p><small>${escapeHtml(objective)}</small><strong class="m26-client-next">Siguiente: ${escapeHtml(nextStep)}</strong></div>
      <div class="m26-client-meta">${selected ? badge('Expediente activo', 'success') : ''}${noTrainingService?badge('Sin entrenamiento','neutral'):badge(experienceLabel, experienceStage === 'active' ? 'success' : experienceStage === 'unknown' ? 'neutral' : 'pending')}${badge(statusText, professionalServiceTone(statusText))}${badge(accessText, accessTone)}<small>${noTrainingService?'Sin servicio de entrenamiento activo':client.nextAppointment ? `Próxima cita: ${escapeHtml(client.nextAppointment.dateLabel)}` : 'Sin cita programada'}</small><span class="m26-card-action">Abrir expediente</span></div>
    </button>
  </article>`;
}

function coachPriorityCard(item={}) {
  const tone=
    item.kind==='critical'
      ?'danger'
      :item.kind==='warning'
        ?'warning'
        :item.kind==='process'
          ?'pending'
          :'neutral';

  return `<article class="m26-list-card m26-coach-priority-card" data-coach-priority-task="${escapeHtml(coachPriorityTaskKey(item)||'')}">
    <div>
      <p class="m26-eyebrow">${escapeHtml(item.stageLabel||'Seguimiento')}</p>
      <h3>${escapeHtml(item.clientName||'Cliente')}</h3>
      <p><strong>${escapeHtml(item.reason||'Revisión pendiente')}</strong></p>
      <small>${escapeHtml(item.detail||'')}</small>
      <strong class="m26-client-next">${escapeHtml(item.guidance||'Revisar expediente.')}</strong>
    </div>
    <div class="m26-list-card-actions">
      ${badge(item.signalLabel||'Seguimiento',tone)}
      <button
        type="button"
        class="m26-text-action"
        data-m26-select-client="${escapeHtml(item.clientId||'')}"
        aria-label="Abrir expediente de ${escapeHtml(item.clientName||'cliente')}"
      >Abrir expediente</button>
    </div>
  </article>`;
}

function coachHomeClientCard(client={}) {
  const name=client.name||'Cliente';
  const modality=client.modality||'Modalidad por definir';
  const nextLabel=client.nextAction?.label||'Revisar seguimiento';
  const nextAppointment=client.nextAppointment?.dateLabel||'Sin cita programada';
  const targetArea=String(client.nextAction?.area||'').trim();
  const actionAttrs=targetArea
    ?`data-m26-coach-action="true" data-m26-client-id="${escapeHtml(client.id||'')}" data-m26-target-area="${escapeHtml(targetArea)}"`
    :`data-m26-select-client="${escapeHtml(client.id||'')}"`;
  const ariaLabel=targetArea
    ?`${nextLabel} · ${name}`
    :`Abrir expediente de ${name}`;

  return `<article class="m26-coach-home-client">
    <button
      type="button"
      ${actionAttrs}
      aria-label="${escapeHtml(ariaLabel)}"
    >
      <span class="m26-coach-home-client-avatar" data-iberfit-avatar-client="${escapeHtml(client.id||'')}" aria-hidden="true">${escapeHtml(name.slice(0,1).toUpperCase())}</span>
      <span class="m26-coach-home-client-copy">
        <strong>${escapeHtml(name)}</strong>
        <small>${escapeHtml(modality)} · ${escapeHtml(nextAppointment)}</small>
        <span>${escapeHtml(nextLabel)}</span>
      </span>
      <b aria-hidden="true">→</b>
    </button>
  </article>`;
}

// SIGNATURE B3.1: Coach native progressive lists preserve all original actions.
function renderCoachProgressiveRecords(items,renderItem,{visible=4,batch=18,kind="agenda",label="Registros"}={}){
  const list=Array.isArray(items)?items:[];
  const first=list.slice(0,visible).map(renderItem).join("");
  const rest=list.slice(visible);
  if(!rest.length)return first;
  const groups=[];
  for(let offset=0;offset<rest.length;offset+=batch){
    const part=rest.slice(offset,offset+batch);
    const from=visible+offset+1,to=from+part.length-1;
    groups.push(`<details class="m26-coach-records-batch" data-coach-records-batch>
      <summary>${escapeHtml(label)} ${from}–${to}<span aria-hidden="true">+</span></summary>
      <div class="m26-stack">${part.map(renderItem).join("")}</div>
    </details>`);
  }
  return `${first}<details class="m26-coach-records-archive" data-coach-records-archive="${escapeHtml(kind)}">
    <summary>Consultar ${rest.length} ${escapeHtml(label.toLowerCase())} más<span aria-hidden="true">+</span></summary>
    <div class="m26-coach-records-batches">${groups.join("")}</div>
  </details>`;
}
// A count can be available while the underlying decision cards are absent.
 // Never interpret incomplete or inconsistent evidence as an all-clear.
export function coachHomePortfolioEvidence(cockpit){
  const total=cockpit?.totalClients;
  const count=cockpit?.attentionCount;
  const validTotal=Number.isSafeInteger(total)&&total>=0;
  const validCount=validTotal&&Number.isSafeInteger(count)&&count>=0&&count<=total;
  const items=Array.isArray(cockpit?.items)?cockpit.items:null;
  const urgent=Boolean(cockpit?.riskFocus)||Boolean(items?.some(item=>['critical','warning','process'].includes(item?.kind)));
  const attentionCount=validCount&&!(count===0&&urgent)?count:null;
  const state=attentionCount===null?'unknown':attentionCount>0?'attention':total===0?'empty':'clear';
  return Object.freeze({state,attentionCount,portfolioCount:validTotal?total:null,
    hasDetails:Array.isArray(items)&&items.some(item=>['critical','warning','process'].includes(item?.kind))});
}

// Administrative evidence gaps are follow-up tasks, not physical risk.
function isAgendaEvidenceReview(item){
  return item?.kind==='warning'&&item?.source==='adaptive-experience'
    &&item?.nextAction?.key==='review_adherence_session'
    &&item?.decisionType==='adherence_evidence_pending';
}

function renderCoachHoyRoute(vm) {
  const cockpit=vm.coachCockpit||null;
  const proposalCount=vm.proposals?.length||0;
  const appointments=Array.isArray(vm.appointments)?vm.appointments:[];
  const upcoming=Array.isArray(vm.upcoming)?vm.upcoming:[];
  const clients=Array.isArray(vm.clients)?vm.clients:[];
  const allAttentionItems=Array.isArray(cockpit?.items)?cockpit.items:[];
  const riskFocus=isAgendaEvidenceReview(cockpit?.riskFocus)
    ?allAttentionItems.find(item=>['critical','warning'].includes(item?.kind)&&!isAgendaEvidenceReview(item))||null
    :cockpit?.riskFocus||null;
  const processFocus=(cockpit?.items||[]).find((item)=>item?.kind==='process')||null;
  const fallbackClientAction=!cockpit
    ?clients.find((item)=>item?.nextAction?.label)||null
    :null;
  // Today's agenda deliberately includes completed earlier appointments.
  // Never promote one of those as the "next session". Only the confirmed,
  // chronological future projection is eligible for that priority.
  const todayAgenda=projectCoachTodayAgenda(appointments,upcoming);
  const todayAppointment=todayAgenda.next;
  const upcomingAppointment=todayAgenda.nextOutsideToday;

  const clientsById=new Map();
  for(const item of clients){
    const id=String(item?.id||'').trim();
    if(!clientsById.has(id))clientsById.set(id,item);
  }
  const appointmentClient=(appointment)=>{
    const clientId=String(appointment?.clientId||'').trim();
    return clientsById.get(clientId)||null;
  };

  const portfolio=coachHomePortfolioEvidence(cockpit);
  const portfolioClear=portfolio.state==='clear';
  let primary={
    tone:portfolioClear?'success':portfolio.state==='attention'?'pending':'neutral',
    eyebrow:portfolioClear?'Todo al día':'Seguimiento',
    title:portfolioClear?'Tu cartera está al día':portfolio.state==='empty'?'Empieza por tu cartera':'Revisar seguimiento',
    copy:portfolio.state==='attention'
      ?'Hay clientes que requieren atención. Revisa tu cartera antes de continuar.'
      :portfolioClear?'Continúa con la próxima sesión o prepara trabajo futuro.'
      :portfolio.state==='empty'?'Cuando tengas clientes asignados, su siguiente acción aparecerá aquí.'
      :'El estado de atención de la cartera aún no está disponible.',
    area:portfolioClear?'agenda':'clientes',
    clientId:null,
    label:portfolioClear?'Abrir agenda':'Abrir clientes',
  };

  if(vm.operations?.conflicts){
    primary={
      tone:'danger',
      eyebrow:'Requiere atención',
      title:'Resolver conflicto operativo',
      copy:'Hay cambios que necesitan revisión antes de continuar.',
      area:'verificacion',
      clientId:null,
      label:'Revisar operaciones',
    };
  }else if(riskFocus){
    primary={
      tone:riskFocus.kind==='critical'?'danger':'warning',
      eyebrow:'Prioridad ahora',
      title:riskFocus.clientName||'Cliente',
      copy:riskFocus.reason||riskFocus.signalLabel||'Revisión pendiente',
      area:'expediente',
      clientId:riskFocus.clientId||null,
      label:'Abrir expediente',
    };
  }else if(todayAppointment){
    const client=appointmentClient(todayAppointment);
    const canPrepare=Boolean(client?.id)&&client.serviceActive!==false;
    primary={
      tone:canPrepare?'success':'neutral',
      eyebrow:'Próxima sesión',
      title:client?.name||todayAppointment.title||'Sesión de hoy',
      copy:[todayAppointment.dateLabel,todayAppointment.modality].filter(Boolean).join(' · '),
      area:canPrepare?'sesion':'agenda',
      clientId:canPrepare?client.id:null,
      label:canPrepare?'Preparar sesión':'Abrir agenda',
    };
  }else if(proposalCount){
    primary={
      tone:'pending',
      eyebrow:'Decisión pendiente',
      title:countLabel(proposalCount,'Propuesta por revisar','Propuestas por revisar'),
      copy:'Confirma o ajusta la agenda antes de continuar.',
      area:'agenda',
      clientId:null,
      label:'Revisar propuestas',
    };
  }else if(processFocus){
    primary={
      tone:'pending',
      eyebrow:'Siguiente decisión',
      title:processFocus.clientName||'Seguimiento',
      copy:processFocus.reason||processFocus.stageLabel||'Hay un paso del recorrido por completar.',
      area:processFocus.nextAction?.area||'clientes',
      clientId:processFocus.clientId||null,
      label:processFocus.actionCtaLabel||processFocus.nextAction?.label||'Abrir expediente',
    };
  }else if(fallbackClientAction){
    primary={
      tone:'pending',
      eyebrow:'Siguiente acción',
      title:fallbackClientAction.nextAction?.label||'Revisar seguimiento',
      copy:fallbackClientAction.nextAction?.reason||'Continúa con el siguiente paso del cliente.',
      area:fallbackClientAction.nextAction?.area||'clientes',
      clientId:fallbackClientAction.id||null,
      label:fallbackClientAction.nextAction?.label||'Abrir expediente',
    };
  }else if(upcomingAppointment){
    const client=appointmentClient(upcomingAppointment);
    const canPrepare=Boolean(client?.id)&&client.serviceActive!==false;
    primary={
      tone:'neutral',
      eyebrow:'Próxima cita',
      title:client?.name||upcomingAppointment.title||'Próxima sesión',
      copy:[upcomingAppointment.dateLabel,upcomingAppointment.modality].filter(Boolean).join(' · '),
      area:canPrepare?'sesion':'agenda',
      clientId:canPrepare?client.id:null,
      label:canPrepare?'Preparar sesión':'Abrir agenda',
    };
  }

  const primaryAction=primary.clientId
    ?`<button type="button" class="m26-primary-action" data-m26-coach-action="true" data-m26-client-id="${escapeHtml(primary.clientId)}" data-m26-target-area="${escapeHtml(primary.area)}">${escapeHtml(primary.label)}</button>`
    :`<button type="button" class="m26-primary-action" data-m26-area="${escapeHtml(primary.area)}">${escapeHtml(primary.label)}</button>`;

  // The hero is the only primary action in Coach Hoy. Keep every destination
  // discoverable, but do not render its identical global destination twice.
  // Client-scoped hero actions are different from global quick destinations.
  const quickActions=[
    {area:'clientes',label:'Clientes',glyph:'users'},
    {area:'planificacion',label:'Programar entrenamiento',glyph:'dumbbell'},
    {area:'agenda',label:'Agenda',glyph:'calendar-days'},
  ].filter(({area})=>Boolean(primary.clientId)||area!==primary.area);

  // One visible decision: preserve the original full item in an accessible
  // disclosure while retaining all other independent follow-up entries.
  const heroAttentionItem=primary.area==='expediente'&&primary.clientId
    &&riskFocus&&allAttentionItems.includes(riskFocus)
    &&String(riskFocus.clientId||'')===String(primary.clientId)
      ?riskFocus:null;
  const supportingAttentionItems=heroAttentionItem
    ?allAttentionItems.filter(item=>item!==heroAttentionItem)
    :allAttentionItems;
  const heroAttentionDetails=heroAttentionItem
    ?`<details class="m26-coach-records-archive" data-coach-hero-context>
      <summary>Contexto de la prioridad destacada<span aria-hidden="true">+</span></summary>
      <div class="m26-stack">${coachPriorityCard(heroAttentionItem)}</div>
    </details>`:'';

  const {attentionCount,portfolioCount}=portfolio;
  const attentionStatus=attentionCount===null?'Sin datos':attentionCount
    ?countLabel(attentionCount,'requiere atención','requieren atención')
    :portfolio.state==='empty'?'Sin clientes':'Cartera al día';
  const attentionMeter=attentionCount!==null&&portfolioCount>0
    ?`<progress max="${escapeHtml(portfolioCount)}" value="${escapeHtml(attentionCount)}" aria-label="${escapeHtml(attentionStatus)}">${escapeHtml(attentionStatus)}</progress>`
    :'';
  const operationStatus=vm.operations?.pending
    ?'Sincronizando cambios'
    :vm.operations?.rejected
      ?'Cambios por revisar'
      :null;

  // A confirmed appointment may remain in today's history after its slot.
  // Keep it readable in the agenda, but never offer a stale Start control.
  const agendaBody=appointments.length
    ?renderCoachProgressiveRecords(todayAgenda.ordered,(item)=>{
        const linkedClient=appointmentClient(item);
        return appointmentCard(item,{
          canStartSession:linkedClient?.serviceActive!==false&&todayAgenda.canStart(item),
          coachTodayPriority:item===todayAgenda.next,
        });
      },{visible:4,batch:18,kind:'hoy',label:'Citas'})
    :`<div class="m26-coach-home-clear">
        <span aria-hidden="true">✓</span>
        <div><strong>Agenda libre hoy</strong><small>Sin sesiones confirmadas.</small></div>
      </div>`;

  const attentionBody=cockpit?.totalClients===0
    ?`<div class="m26-coach-home-clear">
        <span aria-hidden="true">+</span>
        <div><strong>Empieza por tu cartera</strong><small>Añade o recibe tu primer cliente.</small></div>
      </div>`
    :allAttentionItems.length
      ?`<div class="m26-stack">${heroAttentionDetails}${supportingAttentionItems.length
        ?renderCoachProgressiveRecords(supportingAttentionItems,coachPriorityCard,{visible:4,batch:18,kind:'prioridades',label:'Prioridades'})
        :''}</div>`
      :portfolioClear?`<div class="m26-coach-home-clear">
          <span aria-hidden="true">✓</span>
          <div><strong>Cartera al día</strong><small>Sin revisiones prioritarias.</small></div>
        </div>`
      :`<div class="m26-notice" role="status"><strong>Revisar seguimiento</strong><p>El detalle de atención no está disponible. Consulta tu cartera.</p><button type="button" data-m26-area="clientes">Abrir clientes</button></div>`;

  // Put clients with upcoming appointments first, retaining the original order for everyone else.
  const clientById=new Map(clients.filter(item=>item?.id).map(item=>[String(item.id),item]));
  const scheduledClientIds=new Set(upcoming.map(item=>String(item?.clientId||'')).filter(id=>clientById.has(id)));
  const quickClients=[...Array.from(scheduledClientIds,id=>clientById.get(id)),...clients.filter(item=>!scheduledClientIds.has(String(item?.id||'')))];
  const clientsBody=clients.length
    ?quickClients.slice(0,6).map(coachHomeClientCard).join('')
    :`<div class="m26-coach-home-clear">
        <span aria-hidden="true">+</span>
        <div><strong>Sin clientes asignados</strong><small>Tu cartera aparecerá aquí.</small></div>
      </div>`;

  return `<div class="m26-route m26-hoy-route m26-coach-home-v1">
    ${operationBanner(vm.operations||{})}
    <section class="m26-coach-home-command" data-priority-tone="${escapeHtml(primary.tone)}" aria-labelledby="m26-coach-priority-title">
      <div class="m26-coach-home-command-copy">
        <p class="m26-eyebrow">${escapeHtml(primary.eyebrow)}</p>
        <h2 id="m26-coach-priority-title">${escapeHtml(primary.title)}</h2>
        <p>${escapeHtml(primary.copy)}</p>
        <div class="m26-coach-home-command-actions">
          ${primaryAction}
          ${primary.tone==='success'?badge('Listo',primary.tone):''}
        </div>
      </div>
      <div class="m26-coach-home-glance" aria-label="Resumen de hoy">
        <span><strong>${escapeHtml((portfolioCount??clients.length)||'Sin clientes')}</strong>${(portfolioCount??clients.length)===1?' cliente en cartera':(portfolioCount??clients.length)?' clientes en cartera':''}</span>
        <span><strong>${escapeHtml(appointments.length||'Agenda libre')}</strong>${appointments.length===1?' sesión hoy':appointments.length?' sesiones hoy':''}</span>
        <span class="m26-coach-home-attention-meter"><strong>${escapeHtml(attentionStatus)}</strong>${attentionMeter}</span>
        ${operationStatus?`<span class="m26-coach-home-sync"><strong>${escapeHtml(operationStatus)}</strong></span>`:''}
      </div>
    </section>
    <nav class="m26-coach-home-quick" aria-label="Acciones rápidas">
      ${quickActions.map(({area,label,glyph})=>`<button type="button" data-m26-area="${area}" aria-label="${escapeHtml(area==='planificacion'?'Programar entrenamiento':label)}"><span class="m26-atlas-coach-icon" aria-hidden="true">${renderIberfitIcon(glyph,{className:'m26-atlas-icon-svg'})}</span><strong>${label}</strong></button>`).join('')}
    </nav>
    <!-- m26-coach-launch-self-slot -->

    <div class="m26-coach-home-grid">
      <section class="m26-panel m26-coach-home-section m26-coach-home-agenda">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Hoy</p>
            <h2>Agenda</h2>
          </div>
          ${appointments.length?badge(countLabel(appointments.length,'sesión','sesiones'),'success'):''}
        </div>
        <div class="m26-stack">${agendaBody}</div>
        <button type="button" class="m26-text-action" data-m26-area="agenda">Abrir agenda completa</button>
      </section>

    <section class="m26-panel m26-coach-home-section m26-coach-home-clients">
      <div class="m26-panel-heading">
        <div>
          <p class="m26-eyebrow">Cartera</p>
          <h2>Clientes</h2>
        </div>
        <button type="button" class="m26-text-action" data-m26-area="clientes">Ver todos</button>
      </div>
      <div class="m26-coach-home-client-grid">${clientsBody}</div>
    </section>

    </div>

    ${allAttentionItems.length||portfolio.state==='attention'||(portfolio.state==='unknown'&&clients.length)?`      <section class="m26-panel m26-panel-soft m26-coach-home-section m26-coach-home-attention">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Atención de cartera</p>
            <h2>Atención</h2>
          </div>
          ${badge(attentionCount===null?'Sin datos':attentionCount?attentionStatus:countLabel(cockpit?.infoCount||0,'seguimiento','seguimientos'),attentionCount?'warning':'neutral')}
        </div>
        ${attentionBody}
        ${(cockpit?.items?.length||0)>4?'<button type="button" class="m26-text-action" data-m26-area="clientes">Gestionar cartera completa</button>':''}
      </section>`:''}
    ${proposalCount?`<section class="m26-coach-home-proposals">
      <div>
        <p class="m26-eyebrow">Pendiente</p>
        <strong>${escapeHtml(countLabel(proposalCount,'propuesta necesita decisión','propuestas necesitan decisión'))}</strong>
      </div>
      <button type="button" class="m26-text-action" data-m26-area="agenda">Revisar</button>
    </section>`:''}


  </div>`;
}

// The IRI assessment is an initial diagnosis, not a longitudinal KPI.
 // Training states below use only publication and execution evidence already
 // authorized for this Client. This strip is orientation, never a permission gate.
function projectClientWelcome(first28,{owner,serviceActive,projections=[],navigationAreas}={}){
  if(!serviceActive||!owner||first28?.clientId!==owner||first28?.actionsAreNavigationOnly!==true||
    first28.days!==28||!Number.isSafeInteger(first28.day)||first28.day<1||first28.day>28)return null;
  const labels={planificacion:'Consultar mi planificación',sesion:'Ver mis sesiones',
    actividad:first28.confirmedCheckins===0?'Registrar cómo estoy':'Consultar mi bienestar',progreso:'Ver mi evolución'};
  // A published session can precede the cycle. Never direct the Client away from available training.
  const area=first28.next?.area==='planificacion'&&projections.length?'sesion':first28.next?.area;
  const next=typeof area==='string'&&Object.hasOwn(labels,area)&&
    (!Array.isArray(navigationAreas)||navigationAreas.includes(area))?{area,label:labels[area]}:null;
  return {...first28,next};
}
function renderClientTrainingJourney({planReady=false,projections=[],serviceActive=false,runnable=null,standaloneGuided=null,choiceRequired=false,first28=null,primaryArea=null}={}){
  const published=Array.isArray(projections)&&projections.length>0;
  const executable=serviceActive&&Boolean(runnable||standaloneGuided||choiceRequired);
  const planState=planReady?'available':'pending';
  const planDetail=planReady?'Plan o sesiones disponibles':'El equipo está preparando tu plan';
  const sessionState=!serviceActive?'paused':executable?'available':published?'published':'pending';
  const sessionDetail=!serviceActive?'Servicio en pausa · historial conservado'
    :choiceRequired?'Entrenamientos disponibles'
    :executable?'Hay una sesión lista para empezar'
    :published?'Tienes sesiones para consultar'
    :'Aparecerán aquí cuando estén publicadas';
  const followUp=first28?.actionsAreNavigationOnly===true&&first28?.days===28
    &&Number.isSafeInteger(first28.day)&&first28.day>=1&&first28.day<=28?first28:null;
  const hasConfirmedSession=Number.isSafeInteger(followUp?.confirmedSessions)
    &&followUp.confirmedSessions>0;
  const hasConfirmedCheckin=Number.isSafeInteger(followUp?.confirmedCheckins)
    &&followUp.confirmedCheckins>0;
  const steps=[
    {title:'Planificación',detail:planDetail,state:planState},
    {title:'Sesiones',detail:sessionDetail,state:sessionState},
    {title:'Seguimiento',detail:hasConfirmedSession?(followUp.sessionSource==='legacy-activity'?'Actividad registrada en el historial reciente':'Entrenamiento confirmado en el historial reciente')
      :hasConfirmedCheckin?'Bienestar registrado como contexto'
      :'Evolución basada en registros reales',state:hasConfirmedSession||hasConfirmedCheckin?'available':'reference'},
  ];
  const first28Action=followUp&&followUp.next?.area!==primaryArea&&['sesion','actividad','progreso','planificacion'].includes(followUp.next?.area)
    ?'<button type="button" class="m26-text-action" data-m26-area="'+escapeHtml(followUp.next.area)+'">'
      +escapeHtml(followUp.next.label)+'</button>':'';
  return `<section class="m26-client-home-journey" data-m26-client-training-journey aria-labelledby="m26-client-journey-title">
    <div class="m26-client-home-journey-heading">
      <div><span class="m26-client-home-journey-kicker">El método IBERFIT</span>
      <h3 id="m26-client-journey-title">Tu proceso de entrenamiento</h3></div>
      <p>Planificar, entrenar y evaluar. Cada etapa con criterio.</p>
    </div>
    <ol class="m26-client-home-journey-steps">${steps.map((step,index)=>`<li data-journey-state="${step.state}">
      <span class="m26-client-home-journey-number" aria-hidden="true">${String(index+1).padStart(2,'0')}</span>
      <div><strong>${escapeHtml(step.title)}</strong><small>${escapeHtml(step.detail)}</small></div>
    </li>`).join('')}</ol>
    ${first28Action}
  </section>`;
}

// Stitch V2.3 · confirmed weekly appointment preview (never inferred training results).
export function renderClientWeekRail(upcoming,now=new Date(),{language=getIberfitLanguage(),locale=getIberfitLocale(language)}={}){
  // Preserve the service calendar's Santiago civil days in every UI locale.
  // A date-only record is a civil date, not midnight UTC.
  const todayKey=civilDateInTimeZone(now);
  if(!todayKey)return '';
  const today=new Date(`${todayKey}T12:00:00Z`);
  const dateKey=item=>item.toISOString().slice(0,10);
  const known=new Set((Array.isArray(upcoming)?upcoming:[])
    .filter(item=>['confirmada','confirmado','confirmed'].includes(String(item?.statusRaw||'').trim().toLowerCase()))
    .map(item=>reportCivilDate(item?.date)).filter(Boolean));
  const monday=new Date(today.getTime()-((today.getUTCDay()+6)%7)*86400000);
  const week=Array.from({length:7},(_,i)=>new Date(monday.getTime()+i*86400000));
  const tx=value=>iberfitSurfaceTranslate(value,{language});
  const short=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',timeZone:'UTC'});
  const fullDay=new Intl.DateTimeFormat(locale,{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
  const shortDay=new Intl.DateTimeFormat(locale,{weekday:'short',timeZone:'UTC'});
  const title=`${short.format(week[0])} – ${short.format(week[6])}`;
  const confirmedDays=week.reduce((total,item)=>total+(known.has(dateKey(item))?1:0),0);
  const initials=['L','M','X','J','V','S','D'];
  const cells=week.map((item,i)=>{
    const key=dateKey(item),current=key===todayKey,confirmed=known.has(key);
    const aria=[current?tx('Hoy'):null,fullDay.format(item),confirmed?tx('Cita confirmada próxima'):null].filter(Boolean).join(', ');
    const dayLabel=language==='es'?initials[i]:shortDay.format(item).replace(/\.$/u,'');
    const detail=[fullDay.format(item),confirmed?tx('Cita confirmada próxima'):tx('No se muestra una cita confirmada para este día.')].join(' · ');
    return `<li class="m26-client-week-day${current?' is-today':''}${confirmed?' has-confirmed':''}" data-day="${key}" data-date-status="${confirmed?'confirmed':'not-shown'}"${current?' aria-current="date"':''} aria-label="${escapeHtml(aria)}"><button class="m26-client-week-day-control" type="button" data-week-day-select="${key}" data-week-day-summary="${escapeHtml(detail)}" aria-label="${escapeHtml(aria)}" aria-pressed="${current}"><span aria-hidden="true">${escapeHtml(dayLabel)}</span><strong><time datetime="${key}">${item.getUTCDate()}</time></strong><i aria-hidden="true"></i></button></li>`;
  }).join('');
  return `<section class="m26-client-week-rail" data-client-week-rail data-week-confirmed-count="${confirmedDays}" aria-labelledby="m26-client-week-heading">
    <header class="m26-client-week-head"><div><p class="m26-eyebrow">${escapeHtml(tx('TU SEMANA · AGENDA'))}</p><h2 id="m26-client-week-heading">${escapeHtml(tx('Semana del'))} ${escapeHtml(title)}</h2></div><button type="button" data-m26-area="planificacion" aria-label="${escapeHtml(tx('Ver planificación semanal'))}">${escapeHtml(tx('Ver mi plan'))}<span aria-hidden="true">↗</span></button></header>
    <m26-client-week-explorer><ol class="m26-client-week-days" aria-label="${escapeHtml(tx('Semana de lunes a domingo'))}">${cells}</ol><p class="m26-client-week-readout" data-week-day-readout role="status" aria-atomic="true">${escapeHtml([fullDay.format(today),known.has(todayKey)?tx('Cita confirmada próxima'):tx('No se muestra una cita confirmada para este día.')].join(' · '))}</p></m26-client-week-explorer>
    <div class="m26-client-week-note"><span>${confirmedDays?`<i aria-hidden="true"></i>${escapeHtml(tx('Citas confirmadas esta semana'))}`:escapeHtml(tx('No se muestran próximas citas confirmadas esta semana'))}</span><small>${escapeHtml(tx('La planificación completa está en tu plan.'))}</small></div>
  </section>`;
}

// Stitch V2.3: a verified editorial preview, not a second session entry.
function renderClientPublishedStructure(projection,expectedClientId){
  const session=projection?.session;
  const id=String(projection?.id||'').trim();
  const owner=String(clientIdOf(session)||'').trim();
  const expectedOwner=String(expectedClientId||'').trim();
  if(!id||!expectedOwner||owner!==expectedOwner||projection?.visible!==true||projection?.visibility!=='full'||
     projection?.canClientStart!==true||sessionIdOf(session)!==id||
     !actorCanExecuteSession({role:'client',session,appointment:projection.appointment||null})||
     !sessionReadyToStart(session))return '';
  const body=session?.body&&typeof session.body==='object'&&!Array.isArray(session.body)?session.body:{};
  const raw=Array.isArray(session?.blocks)?session.blocks:body.blocks;
  if(!Array.isArray(raw)||!raw.length)return '';
  const blocks=raw.filter(block=>block&&typeof block==='object'&&!Array.isArray(block));
  if(!blocks.length)return '';
  // Display known plan structure only: no invented duration, load, RPE or progress.
  const labelFor=(block,index)=>{
    const title=[block.title,block.name,block.exerciseName,block.exercise_name]
      .find(value=>typeof value==='string'&&value.trim().length>0);
    if(title)return title.trim();
    const type=String(block.type||'').toLowerCase();
    const labels={circuit:'Circuito',circuito:'Circuito',superset:'Biserie',
      triset:'Triserie',amrap:'AMRAP',tabata:'Tabata',warmup:'Calentamiento',
      cooldown:'Vuelta a la calma',exercise:'Ejercicio'};
    return labels[type]||'Bloque '+(index+1);
  };
  const items=blocks.slice(0,12).map((block,index)=>
    '<li><span>'+String(index+1).padStart(2,'0')+'</span><strong>'+
    escapeHtml(labelFor(block,index))+'</strong></li>'
  ).join('');
  const more=blocks.length>12
    ?'<p class="m26-client-stitch-session-overflow">Y '+escapeHtml(blocks.length-12)+' bloques más en la sesión completa.</p>'
    :'';
  return '<div class="m26-client-stitch-session-structure" data-client-session-preview role="group" aria-label="Ejercicios de tu entrenamiento">'+
    '<div class="m26-client-stitch-session-facts"><span>Entrenamiento preparado</span><strong>'+
    escapeHtml(blocks.length)+' '+(blocks.length===1?'bloque':'bloques')+'</strong></div>'+
    '<details class="m26-client-stitch-session-details">'+
    '<summary>Ver ejercicios <span aria-hidden="true">⌄</span></summary>'+
    '<ol>'+items+'</ol>'+more+'</details></div>';
}

function renderClientHoyRoute(vm) {
  const client=vm.clients?.[0]||null;
  // The home must not offer routes the service-scoped shell rejects.
  const trainingSurface=hasTrainingSurface(vm.serviceKind)&&vm.serviceKind!=='iri'&&
    !['none','ended'].includes(client?.trainingServiceStatus)&&
    (!Array.isArray(vm.clientNavigationAreas)||vm.clientNavigationAreas.includes('sesion'));
  const serviceActive=trainingSurface&&client?.serviceActive!==false&&client?.trainingServiceStatus!=='paused';
  const name=client?.name||'IBERFIT';
  const communicationAvailable=vm?.clientGuide?.communicationAvailable!==false;
  const needsRecovery=clientOperationNeedsReview(vm.operations||{});
  const operationDisclosure=clientOperationDisclosure(vm.operations||{});
  const owner=String(client?.id||'').trim();
  const owned=item=>Boolean(owner&&String(item?.clientId||'').trim()===owner);
  const appointments=Array.isArray(vm.appointments)?vm.appointments.filter(owned):[];
  const upcoming=Array.isArray(vm.upcoming)?vm.upcoming.filter(owned):[];
  const projections=trainingSurface&&Array.isArray(vm.rc39?.sessionProjections)
    ?vm.rc39.sessionProjections.filter((item)=>owned(item)&&item?.visible===true)
    :[];
  const projectionId=item=>String(item?.id||'').trim();
  const canStartProjection=item=>Boolean(serviceActive&&projectionId(item)&&item?.canClientStart===true);
  const executableIds=new Set(projections.filter(canStartProjection).map(projectionId));
  const startProjectionForAppointment=item=>{
    const sessionId=String(item?.sessionId||'').trim();
    const appointmentId=String(item?.id||'').trim();
    if(!sessionId||!appointmentId)return null;
    const matches=projections.filter(projection=>
      projectionId(projection)===sessionId&&
      String(projection.appointmentId||'').trim()===appointmentId);
    return matches.length===1&&canStartProjection(matches[0])?matches[0]:null;
  };

  const confirmedAppointment=item=>['confirmada','confirmado','confirmed'].includes(String(item?.statusRaw||'').trim().toLowerCase());
  const consistentUpcomingAppointment=item=>{
    const id=String(item?.id||'').trim(),sessionId=String(item?.sessionId||'').trim();
    if(!id||!sessionId||!confirmedAppointment(item))return false;
    const matches=upcoming.filter(row=>String(row?.id||'').trim()===id);
    const todayMatches=appointments.filter(row=>String(row?.id||'').trim()===id);
    return matches.length===1&&todayMatches.length===1&&
      confirmedAppointment(matches[0])&&String(matches[0].sessionId||'').trim()===sessionId;
  };
  const linkedAppointmentSessionIds=new Set([...appointments,...upcoming].map(item=>String(item?.sessionId||'').trim()).filter(Boolean));
  // Historical confirmed appointments never become an immediate workout.
  const runnableAppointments=appointments.filter((item)=>{
    return consistentUpcomingAppointment(item)&&Boolean(startProjectionForAppointment(item));
  });
  const projectionCounts=new Map();
  if(serviceActive&&!runnableAppointments.length){
    for(const projection of projections){
      const id=projectionId(projection);
      projectionCounts.set(id,(projectionCounts.get(id)||0)+1);
    }
  }
  const standaloneCandidates=serviceActive&&!runnableAppointments.length?projections.filter((item)=>{
    const id=projectionId(item);
    return canStartProjection(item)&&!item.appointmentId&&!linkedAppointmentSessionIds.has(id)&&
      projectionCounts.get(id)===1;
  }):[];
  // A single confirmed appointment takes priority. Never choose between equally
  // eligible workouts by incidental projection order, or bypass competing appointments.
  const runnable=runnableAppointments.length===1?runnableAppointments[0]:null;
  const standaloneGuided=runnableAppointments.length===0&&standaloneCandidates.length===1?standaloneCandidates[0]:null;
  const choiceRequired=runnableAppointments.length>1||
    (runnableAppointments.length===0&&standaloneCandidates.length>1);
  const firstProjection=projections[0]||null;
  // A past appointment from today's historical list is not an upcoming booking.
  const nextAppointment=upcoming.find(confirmedAppointment)||null;
  const planName=client?.cycle?.name||null;
  const iriLabel=client?.iri?.confirmed
    ?client.iri.processLabel||client.iri.coverageLabel||'Confirmado'
    :client?.iri
      ?client.iri.processLabel||'En proceso'
      :'Pendiente';
  const planReady=Boolean(planName||projections.length);
  const sessionGuideEventKey=projections.length
    ?guideEventToken(
        'session',
        projections.map((item)=>[
          item?.id||null,
          item?.session?.revision??0,
          item?.session?.updatedAt||item?.session?.updated_at||null,
          item?.session?.title||null,
          Array.isArray(item?.session?.blocks)?item.session.blocks.length:0,
        ])
      )
    :'';
  const planGuideEventKey=planName
    ?guideEventToken(
        'plan',
        client?.cycle?.id||null,
        client?.cycle?.revision??0,
        client?.cycle?.updatedAt||null,
        planName,
        client?.cycle?.status||null
      )
    :'';
  const challenge=vm.challengePreview||null;
  const challengeGuideEventKey=challenge
    ?guideEventToken('challenge',challenge.id||null,challenge.title||null,challenge.target??null)
    :'';
  const measuredChallengeProgress=finiteOptionalNumber(challenge?.progress);
  const challengeProgress=measuredChallengeProgress!==null&&measuredChallengeProgress>=0&&measuredChallengeProgress<=100
    ?measuredChallengeProgress:null;
  const challengeCurrent=challenge?.current===null||challenge?.current===undefined
    ?'—'
    :`${challenge.current} ${challenge.unit||''}`.trim();
  const challengeTarget=challenge?.target===null||challenge?.target===undefined
    ?''
    :`de ${challenge.target} ${challenge.unit||''}`.trim();
  const challengePreviewMarkup=challenge
    ?challenge.completed
      ?`<section class="m26-client-home-community is-completed" data-m26-community-entry data-m26-client-guide="challenge-entry" data-m26-client-guide-event-key="${escapeHtml(challengeGuideEventKey)}">
          <div>
            <p class="m26-eyebrow">Reto completado</p>
            <strong>${escapeHtml(challenge.title||'Objetivo conseguido')}</strong>
            <small>${escapeHtml(challenge.detail||'El hito queda registrado con datos confirmados.')}</small>
          </div>
          <button type="button" data-m26-area="retos">Ver reto</button>
        </section>`
      :`<section class="m26-panel m26-panel-soft m26-client-home-community" data-m26-community-entry data-m26-client-guide="challenge-entry" data-m26-client-guide-event-key="${escapeHtml(challengeGuideEventKey)}">
          <div class="m26-panel-heading">
            <div>
              <p class="m26-eyebrow">Tu reto</p>
              <h2>${escapeHtml(challenge.title||'Retos y comunidad')}</h2>
              <p>${escapeHtml(challenge.detail||'Constancia y objetivos con datos confirmados.')}</p>
            </div>
            ${badge(challengeProgress===null?'Activo':`${challengeProgress}%`,'neutral')}
          </div>
          <div class="m26-challenge-value">
            <strong>${escapeHtml(challengeCurrent)}</strong>
            <small>${escapeHtml(challengeTarget)}</small>
          </div>
          ${challengeProgress===null?'':`<progress max="100" value="${escapeHtml(challengeProgress)}" aria-label="${escapeHtml(challenge.title||'Reto')} ${escapeHtml(challengeProgress)}%">${escapeHtml(challengeProgress)}%</progress>`}
          <div class="m26-inline-actions">
            <button type="button" data-m26-area="retos">Ver reto</button>
          </div>
        </section>`
    :'';

  let primary;
  if(!trainingSurface&&client?.trainingServiceStatus==='ended'){
    primary={
      area:'informes',
      eyebrow:'Entrenamiento finalizado',
      title:'Tu historial de entrenamiento',
      detail:'El servicio de entrenamiento ha finalizado. En Informes puedes consultar tu historial disponible y los documentos publicados.',
      markup:'<button type="button" class="m26-today-action is-primary" data-m26-area="informes"><span aria-hidden="true">↗</span><strong>Ver historial e informes</strong><small>Consulta los registros disponibles</small></button>',
    };
  }else if(!trainingSurface){
    const iriReady=client?.iri?.confirmed===true;
    primary={
      area:'informes',
      eyebrow:'Tu punto de partida',
      title:'Diagnóstico IRI',
      detail:iriReady?'Tu evaluación inicial está completada. Consulta los informes que el equipo haya publicado.':'Tu evaluación inicial es independiente de un servicio de entrenamiento. Aquí podrás consultar su estado y los informes disponibles.',
      markup:`<button type="button" class="m26-today-action is-primary" data-m26-area="informes"><span aria-hidden="true">↗</span><strong>Ver mis informes</strong><small>${iriReady?'Tu punto de partida confirmado':'Consulta el estado de tu evaluación IRI'}</small></button>`,
    };
  }else if(!serviceActive){
    primary={
      area:'sesion',
      eyebrow:'Entrenamiento en pausa',
      title:'Tu entrenamiento está en pausa',
      detail:'Tus registros anteriores se conservan. El equipo IBERFIT te ayudará a continuar cuando el servicio vuelva a estar activo.',
      markup:'<button type="button" class="m26-today-action is-primary" data-m26-area="sesion"><span aria-hidden="true">↗</span><strong>Ver mis sesiones</strong><small>Consulta tu historial sin iniciar sesiones nuevas.</small></button>',
    };
  }else if(runnable){
    primary={
      area:'sesion',
      eyebrow:'Tu sesión de hoy',
      title:runnable.title||startProjectionForAppointment(runnable)?.title||'Entrenamiento IBERFIT',
      detail:[runnable.dateLabel,runnable.modality].filter(Boolean).join(' · ')||'Preparada para comenzar',
      markup:`<button type="button" class="m26-today-action is-primary" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(runnable.sessionId)}">
        <span aria-hidden="true">▶</span>
        <strong>Entrenar ahora</strong>
        <small>${escapeHtml(runnable.title||'Tu sesión confirmada está preparada para hoy.')}</small>
      </button>`,
    };
  }else if(standaloneGuided){
    primary={
      area:'sesion',
      eyebrow:'Entrenamiento disponible',
      title:standaloneGuided.title||standaloneGuided.session?.body?.title||standaloneGuided.session?.title||'Sesión guiada IBERFIT',
      detail:'Puedes realizar esta sesión a tu ritmo.',
      markup:`<button type="button" class="m26-today-action is-primary" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(standaloneGuided.id)}"><span aria-hidden="true">▶</span><strong>Entrenar ahora</strong><small>${escapeHtml(standaloneGuided.title||standaloneGuided.session?.body?.title||standaloneGuided.session?.title||'Sesión guiada preparada para ti')}</small></button>`,
    };
  }else if(choiceRequired){
    primary={
      area:'sesion',
      eyebrow:'Tu entrenamiento',
      title:'Entrenamientos disponibles',
      detail:'Elige qué entrenamiento quieres realizar.',
      markup:'<button type="button" class="m26-today-action is-primary" data-m26-area="sesion"><span aria-hidden="true">▶</span><strong>Abrir mis sesiones</strong><small>Consulta tus sesiones</small></button>',
    };
  }else if(projections.length){
    primary={
      area:'sesion',
      eyebrow:projections.every(item=>item?.canClientStart!==true)?'Sesiones publicadas':'Tu entrenamiento',
      title:firstProjection?.session?.body?.title||firstProjection?.session?.title||'Tu planificación está preparada',
      detail:`${projections.length} sesión${projections.length===1?'':'es'} para consultar · ${executableIds.size===0?'pendiente de habilitación':'revisa cuál puedes iniciar'}`, 
      markup:`<button type="button" class="m26-today-action is-primary" data-m26-area="sesion">
        <span aria-hidden="true">▶</span>
        <strong>${projections.every(item=>item?.canClientStart!==true)?'Ver mis sesiones':'Abrir mis sesiones'}</strong>
        <small>${executableIds.size===0?'Tus sesiones se pueden consultar. El inicio se habilitará cuando estén listas.':`Tienes ${executableIds.size} entrenamiento${executableIds.size===1?'':'s'} listo${executableIds.size===1?'':'s'} para iniciar.`}</small>
      </button>`,
    };
  }else if(vm.clientDayContext?.wellbeing?.status==='today'){
    primary={
      area:'progreso',
      eyebrow:'Tu seguimiento',
      title:'Tu bienestar está registrado',
      detail:'Consulta lo que has conseguido y tus próximos pasos.',
      markup:'<button type="button" class="m26-today-action is-primary" data-m26-area="progreso"><span aria-hidden="true">↗</span><strong>Ver mi evolución</strong><small>Consulta tus registros y tu progreso confirmado.</small></button>',
    };
  }else{
    primary={
      area:'actividad',
      eyebrow:'Tu siguiente paso',
      title:'Actualiza cómo estás hoy',
      detail:'Un registro breve mantiene tu seguimiento al día.',
      markup:`<button type="button" class="m26-today-action is-primary" data-m26-area="actividad">
        <span aria-hidden="true">＋</span>
        <strong>Registrar cómo estoy</strong>
        <small>Energía, sueño, estrés, dolor, fatiga y motivación.</small>
      </button>`,
    };
  }

  // Reuse only an authorized full-visibility published session snapshot.
  const structureProjection=runnable?startProjectionForAppointment(runnable):standaloneGuided;
  const publishedStructure=structureProjection
    ?renderClientPublishedStructure(structureProjection,client?.id)
    :'';

  const agendaItems=upcoming
    .filter((item)=>String(item?.id||'').trim()&&
      ['confirmada','confirmado','confirmed'].includes(String(item?.statusRaw||'').trim().toLowerCase())&&
      (!runnable||String(item.id).trim()!==String(runnable.id).trim()))
    .slice(0,2);
  const todayAppointmentIds=new Set(appointments.map(item=>String(item?.id||'').trim()).filter(Boolean));
  const appointmentMarkup=agendaItems.map((item)=>appointmentCard(item,{
    canStartSession:serviceActive&&todayAppointmentIds.has(String(item?.id||'').trim())&&
      consistentUpcomingAppointment(item)&&Boolean(startProjectionForAppointment(item)),
  })).join('');
  const iriCompleted=client?.iri?.confirmed===true;
  const iriPending=Boolean(client?.iri&&!iriCompleted);
  const iriGlanceMarkup=iriPending
    ?`<button type="button" data-m26-area="informes">
        <span>Diagnóstico IRI</span>
        <strong>${escapeHtml(iriLabel)}</strong>
        <small>Consulta el estado de tu evaluación</small>
      </button>`
    :'';

  const healthActivation=clientWearableActivation(vm.wearables);
  const nativeHealth=healthActivation.native===true;
  const healthActivationMarkup=healthActivation.cta
    ?`<aside class="m26-client-health-activation" data-client-wearable-activation="${escapeHtml(healthActivation.kind)}" aria-label="Conexión de actividad opcional">
       <div><p class="m26-eyebrow">Opcional · datos protegidos</p>
       <h3>Tu actividad, sin tener que registrarla dos veces</h3>
       <p>${nativeHealth
         ?'IBERFIT ha detectado su aplicación Android. Elige las categorías compatibles que quieres compartir y confirma los permisos oficiales de Health Connect. Los datos se comprobarán al abrir IBERFIT.'
         :'Esta versión web no puede leer directamente Health Connect ni Salud de Apple. La conexión automática requiere una aplicación móvil compatible. Aquí puedes consultar el estado real de tus fuentes sin introducir contraseñas ni simular una vinculación.'}</p></div>
       <button type="button" data-m26-area="actividad">${nativeHealth?'Elegir qué compartir':'Ver opciones de conexión'}</button>
     </aside>`:'';
  const nextAction=client?.nextAction||null;
  // A legacy/Coach-only destination must never retain a misleading CTA.
  // Remap the route and its copy together, then suppress optional actions
  // while a Client training service is paused.
  const requestedNextArea=String(nextAction?.area||'actividad');
  const nextActionAuthorized=requestedNextArea==='agenda'||areaAllowedForRole(requestedNextArea,'client');
  const nextActionArea=requestedNextArea==='agenda'?'planificacion'
    :nextActionAuthorized?requestedNextArea:'actividad';
  const nextActionLabel=requestedNextArea==='agenda'
    ?'Ver próxima cita en tu plan'
    :nextActionArea==='planificacion'&&nextAction?.key!=='view_next_appointment'
      ?'Revisar mi planificación'
      :nextAction?.label||'Continuar';
  // Real navigation only. Session start authorization remains in primary.markup.
  const clientCompass=trainingSurface?`<nav class="m26-client-home-compass" aria-label="Tu espacio de entrenamiento" data-client-home-compass>
    <div class="m26-client-home-compass-heading"><strong>Tu espacio de entrenamiento</strong><small>Entrena, comprueba tu progreso y registra cómo estás.</small></div>
    <div class="m26-client-home-compass-actions">
      <button type="button" data-m26-area="sesion">
        <span class="m26-atlas-client-icon" aria-hidden="true">${renderIberfitIcon('dumbbell',{className:'m26-client-home-compass-icon'})}</span>
        <span><strong>Entreno</strong><small>${runnable||standaloneGuided?'Sesión lista para empezar':choiceRequired?'Entrenamientos disponibles':projections.length?'Ver sesiones publicadas':serviceActive?'Consulta tus sesiones':'Historial disponible'}</small></span>
      </button>
      <button type="button" data-m26-area="progreso">
        <span class="m26-atlas-client-icon" aria-hidden="true">${renderIberfitIcon('chart',{className:'m26-client-home-compass-icon'})}</span>
        <span><strong>Evolución</strong><small>Historial y progreso confirmado</small></span>
      </button>
      <button type="button" data-m26-area="actividad">
        <span class="m26-atlas-client-icon" aria-hidden="true">${renderIberfitIcon('heart-pulse',{className:'m26-client-home-compass-icon'})}</span>
        <span><strong>Bienestar</strong><small>Energía, sueño y recuperación</small></span>
      </button>
    </div>
  </nav>`:'';
  const nextActionMarkup=serviceActive&&nextAction&&nextActionAuthorized&&nextActionArea!==primary.area
    ?`<button type="button" class="m26-client-home-context-action" data-m26-area="${escapeHtml(nextActionArea)}">
        <span>Siguiente paso</span>
        <strong>${escapeHtml(nextActionLabel)}</strong>
        <small>${escapeHtml(nextAction.reason||'Continúa con tu recorrido IBERFIT.')}</small>
      </button>`
    :'';

  const welcome=projectClientWelcome(vm.clientFirst28,{owner,serviceActive,projections,navigationAreas:vm.clientNavigationAreas});
  // Keep a single native disclosure. New clients see its elapsed-day context immediately;
  // established or paused clients retain the original secondary placement.
  const journeyMarkup=trainingSurface?`<details class="m26-client-home-method-disclosure"${welcome?' data-m26-welcome-journey':''}>
    <summary><span class="m26-client-method-label"><strong>Tu proceso de entrenamiento</strong>${welcome?`<small class="m26-client-first28" data-m26-first28="${welcome.day}"><span>Primeros 28 días</span> · <span>Día</span> <b>${welcome.day}</b> <span>de 28 desde tu alta</span></small>`:''}</span></summary>
    ${renderClientTrainingJourney({planReady,projections,serviceActive,runnable,standaloneGuided,choiceRequired,first28:welcome,primaryArea:primary.area})}</details>`:'';

  return `<div class="m26-route m26-hoy-route m26-client-home-v1 m26-client-home-editorial-v3 m26-client-home-stitch-v23" data-client-home-training-state="${!trainingSurface?'without-training':!serviceActive?'paused':runnable||standaloneGuided||choiceRequired?'start-ready':projections.length?'published':'preparing'}">
    <section class="m26-client-home-stage" aria-label="Inicio y actividad de hoy">
    <section class="m26-client-home-feature" aria-label="Tu día en IBERFIT">
      <div class="m26-client-home-hero" aria-labelledby="m26-client-home-title" data-m26-client-guide="today">
      <div class="m26-client-home-greeting">
        <span class="m26-client-home-kicker">Hoy · IBERFIT</span>
        <h2 id="m26-client-home-title">Hola, ${escapeHtml(name)}</h2>
        <span class="m26-client-home-avatar" data-iberfit-avatar-client="${escapeHtml(client?.id||'')}" aria-hidden="true">${escapeHtml(name.trim().slice(0,1).toUpperCase()||'I')}</span>
      </div>
      ${!trainingSurface?`<div class="m26-client-home-status"><span>${escapeHtml(primary.eyebrow)}</span><strong>${escapeHtml(primary.title)}</strong><p>${escapeHtml(primary.detail)}</p></div>`:''}
      </div>

      <section class="m26-client-home-primary-zone" role="group" aria-label="Acción principal de hoy"${projections.length?` data-m26-client-guide="session-entry" data-m26-client-guide-event-key="${escapeHtml(sessionGuideEventKey)}"`:''}>
        ${trainingSurface&&primary.area!=='actividad'?`<div class="m26-client-home-status">
          <span>${escapeHtml(primary.eyebrow)}</span>
          <strong>${escapeHtml(primary.title)}</strong>
          <p>${escapeHtml(primary.detail)}</p>
        </div>`:''}
        ${primary.markup}
        ${publishedStructure}
      </section>
      ${needsRecovery?operationDisclosure:''}
    </section>

    ${welcome?journeyMarkup:''}
    ${trainingSurface?renderClientTodayActivity():''}
    ${trainingSurface?renderClientWeekRail(upcoming,vm.rc39?.generatedAt||new Date()):''}
    ${clientCompass}
    </section>
    ${needsRecovery?'':operationDisclosure}
    ${trainingSurface?renderAthleticClientEvidence(vm.clientProgressSummary):''}
    ${trainingSurface?renderClientDayContext(vm.clientDayContext,{heroArea:primary.area}):''}

    ${trainingSurface?`<section class="m26-client-home-glance" aria-label="Tu contexto de hoy">
      ${nextAppointment?`<button type="button" data-m26-area="planificacion" aria-label="Ver próxima cita en tu plan">
        <span>Próxima cita</span>
        <strong>${escapeHtml(nextAppointment.dateLabel||'Por confirmar')}</strong>
        <small>${escapeHtml(nextAppointment.title||'Tu cita IBERFIT')}</small>
      </button>`:`<button type="button" data-m26-area="sesion" aria-label="Ver mis sesiones">
        <span>Próxima cita</span>
        <strong>Sin cita programada</strong>
        <small>Cuando tengas una cita, aparecerá aquí.</small>
      </button>`}
      <button type="button" data-m26-area="planificacion"${planReady?` data-m26-client-guide="plan-entry"${planGuideEventKey?` data-m26-client-guide-event-key="${escapeHtml(planGuideEventKey)}"`:''}`:''}>
        <span>Tu plan</span>
        <strong>${escapeHtml(planName||(projections.length?'Sesiones disponibles':'En preparación'))}</strong>
        <small>${planName?'Plan disponible':projections.length?'Consulta las sesiones publicadas':'Tu Coach lo publicará cuando esté listo'}</small>
      </button>
      ${iriGlanceMarkup}
    </section>`:nextAppointment?`<section class="m26-client-home-glance" aria-label="Tu contexto de hoy"><div class="m26-client-home-appointment"><span>Próxima cita</span><strong>${escapeHtml(nextAppointment.dateLabel||'Por confirmar')}</strong><small>${escapeHtml(nextAppointment.title||'Tu cita IBERFIT')}</small></div></section>`:''}

    ${trainingSurface?renderClientTodayHealth(vm.wearables):''}
    ${trainingSurface?healthActivationMarkup:''}
    ${welcome?'':journeyMarkup}

    <details class="m26-client-home-secondary-disclosure">
      <summary data-m26-client-guide="secondary-actions">
        <span>Más para ti</span>
        <small>${trainingSurface?`Bienestar${communicationAvailable?', mensajes':''}, informes${challenge?'':' y retos'}`:`Informes${communicationAvailable?' y mensajes':''}`}</small>
      </summary>
      <nav class="m26-client-home-secondary-actions" aria-label="Accesos secundarios">
        ${trainingSurface?'<button type="button" data-m26-area="actividad">Bienestar</button>':''}
        ${communicationAvailable?'<button type="button" data-m26-area="mensajes">Mensajes</button>':''}
        <button type="button" data-m26-area="informes">Informes</button>
        ${trainingSurface&&!challenge?`<button type="button" data-m26-area="retos" data-m26-client-guide="challenge-discovery">Retos</button>`:''}
      </nav>
    </details>

    ${trainingSurface?challengePreviewMarkup:''}

    ${nextActionMarkup}

    ${agendaItems.length?`<section class="m26-panel m26-client-home-agenda">
      <div class="m26-panel-heading">
        <div>
          <p class="m26-eyebrow">Después</p>
          <h2>Próximas sesiones</h2>
        </div>
        ${badge(countLabel(agendaItems.length,'sesión','sesiones'),'success')}
      </div>
      <div class="m26-stack">${appointmentMarkup}</div>
    </section>`:''}
  </div>`;
}

export function renderHoyRoute(vm) {
  const isClient = vm.role === 'client';
  if(isClient)return renderClientHoyRoute(vm);
  if(vm.role==='coach')return renderCoachHoyRoute(vm);
  const client = vm.clients[0] || null;
  const proposalCount = vm.proposals?.length || 0;
  const cockpit =
    !isClient
      ? vm.coachCockpit || null
      : null;
  const heroTitle = isClient
    ? `Tu acompañamiento, ${escapeHtml(client?.name || 'IBERFIT')}`
    : 'Prioridades de hoy';
  const heroCopy = isClient
    ? 'Consulta lo que tienes preparado, registra cómo estás y continúa desde una única ruta clara.'
    : 'Primero las decisiones que requieren una acción; después, el resto del seguimiento.';
  const clientSessionProjections=isClient&&Array.isArray(vm.rc39?.sessionProjections)
    ?vm.rc39.sessionProjections.filter((item)=>item?.visible===true)
    :[];
  const clientExecutableSessionIds=new Set(
    clientSessionProjections
      .filter(
        (item)=>
          item?.canClientStart===true
      )
      .map((item)=>String(item.id||'').trim())
      .filter(Boolean)
  );
  const appointments = vm.appointments.length
    ? vm.appointments.map((item)=>appointmentCard(item,{
        canStartSession:isClient
          ?clientExecutableSessionIds.has(String(item?.sessionId||'').trim())
          :String(vm.role||'')==='coach',
      })).join('')
    : emptyState(
        'Sin sesiones confirmadas para hoy',
        isClient
          ? 'Cuando exista una cita confirmada aparecerá aquí con su modalidad y ubicación.'
          : 'No hay sesiones confirmadas para hoy.'
      );
  const proposals = !isClient && proposalCount
    ? `<section class="m26-panel m26-panel-soft"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Requieren decisión</p><h2>Propuestas de hoy</h2></div>${badge(countLabel(proposalCount, 'propuesta', 'propuestas'), 'pending')}</div><div class="m26-stack">${vm.proposals.map(appointmentCard).join('')}</div><button type="button" class="m26-primary-action" data-m26-area="agenda">Revisar propuestas</button></section>`
    : '';
  const clients = !isClient && vm.clients.length
    ? vm.clients.slice(0, 5).map((item) => clientCard(item)).join('')
    : '';
  const queueItems=
    cockpit?.items?.slice(0,6)||[];

  const queueTone=
    cockpit?.criticalCount
      ?'danger'
      :cockpit?.warningCount
        ?'warning'
        :cockpit?.processCount
          ?'pending'
          :'neutral';

  const queueLabel=
    cockpit?.attentionCount
      ?countLabel(
          cockpit.attentionCount,
          'prioridad',
          'prioridades'
        )
      :cockpit?.infoCount
        ?countLabel(
            cockpit.infoCount,
            'seguimiento',
            'seguimientos'
          )
        :'Al día';

  const priorityQueue=
    !isClient&&cockpit
      ?`<section class="m26-panel m26-panel-soft">
          <div class="m26-panel-heading">
            <div>
              <p class="m26-eyebrow">Atención de cartera</p>
              <h2>Qué requiere tu decisión</h2>
              <p>Ordenado por bienestar, adherencia y etapa del recorrido. Estas señales orientan la revisión y no sustituyen tu criterio profesional.</p>
            </div>
            ${badge(queueLabel,queueTone)}
          </div>
          ${
            cockpit.totalClients===0
              ?emptyState(
                  'Sin clientes asignados',
                  'Cuando la administración te asigne clientes, su seguimiento aparecerá aquí.'
                )
              :queueItems.length
                ?`<div class="m26-stack">${queueItems.map(coachPriorityCard).join('')}</div>`
                :emptyState(
                    'Cartera al día',
                    'No hay señales ni pasos pendientes que requieran atención adicional.'
                  )
          }
          ${
            cockpit.items?.length>6
              ?`<button type="button" class="m26-text-action" data-m26-area="clientes">Ver toda la cartera</button>`
              :''
          }
        </section>`
      :'';

  const coachRiskFocus=
    !isClient
      ?cockpit?.riskFocus||null
      :null;

  const next = vm.upcoming[0];
  const operationalState = vm.operations.conflicts
    ? 'Requiere revisión'
    : vm.operations.pending
      ? 'Sincronizando cambios'
      : cockpit?.criticalCount
        ? 'Atención prioritaria'
        : cockpit?.warningCount
          ? 'Requiere contexto'
          : proposalCount
            ? 'Propuestas por revisar'
            : cockpit?.processCount
              ? 'Seguimiento pendiente'
              : 'Al día';
  const iriDetail = client?.iri
    ? `<div class="m26-mini-metric"><span>Evaluación IRI</span><strong>${escapeHtml(client.iri.processLabel || client.iri.coverageLabel)}</strong><small>${escapeHtml(client.iri.coverageLabel)}</small></div>`
    : '';
  const nextAction = isClient
    ? client?.nextAction
      ? {
          area: client.nextAction.area,
          title: client.adaptiveExperience?.label || client.experience?.stageLabel || 'Tu siguiente paso',
          copy: client.nextAction.reason || 'Continúa con tu recorrido IBERFIT.',
          label: client.nextAction.label,
        }
      : {
          area: 'actividad',
          title: 'Tu siguiente paso',
          copy: 'Registra cómo estás para mantener actualizado tu seguimiento.',
          label: 'Registrar bienestar',
        }
    : coachRiskFocus
      ? {
          area: 'expediente',
          clientId: coachRiskFocus.clientId,
          title: coachRiskFocus.clientName,
          copy: `${coachRiskFocus.signalLabel}: ${coachRiskFocus.reason}. ${coachRiskFocus.detail}`,
          label: 'Abrir expediente',
        }
      : next
      ? {
          area: 'agenda',
          title: next.title,
          copy: next.dateLabel,
          label: 'Abrir agenda',
        }
      : proposalCount
        ? {
            area: 'agenda',
            title: 'Revisar propuestas pendientes',
            copy: 'Confirma, modifica o descarta cada propuesta.',
            label: 'Revisar agenda',
          }
        : client?.nextAction
          ? {
              area: client.nextAction.area,
              title: client.nextAction.label,
              copy: client.nextAction.reason || client.experience?.stageLabel || 'Seguimiento pendiente.',
              label: client.nextAction.label,
            }
          : {
              area: 'clientes',
              title: 'Revisar cartera de clientes',
              copy: 'Abre un expediente para decidir el siguiente paso.',
              label: 'Ver clientes',
            };

  const nextActionButton=
    nextAction.clientId
      ?`<button type="button" class="m26-primary-action" data-m26-select-client="${escapeHtml(nextAction.clientId)}">${escapeHtml(nextAction.label)}</button>`
      :`<button type="button" class="m26-primary-action" data-m26-area="${escapeHtml(nextAction.area)}">${escapeHtml(nextAction.label)}</button>`;

  const stats = [
    stat('Sesiones confirmadas hoy', vm.appointments.length, vm.appointments.length ? 'Listas para realizar' : 'No hay sesiones hoy'),
    next ? stat('Próxima cita confirmada', next.dateLabel, next.title) : stat('Próxima cita confirmada', 'Sin cita programada', isClient ? 'Tu entrenador confirmará aquí la siguiente cita' : 'Programa o confirma la siguiente cita'),
  ];
  if (isClient) {
    stats.push(stat('Tu plan', client?.cycle?.name || 'Pendiente', client?.cycle ? 'Plan confirmado disponible' : 'Tu entrenador lo publicará cuando esté listo'));
    stats.push(stat('Evaluación IRI', client?.iri?.processLabel || 'Pendiente', client?.iri?.confirmed ? client.iri.coverageLabel : 'La completa y confirma tu entrenador'));
  }
  if (!isClient && cockpit) {
    stats.push(
      stat(
        'Clientes que requieren atención',
        cockpit.attentionCount,
        cockpit.attentionCount
          ? 'Ordenados por prioridad operativa'
          : 'Sin revisiones prioritarias pendientes'
      )
    );

    stats.push(
      stat(
        'Cartera visible',
        cockpit.totalClients,
        cockpit.totalClients
          ? 'Solo clientes dentro de tu cartera'
          : 'Sin clientes asignados'
      )
    );
  }

  if (!isClient && proposalCount) stats.push(stat('Propuestas pendientes', proposalCount, 'Requieren una decisión'));
  if (vm.operations.conflicts) stats.push(stat('Conflictos por resolver', vm.operations.conflicts, 'Resolver antes de continuar'));
  const clientShortcuts = isClient
    ? `<section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Accesos rápidos</p><h2>Tu ruta IBERFIT</h2><p>Solo se muestra contenido confirmado para ti.</p></div></div><div class="m26-action-grid"><button type="button" data-m26-area="actividad">Registrar bienestar</button><button type="button" data-m26-area="planificacion">Ver planificación</button><button type="button" data-m26-area="sesion">Abrir sesiones</button><button type="button" data-m26-area="progreso">Revisar progreso</button><button type="button" data-m26-area="informes">Consultar informes</button></div></section>`
    : '';

    const clientRunnableAppointment=isClient
      ?vm.appointments.find((item)=>{
          const status=String(item?.statusRaw||'').trim().toLowerCase();
          const sessionId=String(item?.sessionId||'').trim();
          return Boolean(sessionId)&&
            ['confirmada','confirmado','confirmed'].includes(status)&&
            clientExecutableSessionIds.has(sessionId);
        })||null
      :null;
    const clientSessionCount=isClient
      ?clientSessionProjections.length
      :0;
    const clientPrimaryToday=clientRunnableAppointment
      ?`<button type="button" class="m26-today-action is-primary" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(clientRunnableAppointment.sessionId)}">
          <span>1</span>
          <strong>Entrenar ahora</strong>
          <small>${escapeHtml(clientRunnableAppointment.title||'Tu sesión confirmada está preparada para hoy.')}</small>
        </button>`
      :clientSessionCount>0
        ?`<button type="button" class="m26-today-action is-primary" data-m26-area="sesion">
            <span>1</span>
            <strong>Abrir mis sesiones</strong>
            <small>${clientExecutableSessionIds.size?`Tienes ${clientExecutableSessionIds.size} entrenamiento${clientExecutableSessionIds.size===1?'':'s'} listo${clientExecutableSessionIds.size===1?'':'s'} para iniciar.`:'Tus sesiones están publicadas para consultar; aún no hay ninguna habilitada para iniciar.'}</small>
          </button>`
        :`<button type="button" class="m26-today-action is-primary" data-m26-area="actividad">
            <span>1</span>
            <strong>Registrar cómo estoy</strong>
            <small>Mientras tu entrenador prepara la siguiente sesión, actualiza energía, sueño, estrés, dolor, fatiga y motivación.</small>
          </button>`;
    const clientSecondaryToday=clientSessionCount>0||clientRunnableAppointment
      ?`<button type="button" class="m26-today-action" data-m26-area="actividad">
          <span>2</span>
          <strong>Registrar cómo estoy</strong>
          <small>Energía, sueño, estrés, dolor, fatiga, motivación y hábitos.</small>
        </button>`
      :`<button type="button" class="m26-today-action" data-m26-area="planificacion">
          <span>2</span>
          <strong>Revisar mi planificación</strong>
          <small>Consulta tu plan y lo que ya esté confirmado mientras se prepara la siguiente sesión.</small>
        </button>`;

    const rc70DailyLoop = isClient
    ? `<section class="m26-today-loop" aria-labelledby="m26-today-loop-title">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Tu recorrido</p>
            <h2 id="m26-today-loop-title">Qué hacer hoy</h2>
          </div>
          ${badge('Tres pasos', 'neutral')}
        </div>
        <div class="m26-today-action-grid">
          ${clientPrimaryToday}
          ${clientSecondaryToday}
          <button type="button" class="m26-today-action" data-m26-area="progreso">
            <span>3</span>
            <strong>Ver mi evolución</strong>
            <small>Adherencia, progreso y tendencias confirmadas.</small>
          </button>
        </div>
      </section>`
    : `<section class="m26-today-loop" aria-labelledby="m26-today-loop-title">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Control operativo</p>
            <h2 id="m26-today-loop-title">Siguiente decisión</h2>
          </div>
          ${badge(vm.operations.conflicts ? 'Requiere revisión' : 'Operación protegida', vm.operations.conflicts ? 'danger' : 'neutral')}
        </div>
        <div class="m26-today-action-grid">
          <button type="button" class="m26-today-action is-primary" data-m26-area="agenda">
            <span>1</span>
            <strong>Gestionar agenda</strong>
            <small>${vm.appointments.length ? `${vm.appointments.length} sesión${vm.appointments.length === 1 ? '' : 'es'} hoy.` : 'Sin sesiones pendientes hoy.'}</small>
          </button>
          <button type="button" class="m26-today-action" data-m26-area="clientes">
            <span>2</span>
            <strong>Revisar clientes</strong>
            <small>${vm.clients.length} expediente${vm.clients.length === 1 ? '' : 's'} dentro de tu alcance.</small>
          </button>
          <button type="button" class="m26-today-action" data-m26-area="verificacion">
            <span>3</span>
            <strong>Verificar operaciones</strong>
            <small>Revisa únicamente cambios que necesiten confirmación.</small>
          </button>
        </div>
      </section>`;
  return `<div class="m26-route m26-hoy-route">
    ${operationBanner(vm.operations)}
    ${rc70DailyLoop}
    <section class="m26-hero-panel"><div><p class="m26-eyebrow">IBERFIT · Hoy</p><h2>${heroTitle}</h2><p>${heroCopy}</p></div><div class="m26-hero-signal"><span>Estado operativo</span><strong>${operationalState}</strong></div></section>
    <section class="m26-stat-grid">${stats.join('')}</section>
    <section class="m26-content-grid">
      <div class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Agenda</p><h2>Sesiones confirmadas de hoy</h2></div>${vm.appointments.length ? badge(countLabel(vm.appointments.length, 'confirmada', 'confirmadas'), 'success') : ''}</div><div class="m26-stack">${appointments}</div></div>
      <aside class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Siguiente acción</p><h2>${escapeHtml(nextAction.title)}</h2><p>${escapeHtml(nextAction.copy)}</p>${iriDetail}${nextActionButton}</aside>
    </section>
    ${priorityQueue}
    ${clientShortcuts}
    ${proposals}
    ${clients ? `<section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Seguimiento</p><h2>Clientes</h2></div><button type="button" class="m26-text-action" data-m26-area="clientes">Ver todos</button></div><div class="m26-client-grid">${clients}</div></section>` : ''}
  </div>`;
}
function clientOnboardingForm(role='coach') {
  return `<details id="m26-directory-onboarding" class="m26-panel m26-onboarding m26-directory-disclosure" data-client-onboarding>
    <summary class="m26-directory-disclosure-summary"><span><strong>Añadir una persona</strong><small>Nuevo expediente</small></span><span class="m26-directory-chevron" aria-hidden="true">⌄</span></summary>
    <form data-workflow-form="client-onboarding" class="m26-onboarding-form" data-onboarding-can-start-training="${role==='coach'?'true':'false'}" novalidate>
      <section class="m26-form-section"><div class="m26-form-section-title"><span>1</span><div><h3>Identidad y contacto</h3><p>Datos necesarios para crear el expediente. El acceso a IBERFIT se gestiona después del alta: el Coach responsable o Administración pueden invitar.</p></div></div><div class="m26-field-grid">
        <label>Nombre completo<input name="name" autocomplete="name" maxlength="160" required></label>
        <label>Correo electrónico<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <label>Teléfono<input name="phone" autocomplete="tel" maxlength="40" required></label>
        <label>Fecha de nacimiento<input name="birthDate" type="date" autocomplete="bday" required></label>
        <label>Sexo utilizado para baremos<select name="sexForNorms" required><option value="">Seleccionar</option><option value="female">Mujer</option><option value="male">Hombre</option></select></label>
        <label>Identidad de género <small>Opcional</small><input name="genderIdentity" maxlength="120"></label>
        <label>Pronombres <small>Opcional</small><input name="pronouns" maxlength="80"></label>
        <label>Canal preferido <small>Opcional</small><select name="preferredContactChannel"><option value="">Sin preferencia registrada</option><option value="WhatsApp">WhatsApp</option><option value="Correo electrónico">Correo electrónico</option><option value="Teléfono">Teléfono</option></select></label>
      </div></section>
      <section class="m26-form-section"><div class="m26-form-section-title"><span>2</span><div><h3>Servicio y logística</h3><p>Contexto real para organizar la primera sesión y las sesiones posteriores.</p></div></div><div class="m26-field-grid">
        <label>Modalidad<select name="modality" required><option value="">Seleccionar modalidad</option><option value="presencial">Presencial</option><option value="hibrido">Híbrido</option><option value="online">Online</option></select></label>
        <label>Frecuencia semanal<input name="weeklyFrequency" type="number" inputmode="numeric" min="1" max="14" placeholder="Ej. 2" required></label>
        <label>Duración habitual<input name="sessionDurationMinutes" type="number" inputmode="numeric" min="20" max="240" placeholder="Ej. 60 min" required></label>
        <label data-onboarding-location-only>Comuna o sector<input name="commune" autocomplete="address-level2" maxlength="120"></label>
        <label class="m26-wide" data-onboarding-location-only>Dirección habitual de entrenamiento<input name="trainingAddress" autocomplete="street-address" maxlength="300"></label>
        <label data-onboarding-location-only>Tipo de lugar<select name="locationType"><option value="">Seleccionar tipo de lugar</option><option value="Domicilio">Domicilio</option><option value="Gimnasio de edificio">Gimnasio de edificio</option><option value="Gimnasio">Gimnasio</option><option value="Exterior">Exterior</option></select></label>
        <label>Horario preferido<input name="preferredSchedule" maxlength="240" placeholder="Ej. lunes y jueves por la tarde"></label>
        <label class="m26-wide" data-onboarding-location-only>Instrucciones de acceso<textarea name="accessInstructions" autocomplete="off" maxlength="500"></textarea></label>
      </div></section>
      <section class="m26-form-section"><div class="m26-form-section-title"><span>3</span><div><h3>Objetivos y contexto inicial</h3><p>Información que orientará la evaluación IRI y el plan inicial.</p></div></div><div class="m26-field-grid">
        <label class="m26-wide">Objetivo principal<textarea name="primaryObjective" minlength="10" maxlength="500" required></textarea></label>
        <label class="m26-wide">Objetivos secundarios<textarea name="secondaryObjectives" maxlength="800" placeholder="Separados por comas"></textarea></label>
        <label>Experiencia <small>Opcional</small><select name="experienceLevel"><option value="">Sin nivel registrado</option><option value="Inicial">Inicial</option><option value="Intermedia">Intermedia</option><option value="Avanzada">Avanzada</option></select></label>
        <label>Fase actual<input name="phase" value="Evaluación inicial" maxlength="100" readonly aria-readonly="true"><small>IBERFIT la ajusta según cómo empiece el expediente.</small></label>
        <label class="m26-wide">Historial de entrenamiento<textarea name="trainingHistory" maxlength="1500"></textarea></label>
        <label class="m26-wide">Entrenamiento actual<textarea name="currentTraining" maxlength="1000"></textarea></label>
        <label class="m26-wide">Material disponible<textarea name="equipment" maxlength="1200" placeholder="TRX, mancuernas, banco, bandas…"></textarea></label>
        <label class="m26-wide">Restricciones o precauciones<textarea name="restrictions" maxlength="1000"></textarea></label>
        <label class="m26-wide">Dolor actual<textarea name="pain" maxlength="1000"></textarea></label>
        <label class="m26-wide">Preferencias<textarea name="preferences" maxlength="1200"></textarea></label>
      </div></section>
      <section class="m26-form-section"><div class="m26-form-section-title"><span>4</span><div><h3>Contacto de emergencia</h3><p>Opcional en el alta; recomendable antes de iniciar la evaluación física.</p></div></div><div class="m26-field-grid">
        <label>Nombre<input name="emergencyContactName" autocomplete="section-emergency name" maxlength="160"></label><label>Relación<input name="emergencyContactRelation" maxlength="120"></label><label>Teléfono<input name="emergencyContactPhone" type="tel" autocomplete="section-emergency tel" maxlength="40"></label>
      </div></section>
      <div class="m26-sticky-actions"><p><strong>Alta protegida.</strong> Se crea el expediente, se verifica que quede visible y se abre el Diagnóstico IRI. El Coach responsable o Administración podrán enviar la invitación tras crear el expediente.</p><button type="submit" class="m26-primary-action" data-workflow-action="create-client-draft">Crear expediente y abrir diagnóstico IRI</button></div>${workflowStatus('client-onboarding')}
    </form>
  </details>`;
}

export function renderClientsRoute(vm) {
  /* RC70_1_1_FOLLOWUP_QUEUE_BEGIN */
  const followUpRows=vm.clients
    .filter((item)=>item.followUp&&hasTrainingSurface(item.experience?.serviceKind))
    .slice()
    .sort((a,b)=>{
      const priority={critical:0,warning:1,info:2,clear:3};
      return (priority[a.followUp?.signal?.level]??4)-(priority[b.followUp?.signal?.level]??4);
    });
  const followUpCounts=followUpRows.reduce((acc,item)=>{
    const level=item.followUp?.signal?.level||'clear';
    acc[level]=(acc[level]||0)+1;
    return acc;
  },{critical:0,warning:0,info:0,clear:0});
  const followUpQueue=followUpRows.length
    ? `<details id="m26-directory-priorities" class="m26-followup-panel m26-directory-disclosure">
        <summary class="m26-directory-disclosure-summary"><span><strong>Prioridad de acompañamiento</strong><small><span>Prioritaria</span>: ${followUpCounts.critical} · <span>Requiere contexto</span>: ${followUpCounts.warning}</small></span><span class="m26-directory-chevron" aria-hidden="true">⌄</span></summary>
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Seguimiento inteligente</p>
            <h2>Prioridad de acompañamiento</h2>
            <p>Señales deterministas basadas en registros confirmados. El entrenador decide la intervención.</p>
          </div>
          ${badge(`${followUpRows.length} cliente${followUpRows.length===1?'':'s'}`,'neutral')}
        </div>
        <div class="m26-followup-summary" role="list" aria-label="Resumen de seguimiento">
          <div role="listitem"><span>Prioritaria</span><strong>${followUpCounts.critical}</strong></div>
          <div role="listitem"><span>Requiere contexto</span><strong>${followUpCounts.warning}</strong></div>
          <div role="listitem"><span>Seguimiento activo</span><strong>${followUpCounts.info}</strong></div>
          <div role="listitem"><span>Sin alertas</span><strong>${followUpCounts.clear}</strong></div>
        </div>
        <div class="m26-followup-list">
          ${followUpRows.map((item)=>{
            const follow=item.followUp;
            const level=follow.signal?.level||'clear';
            const kind=level==='critical'?'danger':level==='warning'?'warning':level==='clear'?'success':'neutral';
            const adherence=Number.isFinite(follow.adherence)?`${Math.round(follow.adherence*100)}% adherencia`:'Adherencia sin dato';
            const reason=follow.topAlert?.title||(
              follow.plannedSessions>0
                ? scheduledCompletionCopy(follow)
                : 'Sin sesiones planificadas en la ventana'
            );
            return `<button type="button" class="m26-followup-row is-${escapeHtml(level)}" data-m26-select-client="${escapeHtml(item.id)}" aria-label="Abrir seguimiento de ${escapeHtml(item.name)}">
              <div class="m26-followup-person">
                <span class="m26-client-avatar" data-iberfit-avatar-client="${escapeHtml(item.id||'')}" aria-hidden="true">${escapeHtml(item.name.slice(0,1).toUpperCase())}</span>
                <span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.modality)} · ${escapeHtml(adherence)}</small></span>
              </div>
              <div class="m26-followup-context">
                ${badge(follow.signal?.label||'Seguimiento',kind)}
                <small>${escapeHtml(reason)}</small>
              </div>
            </button>`;
          }).join('')}
        </div>
      </details>`
    : '';
  /* RC70_1_1_FOLLOWUP_QUEUE_END */
  const content = vm.clients.length
    ? `<div class="m26-client-grid" data-client-grid>${vm.clients.map((item) => clientCard(item, item.id === vm.selectedClientId)).join('')}</div>`
    : emptyState('Todavía no hay clientes', 'Crea el primer expediente para comenzar la evaluación inicial.');
  const productivity=['coach','admin'].includes(String(vm.role||''))
    ? `<details id="m26-directory-views" class="m26-coach-productivity-toolbar m26-directory-disclosure" data-coach-productivity-toolbar><summary class="m26-directory-disclosure-summary"><span><strong>Vistas y recientes</strong><small>Productividad Coach</small></span><span class="m26-directory-chevron" aria-hidden="true">⌄</span></summary><div><h3>Vistas y recientes</h3><p>Guarda combinaciones de búsqueda y filtros en este dispositivo. No se guardan datos de salud.</p></div><div class="m26-coach-productivity-controls"><label>Nombre de la vista<input data-coach-view-name maxlength="60" placeholder="Ej. Seguimiento activo"></label><label>Vistas guardadas<select data-coach-saved-view><option value="">Seleccionar vista…</option></select></label><button type="button" data-coach-save-view>Guardar vista actual</button><button type="button" data-coach-delete-view>Eliminar vista</button></div><div class="m26-coach-recents" data-coach-recents><span>Recientes</span><small>Aparecerán al abrir expedientes.</small></div><p class="m26-coach-productivity-status" data-coach-productivity-status role="status" aria-live="polite"></p></details>`
    : '';
  return `<div class="m26-route m26-client-directory-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Seguimiento de clientes</p><h2>Clientes y próximos pasos</h2><p>Abre un expediente, identifica la prioridad y continúa desde una única ruta de trabajo.</p></div>${badge(`${vm.clients.length} cliente${vm.clients.length === 1 ? '' : 's'}`, 'neutral')}</section><div class="m26-directory-tools">${followUpQueue}${vm.canCreate ? clientOnboardingForm(vm.role) : ''}${productivity}</div><section class="m26-panel"><div class="m26-client-controls"><label>Buscar cliente<input type="search" data-client-search autocomplete="off" spellcheck="false" enterkeyhint="search" autocapitalize="none" aria-describedby="m26-client-search-status" placeholder="Nombre, objetivo, modalidad, etapa o estado"></label><label>Estado del IRI<select data-client-filter="iri"><option value="">Todos</option><option value="pending">No iniciado</option><option value="progress">En progreso</option><option value="completed">Completado</option></select></label><label>Modalidad<select data-client-filter="modality"><option value="">Todas</option><option value="presencial">Presencial</option><option value="hibrid">Híbrida</option><option value="online">Online</option></select></label><label>Etapa del seguimiento<select data-client-filter="stage"><option value="">Todas</option><option value="onboarding">Alta incompleta</option><option value="evaluation">Evaluación pendiente</option><option value="planning">Planificación pendiente</option><option value="scheduling">Próxima cita pendiente</option><option value="active">Seguimiento activo</option><option value="paused">Entrenamiento en pausa</option></select></label><label>Ordenar<select data-client-sort><option value="priority">Prioridad operativa</option><option value="name">Nombre</option></select></label><button type="button" data-client-clear>Limpiar filtros</button></div></section><section class="m26-panel m26-directory-results"><p id="m26-client-search-status" data-client-search-status role="status" aria-live="polite" aria-atomic="true">Mostrando ${countLabel(vm.clients.length, 'cliente', 'clientes')}.</p>${content}${vm.clients.length?`<section class="m26-empty m26-directory-no-matches" data-client-search-empty hidden><h3>No hay clientes con estos filtros</h3><p>Prueba otra búsqueda o elimina los filtros.</p><button type="button" data-client-clear>Limpiar filtros</button></section>`:''}</section></div>`;
}

function field(label, value) {
  const display=value === null || value === undefined || value === '' ? 'Sin registro' : value;
  return `<div class="m26-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(display)}</strong></div>`;
}

const PROFILE_FIELD_LABELS=Object.freeze({birthDate:'fecha de nacimiento',sexForNorms:'sexo para baremos',email:'correo electrónico',phone:'teléfono',modality:'modalidad',trainingAddress:'dirección de entrenamiento'});
function profileMissingNotice(profile={},targetArea='iri'){
  const missing=(profile.missing||[]).map((key)=>PROFILE_FIELD_LABELS[key]||key);
  if(!missing.length)return '';
  return `<section class="m26-notice is-warning m26-profile-missing" role="status"><div><strong>Completa el perfil esencial</strong><p>Falta registrar: ${escapeHtml(missing.join(', '))}.</p></div><button type="button" class="m26-primary-action" data-m26-area="${escapeHtml(targetArea)}">Completar en Diagnóstico IRI</button></section>`;
}

function listValue(value) {
  return Array.isArray(value) && value.length ? value.join(' · ') : value;
}

function accessBadge(data) {
  const tone = professionalAccessTone(data);
  return badge(data.access, tone);
}

function exerciseMemorySetCopy(set){
  const parts=[];

  if(set?.load?.raw){
    parts.push(set.load.raw);
  }

  if(Number.isFinite(set?.reps)){
    parts.push(
      `${set.reps} rep${set.reps===1?'':'s'}`,
    );
  }

  if(Number.isFinite(set?.seconds)){
    parts.push(`${set.seconds} s`);
  }

  if(Number.isFinite(set?.rpe)){
    parts.push(`RPE ${set.rpe}`);
  }

  if(Number.isFinite(set?.rir)){
    parts.push(`RIR ${set.rir}`);
  }

  return parts.join(' · ')||'Serie confirmada';
}

function exerciseMemoryFacts(memory){
  return memory?.facts||memory||{};
}

function exerciseMemoryAssessment(memory){
  return memory?.coachAssessment||null;
}

function exerciseMemoryMetricLabel(metricKey){
  return {
    load:'Carga comparable',
    repsPerSet:'Repeticiones por serie',
    secondsPerSet:'Segundos por serie',
    averageRpe:'RPE medio',
    averageRir:'RIR medio',
    volumeKg:'Volumen confirmado',
  }[metricKey]||'Métrica confirmada';
}

function exerciseMemoryVisual(memory){
  const facts=exerciseMemoryFacts(memory);
  const assessment=exerciseMemoryAssessment(memory);
  const metrics=facts?.trend?.metrics||{};

  const causalMetric=
    assessment?.causalMetric||
    null;

  const factualFallback=
    !assessment
      ?facts?.trend?.primaryMetric||null
      :null;

  const metricKey=
    causalMetric||
    factualFallback;

  const metric=
    metricKey
      ?metrics?.[metricKey]||null
      :null;

  const hasCausalMetric=
    Boolean(
      assessment&&
      causalMetric&&
      metric?.comparable,
    );

  const assessmentVisible=
    Boolean(
      assessment&&
      (
        assessment.status==='stable'||
        assessment.status==='indeterminate'||
        hasCausalMetric
      ),
    );

  const status=
    assessmentVisible
      ?assessment.status
      :'indeterminate';

  const label=
    assessmentVisible
      ?`${assessment.label} ${assessment.symbol}`
      :assessment
        ?'Sin conclusión ·'
        :'Evolución registrada ·';

  const basis=
    assessmentVisible
      ?assessment.basis
      :assessment
        ?'La clasificación existe, pero no dispone de una métrica causal visualizable con suficiente seguridad.'
        :'Vista factual de datos confirmados; no incluye interpretación profesional.';

  const tone=
    status==='progress'&&
    assessment?.colorEligible&&
    hasCausalMetric
      ?'positive'
      :status==='regression'&&
        assessment?.colorEligible&&
        hasCausalMetric
        ?'negative'
        :status==='stable'
          ?'stable'
          :'neutral';

  return Object.freeze({
    facts,
    assessment,
    causalMetric,
    metricKey,
    metric,
    hasCausalMetric,
    status,
    label,
    basis,
    tone,
  });
}

function exerciseMemoryToneColor(tone){
  return {
    positive:'#1f6a4a',
    negative:'#9d3b3b',
    stable:'#9a7a32',
    neutral:'#6f7772',
  }[tone]||'#6f7772';
}

function exerciseMemoryBadgeTone(tone){
  return tone==='positive'
    ?'success'
    :tone==='negative'
      ?'danger'
      :'neutral';
}

function exerciseMemoryDeltaCopy(memory){
  const visual=exerciseMemoryVisual(memory);
  const metric=visual.metric;

  if(
    !metric||
    !metric.comparable||
    !Number.isFinite(metric.absoluteDelta)
  ){
    return 'Sin dos referencias comparables para esta métrica';
  }

  const sign=
    metric.absoluteDelta>0
      ?'+'
      :'';

  const unit=
    metric.unit
      ?` ${metric.unit}`
      :'';

  const percent=
    Number.isFinite(metric.percentageDelta)
      ?` · ${metric.percentageDelta>0?'+':''}${metric.percentageDelta}%`
      :'';

  return `Cambio vs anterior: ${sign}${metric.absoluteDelta}${unit}${percent}`;
}

function exerciseMemorySmoothPath(points){
  if(!Array.isArray(points)||points.length<2)return '';
  const parts=[`M ${points[0].x} ${points[0].y}`];
  for(let index=0;index<points.length-1;index+=1){
    const current=points[index];
    const next=points[index+1];
    const previous=points[index-1]||current;
    const after=points[index+2]||next;
    parts.push(`C ${current.x+(next.x-previous.x)/6} ${current.y+(next.y-previous.y)/6}, ${next.x-(after.x-current.x)/6} ${next.y-(after.y-current.y)/6}, ${next.x} ${next.y}`);
  }
  return parts.join(' ');
}
function exerciseMemoryChartPalette(tone){
  return {positive:'#2f8a63',negative:'#b44f52',stable:'#b08a38',neutral:'#68746e'}[tone]||'#68746e';
}
function exerciseMemorySparkline(memory){
  const visual=exerciseMemoryVisual(memory);
  const metric=visual.metric;
  const metricLabel=
    exerciseMemoryMetricLabel(
      visual.metricKey,
    );

  const source=(metric?.points||[])
    .map((point)=>({
      ...point,
      value:Number(point?.value),
    }))
    .filter(
      (point)=>
        Number.isFinite(point.value),
    );

  if(source.length<2){
    return `<section
      class="m26-exercise-chart-shell is-empty"
      data-m26-exercise-chart-shell="empty"
      data-m26-exercise-causal-metric="${escapeHtml(visual.metricKey||'none')}"
      data-m26-exercise-performance-status="${escapeHtml(visual.status)}"
    >
      <div class="m26-exercise-chart-title">
        <div>
          <p class="m26-eyebrow">Tendencia confirmada</p>
          <h4>${escapeHtml(metricLabel)}</h4>
        </div>
        <span>Sin conclusión ·</span>
      </div>

      <div class="m26-exercise-chart-empty">
        <strong>Falta otra referencia comparable</strong>
        <small>
          La evolución aparecerá cuando existan al menos dos registros confirmados.
        </small>
      </div>
    </section>`;
  }

  const chartPoints=
    source.map(
      (point,index)=>{
        const rawDate=String(
          point?.date
          ||point?.completedAt
          ||point?.observedAt
          ||'',
        ).trim();

        const dateMatch=
          rawDate.match(
            /^\d{4}-\d{2}-\d{2}/u,
          );

        const date=
          dateMatch?.[0]
          ||'';

        const label=
          date
          ||String(point?.label||'').trim()
          ||`Registro ${index+1}`;

        return date
          ?Object.freeze({
              date,
              value:point.value,
            })
          :Object.freeze({
              label,
              value:point.value,
            });
      },
    );

  const first=source[0];
  const latest=source[source.length-1];

  const unit=
    metric?.unit
      ?` ${metric.unit}`
      :'';

  const delta=Number(
    metric?.absoluteDelta,
  );

  const percent=Number(
    metric?.percentageDelta,
  );

  const deltaText=
    Number.isFinite(delta)
      ?`${delta>0?'+':''}${delta}${unit}${
          Number.isFinite(percent)
            ?` · ${percent>0?'+':''}${percent}%`
            :''
        }`
      :'Sin cambio calculable';

  const payload=
    escapeHtml(
      JSON.stringify(chartPoints),
    );

  const aria=
    `${visual.label}. ${metricLabel}. ${deltaText}`;

  const rows=
    chartPoints
      .map(
        (point,index)=>
          `<tr>
            <td>${escapeHtml(point.date||point.label||`Registro ${index+1}`)}</td>
            <td>${escapeHtml(`${source[index].value}${unit}`)}</td>
          </tr>`,
      )
      .join('');

  return `<section
    class="m26-exercise-chart-shell is-${escapeHtml(visual.tone)}"
    data-m26-exercise-chart-shell="echarts-v1"
    data-m26-exercise-causal-metric="${escapeHtml(visual.metricKey||'none')}"
    data-m26-exercise-performance-status="${escapeHtml(visual.status)}"
  >
    <div class="m26-exercise-chart-title">
      <div>
        <p class="m26-eyebrow">Tendencia confirmada</p>
        <h4>${escapeHtml(metricLabel)}</h4>
      </div>
      <span>${escapeHtml(visual.label)}</span>
    </div>

    <div class="m26-exercise-chart-kpis">
      <div>
        <small>Actual</small>
        <strong>${escapeHtml(`${latest.value}${unit}`)}</strong>
      </div>

      <div>
        <small>Cambio</small>
        <strong>${escapeHtml(deltaText)}</strong>
      </div>

      <div>
        <small>Historial</small>
        <strong>${escapeHtml(source.length)} registros</strong>
      </div>
    </div>

    <figure
      class="m26-exercise-chart-figure"
      aria-label="${escapeHtml(aria)}"
    >
      <m26-echart role="group"
        class="m26-echart"
        data-density="compact"
        data-tone="${escapeHtml(visual.tone)}"
        data-label="${escapeHtml(metricLabel)}"
        data-unit="${escapeHtml(metric?.unit||'')}"
        data-points="${payload}"
        aria-label="${escapeHtml(aria)}"
      ></m26-echart>
    </figure>

    <div class="m26-exercise-chart-foot">
      <span>
        <small>Inicio comparable</small>
        <strong>${escapeHtml(`${first.value}${unit}`)}</strong>
      </span>

      <span>
        <small>Referencia actual</small>
        <strong>${escapeHtml(`${latest.value}${unit}`)}</strong>
      </span>
    </div>

    <details class="m26-data-fallback">
      <summary>Ver datos del gráfico</summary>
      <div class="m26-data-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Referencia</th>
              <th>${escapeHtml(metricLabel)}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </details>
  </section>`;
}
function exerciseMemoryLoadRecord(facts){
  const points=
    facts?.trend?.metrics?.load?.points||
    [];

  const values=points
    .map((point)=>Number(point?.value))
    .filter(Number.isFinite);

  if(!values.length){
    return 'Sin récord de carga comparable';
  }

  const unit=
    facts?.trend?.metrics?.load?.unit||
    '';

  return `${Math.max(...values)}${unit?` ${unit}`:''}`;
}

function renderExerciseMemoryCard(memory){
  const visual=exerciseMemoryVisual(memory);
  const facts=visual.facts;
  const latest=facts?.latest;

  if(!latest){
    return '';
  }

  const name=
    memory.exerciseName||
    'Ejercicio registrado';

  const lastLoad=
    latest.lastLoad?.raw||
    (
      Number.isFinite(latest.lastLoad?.value)
        ?`${latest.lastLoad.value}${latest.lastLoad.unit?` ${latest.lastLoad.unit}`:''}`
        :'Sin carga registrada'
    );

  const latestSets=
    (latest.sets||[])
      .slice(0,4)
      .map(exerciseMemorySetCopy)
      .join(' · ');

  const rpe=
    Number.isFinite(latest.averageRpe)
      ?`RPE medio ${latest.averageRpe}`
      :'RPE sin dato';

  const rir=
    Number.isFinite(latest.averageRir)
      ?`RIR medio ${latest.averageRir}`
      :'RIR sin dato';

  const record=
    exerciseMemoryLoadRecord(facts);

  const interpretation=
    visual.assessment
      ?`<p class="m26-notice" data-m26-exercise-assessment="coach"><strong>${escapeHtml(visual.label)}</strong><br>${escapeHtml(visual.basis)}</p>`
      :`<p class="m26-notice"><strong>Datos confirmados</strong><br>${escapeHtml(visual.basis)}</p>`;

  return `<article
    class="m26-panel m26-panel-soft"
    data-m26-exercise-performance-card
    data-m26-exercise-performance-tone="${escapeHtml(visual.tone)}"
  >
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Última referencia confirmada · ${escapeHtml(safeDateLabel(latest.completedAt))}</p>
        <h3>${escapeHtml(name)}</h3>
      </div>
      ${badge(visual.label,exerciseMemoryBadgeTone(visual.tone))}
    </div>
    <div class="m26-field-grid">
      <div class="m26-field">
        <span>Última carga</span>
        <strong>${escapeHtml(lastLoad)}</strong>
      </div>
      <div class="m26-field">
        <span>Esfuerzo</span>
        <strong>${escapeHtml(`${rpe} · ${rir}`)}</strong>
      </div>
      <div class="m26-field">
        <span>Máximo registrado</span>
        <strong>${escapeHtml(record)}</strong>
      </div>
      <div class="m26-field">
        <span>Exposiciones confirmadas</span>
        <strong>${escapeHtml(facts.exposureCount)}</strong>
      </div>
    </div>
    <p>${escapeHtml(latestSets||'Sin detalle de series disponible.')}</p>
    <p><strong>${escapeHtml(exerciseMemoryDeltaCopy(memory))}</strong></p>
    ${exerciseMemorySparkline(memory)}
    ${interpretation}
  </article>`;
}
function renderExercisePerformanceOverview(items=[]){
  const cards=
    items
      .slice(0,4)
      .map(renderExerciseMemoryCard)
      .filter(Boolean)
      .join('');

  const content=
    cards
      ?`<div class="m26-content-grid">${cards}</div>`
      :`<p class="m26-empty-copy">La memoria aparecerá cuando exista al menos una ejecución confirmada con detalle por ejercicio.</p>`;

  return `<section
    class="m26-panel"
    aria-label="Rendimiento por ejercicio"
    data-m26-expediente-section="resumen"
  >
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Memoria longitudinal</p>
        <h2>Rendimiento por ejercicio</h2>
        <p>Últimas referencias confirmadas para recordar qué se hizo y cómo cambió con el tiempo.</p>
      </div>
    </div>

    ${content}

    <div class="m26-list-card-actions">
      <button
        type="button"
        data-m26-area="progreso"
       class="iberfit-button m26-primary-action m26-progress-empty-cta">Ver progreso completo</button>
      <small>Se muestran hechos comparables. El entrenador interpreta el contexto y decide.</small>
    </div>
  </section>`;
}
export /* RC70_2_EXERCISE_RENDER_BEGIN */
function exerciseProgressMetric(value,fallback='Sin dato'){
  return value===null||value===undefined||value===''
    ? fallback
    : String(value);
}

function exerciseProgressTrend(trend,label){
  if(!trend||trend.direction==='indeterminate'){
    return badge(`${label}: sin comparación`,'neutral');
  }

  const prefix=trend.direction==='up'
    ? '↑'
    : trend.direction==='down'
      ? '↓'
      : '=';

  return badge(
    `${label} ${prefix} ${trend.label}`,
    'neutral'
  );
}

function exerciseProgressSparkline(points,key){
  const values=points
    .map((point)=>Number(point?.[key]))
    .filter(Number.isFinite);

  if(values.length<2)return '';

  const min=Math.min(...values);
  const max=Math.max(...values);
  const span=max-min||1;

  const coords=values.map((value,index)=>{
    const x=values.length===1
      ? 50
      : (index/(values.length-1))*100;
    const y=34-((value-min)/span)*28;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  return `<svg class="m26-exercise-sparkline" viewBox="0 0 100 40" role="img" aria-label="Tendencia de carga conocida">
    <polyline points="${escapeHtml(coords)}" fill="none" vector-effect="non-scaling-stroke"></polyline>
  </svg>`;
}

// Use the existing owner-scoped performance engine, not a second comparison
// algorithm. Legacy recorded points remain visible as descriptive history.
export function exerciseComparableChartModel(exercise,performance){
  const facts=performance?.facts||performance;
  if(!exercise?.exerciseId||String(facts?.exerciseId||'')!==String(exercise.exerciseId))return null;
  const metrics=facts?.trend?.metrics||{};
  const definitions=[
    ['load','Carga registrada'],
    ['repsPerSet','Repeticiones por serie'],
    ['secondsPerSet','Tiempo por serie'],
    ['volumeKg','Volumen registrado'],
  ];
  for(const [key,label] of definitions){
    const metric=metrics[key];
    if(metric?.comparable!==true||!Array.isArray(metric.points)||metric.points.length<2||metric.points.length>50||
      typeof metric.unit!=='string'||!metric.unit.trim())continue;
    const readings=metric.points.map(point=>({
      date:reportCivilDate(point?.completedAt),value:point?.value,
    }));
    if(readings.some(point=>!point.date||typeof point.value!=='number'||!Number.isFinite(point.value)||point.value<0))continue;
    if(readings.some((point,i)=>i>0&&point.date<readings[i-1].date))continue;
    const peak=readings.reduce((best,point)=>point.value>=best.value?point:best);
    return Object.freeze({key,label,unit:metric.unit,points:Object.freeze(readings),
      pointCount:readings.length,referenceValue:peak.value,referenceDate:peak.date,
      referenceLabel:'Máximo del periodo mostrado',comparable:true});
  }
  return null;
}

function exerciseProgressChartModel(exercise,performance){
  const comparable=exerciseComparableChartModel(exercise,performance);
  if(comparable)return comparable;
  const history=Array.isArray(exercise?.history)
    ?exercise.history
    :[];

  const definitions=[
    {
      key:'maxLoadKg',
      label:'Carga máxima confirmada',
      unit:'kg',
      priority:0,
    },
    {
      key:'bestReps',
      label:'Mejor serie de repeticiones',
      unit:'rep',
      priority:1,
    },
    {
      key:'totalSeconds',
      label:'Tiempo total confirmado',
      unit:'s',
      priority:2,
    },
    {
      key:'volumeKgReps',
      label:'Volumen confirmado',
      unit:'kg·rep',
      priority:3,
    },
  ];

  const candidates=definitions
    .map((definition)=>{
      const points=history
        .map((point)=>{
          const raw=point?.[definition.key];
          const value=
            raw===null||
            raw===undefined||
            raw===''
              ?null
              :Number(raw);
          const date=reportCivilDate(point?.at);
          return Number.isFinite(value)&&value>=0&&date
            ?Object.freeze({date,value})
            :null;
        })
        .filter(Boolean);

      return Object.freeze({
        ...definition,
        points:Object.freeze(points),
      });
    })
    .filter((candidate)=>candidate.points.length>=2)
    .sort(
      (a,b)=>
        b.points.length-a.points.length||
        a.priority-b.priority
    );

  const selected=candidates[0]||null;
  if(!selected)return null;

  const referenceValue=Math.max(
    ...selected.points.map((point)=>point.value)
  );

  return Object.freeze({
    key:selected.key,
    label:selected.label,
    unit:selected.unit,
    points:selected.points,
    pointCount:selected.points.length,
    referenceValue,
    referenceLabel:'Máximo registrado',
    comparable:false,
  });
}

function exerciseProgressChart(exercise,{compact=false,performance=null}={}){
  const model=exerciseProgressChartModel(exercise,performance);

  if(!model){
    return `<div
      class="m26-exercise-progress-chart is-empty"
      data-m26-exercise-analytics="v2"
      data-m26-exercise-chart-state="insufficient"
    >
      <p><strong>Sin serie gráfica comparable todavía.</strong> La tabla conserva los registros disponibles sin convertir ausencias en cero.</p>
    </div>`;
  }

  const payload=escapeHtml(
    JSON.stringify(model.points)
  );

  return `<section
    class="m26-exercise-progress-chart"
    data-m26-exercise-analytics="v2"
    data-m26-exercise-chart-state="ready"
    data-m26-exercise-chart-metric="${escapeHtml(model.key)}"
  >
    <div class="m26-exercise-progress-chart-heading">
      <div>
        <small>${model.comparable?'Comparación en condiciones equivalentes':'Historial de mediciones registradas'}</small>
        <strong>${escapeHtml(model.label)}</strong>
      </div>
      ${badge(`${model.pointCount} registros`,'neutral')}
    </div>
    ${model.comparable?`<div class="m26-exercise-record-reading"><span>Máximo del periodo mostrado</span><strong>${escapeHtml(model.referenceValue)} ${escapeHtml(model.unit)}</strong><small>${escapeHtml(safeDateLabel(model.referenceDate))}</small></div>`:''}

    <m26-echart role="group"
      class="m26-echart m26-exercise-progress-echart"
      data-label="${escapeHtml(model.label)}"
      data-unit="${escapeHtml(model.unit)}"
      data-tone="neutral"
      data-density="${compact?'compact':'standard'}"
      data-points="${payload}"
      data-reference-value="${escapeHtml(model.referenceValue)}"
      data-reference-label="${escapeHtml(model.referenceLabel)}"
      aria-label="${escapeHtml(
        `${exercise?.exerciseName||'Ejercicio'}: ${model.label}, ${model.pointCount} registros${model.comparable?' comparables':' históricos'}. Máximo registrado ${model.referenceValue} ${model.unit}. La gráfica no interpreta progreso automáticamente.`
      )}"
    ></m26-echart>

    <p class="m26-data-footnote">${model.comparable?'Comparación del historial reciente con condiciones equivalentes según los registros.':'Las condiciones de las mediciones históricas pueden ser distintas; no constituyen una comparación de rendimiento.'} El cambio numérico no se interpreta automáticamente como mejora o retroceso.</p>
  </section>`;
}

function exercisePointVolume(point){
  if(!Number.isFinite(point?.volumeKgReps))return 'Sin dato comparable';
  const coverage=point.volumeCoverage;
  return `${point.volumeKgReps} kg·rep${coverage?.complete===false?` · ${coverage.coveredSets}/${coverage.totalSets}`:''}`;
}

function exercisePointLoad(point){
  if(Number.isFinite(point?.maxLoadKg)){
    return `${point.maxLoadKg} kg`;
  }

  const labels=Array.isArray(point?.loadLabels)
    ? point.loadLabels.filter(Boolean)
    : [];

  return labels.length
    ? labels.join(' · ')
    : 'Sin carga registrada';
}


function exerciseStudyFinite(value){
  if(value===null||value===undefined||value==='')return null;
  const number=Number(value);
  return Number.isFinite(number)?number:null;
}

function exerciseStudyNumber(value,digits=1){
  const number=exerciseStudyFinite(value);
  if(number===null)return null;
  const factor=10**digits;
  return Math.round(number*factor)/factor;
}

function exerciseStudySigned(value,suffix=''){
  const number=exerciseStudyNumber(value,1);
  if(number===null)return 'Sin comparación';
  return `${number>0?'+':''}${number}${suffix}`;
}

function exerciseStudyMetricCurrent(metric){
  const value=exerciseStudyFinite(metric?.latest?.value);
  if(value===null)return 'Sin dato comparable';
  const unit=metric?.unit?` ${metric.unit}`:'';
  return `${value}${unit}`;
}

function exerciseStudyMetricDelta(metric){
  const value=exerciseStudyFinite(metric?.percentageDelta);
  if(!metric?.comparable||value===null){
    return 'Sin dos referencias comparables';
  }
  return `${value>0?'+':''}${exerciseStudyNumber(value,1)}% desde la primera referencia comparable`;
}

function exerciseStudyTone(assessment,metricKey){
  if(
    assessment?.colorEligible!==true||
    assessment?.causalMetric!==metricKey
  ){
    return 'neutral';
  }
  if(assessment.status==='progress')return 'positive';
  if(assessment.status==='regression')return 'negative';
  return 'neutral';
}

function exerciseStudyChart(metricKey,metric,label,assessment,{compact=false}={}){
  const points=Array.isArray(metric?.points)
    ?metric.points
        .map((point)=>({
          date:String(point?.completedAt||'').slice(0,10),
          value:exerciseStudyFinite(point?.value),
        }))
        .filter((point)=>/^\d{4}-\d{2}-\d{2}$/u.test(point.date)&&point.value!==null)
    :[];

  if(points.length<2)return '';

  const payload=escapeHtml(JSON.stringify(points));
  const unit=metric?.unit||'';
  const tone=metric?.comparable===true?exerciseStudyTone(assessment,metricKey):'neutral';
  const delta=exerciseStudyMetricDelta(metric);

  return `<section
    class="m26-coach-exercise-study-chart"
    data-m26-coach-exercise-chart="${escapeHtml(metricKey)}"
    data-m26-coach-exercise-chart-tone="${escapeHtml(tone)}"
  >
    <div class="m26-coach-exercise-study-chart-heading">
      <div>
        <small>${escapeHtml(label)}</small>
        <strong>${escapeHtml(exerciseStudyMetricCurrent(metric))}</strong>
      </div>
      <span>${escapeHtml(delta)}</span>
    </div>
    <m26-echart role="group"
      class="m26-echart m26-coach-exercise-study-echart"
      data-label="${escapeHtml(label)}"
      data-unit="${escapeHtml(unit)}"
      data-tone="${escapeHtml(tone)}"
      data-density="${compact?'compact':'standard'}"
      data-points="${payload}"
      aria-label="${escapeHtml(`${label}. ${delta}.`)}"
    ></m26-echart>
  </section>`;
}

function exerciseStudyOutputMetric(metrics={}){
  if(metrics.repsPerSet?.comparable){
    return {
      key:'repsPerSet',
      label:'Repeticiones por serie',
      metric:metrics.repsPerSet,
    };
  }
  if(metrics.secondsPerSet?.comparable){
    return {
      key:'secondsPerSet',
      label:'Segundos por serie',
      metric:metrics.secondsPerSet,
    };
  }
  return null;
}

function exerciseStudyConfidenceLabel(value){
  return ({
    high:'Alta',
    medium:'Media',
    low:'Limitada',
  })[String(value||'').toLowerCase()]||'Limitada';
}

function exerciseCoachDecisionState(performance){
  const assessment=performance?.coachAssessment||null;
  if(assessment?.status==='regression'&&assessment?.colorEligible===true)return 'review';
  if(assessment?.status==='progress'&&assessment?.colorEligible===true)return 'progress';
  if(assessment?.status==='stable')return 'stable';
  return 'insufficient';
}

function renderCoachExerciseStudy(exercise,performance,{compact=false}={}){
  if(!performance)return '';

  const facts=performance?.facts||performance||{};
  const trend=facts?.trend||{};
  const metrics=trend?.metrics||{};
  const assessment=performance?.coachAssessment||null;
  const output=exerciseStudyOutputMetric(metrics);
  const load=metrics.load||null;
  const volume=metrics.volumeKg||null;
  const rpe=metrics.averageRpe||null;
  const rir=metrics.averageRir||null;
  const cadence=exerciseStudyFinite(trend.averageGapDays);
  const coverage=exerciseStudyFinite(exercise?.loadCoverage);
  const recentEvidence=assessment?.evidence||{};

  const loadRecent=exerciseStudyFinite(recentEvidence.loadDeltaPercent);
  const outputRecent=exerciseStudyFinite(recentEvidence.outputDeltaPercent);
  const rpeRecent=exerciseStudyFinite(recentEvidence.rpeDelta);
  const rirRecent=exerciseStudyFinite(recentEvidence.rirDelta);

  const recentSignals=[
    loadRecent!==null
      ?`Carga vs anterior ${exerciseStudySigned(loadRecent,'%')}`
      :null,
    outputRecent!==null
      ?`Rendimiento vs anterior ${exerciseStudySigned(outputRecent,'%')}`
      :null,
    rpeRecent!==null
      ?`RPE Δ ${exerciseStudySigned(rpeRecent)}`
      :null,
    rirRecent!==null
      ?`RIR Δ ${exerciseStudySigned(rirRecent)}`
      :null,
  ].filter(Boolean);

  const statusTone=
    assessment?.status==='progress'&&assessment?.colorEligible
      ?'success'
      :assessment?.status==='regression'&&assessment?.colorEligible
        ?'danger'
        :'neutral';

  const statusLabel=
    assessment
      ?`${assessment.label} ${assessment.symbol||''}`.trim()
      :'Datos confirmados';

  const kpis=[
    {
      label:'Carga',
      value:exerciseStudyMetricCurrent(load),
      detail:exerciseStudyMetricDelta(load),
    },
    output
      ?{
          label:'Rendimiento',
          value:exerciseStudyMetricCurrent(output.metric),
          detail:exerciseStudyMetricDelta(output.metric),
        }
      :{
          label:'Rendimiento',
          value:'Sin serie comparable',
          detail:'Se mantienen los datos disponibles sin completar ausencias',
        },
    {
      label:'Volumen',
      value:exerciseStudyMetricCurrent(volume),
      detail:exerciseStudyMetricDelta(volume),
    },
    {
      label:'Cadencia',
      value:cadence!==null?`${cadence} días`:'Sin cadencia comparable',
      detail:`${Number(facts.exposureCount||0)} exposiciones confirmadas`,
    },
    {
      label:'Cobertura de carga',
      value:coverage!==null?`${Math.round(coverage*100)}%`:'Sin dato',
      detail:'Series con kg explícitos sobre el total registrado',
    },
    {
      label:'Esfuerzo actual',
      value:exerciseStudyFinite(rpe?.latest?.value)!==null
        ?`RPE ${rpe.latest.value}`
        :exerciseStudyFinite(rir?.latest?.value)!==null
          ?`RIR ${rir.latest.value}`
          :'Sin esfuerzo comparable',
      detail:exerciseStudyFinite(rpe?.absoluteDelta)!==null
        ?`RPE desde inicio ${exerciseStudySigned(rpe.absoluteDelta)}`
        :exerciseStudyFinite(rir?.absoluteDelta)!==null
          ?`RIR desde inicio ${exerciseStudySigned(rir.absoluteDelta)}`
          :'Sin dos referencias comparables',
    },
  ];

  const charts=compact
    ?''
    :[
        exerciseStudyChart('load',load,'Carga comparable',assessment),
        output
          ?exerciseStudyChart(output.key,output.metric,output.label,assessment)
          :'',
        exerciseStudyChart('volumeKg',volume,'Volumen confirmado',assessment),
        exerciseStudyChart('averageRpe',rpe,'RPE medio',assessment),
      ].filter(Boolean).join('');

  return `<section
    class="m26-coach-exercise-study"
    data-m26-coach-exercise-study
    data-m26-coach-exercise-study-status="${escapeHtml(assessment?.status||'indeterminate')}"
  >
    <div class="m26-coach-exercise-study-heading">
      <div>
        <p class="m26-eyebrow">Estudio longitudinal del ejercicio</p>
        <h4>Qué está cambiando y con qué evidencia</h4>
      </div>
      ${badge(statusLabel,statusTone)}
    </div>

    <div class="m26-coach-exercise-study-kpis">
      ${kpis.map((item)=>`<div class="m26-coach-exercise-study-kpi">
        <span>${escapeHtml(item.label)}</span>
        <strong>${escapeHtml(item.value)}</strong>
        <small>${escapeHtml(item.detail)}</small>
      </div>`).join('')}
    </div>

    ${recentSignals.length
      ?`<div class="m26-coach-exercise-study-recent" aria-label="Cambios respecto a la exposición anterior">
          <span>Última vs anterior</span>
          <strong>${escapeHtml(recentSignals.join(' · '))}</strong>
        </div>`
      :''
    }

    ${charts
      ?`<div class="m26-coach-exercise-study-charts">${charts}</div>`
      :''
    }

    <div class="m26-coach-exercise-study-reading">
      <div>
        <span>Lectura Coach</span>
        <strong>${escapeHtml(statusLabel)}</strong>
      </div>
      <p>${escapeHtml(assessment?.basis||'Todavía no existe evidencia comparable suficiente para una interpretación profesional.')}</p>
      <small>Confianza ${escapeHtml(exerciseStudyConfidenceLabel(assessment?.confidence))} · dato → contexto → entrenador decide. No modifica automáticamente la planificación.</small>
    </div>
  </section>`;
}

function renderCoachExerciseStudySummary(exercises=[],performance=[]){
  const ids=new Set(exercises.map((item)=>String(item?.exerciseId||'')));
  const items=(Array.isArray(performance)?performance:[])
    .filter((item)=>ids.has(String(item?.exerciseId||'')));

  const comparable=items.filter((item)=>{
    const metrics=(item?.facts||item)?.trend?.metrics||{};
    return Object.values(metrics).some((metric)=>metric?.comparable===true);
  }).length;

  const progress=items.filter((item)=>item?.coachAssessment?.status==='progress'&&item?.coachAssessment?.colorEligible===true).length;
  const regression=items.filter((item)=>item?.coachAssessment?.status==='regression'&&item?.coachAssessment?.colorEligible===true).length;
  const stable=items.filter((item)=>item?.coachAssessment?.status==='stable').length;

  return `<div class="m26-coach-exercise-study-summary" data-m26-coach-exercise-study-summary>
    <div><span>Ejercicios con historial</span><strong>${escapeHtml(exercises.length)}</strong></div>
    <div><span>Comparables</span><strong>${escapeHtml(comparable)}</strong></div>
    <div><span>Evolución comparable</span><strong>${escapeHtml(progress)}</strong></div>
    <div><span>Retroceso comparable</span><strong>${escapeHtml(regression)}</strong></div>
    <div><span>Estables</span><strong>${escapeHtml(stable)}</strong></div>
  </div>`;
}

export function orderCoachExerciseEvolution(exercises=[],performance=[]){
  const source=Array.isArray(exercises)?exercises:[];
  const regressionIds=new Set(
    (Array.isArray(performance)?performance:[])
      .filter((item)=>
        item?.coachAssessment?.status==='regression'&&
        item?.coachAssessment?.colorEligible===true&&
        item?.exerciseId
      )
      .map((item)=>String(item.exerciseId))
  );

  return source
    .map((exercise,index)=>Object.freeze({
      exercise,
      index,
      attention:regressionIds.has(String(exercise?.exerciseId||''))?0:1,
    }))
    .sort((a,b)=>a.attention-b.attention||a.index-b.index)
    .map((item)=>item.exercise);
}

function renderExerciseProgressSection(
  progress,
  {
    compact=false,
    role='client',
    performance=[],
  }={}
){
  if(!progress){
    return '';
  }

  const exercises=Array.isArray(progress.exercises)
    ? progress.exercises
    : [];

  if(!exercises.length){
    return `<section class="m26-panel m26-exercise-progress-panel">
      <div class="m26-panel-heading">
        <div>
          <p class="m26-eyebrow">IBERFIT · Historial de entrenamiento</p>
          <h2>Evolución por ejercicio</h2>
        </div>
      </div>
      ${emptyState(
        'Aún no hay series comparables',
        'Cuando existan ejecuciones completadas, aquí aparecerán carga, repeticiones, RPE/RIR, tiempo y volumen confirmado por ejercicio.'
      )}
    </section>`;
  }

  const coachMode=['coach','admin'].includes(
    String(role||'').toLowerCase()
  );

  const orderedExercises=coachMode
    ?orderCoachExerciseEvolution(exercises,performance)
    :exercises;

  const visible=compact
    ?orderedExercises.slice(0,6)
    :orderedExercises;

  const performanceMap=new Map(
    (Array.isArray(performance)?performance:[])
      .filter((item)=>item?.exerciseId)
      .map((item)=>[
        String(item.exerciseId),
        item,
      ])
  );

  const coachStudySummary=
    coachMode&&!compact
      ?renderCoachExerciseStudySummary(
          exercises,
          performance,
        )
      :'';

  const rows=visible.map((exercise,index)=>{
    const latest=exercise.latest||{};
    const history=Array.isArray(exercise.history)
      ? exercise.history.slice().reverse()
      : [];

    const visibleHistory=compact
      ? history.slice(0,5)
      : history.slice(0,16);

    const performanceItem=performanceMap.get(String(exercise.exerciseId))||null;
    const progressChart=exerciseProgressChart(exercise,{compact,performance:performanceItem});

    const decisionState=
      coachMode
        ?exerciseCoachDecisionState(performanceItem)
        :null;

    const coachStudy=
      coachMode
        ?renderCoachExerciseStudy(
            exercise,
            performanceItem,
            {compact},
          )
        :'';

    const historyRows=visibleHistory.map((point)=>`
      <tr>
        <td>${escapeHtml(safeDateLabel(point.at))}</td>
        <td>${escapeHtml(exercisePointLoad(point))}</td>
        <td>${escapeHtml(exerciseProgressMetric(point.bestReps))}</td>
        <td>${escapeHtml(exerciseProgressMetric(point.totalSeconds))}</td>
        <td>${escapeHtml(exerciseProgressMetric(point.averageRpe))}</td>
        <td>${escapeHtml(exerciseProgressMetric(point.averageRir))}</td>
        <td>${escapeHtml(
          exercisePointVolume(point)
        )}</td>
      </tr>
    `).join('');

    return `<details class="m26-exercise-progress-card"${coachMode?` data-m26-exercise-decision-state="${escapeHtml(decisionState)}"`:''}${index===0?' open':''}>
      <summary>
        <span>
          <strong>${escapeHtml(exercise.exerciseName)}</strong>
          <small>${exercise.sessions===1?'1 sesión':`${exercise.sessions} sesiones`} · ${exercise.totalSets} serie${exercise.totalSets===1?'':'s'} · dato ${escapeHtml(exercise.dataQuality)}</small>
        </span>
        <span class="m26-exercise-progress-current">
          <strong>${escapeHtml(exercisePointLoad(latest))}</strong>
          <small>${escapeHtml(safeDateLabel(latest.at))}</small>
        </span>
      </summary>

      <div class="m26-exercise-progress-body">
        <div class="m26-exercise-progress-stats">
          <div><span>Mayor carga registrada</span><strong>${escapeHtml(
            Number.isFinite(exercise.bestLoadKg)
              ? `${exercise.bestLoadKg} kg`
              : 'Sin kg confirmados'
          )}</strong></div>
          <div><span>Últimas repeticiones</span><strong>${escapeHtml(
            exerciseProgressMetric(latest.bestReps)
          )}</strong></div>
          <div><span>RPE medio</span><strong>${escapeHtml(
            exerciseProgressMetric(latest.averageRpe)
          )}</strong></div>
          <div><span>RIR medio</span><strong>${escapeHtml(
            exerciseProgressMetric(latest.averageRir)
          )}</strong></div>
          <div><span>${latest.volumeCoverage?.complete===false&&Number.isFinite(latest.volumeKgReps)?'Volumen registrado parcial':'Volumen registrado'}</span><strong>${escapeHtml(exercisePointVolume(latest))}</strong></div>
          <div><span>Cobertura de carga kg</span><strong>${escapeHtml(
            Number.isFinite(exercise.loadCoverage)
              ? `${Math.round(exercise.loadCoverage*100)}%`
              : 'Sin dato'
          )}</strong></div>
        </div>

        <div class="m26-exercise-progress-trends" aria-label="Cambios numéricos registrados">
          <p class="m26-data-footnote">Cambios entre registros; las condiciones pueden ser distintas.</p>
          ${exerciseProgressTrend(exercise.loadTrend,'Carga')}
          ${exerciseProgressTrend(exercise.repsTrend,'Reps')}
          ${exerciseProgressTrend(exercise.volumeTrend,'Volumen')}
          ${exerciseProgressTrend(exercise.rpeTrend,'RPE')}
          ${exerciseProgressTrend(exercise.rirTrend,'RIR')}
        </div>

        ${progressChart}

        ${coachStudy}

        <div class="m26-table-scroll">
          <table class="m26-exercise-progress-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Carga</th>
                <th>Mejor reps</th>
                <th>Segundos</th>
                <th>RPE</th>
                <th>RIR</th>
                <th>Volumen</th>
              </tr>
            </thead>
            <tbody>${historyRows}</tbody>
          </table>
        </div>
      </div>
    </details>`;
  }).join('');

  return `<section class="m26-panel m26-exercise-progress-panel">
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">IBERFIT · Historial de entrenamiento</p>
        <h2>Evolución por ejercicio</h2>
        <p>Carga, repeticiones, tiempo y esfuerzo de ejecuciones completadas. La carga solo se trata como kg cuando la unidad es explícita.</p>
      </div>
      ${badge(`${progress.totalExercises} ejercicio${progress.totalExercises===1?'':'s'}`,'neutral')}
    </div>

    ${coachStudySummary}

    <div class="m26-exercise-progress-list">
      ${rows}
    </div>

    ${compact&&exercises.length>visible.length
      ? `<button type="button" class="m26-primary-action" data-m26-area="progreso">Ver todos los ejercicios y tendencias</button>`
      : ''
    }
  </section>`;
}
/* RC70_2_EXERCISE_RENDER_END */

export function renderExpedienteRoute(vm) {
  const data = vm.summary;
  if (!data) {
    return `<div class="m26-route">${emptyState('Selecciona un expediente', 'Elige un cliente visible para acceder a su información confirmada.')}</div>`;
  }

  const iri = data.iri;
  const profile = data.profile || {};
  const address = [profile.trainingAddress, profile.commune]
    .filter(Boolean)
    .join(' · ');
  const emergency = [
    profile.emergencyContactName,
    profile.emergencyContactRelation,
    profile.emergencyContactPhone,
  ]
    .filter(Boolean)
    .join(' · ');

  const displayStatus=/no informado/i.test(data.status||'')?'Estado por definir':data.status;
  const noTrainingService=lacksTrainingSurface(vm.serviceKind??data.experience?.serviceKind);
  const adminContext=String(vm.role||'')==='admin';
  const iriArea=adminContext?'admin-iri':'iri';
  const reportsArea=adminContext?'admin-informes':'informes';
  const notesArea=adminContext?'admin-notas':'notas';

  if(noTrainingService){
    const iriStatus=iri?.confirmed
      ?'IRI confirmado'
      :iri
        ?`IRI en preparación · ${iri.coverageCount>0?iri.coverageLabel:'pendiente de confirmar'}`
        :'IRI pendiente';
    const nextLabel=data.nextAction?.label||(
      iri?.confirmed?'Ver informe IRI':'Abrir / completar IRI'
    );
    const nextArea=data.nextAction?.area||(
      iri?.confirmed?'informes':'iri'
    );
    const nextTarget=nextArea==='informes'?reportsArea:iriArea;
    return `<div class="m26-route m26-solo-iri-expediente" data-service-kind="none">
      <section class="m26-route-intro">
        <div>
          <p class="m26-eyebrow">Persona · sin entrenamiento activo</p>
          <h2>${escapeHtml(data.name)}</h2>
          <p>Expediente de evaluación e informe. No existe servicio activo de entrenamiento y no se calculan adherencia, carga, sesiones perdidas ni renovación.</p>
        </div>
        ${badge('Sin entrenamiento','neutral')}
      </section>
      ${profileMissingNotice(profile,iriArea)}
      <section class="m26-stat-grid">
        ${stat('Perfil esencial',`${profile.completeness??0}%`,profile.missing?.length?`${profile.missing.length} campos pendientes`:'Datos esenciales completos')}
        ${stat('Evaluación IRI',iriStatus,iri?.dateLabel||'Punto de partida')}
        ${stat('Acceso',data.accessKnown?(data.access||'Configurado'):'Sin acceso','El acceso a la app es independiente del expediente')}
        ${stat('Coach responsable',lacksTrainingSurface(data.experience?.serviceKind)?'Asignación técnica':'Por revisar','No computa como cliente activo de entrenamiento')}
      </section>
      <section class="m26-content-grid">
        <article class="m26-panel">
          <div class="m26-panel-heading"><div><p class="m26-eyebrow">Siguiente acción</p><h2>${escapeHtml(nextLabel)}</h2></div>${badge(iri?.confirmed?'Evaluación confirmada':'Evaluación pendiente',iri?.confirmed?'success':'pending')}</div>
          <p>${iri&&!iri.confirmed?'El IRI todavía no está confirmado. Al abrirlo, IBERFIT recupera cualquier borrador local o remoto disponible antes de continuar y conserva lo ya guardado.':'Completa o revisa el diagnóstico inicial, consentimientos, fotografías privadas y trazabilidad del IRI.'}</p>
          <div class="m26-action-grid">
            <button type="button" class="m26-primary-action" data-m26-area="${escapeHtml(nextTarget)}">${escapeHtml(nextLabel)}</button>
            <button type="button" data-m26-area="${escapeHtml(iriArea)}">Abrir evaluación IRI</button>
            <button type="button" data-m26-area="${escapeHtml(reportsArea)}">Informes IRI</button>
          </div>
        </article>
        <article class="m26-panel m26-panel-soft">
          <p class="m26-eyebrow">Datos del expediente</p>
          <h2>Contexto de evaluación</h2>
          <div class="m26-field-grid">
            ${field('Modalidad',data.modality)}
            ${field('Lugar de evaluación',address)}
            ${field('Motivo / objetivo',profile.primaryObjective)}
            ${field('Contacto de emergencia',emergency)}
          </div>
        </article>
      </section>
      ${['coach','admin'].includes(String(vm.role||''))?`<section class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Uso profesional</p><h2>Documentación y notas</h2><div class="m26-action-grid"><button type="button" data-m26-area="${escapeHtml(reportsArea)}">Generar / revisar informe IRI</button><button type="button" data-m26-area="${escapeHtml(notesArea)}">Notas privadas</button></div></section>`:''}
    </div>`;
  }

  if(adminContext){
    return `<div class="m26-route m26-admin-client-context" data-m26-admin-client-context="expediente">
      <section class="m26-route-intro">
        <div>
          <p class="m26-eyebrow">Expediente técnico</p>
          <h2>${escapeHtml(data.name)}</h2>
          <p>Expediente de persona</p>
        </div>
        ${badge(displayStatus,/activ/i.test(displayStatus)?'success':'neutral')}
      </section>

      ${profileMissingNotice(profile,iriArea)}

      <section class="m26-stat-grid">
        ${stat('Perfil esencial',`${profile.completeness??0}%`,profile.missing?.length?`${profile.missing.length} campos pendientes`:'Datos esenciales completos')}
        ${stat('Evaluación IRI',iri?iri.processLabel:'Pendiente',iri?iri.coverageLabel:'Sin evaluación IRI confirmada')}
        ${stat('Acceso',data.accessKnown?(data.access||'Configurado'):'Sin acceso','Estado de acceso al expediente')}
        ${stat('Modalidad',data.modality||'Sin dato','Servicio registrado')}
      </section>

      <section class="m26-content-grid">
        <article class="m26-panel">
          <p class="m26-eyebrow">Expediente técnico</p>
          <h2>Expediente de persona</h2>
          <div class="m26-field-grid">
            ${field('Estado',displayStatus)}
            ${field('Modalidad',data.modality)}
            ${field('Objetivo principal',profile.primaryObjective)}
            ${field('Contacto de emergencia',emergency)}
          </div>
        </article>

        <article class="m26-panel m26-panel-soft">
          <p class="m26-eyebrow">Gestión</p>
          <h2>Diagnóstico IRI · Admin</h2>
          <div class="m26-action-grid">
            <button type="button" class="m26-primary-action" data-m26-area="admin-iri">Diagnóstico IRI</button>
            <button type="button" data-m26-area="admin-informes">Informes IRI</button>
            <button type="button" data-m26-area="admin-notas">Notas internas</button>
          </div>
        </article>
      </section>
    </div>`;
  }

  const progress=vm.progress||{};
  const cockpit=vm.coachCockpit||{};
  const focus=cockpit.items?.[0]||null;

  const focusTone=
    focus?.kind==='critical'
      ?'danger'
      :focus?.kind==='warning'
        ?'warning'
        :focus?.kind==='process'
          ?'pending'
          :'neutral';

  const pulseLabel=
    focus?.signalLabel||
    'Seguimiento al día';

  const pulseTitle=
    focus?.reason||
    'Sin señales prioritarias';

  const pulseCopy=
    focus?.detail||
    'No hay señales que requieran una acción adicional con los datos confirmados disponibles.';

  const pulseGuidance=
    focus?.guidance||
    'Mantener el seguimiento previsto.';

  const pulseSourceAction={
    registro_bienestar:{
      area:'actividad',
      label:'Revisar bienestar',
    },
    sessions:{
      area:'progreso',
      label:'Revisar progreso',
    },
    planning:{
      area:'planificacion',
      label:'Revisar planificación',
    },
    'data-quality':{
      area:'progreso',
      label:'Revisar datos',
    },
  };

  const structuralPulseAction=
    focus?.kind==='process'||
    focus?.source==='adaptive-experience'||
    focus?.source==='experience-core';

  const contextualPulseAction=
    isAgendaEvidenceReview(focus)?pulseSourceAction['data-quality']:
    focus
      ?pulseSourceAction[focus.source]||null
      :null;

  const rawPulseActionArea=
    structuralPulseAction&&!isAgendaEvidenceReview(focus)
      ?focus?.nextAction?.area||data.nextAction?.area||'progreso'
      :contextualPulseAction?.area||data.nextAction?.area||'progreso';

  const rawPulseActionLabel=
    structuralPulseAction&&!isAgendaEvidenceReview(focus)
      ?focus?.nextAction?.label||data.nextAction?.label||'Revisar seguimiento'
      :contextualPulseAction?.label||data.nextAction?.label||'Revisar progreso';

  const pulseActionArea=
    rawPulseActionArea==='expediente'
      ?'progreso'
      :rawPulseActionArea;

  const pulseActionLabel=
    rawPulseActionArea==='expediente'
      ?'Revisar progreso'
      :rawPulseActionLabel;

  const clientPhase=
    data.experience?.stageLabel||
    data.cycle?.name||
    (iri?.confirmed?'Seguimiento activo':'Diagnóstico inicial');

  const nextAppointmentLabel=
    data.nextAppointment?.dateLabel||
    'Sin cita confirmada';

  const lastSessionLabel=
    progress.lastExecutionAt
      ?safeDateLabel(progress.lastExecutionAt)
      :'Sin sesión confirmada';

  const lastSessionNote=
    progress.lastExecutionAt
      ?Number.isFinite(progress.lastExecutionRpe)
        ?`RPE ${progress.lastExecutionRpe} · esfuerzo percibido confirmado`
        :'Sin RPE confirmado'
      :'No existe una ejecución confirmada en la ventana';

  const adherenceNote=scheduledCompletionCopy(progress);

  const volumeTrend=
    Number.isFinite(progress.volumeDelta)
      ?`${progress.volumeDelta>0?'+':''}${progress.volumeDelta}%`
      :'Sin comparación suficiente';

  const iriPulseValue=
    iri
      ?iri.processLabel
      :'Pendiente';

  const iriPulseNote=
    iri
      ?iri.coverageLabel
      :'Sin evaluación IRI confirmada';

  const pulseStats=[
    stat(
      'Última sesión confirmada',
      lastSessionLabel,
      lastSessionNote
    ),
    stat(
      'Adherencia 28 días',
      formatPercent(progress.adherence),
      adherenceNote
    ),
    stat(
      'Tendencia de volumen',
      volumeTrend,
      Number.isFinite(progress.volumeDelta)
        ?'Mitad reciente frente a la anterior del periodo'
        :'Se necesitan al menos dos sesiones con carga registrada'
    ),
    stat(
      'Evaluación IRI',
      iriPulseValue,
      iriPulseNote
    ),
  ].join('');

  const latestCheckin=
    progress.latestCheckin||null;

  const wellbeingAvailable=
    Boolean(latestCheckin)&&
    [
      latestCheckin.energy,
      latestCheckin.sleep,
      latestCheckin.stress,
      latestCheckin.pain,
      latestCheckin.fatigue,
      latestCheckin.motivation,
    ].some(Number.isFinite);

  const wellbeingContext=
    wellbeingAvailable
      ?`<article class="m26-panel m26-panel-soft">
          <div class="m26-panel-heading">
            <div>
              <p class="m26-eyebrow">Bienestar confirmado</p>
              <h3>${escapeHtml(
                progress.latestCheckinAt
                  ?safeDateLabel(progress.latestCheckinAt)
                  :'Último registro disponible'
              )}</h3>
              <p>Percepción registrada por la persona. Se muestra como contexto y no como diagnóstico.</p>
            </div>
            ${badge('Registro confirmado','success')}
          </div>

          <div class="m26-wellbeing-grid">
            ${wellbeingMeter(
              'Energía',
              latestCheckin.energy,
              '0 muy baja · 10 muy alta'
            )}
            ${wellbeingMeter(
              'Sueño',
              latestCheckin.sleep,
              '0 muy malo · 10 excelente'
            )}
            ${wellbeingMeter(
              'Estrés',
              latestCheckin.stress,
              '0 ninguno · 10 máximo'
            )}
            ${wellbeingMeter(
              'Dolor',
              latestCheckin.pain,
              '0 ninguno · 10 máximo'
            )}
            ${wellbeingMeter(
              'Fatiga',
              latestCheckin.fatigue,
              '0 ninguna · 10 máxima'
            )}
            ${wellbeingMeter(
              'Motivación',
              latestCheckin.motivation,
              '0 ninguna · 10 máxima'
            )}
          </div>
        </article>`
      :`<article class="m26-panel m26-panel-soft">
          <p class="m26-eyebrow">Bienestar confirmado</p>
          <h3>Sin registro reciente</h3>
          <p>No hay un check-in confirmado disponible en la ventana actual. La ausencia se mantiene como ausencia.</p>
        </article>`;

  const contextWearable=
    progress.wearable||{
      metrics:{},
      providers:[],
      daysWithData:0,
      latestDate:null,
      freshness:'sin_datos',
      quality:'limitada',
    };

  const wearableContextAvailable=
    wearableHasData(contextWearable);

  const wearableProviders=
    (contextWearable.providers||[])
      .map((provider)=>castilianSourceLabel(provider))
      .join(' · ');

  const wearableContext=
    wearableContextAvailable
      ?`<article class="m26-panel m26-panel-soft">
          <div class="m26-panel-heading">
            <div>
              <p class="m26-eyebrow">Dispositivos · últimos 7 días</p>
              <h3>${
                contextWearable.latestDate
                  ?escapeHtml(safeDateLabel(contextWearable.latestDate))
                  :'Última fecha disponible'
              }</h3>
              <p>${escapeHtml(
                wearableProviders||'Fuente confirmada'
              )} · Calidad ${escapeHtml(
                contextWearable.quality||'limitada'
              )} · ${escapeHtml(
                contextWearable.daysWithData||0
              )} ${Number(contextWearable.daysWithData||0)===1?'día':'días'} con datos.</p>
            </div>
            ${badge(
              contextWearable.freshness==='reciente'
                ?'Datos recientes'
                :'Revisar fecha',
              contextWearable.freshness==='reciente'
                ?'success'
                :'neutral'
            )}
          </div>

          <div class="m26-stat-grid">
            ${stat(
              'Pasos medios',
              metricValue(contextWearable.metrics?.steps),
              'Promedio diario disponible'
            )}
            ${stat(
              'Actividad',
              metricValue(
                contextWearable.metrics?.activeMinutes,
                ' min'
              ),
              'Minutos activos'
            )}
            ${stat(
              'Sueño objetivo',
              sleepHoursPerDay(
                contextWearable.metrics?.sleepMinutes
              ),
              'Media diaria · dato de dispositivo'
            )}
            ${stat(
              'FC en reposo',
              metricValue(
                contextWearable.metrics?.restingHeartRate,
                ' lpm'
              ),
              'Dato de dispositivo'
            )}
          </div>
        </article>`
      :`<article class="m26-panel m26-panel-soft">
          <p class="m26-eyebrow">Dispositivos · últimos 7 días</p>
          <h3>Sin datos confirmados</h3>
          <p>No se infieren valores ni se reconstruyen métricas ausentes. El seguimiento continúa con sesiones, IRI y bienestar confirmados.</p>
        </article>`;

  const recentContext=
    `<section class="m26-panel" aria-label="Contexto reciente">
      <div class="m26-panel-heading">
        <div>
          <p class="m26-eyebrow">Antes de decidir</p>
          <h2>Contexto reciente</h2>
          <p>Combina percepción registrada y datos objetivos disponibles sin atribuir causas ni modificar automáticamente el plan.</p>
        </div>
        ${badge(
          wellbeingAvailable||wearableContextAvailable
            ?'Contexto disponible'
            :'Sin contexto reciente',
          'neutral'
        )}
      </div>

      <div class="m26-content-grid">
        ${wellbeingContext}
        ${wearableContext}
      </div>

      <div class="m26-action-grid">
        <button type="button" data-m26-area="actividad">Revisar bienestar y dispositivos</button>
        <button type="button" data-m26-area="progreso">Abrir progreso completo</button>
      </div>

      <p class="m26-notice">Dato confirmado y contexto no son una prescripción. El entrenador interpreta y decide.</p>
    </section>`;

  const unconfirmedCount=
    Number(progress.unconfirmedExecutions||0);

  const pendingProgressNotice=
    unconfirmedCount>0
      ?`<section class="m26-notice is-pending" role="status"><strong>Progreso protegido</strong><p>Sesiones fuera del cálculo por no estar confirmadas: ${escapeHtml(unconfirmedCount)}. Se incorporarán únicamente cuando queden confirmadas.</p></section>`
      :'';

  const summaryStats=[
    stat(
      'Perfil esencial',
      `${profile.completeness??0}%`,
      profile.missing?.length
        ?`${profile.missing.length} campos pendientes`
        :'Datos esenciales completos'
    ),
  ];

  if(data.counts.sessions>0){
    summaryStats.push(
      stat(
        'Sesiones planificadas',
        data.counts.sessions,
        'Dentro del expediente activo'
      )
    );
  }

  if(data.counts.executions>0){
    summaryStats.push(
      stat(
        'Ejecuciones',
        data.counts.executions,
        'Sesiones realizadas y confirmadas'
      )
    );
  }

  const isProfessionalWorkspace=
    ['coach','admin'].includes(String(vm.role||''));

  const prep=
    isProfessionalWorkspace
      ?vm.nextSessionPreparation||null
      :null;

  const prepFeedback=
    prep?.lastExecution?.feedback||{};

  const lastSessionRpe=
    Number.isFinite(prepFeedback.sessionRpe)
      ?prepFeedback.sessionRpe
      :Number.isFinite(progress.lastExecutionRpe)
        ?progress.lastExecutionRpe
        :null;

  const lastSessionFeedback=[
    prepFeedback.comment||null,
    prepFeedback.pain
      ?'Dolor registrado en el feedback final'
      :null,
    prepFeedback.painNotes||null,
  ].filter(Boolean).join(' · ')||'Sin feedback final confirmado.';

  const reviewSignals=
    (Array.isArray(prep?.reviewReasons)
      ?prep.reviewReasons
      :[]
    ).slice(0,3);

  const suggestedDecisionSignal=
    reviewSignals.find((item)=>
      ['pain','wellbeing','wellbeing-shift'].includes(String(item?.kind||''))
    )||null;
  const suggestedDecisionSource=
    String(suggestedDecisionSignal?.kind||'')==='pain'
      ?'session'
      :suggestedDecisionSignal
        ?'checkin'
        :'';
  const decisionPrefillAttributes=
    suggestedDecisionSignal?.label
      ?` data-action-outcome-prefill-source="${escapeHtml(suggestedDecisionSource)}" data-action-outcome-prefill-signal="${escapeHtml(String(suggestedDecisionSignal.label).trim().slice(0,1200))}"`
      :'';

  const openDecisions=
    (Array.isArray(prep?.decisions?.open)
      ?prep.decisions.open
      :[]
    ).slice(0,2);

  const latestClosedDecision=
    Array.isArray(prep?.decisions?.recentClosed)
      ?prep.decisions.recentClosed[0]||null
      :null;

  const outcomeLabel={
    improved:'Mejoró',
    stable:'Estable',
    worse:'Empeoró',
    mixed:'Mixto',
    not_assessable:'No evaluable',
  };

  const nextSessionTitle=
    prep?.session?.title||
    'Sin sesión preparada';

  const nextSessionDate=
    prep?.appointment?.startAt
      ?nextSessionPrepDate(prep.appointment.startAt)
      :'Sin cita futura confirmada';

  const nextSessionBadge=
    prep?.session?.startable
      ?badge('Preparada para abrir','success')
      :prep?.session?.id
        ?badge('Revisar antes de entrenar','warning')
        :badge('Sin sesión preparada','neutral');

  const planningTitle=
    data.cycle?.name||
    'Sin ciclo activo';

  const planningDetail=
    Number(data.counts?.sessions||0)>0
      ?countLabel(Number(data.counts.sessions),'sesión','sesiones')+' en el expediente'
      :'Todavía no hay sesiones preparadas en el ciclo actual';

  const nextSessionActionControl=
    prep?.session?.startable&&prep?.session?.id
      ?`<button
          type="button"
          class="${prep.reviewRequired?'m26-text-action':'m26-primary-action'}"
          data-workflow-action="start-published-session"
          data-entity-id="${escapeHtml(prep.session.id)}"
        >Comenzar entrenamiento preparado</button>`
      :prep?.session?.id
        ?`<button type="button" class="m26-text-action" data-m26-area="sesion">Revisar sesión</button>`
        :`<button type="button" class="m26-text-action" data-workflow-action="open-session-builder">Preparar sesión</button>`;

  const decisionRows=
    openDecisions.length
      ?openDecisions.map((item)=>`<article class="m26-coach-workspace-decision">
          <div class="m26-coach-workspace-decision-head">
            <span>Señal</span>
            ${item.reviewAt?badge(`Revisar ${item.reviewAt}`,'neutral'):''}
          </div>
          <strong>${escapeHtml(item.signalSummary||'Señal registrada')}</strong>
          <p><b>Decisión</b> · ${escapeHtml(item.decisionSummary||'Sin detalle')}</p>
          <p><b>Acción</b> · ${escapeHtml(item.interventionSummary||'Sin detalle')}</p>
          <small><b>Resultado esperado</b> · ${escapeHtml(item.expectedOutcome||'Sin detalle')}</small>
        </article>`).join('')
      :'<p class="m26-coach-workspace-empty">Sin decisiones abiertas.</p>';

  const closedDecisionResult=
    latestClosedDecision
      ?`<article class="m26-coach-workspace-outcome">
          <div>
            <span>Último resultado registrado</span>
            <strong>${escapeHtml(
              outcomeLabel[latestClosedDecision.outcomeStatus]||
              latestClosedDecision.outcomeStatus||
              'No evaluable'
            )}</strong>
          </div>
          <p>${escapeHtml(
            latestClosedDecision.outcomeSummary||
            'Sin resumen de resultado confirmado.'
          )}</p>
          <small>Resultado posterior registrado; no atribuye causalidad.</small>
        </article>`
      :'<p class="m26-coach-workspace-empty">Sin resultado cerrado todavía.</p>';

  const clientSummarySurface=
    `<section class="m26-panel m26-panel-soft m26-client360-now" aria-label="Estado actual del cliente" data-m26-expediente-section="resumen">
      <div class="m26-panel-heading">
        <div>
          <p class="m26-eyebrow">Lo importante ahora</p>
          <h2>Estado actual</h2>
          <p><strong>${escapeHtml(pulseTitle)}</strong>. ${escapeHtml(pulseCopy)}</p>
        </div>
        ${badge(pulseLabel,focusTone)}
      </div>

      <div class="m26-stat-grid">
        ${pulseStats}
      </div>

      <div class="m26-list-card-actions">
        <button
          type="button"
          class="m26-primary-action"
          data-m26-area="${escapeHtml(pulseActionArea)}"
        >${escapeHtml(pulseActionLabel)}</button>

        <small>${escapeHtml(pulseGuidance)} · Resumen construido con datos confirmados y reglas explicables.</small>
      </div>
    </section>

    <div class="m26-client360-evolution" data-m26-expediente-section="resumen">
      <div class="m26-client360-section-heading">
        <div>
          <p class="m26-eyebrow">Evolución</p>
          <h2>Rendimiento y evolución</h2>
          <p>Memoria longitudinal y tendencias confirmadas para decidir sin perder contexto.</p>
        </div>
      </div>
      ${renderExercisePerformanceOverview(vm.exercisePerformance)}
      <details class="m26-client360-progress-details">
        <summary>Ver evolución detallada</summary>
        ${renderExerciseProgressSection(vm.exerciseProgress,{
          compact:true,
          role:vm.role,
          performance:vm.exercisePerformance,
        })}
      </details>
    </div>

    <div data-m26-expediente-section="resumen">${pendingProgressNotice}</div>`;

  const coachWorkspaceSurface=
    `<section class="m26-panel m26-coach-client-workspace" data-m26-expediente-section="resumen" data-coach-client-workspace data-client-id="${escapeHtml(data.id||'')}">
      <header class="m26-coach-workspace-header">
        <div>
          <p class="m26-eyebrow">Cliente · mesa de decisión</p>
          <h2>Decidir en segundos</h2>
          <p>Lo esencial para preparar la siguiente decisión sin recorrer todo el expediente.</p>
        </div>
        ${badge(pulseLabel,focusTone)}
      </header>

      <section class="m26-coach-workspace-now" aria-labelledby="m26-coach-workspace-now-title">
        <div>
          <p class="m26-eyebrow">Ahora</p>
          <h3 id="m26-coach-workspace-now-title">${escapeHtml(pulseTitle)}</h3>
          <p>${escapeHtml(pulseCopy)}</p>
          <small>${escapeHtml(pulseGuidance)}</small>
        </div>
        <button
          type="button"
          class="m26-primary-action"
          data-m26-area="${escapeHtml(pulseActionArea)}"
        >${escapeHtml(pulseActionLabel)}</button>
      </section>

      ${reviewSignals.length
        ?`<div class="m26-coach-workspace-signals" aria-label="Señales a revisar">
            <span>Señales a revisar</span>
            <ul>${reviewSignals.map((item)=>`<li>${escapeHtml(item.label)}</li>`).join('')}</ul>
          </div>`
        :''}

      <div class="m26-coach-workspace-briefs">
        <article class="m26-coach-workspace-brief">
          <div class="m26-coach-workspace-brief-head">
            <div>
              <p class="m26-eyebrow">Última sesión</p>
              <h3>${escapeHtml(lastSessionLabel)}</h3>
            </div>
            ${Number.isFinite(lastSessionRpe)
              ?badge(`RPE ${lastSessionRpe}`,'neutral')
              :badge('Sin RPE confirmado','neutral')}
          </div>
          <p>${escapeHtml(lastSessionFeedback)}</p>
        </article>

        <article class="m26-coach-workspace-brief">
          <div class="m26-coach-workspace-brief-head">
            <div>
              <p class="m26-eyebrow">Plan actual</p>
              <h3>${escapeHtml(planningTitle)}</h3>
              <small>${escapeHtml(planningDetail)}</small>
            </div>
            ${data.cycle?.name?badge('Plan activo','success'):badge('Plan por preparar','neutral')}
          </div>
          <button type="button" class="m26-text-action" data-m26-area="planificacion">Abrir planificación</button>
        </article>

        <article class="m26-coach-workspace-brief">
          <div class="m26-coach-workspace-brief-head">
            <div>
              <p class="m26-eyebrow">Próxima sesión</p>
              <h3>${escapeHtml(nextSessionTitle)}</h3>
              <small>${escapeHtml(nextSessionDate)}</small>
            </div>
            ${nextSessionBadge}
          </div>
          ${nextSessionActionControl}
        </article>
      </div>

      <section class="m26-coach-workspace-decisions" aria-labelledby="m26-coach-workspace-decisions-title" data-m26-coach-focus="action-outcome" tabindex="-1">
        <div class="m26-coach-workspace-section-head">
          <div>
            <p class="m26-eyebrow">Decisiones</p>
            <h3 id="m26-coach-workspace-decisions-title">Señal → decisión → acción → resultado</h3>
          </div>
          <span>${escapeHtml(prep?.decisions?.openCount||0)} abiertas · ${escapeHtml(prep?.decisions?.overdueCount||0)} vencidas</span>
        </div>
        <div class="m26-coach-workspace-decision-grid">
          <div>${decisionRows}</div>
          <div>${closedDecisionResult}</div>
        </div>
        <div
          class="m26-coach-workspace-decision-entry"
          data-action-outcome-host
          data-action-outcome-mode="workspace"
          data-action-outcome-priority="${prep?.reviewRequired?'review':'normal'}"
          data-action-outcome-next-session-id="${escapeHtml(prep?.session?.id||'')}"
          data-client-id="${escapeHtml(data.id||'')}"${decisionPrefillAttributes}
          aria-live="polite"
        ></div>
      </section>

      <section class="m26-client360-evolution m26-coach-workspace-evolution">
        <div class="m26-client360-section-heading">
          <div>
            <p class="m26-eyebrow">Evolución</p>
            <h3>Contexto para la siguiente decisión</h3>
            <p>Solo evidencia confirmada; las ausencias siguen siendo ausencias y las asociaciones no se presentan como causas.</p>
          </div>
          <button type="button" class="m26-text-action" data-m26-area="progreso">Abrir progreso completo</button>
        </div>

        <div class="m26-coach-workspace-metrics">
          <span><small>Adherencia 28 días</small><strong>${escapeHtml(formatPercent(progress.adherence))}</strong></span>
          <span><small>Sesiones confirmadas</small><strong>${escapeHtml(progress.completedSessions||0)}</strong></span>
          <span><small>Tendencia de volumen</small><strong>${escapeHtml(volumeTrend)}</strong></span>
          <span><small>Ejercicios con historial confirmado</small><strong>${escapeHtml(vm.exerciseProgress?.totalExercises||0)}</strong></span>
        </div>

        <details class="m26-client360-progress-details">
          <summary>Ver evolución detallada</summary>
          ${renderExercisePerformanceOverview(vm.exercisePerformance)}
          ${renderExerciseProgressSection(vm.exerciseProgress,{
            compact:true,
            role:vm.role,
            performance:vm.exercisePerformance,
          })}
        </details>
      </section>

      ${pendingProgressNotice}
    </section>`;

  const summarySurface=
    isProfessionalWorkspace
      ?coachWorkspaceSurface
      :clientSummarySurface;

  return `<div class="m26-route m26-client360-v2" data-m26-expediente data-m26-expediente-view="resumen">
    <section class="m26-profile-hero m26-profile-hero-premium">
      <div class="m26-profile-brand-lockup">
        <div class="m26-profile-brand-orb">
          <img
            src="/m26/assets/brand/2027/iberfit-isotipo-dorado.svg"
            alt="IBERFIT"
            class="m26-profile-brand-logo"
          >
        </div>
        <span class="m26-profile-client-initial" data-iberfit-avatar-client="${escapeHtml(data.id||data.clientId||'')}" aria-hidden="true">
          ${escapeHtml(data.name.slice(0, 1).toUpperCase())}
        </span>
      </div>

      <div class="m26-profile-hero-copy">
        <p class="m26-eyebrow">Expediente del cliente</p>
        <h2>${escapeHtml(data.name)}</h2>
        <div class="m26-client360-header-facts" aria-label="Resumen del cliente">
          <span><small>Modalidad</small><strong>${escapeHtml(data.modality)}</strong></span>
          <span><small>Fase</small><strong>${escapeHtml(clientPhase)}</strong></span>
          <span><small>Próxima cita</small><strong>${escapeHtml(nextAppointmentLabel)}</strong></span>
        </div>
      </div>

      <div class="m26-profile-hero-status m26-client360-header-action">
        ${accessBadge(data)}
        <small>Próxima acción</small>
        <button
          type="button"
          class="m26-primary-action"
          data-m26-area="${escapeHtml(pulseActionArea)}"
        >${escapeHtml(pulseActionLabel)}</button>
      </div>
    </section>
        <nav
      class="m26-expediente-tabs"
      role="tablist"
      aria-label="Vistas del expediente"
    >
      <button
        type="button"
        role="tab"
        aria-selected="true"
        tabindex="0"
        data-m26-expediente-tab="resumen"
      >Resumen</button>

      <button
        type="button"
        role="tab"
        aria-selected="false"
        tabindex="-1"
        data-m26-expediente-tab="contexto"
      >Contexto</button>

      <button
        type="button"
        role="tab"
        aria-selected="false"
        tabindex="-1"
        data-m26-expediente-tab="perfil"
      >Perfil</button>

      <button
        type="button"
        role="tab"
        aria-selected="false"
        tabindex="-1"
        data-m26-expediente-tab="plan"
      >Plan</button>
    </nav>
    <div class="m26-expediente-detail">
${summarySurface}
    ${vm.role==='coach'&&data.id?'<section class="m26-panel" data-connected360-coach-activity hidden></section>':''}
    ${vm.role==='coach'&&data.id&&vm.freeActivitySharing===true?freeActivitySharingHost():''}
    ${vm.role==='coach'&&data.id?renderProfessionalFollowupHost(data.id):''}

    <div class="m26-client360-context" data-m26-expediente-section="contexto">${recentContext}${vm.coachCockpit?renderCoachFollowUpPlan(vm.alerts):''}</div>

    <div data-m26-expediente-section="perfil">${profileMissingNotice(profile,iriArea)}</div>

    <section class="m26-stat-grid" data-m26-expediente-section="perfil">
      ${summaryStats.join('')}
    </section>
    <section class="m26-profile-sections" data-m26-expediente-section="perfil">
      <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Identificación y baremos</p><h2>Datos de la persona</h2></div></div><div class="m26-field-grid">${field('Fecha de nacimiento', profile.birthDate)}${field('Sexo utilizado para baremos', profile.sexForNormsLabel)}${field('Identidad de género', profile.genderIdentity)}${field('Pronombres', profile.pronouns)}</div></section>
      <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Contacto</p><h2>Datos de contacto</h2></div></div><div class="m26-field-grid">${field('Correo electrónico', profile.email)}${field('Teléfono', profile.phone)}${field('Canal preferido', profile.preferredContactChannel)}${field('Horario de contacto', profile.preferredContactTime)}${field('Zona horaria', profile.timezone)}</div></section>
      <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Logística</p><h2>Entrenamiento</h2></div>${profile.logisticsRequired && !profile.trainingAddress ? badge('Dirección pendiente', 'warning') : ''}</div><div class="m26-field-grid">${field('Modalidad', data.modality)}${field('Dirección de entrenamiento', address)}${field('Tipo de lugar', profile.locationType)}${field('Acceso o punto de encuentro', profile.accessInstructions)}${field('Horario preferido', profile.preferredSchedule)}${field('Frecuencia semanal', profile.weeklyFrequency ? `${profile.weeklyFrequency} sesiones` : null)}${field('Duración habitual', profile.sessionDurationMinutes ? `${profile.sessionDurationMinutes} min` : null)}${field('Material disponible', listValue(profile.equipment))}</div></section>
      <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Objetivos y seguridad</p><h2>Contexto de trabajo</h2></div></div><div class="m26-field-grid">${field('Objetivo principal', profile.primaryObjective)}${field('Objetivos secundarios', listValue(profile.secondaryObjectives))}${field('Contacto de emergencia', emergency)}</div></section>
    </section>
    <section class="m26-content-grid" data-m26-expediente-section="plan">
      <div class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Planificación</p><h2>Contexto de acompañamiento</h2></div></div><div class="m26-field-grid">${field('Estado', displayStatus)}${field('Ciclo activo', data.cycle?.name)}${field('Próxima cita confirmada', data.nextAppointment?.dateLabel)}${field('Seguimiento', vm.alertSignal?.label)}</div></div>
      <aside class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Evaluación IRI</p><h2>${iri ? escapeHtml(iri.coverageLabel) : 'Pendiente'}</h2><p>${iri ? `${escapeHtml(iri.dateLabel)} · ${escapeHtml(iri.status)}` : 'No hay una evaluación IRI confirmada.'}</p><button type="button" class="m26-primary-action" data-m26-area="iri">Abrir evaluación IRI</button></aside>
    </section>
    <section class="m26-panel" data-m26-expediente-section="plan"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Ruta de trabajo</p><h2>Continuar con este cliente</h2></div></div><div class="m26-action-grid"><button type="button" data-m26-area="planificacion">Planificación</button>${vm.role==='coach'?'<button type="button" class="m26-primary-action" data-workflow-action="coach-send-client-invite">Enviar acceso IBERFIT</button>':''}<button type="button" data-m26-area="sesion">Sesiones</button><button type="button" data-m26-area="progreso">Progreso</button><button type="button" data-m26-area="actividad">Registros de bienestar y hábitos</button><button type="button" data-m26-area="informes">Informes</button><button type="button" data-m26-area="notas">Notas privadas</button><button type="button" data-m26-area="inteligencia">Inteligencia IBERFIT</button></div></section>
      </div>
  </div>`;
}

/* RC70_4_FOLLOWUP_RENDER_BEGIN */
function renderCoachFollowUpPlan(alerts=[]){
  const plan=buildCoachFollowUpPlan(alerts);

  const kind=
    plan.level==='critical'
      ? 'danger'
      : plan.level==='warning'
        ? 'warning'
        : plan.level==='info'
          ? 'neutral'
          : 'success';

  const label=
    plan.level==='critical'
      ? 'Prioridad alta'
      : plan.level==='warning'
        ? 'Requiere contexto'
        : plan.level==='info'
          ? 'Seguimiento'
          : 'Al día';

  return `<section class="m26-followup-plan" aria-labelledby="m26-followup-plan-title">
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Siguiente acción del Coach</p>
        <h2 id="m26-followup-plan-title">${escapeHtml(plan.actionTitle)}</h2>
        <p>${escapeHtml(plan.actionDetail)}</p>
      </div>
      ${badge(label,kind)}
    </div>

    <div class="m26-followup-context">
      <span>Señal que origina la revisión</span>
      <strong>${escapeHtml(plan.signalTitle)}</strong>
      <p>${escapeHtml(plan.signalDetail)}</p>
    </div>

    <div class="m26-followup-actions">
      <button
        type="button"
        class="m26-primary-action"
        data-m26-area="${escapeHtml(plan.primaryArea)}"
      >${escapeHtml(plan.primaryLabel)}</button>

      <button
        type="button"
        class="m26-text-action"
        data-m26-area="${escapeHtml(plan.secondaryArea)}"
      >${escapeHtml(plan.secondaryLabel)}</button>
    </div>

    <p class="m26-data-footnote">
      IBERFIT prioriza el contexto; el entrenador decide. No prescribe ni envía mensajes automáticamente.
    </p>
  </section>`;
}
/* RC70_4_FOLLOWUP_RENDER_END */

function formatPercent(value){ return Number.isFinite(value) ? `${Math.round(value * 100)}%` : 'Sin dato'; }
function metricValue(value, suffix=''){ return value === null || value === undefined ? 'Sin dato' : `${value}${suffix}`; }

function renderIriBaselinePanel(baseline){
  if(!baseline)return '';
  return `<section class="m26-panel m26-panel-soft" data-iri-baseline>
    <div class="m26-panel-heading"><div><p class="m26-eyebrow">Punto de partida</p><h2>Diagnóstico IRI inicial</h2><p>${escapeHtml(baseline.detail||'Diagnóstico IRI inicial confirmado: este es el punto de partida.')}</p></div>${badge('Punto de partida confirmado','neutral')}</div>
    <p class="m26-notice"><strong>Sin puntuación global.</strong> El IRI se registra una sola vez como diagnóstico inicial. Las reevaluaciones y el seguimiento longitudinal se construyen fuera del IRI con sus propios registros y protocolos compatibles.</p>
  </section>`;
}

function renderPlanExecutionPanel(plan){
  if(!plan)return '';
  if(!plan.comparedSessions){
    return `<details class="m26-panel m26-optional-section" data-evolution-plan-execution>
      <summary>Planificación vs ejecución · aún sin sesiones comparables</summary>
      <p>Se necesita una sesión publicada y una ejecución confirmada para comparar.</p>
      ${Number(plan.unmatchedExecutions||0)>0?`<div class="m26-field-grid">${field('Ejecuciones sin plan comparable',plan.unmatchedExecutions)}</div>`:''}
    </details>`;
  }
  const latest=plan.latest;
  const latestCopy=latest
    ?`${latest.sessionTitle} · ${safeDateLabel(latest.completedAt)}`
    :'Sin sesión comparable reciente';
  const unresolved=Number(plan.unresolvedPlannedSets||0);
  return `<section class="m26-panel" data-evolution-plan-execution>
    <div class="m26-panel-heading"><div><p class="m26-eyebrow">Evolución y seguimiento</p><h2>De lo planificado a lo realizado</h2><p>Comparación descriptiva entre la planificación publicada y la ejecución confirmada.</p></div>${badge('Evidencia descriptiva','neutral')}</div>
    <div class="m26-stat-grid">
      ${stat('Sesiones comparables',plan.comparedSessions,'Ventana actual')}
      ${stat('Series previstas',plan.plannedSets,'Planificación publicada')}
      ${stat('Series registradas',plan.recordedSets,'Ejecución confirmada')}
      ${stat('Series omitidas',plan.skippedSets,'Nunca se cuentan como registradas')}
    </div>
    <div class="m26-field-grid">
      ${field('Última sesión comparable',latestCopy)}
      ${latest?.prescriptionSource?field('Origen de la comparación',latest.prescriptionSource==='original-snapshot'?'Prescripción original conservada':'Plan actual · referencia descriptiva'):''}
      ${plan.currentPlanReferenceSessions?field('Sesiones sin prescripción original conservada',plan.currentPlanReferenceSessions):''}
      ${field('Previstas / registradas / omitidas',latest?`${latest.plannedSets} / ${latest.recordedSets} / ${latest.skippedSets}`:'Sin dato')}
      ${field('Sesiones con todas las series originales registradas',plan.asPlannedSessions||0)}
      ${field('Sesiones con ajustes explícitos',plan.explicitlyAdjustedSessions??plan.adjustedSessions??0)}
      ${Number.isFinite(plan.coordinateSessions)?field('Sesiones con correspondencia revisada',plan.coordinateSessions):''}
      ${plan.unverifiedSessions?field('Sesiones con recuento descriptivo',plan.unverifiedSessions):''}
      ${plan.unlinkedRecordedSets?field('Series registradas sin vínculo original',plan.unlinkedRecordedSets):''}
      ${plan.excludedRows?field('Registros excluidos por falta de certeza',plan.excludedRows):''}
      ${plan.incompleteCoordinateSessions?field('Sesiones con evidencia incompleta',plan.incompleteCoordinateSessions):''}
      ${field('Sustituciones',plan.substitutions||0)}
      ${field('Series añadidas',plan.addedSets||0)}
      ${field('Ejercicios añadidos',plan.addedExercises||0)}
      ${field(plan.unverifiedSessions?'Series sin resolución (incluye recuentos descriptivos)':'Series previstas sin resolver',unresolved||'Ninguna')}
      ${field('Ejecuciones sin plan comparable',plan.unmatchedExecutions||0)}
    </div>
    <p class="m26-notice"><strong>Lectura descriptiva.</strong> Omitir, sustituir o añadir trabajo no se clasifica automáticamente como mejor o peor. IBERFIT conserva lo ocurrido y el Coach interpreta el contexto.</p>
  </section>`;
}
function sleepHoursPerDay(minutes){
  return formatSleepDuration(finiteOptionalNumber(minutes),{perDay:true})??'Sin dato';
}
function alertKind(severity){ return severity === 'critical' ? 'danger' : severity === 'warning' ? 'warning' : 'neutral'; }
function safeDateLabel(value){return formatIberfitDate(value,{locale:IBERFIT_UI_LOCALE,includeTime:false})||'Sin fecha';}
function renderAlerts(alerts=[]){
  if(!alerts.length) return emptyState('Sin alertas de adherencia', 'No aparecen señales automáticas que requieran revisión con los datos confirmados disponibles.');
  return `<div class="m26-alert-list">${alerts.map((item)=>`<article class="m26-list-card m26-alert-card is-${escapeHtml(item.severity)}"><div><p class="m26-eyebrow">${escapeHtml(castilianSourceLabel(item.source))}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail)}</p><small>${escapeHtml(item.action)}</small></div>${badge(item.severity==='critical'?'Prioritaria':item.severity==='warning'?'Revisar':'Información',alertKind(item.severity))}</article>`).join('')}</div>`;
}
function timelineItem(item){return `<article class="m26-timeline-item"><div class="m26-timeline-dot" aria-hidden="true"></div><div><p class="m26-eyebrow">${escapeHtml(safeDateLabel(item.date))}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.detail||item.status||'Registro confirmado')}</p></div></article>`;}
function wellbeingMeter(label,value,anchors){
  const numeric=finiteOptionalNumber(value);
  if(numeric===null||numeric<0||numeric>10)return `<div class="m26-wellbeing-meter is-empty"><div><span>${escapeHtml(label)}</span><strong>Sin dato</strong></div><small>${escapeHtml(anchors)}</small></div>`;
  const bounded=Math.max(0,Math.min(10,numeric));
  return `<div class="m26-wellbeing-meter"><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(numeric)}/10</strong></div><meter min="0" max="10" value="${escapeHtml(bounded)}" aria-label="${escapeHtml(label)}: ${escapeHtml(numeric)} de 10"></meter><small>${escapeHtml(anchors)}</small></div>`;
}
function wearableHasData(summary={}){
  const metrics=summary.metrics||{};
  return Number(summary.daysWithData||0)>0||Object.values(metrics).some((value)=>value!==null&&value!==undefined&&value!=='')||(summary.providers||[]).length>0;
}
function wearableMetric(label,value,suffix=''){return field(label,value===null||value===undefined?'Sin dato':`${value}${suffix}`);}
function wearableDailyRecordCard(item,role='client'){const metrics=item?.metrics||{};const provider=castilianSourceLabel(item?.provider||'normalized_file');return `<article class="m26-wearable-day" data-wearable-date="${escapeHtml(item?.date||'')}"><header><div><p class="m26-eyebrow">${escapeHtml(provider)}</p><h3>${escapeHtml(safeDateLabel(item?.date))}</h3></div>${badge(escapeHtml(item?.quality||'limitada'),item?.quality==='alta'?'success':'neutral')}</header><div class="m26-field-grid">${wearableMetric('Pasos',metrics.steps)}${wearableMetric('Minutos activos',metrics.activeMinutes,' min')}${wearableMetric('Sueño',sleepHoursPerDay(metrics.sleepMinutes))}${wearableMetric('FC en reposo',metrics.restingHeartRate,' lpm')}${wearableMetric('VFC',metrics.hrvMs,' ms')}${wearableMetric('Energía activa',metrics.activeEnergyKcal,' kcal')}${wearableMetric('Entrenamiento',metrics.workoutMinutes,' min')}</div>${renderDataTrustStrip(wearableRecordTrust(item),{role,compact:true})}</article>`;}
function wearableCoveragePanel(wearable){const coverage=wearable?.coverage||{};return `<section class="m26-panel m26-wearable-free-coverage"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Plan gratuito de integraciones</p><h2>Todo lo gratuito que puede usarse ahora</h2><p>Los ocho orígenes pueden identificarse mediante archivos JSON, CSV o TSV compatibles y la plantilla IBERFIT. Los puentes nativos y las conexiones externas solo se activan cuando existen aplicación, permisos y credenciales reales.</p></div>${badge('Coste cero y control del cliente','success')}</div><div class="m26-stat-grid">${stat('Importación local',coverage.fileImport??0,'Fuentes admitidas')}${stat('Puentes detectados',coverage.nativeBridge??0,'Solo en aplicación nativa')}${stat('Conexiones bloqueadas',coverage.directBlocked??0,'Sin autorización real')}${stat('Fuentes reconocidas',coverage.total??0,'Formato canónico IBERFIT')}</div></section>`;}

export function clientProgressPresentationStage(summary,{timelineLength=0,exerciseCount=0}={}){
  if(!summary){
    return Object.freeze({
      stage:'starting',
      title:'Estamos construyendo tu historial',
      copy:'Tu evolución aparecerá aquí a medida que confirmes sesiones y registros.',
      next:'Tu primer dato confirmado será el inicio de esta historia.',
    });
  }
  const completed=Math.max(0,Number(summary.completedSessions||0));
  const checkins=Math.max(0,Number(summary.checkins||0));
  const wearableDays=Math.max(0,Number(summary.wearable?.daysWithData||0));
  if(completed===0&&checkins===0&&wearableDays===0&&timelineLength===0&&exerciseCount===0&&!confirmedScheduledCompletion(summary)){
    return Object.freeze({
      stage:'starting',
      noHistory:true,
      title:'Tu evolución empieza con el primer registro',
      copy:'Todavía no hay sesiones, bienestar o actividad confirmados para comparar. Tu Diagnóstico IRI inicial sigue siendo un punto de partida independiente.',
      next:'Puedes registrar cómo te encuentras hoy. Las tendencias aparecerán cuando haya datos suficientes.',
    });
  }
  const quality=String(summary.dataQuality||'limitada').toLowerCase();
  const channels=[
    completed>=2,
    checkins>=3,
    wearableDays>=3,
  ].filter(Boolean).length;
  const mature=
    quality==='alta'&&
    channels>=1&&
    (
      completed>=6||
      Math.max(0,Number(timelineLength||0))>=10||
      Math.max(0,Number(exerciseCount||0))>=3
    );
  if(mature){
    return Object.freeze({
      stage:'mature',
      title:'Tu evolución ya tiene contexto',
      copy:'Hay suficiente historial confirmado para leer tendencias con más perspectiva, sin convertir asociaciones en causas.',
      next:'Sigue registrando sesiones y bienestar para mantener las comparaciones actuales.',
    });
  }
  if(channels>=1){
    return Object.freeze({
      stage:'comparable',
      title:'Ya podemos empezar a comparar',
      copy:'Tus registros confirmados ya permiten mostrar primeras tendencias. Las conclusiones seguirán siendo prudentes mientras crece el historial.',
      next:'Cada nueva sesión añade contexto y hace más útil la comparación.',
    });
  }
  const next=completed<2
    ? 'Necesitamos al menos dos sesiones confirmadas para comparar tu entrenamiento.'
    : checkins<3
      ? 'Tus primeras tendencias aparecerán cuando se consoliden más registros confirmados.'
      : 'Sigue registrando tu proceso para convertir datos aislados en una tendencia.';
  return Object.freeze({
    stage:'starting',
    title:'Estamos construyendo tu historial',
    copy:'Ya estamos guardando tu punto de partida. Por ahora priorizamos lo que sí sabemos y evitamos llenar la pantalla con comparaciones prematuras.',
    next,
  });
}

// Client editorial copy follows the visible plan, never the permission to execute.
export function clientPlanningIntro({serviceActive=true,hasCycle=false,sessionCount=0}={}){
  if(serviceActive===false)return 'Tu entrenamiento está en pausa. Puedes consultar tu plan y tus sesiones disponibles.';
  if(sessionCount>0)return 'Consulta tu planificación y las sesiones publicadas para ti. Podrás iniciar las que estén habilitadas.';
  if(hasCycle)return 'Tu plan está disponible. Las sesiones aparecerán aquí cuando tu Coach las publique.';
  return 'Tu Coach todavía está preparando tu planificación. Mientras tanto, puedes registrar cómo te encuentras.';
}
// A genuine zero is useful; absent or malformed counts are not observations.
export function clientProgressMilestoneCount(value){
  if(typeof value!=='number'&&!(typeof value==='string'&&/^\d+$/u.test(value)))return 'Sin datos';
  const count=Number(value);
  return Number.isSafeInteger(count)&&count>=0?count:'Sin datos';
}

function renderClientProgressStage(vm,stage){
  const summary=vm.summary||{};
  const scheduled=confirmedScheduledCompletion(summary);
  const adherence=scheduled?formatPercent(scheduled.adherence):null;
  const milestones=[
    ['Sesiones confirmadas',clientProgressMilestoneCount(summary.completedSessions)],
    ['Registros de bienestar',clientProgressMilestoneCount(summary.checkins)],
    // A provisional IRI row is not a confirmed initial diagnostic baseline.
    ['Punto de partida IRI',summary.iriBaseline?.baselineAssessmentId?'Confirmado':'Sin diagnóstico confirmado'],
  ];
  if(adherence!==null){
    milestones.push(['Continuidad confirmada',adherence]);
  }
  return `<section class="m26-client-progress-stage is-${escapeHtml(stage.stage)}${stage.noHistory?' is-empty':''}" data-client-progress-stage="${escapeHtml(stage.stage)}" aria-labelledby="m26-client-progress-stage-title">
    <div class="m26-client-progress-stage-copy">
      <p class="m26-eyebrow">Tu evolución</p>
      <h2 id="m26-client-progress-stage-title">${escapeHtml(stage.title)}</h2>
      <p>${escapeHtml(stage.copy)}</p>
    </div>
    <div class="m26-client-progress-milestones" aria-label="Historial confirmado">
      ${milestones.map(([label,value])=>`<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}
    </div>
    <p class="m26-client-progress-next"><span aria-hidden="true">→</span><span>${escapeHtml(stage.next)}</span></p>
    ${!stage.noHistory?'<div class="m26-client-progress-continuity"><span>Tu proceso continúa</span><button type="button" data-m26-area="sesion">Ver mis sesiones</button></div>':''}
    ${stage.noHistory?'<div class="m26-client-progress-empty-actions"><button type="button" data-m26-area="actividad">Registrar cómo estoy</button><button type="button" data-m26-area="planificacion">Revisar mi planificación</button></div>':''}
  </section>`;
}

export function renderProfessionalReassessmentReview(review,role){
 if(!['coach','admin'].includes(role)||!review||!Array.isArray(review.comparisons))return '';
 const tx=value=>iberfitSurfaceTranslate(value,{language:getIberfitLanguage()});
 const label=value=>escapeHtml(tx(value));
 const date=value=>escapeHtml(formatIberfitDate(value,{locale:IBERFIT_UI_LOCALE,includeTime:false})||'—');
 const number=value=>escapeHtml(new Intl.NumberFormat(IBERFIT_UI_LOCALE,{maximumFractionDigits:2}).format(value));
 const rows=review.comparisons.filter(x=>x&&[x.previous,x.value,x.delta].every(Number.isFinite)&&typeof x.label==='string'&&typeof x.unit==='string');
 const items=rows.map(x=>'<li><strong>'+label(x.label)+'</strong> · '+number(x.previous)+' '+escapeHtml(x.unit)+' → '+number(x.value)+' '+escapeHtml(x.unit)+' ('+(x.delta>0?'+':'')+number(x.delta)+' '+escapeHtml(x.deltaUnit??x.unit)+')</li>').join('');
 return '<details class="m26-panel m26-optional-section" data-m26-reassessment-review><summary>'+label('Reevaluación protocolizada')+'</summary><p>'+date(review.periodStart)+' — '+date(review.periodEnd)+'</p>'+(items?'<ul>'+items+'</ul>':'<p>'+label('No hay mediciones con protocolo equivalente.')+'</p>')+'<p class="m26-notice">'+label('Comparación descriptiva de mediciones confirmadas. No acredita una mejora clínica ni modifica la planificación.')+'</p><button type="button" data-m26-area="informes">'+label('Consultar informes')+'</button></details>';
}
export function renderProgressRoute(vm){
  const professionalRole=['coach','admin'].includes(String(vm.role||'').toLowerCase());
  const clientContextBar=professionalRole?professionalClientContextBar(vm.clientContext,{activeArea:'progreso'}):'';
  if(lacksTrainingSurface(vm.serviceKind)){
    return `<div class="m26-route" data-service-kind="none">${clientContextBar}
      <section class="m26-route-intro"><div><p class="m26-eyebrow">Sin entrenamiento activo</p><h2>Seguimiento de entrenamiento no activado</h2><p>El IRI inicial permanece como punto de partida. No se calcula adherencia, volumen ni progreso de sesiones mientras esta persona no tenga servicio activo de entrenamiento.</p></div>${badge('Sin entrenamiento activo','neutral')}</section>
      <section class="m26-panel m26-panel-soft"><h3>Qué sí está disponible</h3><p>Puedes revisar el diagnóstico y sus informes. Si más adelante se convierte en cliente, el seguimiento comenzará sin modificar el IRI inicial.</p><div class="m26-action-grid"><button type="button" class="m26-primary-action" data-m26-area="iri">Abrir IRI</button><button type="button" data-m26-area="informes">Ver informes IRI</button></div></section>
    </div>`;
  }
  const summary=vm.summary;
  if(!summary)return `<div class="m26-route">${clientContextBar}${emptyState('Sin expediente disponible','No existe un cliente autorizado para calcular progreso.')}</div>`;
  const timeline=vm.timeline.length?vm.timeline.map(timelineItem).join(''):emptyState('Sin eventos de progreso','Los datos ausentes se mantienen como ausentes y no se convierten en cero.');
  const adherenceDays=Number.isInteger(summary.days)&&summary.days>0?summary.days:28;
  const scheduledCompletion=confirmedScheduledCompletion(summary);
  const adherenceVisual=scheduledCompletion?`<section class="m26-panel m26-progress-overview" aria-label="Resumen visual de adherencia"><div class="m26-progress-heading"><span>Adherencia confirmada</span><strong>${formatPercent(scheduledCompletion.adherence)}</strong></div><meter min="0" max="1" value="${escapeHtml(scheduledCompletion.adherence)}">${formatPercent(scheduledCompletion.adherence)}</meter><small>${escapeHtml(scheduledCompletionCopy(summary))} · ${escapeHtml(adherenceDays)} días</small></section>`:'';
  const wearable=summary.wearable||{metrics:{},providers:[],daysWithData:0,freshness:'sin_datos',quality:'limitada'};
  const unconfirmedCount=Number(summary.unconfirmedExecutions||0);
  const volumeTrend=Number.isFinite(summary.volumeDelta)
    ?`${summary.volumeDelta>0?'+':''}${summary.volumeDelta}%`
    :'Sin comparación suficiente';
  const sessionImpact=summary.lastExecutionAt
    ?`<section class="m26-panel m26-panel-soft"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Última sesión confirmada</p><h2>${escapeHtml(safeDateLabel(summary.lastExecutionAt))}</h2></div>${badge('Incluida en progreso','success')}</div><div class="m26-stat-grid">${stat('RPE de la sesión',metricValue(summary.lastExecutionRpe),'Esfuerzo percibido confirmado')}${stat('Tendencia de volumen',volumeTrend,Number.isFinite(summary.volumeDelta)?'Grupos cronológicos del mismo periodo':'Se necesitan series y contextos comparables')}</div></section>`
    :'';
  const pendingProgressNotice=unconfirmedCount>0
    ?`<section class="m26-notice is-pending" role="status"><strong>Progreso protegido</strong><p>Sesiones fuera del cálculo por no estar confirmadas: ${escapeHtml(unconfirmedCount)}. Se incorporarán únicamente cuando queden confirmadas.</p></section>`
    :'';
  const hasCheckins=Number(summary.checkins||0)>0;
  const hasProgressEvidence=progressSummaryHasEvolutionEvidence(summary);
  const clientProgressGuideAttribute=vm.role==='client'&&hasProgressEvidence
    ?' data-m26-client-guide="progress-surface"'
    :'';
  const meaningfulProgress=
    vm.role==='client'&&
    summary.dataQuality!=='limitada'&&
    (
      Number(summary.completedSessions||0)>=2||
      Number(summary.checkins||0)>=3||
      Number(summary.wearable?.daysWithData||0)>=3
    );
  const clientProgressInsightAttribute=meaningfulProgress
    ?' data-m26-client-guide-insight="progress-ready"'
    :'';
  const wearablePanel=wearableHasData(wearable)?`<section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Actividad de dispositivo</p><h2>Tendencia objetiva complementaria</h2></div>${badge(wearable.freshness==='reciente'?'Actualizada':'Revisar fecha','neutral')}</div><div class="m26-field-grid">${wearableMetric('Pasos medios',wearable.metrics?.steps)}${wearableMetric('Minutos activos',wearable.metrics?.activeMinutes,' min')}${wearableMetric('Sueño de dispositivo',sleepHoursPerDay(wearable.metrics?.sleepMinutes))}${wearableMetric('FC en reposo',wearable.metrics?.restingHeartRate,' lpm')}</div>${renderDataTrustStrip(wearableSummaryTrust(wearable),{role:vm.role,compact:true})}<p class="m26-notice">Se presenta junto al registro de bienestar, no en sustitución de cómo se siente la persona ni como criterio clínico.</p></section>`:`<details class="m26-panel m26-optional-section"><summary>Actividad de dispositivo · sin datos confirmados</summary><p>No hay información de dispositivos para este periodo. El progreso se calcula únicamente con sesiones y registros de seguimiento confirmados.</p></details>`;
  const exerciseCount=Number(vm.exerciseProgress?.totalExercises||vm.exerciseProgress?.exercises?.length||0);
  const stage=clientProgressPresentationStage(summary,{
    timelineLength:vm.timeline.filter(item=>item?.kind!=='iri').length,
    exerciseCount,
  });
  const exerciseProgress=renderExerciseProgressSection(vm.exerciseProgress,{
    compact:false,
    role:vm.role,
    performance:vm.exercisePerformance,
  });
  // Render the client decision summary directly; it must not depend on a
  // custom element relocating it out of collapsed details after hydration.
  const clientRole=vm.role==='client';
  const clientDecision=clientRole?renderProgressDecisionLayer(vm.longitudinal?.progressHub,{role:'client',includeDiagnostic:false}):'';
  const longitudinalContent=renderLongitudinalDataExperience(vm.longitudinal,{role:vm.role,decisionPlacement:clientRole?'none':undefined});
  const promoteLongitudinal=clientRole&&clientHasLongitudinalObservations(vm.longitudinal);
  const secondaryContent=`
    ${renderPlanExecutionPanel(vm.planExecution)}
    ${renderIriBaselinePanel(summary.iriBaseline)}
    ${promoteLongitudinal?'':longitudinalContent}
    <section class="m26-content-grid">
      <div class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Cronología</p><h2>Evolución registrada</h2></div>${badge(`${vm.timeline.length} eventos`,'neutral')}</div><div class="m26-timeline">${timeline}</div></div>
      <aside class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Recuperación</p><h2>Promedio de bienestar</h2><div class="m26-wellbeing-grid">${wellbeingMeter('Energía',hasCheckins?summary.checkinAverage.energy:null,'0 muy baja · 10 muy alta')}${wellbeingMeter('Sueño',hasCheckins?summary.checkinAverage.sleep:null,'0 muy malo · 10 excelente')}${wellbeingMeter('Estrés',hasCheckins?summary.checkinAverage.stress:null,'0 ninguno · 10 máximo')}${wellbeingMeter('Dolor',hasCheckins?summary.checkinAverage.pain:null,'0 ninguno · 10 máximo')}${wellbeingMeter('Fatiga',hasCheckins?summary.checkinAverage.fatigue:null,'0 ninguna · 10 máxima')}${wellbeingMeter('Motivación',hasCheckins?summary.checkinAverage.motivation:null,'0 ninguna · 10 máxima')}</div><p class="m26-notice">La aplicación no diagnostica ni atribuye causas. El entrenador interpreta el contexto.</p></aside>
    </section>
    ${wearablePanel}
    <section id="m26-progress-attention" data-m26-progress-section="attention" class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Alertas explicables</p><h2>Qué requiere atención</h2></div></div>${renderAlerts(vm.alerts)}</section>
    ${exerciseProgress?`<div id="m26-progress-exercises" data-m26-progress-section="exercises">${exerciseProgress}</div>`:''}`;
  const sportCards=recordedSportCards(summary);
  const sportPanel=sportCards.length?`<section class="m26-panel" data-m26-sport-evolution><div class="m26-panel-heading"><div><h2>Distancia por disciplina</h2><p>Entrenamientos IBERFIT confirmados del periodo. El ritmo o velocidad utiliza solo registros con distancia y tiempo; puede incluir pausas.</p></div></div><div class="m26-stat-grid">${sportCards.map(row=>stat(row.label,row.value,row.note)).join('')}</div></section>`:'';
  const strengthCards=recordedStrengthCards(summary);
  const strengthPanel=strengthCards.length?`<section class="m26-panel" data-m26-strength-evolution><div class="m26-panel-heading"><div><h2>Fuerza · carga externa total</h2><p>Solo series de fuerza de la prescripción original con carga total registrada. La variación es descriptiva, no demuestra mejora de rendimiento.</p></div></div><div class="m26-stat-grid">${strengthCards.map(row=>stat(row.label,row.value,row.note)).join('')}</div></section>`:'';
  const primaryEvidence=`${pendingProgressNotice}${sessionImpact}${adherenceVisual}${strengthPanel}${sportPanel}`;
  const deepContent=`${primaryEvidence}${secondaryContent}`;
  const professionalProgressNav=['coach','admin'].includes(String(vm.role||'').toLowerCase())
    ?`<nav class="m27-progress-quicknav" data-m27-progress-quicknav aria-label="Navegar por progreso">
        <a href="#m26-progress-summary">Resumen</a>
        <a href="#m26-progress-attention">Atención</a>
        ${exerciseProgress?'<a href="#m26-progress-exercises">Por ejercicio</a>':''}
      </nav>`
    :'';

  if(vm.role==='client'){
    const stageMarkup=renderClientProgressStage(vm,stage);
    const detailed=`<details class="m26-client-progress-detail" data-client-progress-depth="${escapeHtml(stage.stage)}">
          <summary>
            <span><strong>Ver detalle completo</strong><small>Historial, bienestar, punto de partida IRI, dispositivos, alertas y ejercicios confirmados.</small></span>
            <span aria-hidden="true">＋</span>
          </summary>
          <div class="m26-client-progress-detail-body">${secondaryContent}</div>
        </details>`;
    return `<div class="m26-route m26-client-progress-route">
      <section class="m26-route-intro${stage.noHistory?' is-empty':''}"${clientProgressGuideAttribute}${clientProgressInsightAttribute}><div><p class="m26-eyebrow">Progreso y adherencia</p><h2>Tu evolución</h2><p>${stage.noHistory?'Tus avances confirmados irán apareciendo aquí, paso a paso.':'Mostramos primero lo que ya tiene significado. El detalle permanece disponible sin convertir datos ausentes en ceros.'}</p></div>${stage.noHistory?'':badge(stage.stage==='starting'?'Construyendo historial':stage.stage==='comparable'?'Primeras tendencias':'Historial consolidado','neutral')}</section>
      ${stageMarkup}
      ${renderClientCycleGoal(vm.periodization)}
      ${primaryEvidence}
      ${clientDecision}
      ${promoteLongitudinal?longitudinalContent:''}
      <section class="m26-panel m26-report-evolution-link"><div><h3>Mis informes</h3><p>Consulta las conclusiones y los próximos pasos que ha compartido tu entrenador.</p></div><button type="button" data-m26-area="informes">Ver mis informes</button></section>
      <section class="m26-panel" data-prod-connected360-feed="evolution" hidden></section>
      ${detailed}
    </div>`;
  }

  return `<div class="m26-route">
    ${clientContextBar}
    <section class="m26-route-intro"><div><p class="m26-eyebrow">Seguimiento confirmado</p><h2>Progreso y adherencia</h2><p>Ventana de ${escapeHtml(summary.days)} días · calidad del dato ${escapeHtml(summary.dataQuality)}.</p></div>${badge(vm.signal.label,vm.signal.level==='critical'?'danger':vm.signal.level==='warning'?'warning':'neutral')}</section>
    ${professionalProgressNav}
    ${renderPeriodizationBoard(vm.periodization,{role:vm.role,compact:true})}
    ${renderProfessionalReassessmentReview(vm.reassessmentReview,vm.role)}
    <section id="m26-progress-summary" data-m26-progress-section="summary" class="m26-stat-grid">
      ${stat('Adherencia',formatPercent(scheduledCompletion?.adherence),scheduledCompletionCopy(summary))}
      ${stat('RPE medio',metricValue(summary.averageRpe),'Solo ejecuciones confirmadas')}
      ${stat('Volumen medio',metricValue(summary.volume),recordedVolumeCoverageLabel(summary))}
      ${stat('Diagnóstico IRI',summary.iriBaseline?.baselineAssessmentId?'Punto de partida confirmado':'Sin diagnóstico confirmado','Punto de partida inicial · el seguimiento longitudinal se presenta por separado')}
    </section>
    ${deepContent}
  </div>`;
}

function capabilityNotice(capability,label){
  if(capability.ready)return '';
  return `<div class="m26-notice is-warning" role="status"><strong>${escapeHtml(label)}</strong><p>Esta función todavía no está disponible. Puedes conservar el borrador en este dispositivo, pero no se mostrará como confirmado hasta completar la conexión segura.</p></div>`;
}
function wearableFreshnessLabel(value){return value==='reciente'?'Actualizado':value==='atrasada'?'Revisar actualización':value==='obsoleta'?'Datos antiguos':'Sin datos';}
function wearableProviderCard(item){const policy=item.policy||{};const direct=item.nativeReady?'Puente nativo detectado y pendiente del permiso del cliente.':policy.directLabel||'Conexión directa no activada.';const connectionState='No está conectada ni comparte datos.';const copy=item.importReady?`Importación local disponible. ${item.nativeReady?'Conexión directa preparada.':'Conexión directa: No disponible.'} ${connectionState} ${direct}`:`${connectionState} ${direct}`;const label=item.nativeReady?'Puente disponible':item.importReady?'Importación disponible':'No disponible';const tone=item.nativeReady||item.importReady?'success':'warning';return `<article class="m26-wearable-source" data-provider="${escapeHtml(item.key)}" data-zero-cost-tier="${escapeHtml(policy.tier||'unknown')}"><div><p class="m26-eyebrow">${escapeHtml(castilianPlatformLabel(item.platform))}</p><h3>${escapeHtml(item.label)}</h3><p>${escapeHtml(copy)}</p></div>${badge(label,tone)}</article>`;}

function wellbeingScoreOptions(){
  return `<option value="">Seleccionar puntuación…</option>${Array.from({length:11},(_,value)=>`<option value="${value}">${value}</option>`).join('')}`;
}
function lastCheckinSummary(last){
  if(!last)return `<p>No hay registros confirmados todavía.</p>`;
  const body=checkinValues(last.body||{});
  return `<div class="m26-wellbeing-grid m26-wellbeing-grid-compact">${wellbeingMeter('Energía',body.energy,'0 muy baja · 10 muy alta')}${wellbeingMeter('Sueño',body.sleep,'0 muy malo · 10 excelente')}${wellbeingMeter('Estrés',body.stress,'0 ninguno · 10 máximo')}${wellbeingMeter('Dolor',body.pain,'0 ninguno · 10 máximo')}${wellbeingMeter('Fatiga',body.fatigue,'0 ninguna · 10 máxima')}${wellbeingMeter('Motivación',body.motivation,'0 ninguna · 10 máxima')}</div>`;
}
// Life360: priority is a presentation choice; no confirmed record is discarded.
// Archives are never actionable. Preserve legacy >3 active habits under disclosure.
export function projectHabitFocus(habits=[],maxVisible=3){
  const rows=Array.isArray(habits)?habits.filter(item=>item&&typeof item==='object'):[];
  const archived=rows.filter(item=>/^(archiv|archived|inactive|inactiv|anulad|cancelad|deleted|eliminad)/iu
    .test(String(item.statusRaw||item.status||'').trim()));
  const inactive=new Set(archived);
  const active=rows.filter(item=>!inactive.has(item));
  const count=Math.max(1,Math.min(3,Number.isInteger(maxVisible)?maxVisible:3));
  return Object.freeze({
    featured:Object.freeze(active.slice(0,count)),
    additional:Object.freeze(active.slice(count)),
    archived:Object.freeze(archived),
    activeCount:active.length,
    totalCount:rows.length,
  });
}
export function renderActivityRoute(vm){
  if(lacksTrainingSurface(vm.serviceKind)){
    // A client who independently authorized health reading can view/revoke
    // their existing data without activating a paid training follow-up.
    const confirmedDays=Number(vm.wearables?.summary?.daysWithData||0)>0;
    const historicalDays=Number(vm.wearables?.historicalRecords?.length||0)>0;
    const healthHistoryCards=[
      [vm.wearables?.dailyRecords,'Últimos registros diarios'],
      [vm.wearables?.historicalRecords,'Historial anterior · registros no actuales'],
    ].map(([rows,title])=>rows?.length
      ?'<section class="m26-panel m26-wearable-history"><h3>'
        +escapeHtml(title)+'</h3><div class="m26-wearable-day-grid">'
        +rows.map(item=>wearableDailyRecordCard(item,'client')).join('')
        +'</div></section>':'').join('');
    const ownedHealth=vm.role==='client'&&(confirmedDays||historicalDays)
      ?renderClientDeviceHub(vm.wearables,{dailyRecords:healthHistoryCards}):'';
    return `<div class="m26-route" data-service-kind="none">
      ${vm.role==='client'?'<section class="m26-panel" data-prod-connected360-feed="full" hidden></section>':''}
      ${ownedHealth}
      <section class="m26-route-intro"><div><p class="m26-eyebrow">Sin entrenamiento activo</p><h2>Seguimiento diario no activado</h2><p>Hábitos, adherencia, wearables y check-ins longitudinales pertenecen al acompañamiento posterior, no al diagnóstico IRI inicial.</p></div>${badge('IRI separado del seguimiento','neutral')}</section>
      <section class="m26-panel m26-panel-soft"><p>La información necesaria para interpretar la evaluación se registra dentro del propio IRI. No se crean obligaciones de seguimiento por contratar únicamente la evaluación.</p><div class="m26-action-grid"><button type="button" class="m26-primary-action" data-m26-area="iri">Volver al IRI</button><button type="button" data-m26-area="informes">Abrir informes</button></div></section>
    </div>`;
  }
  // The newest confirmed wellbeing check-in, already revision- and date-scoped by the route projection.
  const latestCheckins=Array.isArray(vm.checkins)?vm.checkins:[];
  const last=latestCheckins[0]||null;const wearable=vm.wearables||{summary:{metrics:{},providers:[],daysWithData:0,freshness:'sin_datos',quality:'limitada'},connections:[],providers:[],canControl:false};const wearableSummary=wearable.summary;
  const habitFocus=projectHabitFocus(vm.habits);
  const habitCard=(item,{archived=false}={})=>`<article class="m26-list-card"><div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.status)} · ${escapeHtml(item.dateLabel)}</p></div><div class="m26-inline-actions">${badge(item.status,'neutral')}${archived?'':`<button type="button" data-engagement-action="log-habit" data-habit-id="${escapeHtml(item.id)}" aria-label="Registrar hoy: ${escapeHtml(item.title)}"${vm.capabilities.habits.ready?'':' disabled aria-disabled="true"'}>Registrar hoy</button>`}</div></article>`;
  const primaryHabits=habitFocus.featured.length
    ?habitFocus.featured.map(item=>habitCard(item)).join('')
    :emptyState('Sin hábitos publicados',vm.capabilities.habits.ready
      ?'Acuerda con tu entrenador el primer hábito que quieres trabajar.'
      :'La publicación de hábitos todavía no está disponible; el borrador puede prepararse sin mostrarlo como confirmado.');
  const overflowHabits=habitFocus.additional.length
    ?`<details class="m26-habit-history"><summary>Otros hábitos en seguimiento (${habitFocus.additional.length})</summary><div class="m26-stack">${habitFocus.additional.map(item=>habitCard(item)).join('')}</div></details>`:'';
  const archivedHabits=habitFocus.archived.length
    ?`<details class="m26-habit-history"><summary>Historial de hábitos archivados (${habitFocus.archived.length})</summary><div class="m26-stack">${habitFocus.archived.map(item=>habitCard(item,{archived:true})).join('')}</div></details>`:'';
  const habits=primaryHabits+overflowHabits+archivedHabits;
  const manager=vm.canManageHabits?`<form class="m26-panel m26-panel-soft" data-engagement-form="habit-definition" data-guided-required-form><div class="m26-panel-heading"><div><p class="m26-eyebrow">Entrenador</p><h2>Definir hábito</h2></div></div><div class="m26-field-grid"><label>Nombre<input name="title" maxlength="120" required></label><label>Objetivo<input name="target" type="number" min="1" step="1" required></label><label>Unidad<input name="unit" maxlength="40" placeholder="Ej. veces, minutos, días"></label><label>Frecuencia<select name="frequency" required><option value="">Seleccionar frecuencia</option><option value="diario">Diario</option><option value="semanal">Semanal</option><option value="dias_especificos">Días específicos</option></select></label><label class="m26-wide">Descripción<textarea name="description" maxlength="500"></textarea></label></div><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><div class="m26-action-grid"><button type="button" data-engagement-action="save-habit-draft">Guardar borrador</button><button type="submit" class="m26-primary-action" data-engagement-action="define-habit"${vm.capabilities.habits.ready?'':' disabled aria-disabled="true"'}>Publicar hábito</button></div><p class="m26-form-status" data-engagement-status="habit" role="status" aria-live="polite"></p></form>`:'';
  const importer=wearable.canControl?`<form class="m26-panel m26-panel-soft" data-wearable-import aria-describedby="wearable-import-help"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Privacidad primero</p><h2>Revisar una exportación</h2></div>${badge('Solo vista previa local · gratuito','success')}</div><p id="wearable-import-help">La importación local permite revisar el formato sin crear cuentas ni enviar el archivo. Nada se incorpora al expediente hasta una confirmación posterior y explícita.</p><div class="m26-field-grid"><label>Origen del archivo<select name="wearableProvider" required><option value="normalized_file">Archivo normalizado IBERFIT</option><option value="health_connect">Exportación Health Connect</option><option value="samsung_health">Exportación Samsung Health</option><option value="strava">Exportación Strava</option><option value="apple_health">Exportación Apple Health</option><option value="fitbit">Exportación Google Health API / Fitbit</option><option value="oura">Exportación Oura</option><option value="garmin_connect">Exportación Garmin</option></select></label><label>Archivo JSON o CSV<input type="file" name="wearableFile" accept=".json,.csv,.tsv,application/json,text/csv,text/tab-separated-values" required></label></div><div class="m26-action-grid"><button type="button" data-wearable-action="download-template">Descargar plantilla</button><button type="submit" class="m26-primary-action">Analizar archivo</button><button type="button" data-wearable-action="clear-preview">Limpiar vista previa</button></div><p class="m26-form-status" data-wearable-status role="status" aria-live="polite" aria-atomic="true"></p><section class="m26-wearable-preview" data-wearable-preview hidden aria-live="polite"></section></form>`:`<aside class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Control del cliente</p><h2>Conexiones de dispositivos</h2><p>El cliente decide qué fuentes comparte, puede pausar la sincronización y conserva el control de sus permisos. El entrenador recibe únicamente resúmenes confirmados.</p></aside>`;
  const connectionCopy=wearable.connections.length?wearable.connections.map((item)=>`${item.label}: ${castilianStatusLabel(item.status)}`).join(' · '):'No hay conexiones remotas confirmadas.';
  const wearableConnectionActions=wearable.canControl&&wearable.connections?.length
    ?'<section class="m26-panel m26-panel-soft"><h3>Controlar fuentes de actividad</h3>'
      +'<p>Solo tú decides qué datos se conservan. Desconectar impide nuevas importaciones; eliminar también retira el historial de esa fuente.</p>'
      +wearable.connections.filter(item=>item.state==='connected'||item.status==='conectado')
        .map(item=>'<div class="m26-list-card"><div><strong>'+escapeHtml(item.label)+'</strong></div><div class="m26-inline-actions">'
          +'<button type="button" data-wearable-action="revoke-source" data-provider="'+escapeHtml(item.provider)+'">Desconectar</button>'
          +'<button type="button" data-wearable-action="remove-source-data" data-provider="'+escapeHtml(item.provider)+'">Desconectar y borrar datos</button>'
          +'</div></div>').join('')
      +'</section>'
    :'';
  const historicalRecords=wearable.historicalRecords?.length
    ?'<section class="m26-panel m26-wearable-history" data-wearable-historical>'
      +'<div class="m26-panel-heading"><div><p class="m26-eyebrow">Historial anterior</p><h2>Últimas mediciones conocidas</h2><p>Son registros reales de más de siete días. No reflejan el estado actual ni permiten deducir recuperación.</p></div></div>'
      +'<div class="m26-wearable-day-grid">'+wearable.historicalRecords.map(item=>wearableDailyRecordCard(item,vm.role)).join('')+'</div></section>'
    :'';
  const dailyRecords=wearable.dailyRecords?.length?`<section class="m26-panel m26-wearable-history"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Expediente confirmado</p><h2>Últimos registros diarios</h2><p>Valores individuales normalizados; no son estimaciones reconstruidas desde promedios.</p></div>${badge(`${wearable.dailyRecords.length} registro${wearable.dailyRecords.length===1?'':'s'}`,'success')}</div><div class="m26-wearable-day-grid">${wearable.dailyRecords.map((item)=>wearableDailyRecordCard(item,vm.role)).join('')}</div></section>`:'';
  const deviceSummary=wearableHasData(wearableSummary)?`<section class="m26-panel m26-wearable-overview"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Datos de dispositivos</p><h2>Resumen de los últimos 7 días</h2><p>${escapeHtml(connectionCopy)}</p></div>${badge(wearableFreshnessLabel(wearableSummary.freshness),wearableSummary.freshness==='reciente'?'success':'neutral')}</div><div class="m26-stat-grid">${stat('Pasos medios',metricValue(wearableSummary.metrics.steps),`${wearableSummary.daysWithData} días con datos`)}${stat('Actividad',metricValue(wearableSummary.metrics.activeMinutes,' min'),'Promedio diario disponible')}${stat('Sueño objetivo',sleepHoursPerDay(wearableSummary.metrics.sleepMinutes),'Media diaria · dato de dispositivo, no percepción')}${stat('FC en reposo',metricValue(wearableSummary.metrics.restingHeartRate,' lpm'),`Calidad ${wearableSummary.quality}`)}</div><div class="m26-field-grid m26-wearable-secondary">${wearableMetric('VFC media',wearableSummary.metrics.hrvMs,' ms')}${wearableMetric('Energía activa',wearableSummary.metrics.activeEnergyKcal,' kcal')}${wearableMetric('Entrenamiento registrado',wearableSummary.metrics.workoutMinutes,' min')}${wearableMetric('Fuentes',wearableSummary.providers.join(', ')||'Sin fuentes')}</div>${renderDataTrustStrip(wearableSummaryTrust(wearableSummary),{role:vm.role})}<p class="m26-notice">IBERFIT muestra procedencia, fecha y calidad. No transforma estos datos en indicaciones clínicas ni aumenta cargas sin revisión del entrenador.</p></section>`:`<section class="m26-notice"><strong>Sin datos de dispositivos confirmados</strong><p>El registro de bienestar y las sesiones continúan funcionando sin conectar ningún dispositivo.</p>${renderDataTrustStrip(wearableSummaryTrust(wearableSummary),{role:vm.role})}</section>`;
  return `<div class="m26-route">
    <section class="m26-route-intro"><div><p class="m26-eyebrow">Actividad y contexto</p><h2>${vm.role==='client'?'Mis actividades':'Bienestar y hábitos'}</h2><p>${vm.role==='client'?'Tus entrenamientos y actividades, por fecha. Tu bienestar y tus dispositivos siguen disponibles aquí.':'Registra cómo se siente la persona y los hábitos acordados. Los dispositivos son opcionales y nunca sustituyen la interpretación del entrenador.'}</p></div>${badge(last?'Último registro disponible':'Sin registro de bienestar','neutral')}</section>
    ${vm.role==='client'?'<nav class="m26-activity-section-nav" aria-label="Secciones de mis actividades"><a href="#m26-activity-checkin">Registrar bienestar</a><a href="#m26-activity-habits">Mis hábitos</a>'+(wearable.canControl?'<a href="#m26-device-hub-heading">Mis dispositivos</a>':'')+'</nav>':''}
    ${vm.role==='client'?'<section class="m26-panel" data-prod-connected360-feed="full" hidden></section>':''}
    ${vm.role==='client'&&vm.freeActivityPilot===true?freeActivityPilotHost():''}
    ${vm.role==='client'&&vm.freeActivitySharing===true?freeActivitySharingHost():''}
    ${vm.role==='client'?'<section class="m26-panel" data-confirmed-training-archive-host hidden></section>':''}
    ${wearable.canControl?renderClientDeviceHub(wearable,{importer,deviceSummary,dailyRecords:dailyRecords+historicalRecords,connectionActions:wearableConnectionActions,coveragePanel:wearableCoveragePanel(wearable)}):''}
    ${capabilityNotice(vm.capabilities.checkins,'Los registros de bienestar')}
    <section class="m26-content-grid">
      <form class="m26-panel" data-engagement-form="checkin" data-guided-required-form><div class="m26-panel-heading"><div><p class="m26-eyebrow">Registro de bienestar</p><h2 id="m26-activity-checkin" tabindex="-1">Cómo estás hoy</h2></div></div><div class="m26-field-grid">
        <label class="m26-wellbeing-score-control">Energía (0–10)<select name="energy" data-checkin-score="energy" aria-describedby="m26-checkin-energy-help" required aria-required="true">${wellbeingScoreOptions()}</select><small id="m26-checkin-energy-help">0 muy baja · 10 muy alta</small></label>
        <label class="m26-wellbeing-score-control">Sueño (0–10)<select name="sleep" data-checkin-score="sleep" aria-describedby="m26-checkin-sleep-help" required aria-required="true">${wellbeingScoreOptions()}</select><small id="m26-checkin-sleep-help">0 muy malo · 10 excelente</small></label>
        <label class="m26-wellbeing-score-control">Estrés (0–10)<select name="stress" data-checkin-score="stress" aria-describedby="m26-checkin-stress-help" required aria-required="true">${wellbeingScoreOptions()}</select><small id="m26-checkin-stress-help">0 ninguno · 10 máximo</small></label>
        <label class="m26-wellbeing-score-control">Dolor (0–10)<select name="pain" data-checkin-score="pain" aria-describedby="m26-checkin-pain-help" required aria-required="true">${wellbeingScoreOptions()}</select><small id="m26-checkin-pain-help">0 ninguno · 10 máximo</small></label>
        <label class="m26-wellbeing-score-control">Fatiga (0–10)<select name="fatigue" data-checkin-score="fatigue" aria-describedby="m26-checkin-fatigue-help">${wellbeingScoreOptions()}</select><small id="m26-checkin-fatigue-help">Opcional · 0 ninguna · 10 máxima</small></label>
        <label class="m26-wellbeing-score-control">Motivación (0–10)<select name="motivation" data-checkin-score="motivation" aria-describedby="m26-checkin-motivation-help">${wellbeingScoreOptions()}</select><small id="m26-checkin-motivation-help">Opcional · 0 ninguna · 10 máxima</small></label>
        <label class="m26-wide">Observaciones<textarea name="notes" maxlength="1000"></textarea></label>
      </div><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><div class="m26-action-grid"><button type="button" data-engagement-action="save-checkin-draft">Guardar borrador</button><button type="submit" class="m26-primary-action" data-engagement-action="submit-checkin"${vm.capabilities.checkins.ready?'':' disabled aria-disabled="true"'}>Enviar registro de bienestar</button></div><p class="m26-form-status" data-engagement-status="checkin" role="status" aria-live="polite"></p></form>
      <aside class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Último registro confirmado</p><h2>${last?escapeHtml(last.dateLabel):'Sin registro'}</h2>${lastCheckinSummary(last)}</aside>
    </section>
    ${capabilityNotice(vm.capabilities.habits,'La publicación de hábitos')}
    ${manager}
    <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Seguimiento</p><h2 id="m26-activity-habits" tabindex="-1">Hábitos activos</h2><p>Hasta tres hábitos en primer plano. Los demás y el historial siguen disponibles sin generar nuevas obligaciones.</p></div>${badge(countLabel(habitFocus.activeCount,'hábito','hábitos'),'neutral')}</div><div class="m26-stack">${habits}</div><p class="m26-form-status" data-engagement-status="habit-log" role="status" aria-live="polite"></p></section>
    ${wearable.canControl?'':`<details class="m26-panel m26-optional-section"><summary>Actividad confirmada de dispositivos</summary><div class="m26-optional-section-body"><p>El cliente decide qué datos autoriza. El entrenador recibe únicamente resúmenes confirmados.</p>${deviceSummary}${dailyRecords}${wearableCoveragePanel(wearable)}</div></details>`}
  </div>`;
}

export function renderPrivateNotesRoute(vm){
  const notes=vm.notes.length?vm.notes.map((item)=>{const body=item.body?.body||item.body?.note||item.body?.content||'';return `<article class="m26-list-card m26-private-note-card"><div><p class="m26-eyebrow">${escapeHtml(item.dateLabel)}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(body||'Nota sin contenido legible.')}</p></div>${badge(item.status,'neutral')}</article>`;}).join(''):emptyState('Sin notas privadas','No hay notas confirmadas visibles para este expediente.');
  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Uso interno</p><h2>Notas privadas del entrenador</h2><p>Nunca son visibles para el cliente y requieren permisos internos específicos.</p></div>${badge(countLabel(vm.notes.length,'nota','notas'),'neutral')}</section>${capabilityNotice(vm.capability,'Notas privadas')}<section class="m26-panel">${notes}</section><section class="m26-panel m26-panel-soft"><label>Título<input data-private-note-title maxlength="140" value="Nota privada"></label><label>Nueva nota<textarea data-private-note-draft maxlength="4000"${vm.capability.ready?'':' disabled aria-disabled="true"'}></textarea></label><button type="button" class="m26-primary-action" data-engagement-action="save-private-note"${vm.capability.ready?'':' disabled aria-disabled="true"'}>Guardar nota privada</button><p role="status" data-engagement-status="private-note"></p></section></div>`;
}

function operationCard(item){
  const selection=['conflict','rejected'].includes(item.status)
    ?`<label class="m26-verification-selection"><input type="checkbox" data-verification-select="${escapeHtml(item.operationId)}"> Seleccionar incidencia</label>`
    :'';
  const actions=item.actions.map((action)=>`<button type="button" data-verification-action="${escapeHtml(action)}" data-operation-id="${escapeHtml(item.operationId)}">${action==='retry'?'Reintentar ahora':action==='discard_local'?'Descartar copia local':'Inspeccionar'}</button>`).join('');
  const retry=item.status==='pending'&&item.attempts?`<small>Intentos: ${escapeHtml(item.attempts)}${item.nextRetryAt?` · reintento automático desde ${escapeHtml(safeDateLabel(item.nextRetryAt))}`:''}</small>`:'';
  return `<article class="m26-list-card"><div><p class="m26-eyebrow">${escapeHtml(castilianStatusLabel(item.status))}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(castilianOperationDetail(item.errorCode,item.entityType))}</p>${retry}${item.createdAt?`<small>Registrada: ${escapeHtml(safeDateLabel(item.createdAt))}</small>`:''}</div><div class="m26-inline-actions">${selection}${actions}</div></article>`;
}
export function renderVerificationRoute(vm){
  const center=vm.center;
  const hasItems=center.items.length>0;
  const reviewCount=center.summary.conflicts+center.summary.rejected;
  const bulkControls=reviewCount>0
    ?`<div class="m26-inline-actions"><button type="button" data-verification-action="select_all">Seleccionar o desmarcar todas</button><button type="button" data-verification-action="discard_selected">Descartar seleccionadas</button></div><p>Selecciona solo los cambios locales que hayas comprobado y ya no necesites.</p>`
    :'';
  const content=hasItems
    ?center.items.map(operationCard).join('')
    :emptyState(
      'Estado local pendiente de revisión',
      'No se realiza una lectura automática al iniciar sesión. Usa Actualizar estado local para comprobar operaciones pendientes, conflictos o rechazos.'
    );
  const stateBadge=hasItems
    ?badge(center.deploymentBlocked?'Bloqueo activo':'Operaciones cargadas',center.deploymentBlocked?'danger':'neutral')
    :badge('Estado local no comprobado','neutral');
  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Sincronización</p><h2>Estado de cambios</h2><p>Revisa cambios pendientes, conflictos o rechazos de este dispositivo. Puedes actualizar, reintentar o descartar un cambio local sin ocultar conflictos.</p></div><div class="m26-inline-actions">${stateBadge}<button type="button" data-verification-action="refresh">Actualizar estado local</button></div></section>${hasItems?`<section class="m26-stat-grid">${stat('Pendientes',center.summary.pending)}${stat('Conflictos',center.summary.conflicts)}${stat('Rechazadas',center.summary.rejected)}${stat('Total',center.summary.total)}</section>`:''}<section class="m26-panel">${bulkControls}<p class="m26-form-status" data-verification-result role="status" aria-live="polite"></p><div class="m26-stack">${content}</div></section></div>`;
}


function workflowStatus(scope){return `<p class="m26-form-status" data-workflow-status="${escapeHtml(scope)}" role="status" aria-live="polite"></p>`;}
function recordList(items,emptyTitle='Sin registros'){
  if(!items?.length)return emptyState(emptyTitle,'No hay información confirmada dentro del alcance visible.');
  return `<div class="m26-stack">${items.map((item)=>`<article class="m26-list-card"><div><p class="m26-eyebrow">${escapeHtml(item.dateLabel||item.status||'IBERFIT')}</p><h3>${escapeHtml(item.title||'Registro IBERFIT')}</h3><p>${escapeHtml(item.status||'Confirmado')}</p></div>${badge(item.status||'Confirmado','neutral')}</article>`).join('')}</div>`;
}

function publicationTone(status){return status==='published'?'success':status==='approved'?'neutral':status==='review'?'pending':status==='withdrawn'||status==='archived'?'warning':'neutral';}
function publicationVisibilityCopy(item){
  const status=item?.publication?.status;
  if(status==='published'){
    if(item?.raw?.entityType==='session'||item?.raw?.body?.deliveryModality||item?.raw?.deliveryModality){
      if(sessionReadyToStart(item.raw)){
        return actorCanExecuteSession({role:'client',session:item.raw})
          ?'Disponible para que el Cliente inicie su entrenamiento autónomo.'
          :'Sesión preparada para ejecución supervisada. El Coach gestiona la cita y el inicio.';
      }
      return 'Publicada para consulta, pero todavía no habilitada para comenzar.';
    }
    return 'Visible para el cliente.';
  }
  if(status==='approved')return 'Aprobado, pero todavía no visible para el cliente.';
  if(status==='review')return 'Pendiente de aprobación interna.';
  if(status==='draft')return 'Borrador interno.';
  if(status==='withdrawn')return 'Retirado de la vista del cliente.';
  if(status==='archived')return 'Archivado y no visible para el cliente.';
  return 'Revisa el estado antes de continuar.';
}
function publicationActionControl(action,entity,item){
  const common=`data-workflow-action="manage-publication" data-publication-entity="${escapeHtml(entity)}" data-publication-action="${escapeHtml(action.action)}" data-entity-id="${escapeHtml(item.id)}"`;
  if(action.requiresPreview)return `<div class="m26-publication-confirm"><label><input type="checkbox" data-publication-preview> He revisado la vista previa y confirmo que este contenido puede mostrarse al cliente.</label><button type="button" class="m26-primary-action" ${common}>${escapeHtml(action.label)}</button></div>`;
  if(action.requiresReason){
    const guidance=entity==='session'&&action.action==='withdraw'
      ?'<p class="m26-field-help">Retira la sesión de la planificación activa sin borrar el historial ni las ejecuciones confirmadas. Antes de retirarla, finaliza o cancela cualquier entrenamiento en curso.</p>':'';
    return `<div class="m26-publication-confirm">${guidance}<label>Motivo<textarea data-publication-reason maxlength="1000" required></textarea></label><button type="button" ${common}>${escapeHtml(action.label)}</button></div>`;
  }
  return `<button type="button" class="m26-primary-action" ${common}>${escapeHtml(action.label)}</button>`;
}
function clientContentBody(view,{preview=false}={}){
  if(!view)return '';
  const reportFacts=view.entity==='report'&&view.reportFacts?.length?`<dl class="m26-report-facts" aria-label="Registros del periodo">${view.reportFacts.map(item=>`<div><dt>${escapeHtml(item.label)}</dt><dd>${escapeHtml(item.value)}</dd></div>`).join('')}</dl>`:'';
  const facts=view.facts?.length?`<div class="m26-client-content-facts">${view.facts.map((item)=>`<span>${escapeHtml(item)}</span>`).join('')}</div>`:'';
  const sections=view.sections?.length?`<div class="m26-client-content-sections">${view.sections.map((section)=>section.items?.length?`<section><h4>${escapeHtml(section.title)}</h4><ol>${section.items.map((entry)=>`<li><strong>${escapeHtml(entry.title)}</strong>${entry.detail?`<span>${escapeHtml(entry.detail)}</span>`:''}</li>`).join('')}</ol></section>`:`<section><h4>${escapeHtml(section.title)}</h4><p>${escapeHtml(section.text)}</p></section>`).join('')}</div>`:'';
  const details=(sections||facts)
    ?preview
      ?`<div class="m26-client-content-preview-detail">${facts}${sections}</div>`
      :`<details class="m26-client-content-details"><summary>${escapeHtml(view.actionLabel||'Consultar detalles')}</summary>${facts}${sections}</details>`
    :'';
  const date=view.dateRange?`<p class="m26-client-content-date">${escapeHtml(view.dateRange)}</p>`:'';
  const summary=`<p class="m26-client-content-summary">${escapeHtml(view.summary||'Contenido preparado por tu entrenador.')}</p>`;
  return view.entity==='report'?`${date}${reportFacts}${summary}${details}`:`${summary}${date}${details}`;
}
function clientContentCard(item,entity,{canStartSession=true}={}){
  const view=item.clientContent||{};
  const executable=entity==='session'&&item?.canClientStart===true;
  const sessionAction=entity!=='session'?'':!canStartSession
    ?'<p class="m26-client-session-guidance" role="status">Entrenamiento en pausa. Puedes consultar esta sesión, pero no iniciarla todavía.</p>'
    :executable
      ?`<button type="button" class="m26-primary-action m26-client-session-action" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(item.id)}">Comenzar esta sesión</button>`
      :['coach_led','live_online'].includes(item?.deliveryOwnership)||item?.deliveryModality==='presencial'
        ?'<p class="m26-client-session-guidance">Sesión dirigida por tu Coach. Puedes consultar la información, pero el registro lo realiza el entrenador.</p>'
        :item?.sessionStatus==='en_curso'
          ?'<p class="m26-client-session-guidance" role="status">Esta sesión ya se ha iniciado. Recupera el entrenamiento activo desde el apartado Sesiones.</p>'
          :item?.canClientExecute===true
            ?'<p class="m26-client-session-guidance" role="status">Sesión publicada, pendiente de habilitación. Podrás iniciarla cuando tu Coach confirme que está disponible.</p>'
            :'<p class="m26-client-session-guidance">Sesión en preparación. Tu Coach revisará los ejercicios antes de habilitarla.</p>';
  const reportAction=entity==='report'&&view.reportDocument
    ?`<div class="m26-inline-actions"><button type="button" class="m26-primary-action m26-report-document-open" data-workflow-action="open-published-evolution-report" data-entity-id="${escapeHtml(item.id)}">Leer informe A4</button><p class="m26-report-document-note">Consulta el informe publicado. El PDF oficial, si ha sido emitido, está disponible por separado.</p><button type="button" data-workflow-action="open-issued-evolution-pdf" data-entity-id="${escapeHtml(item.id)}">Abrir último PDF oficial</button><button type="button" data-workflow-action="show-issued-evolution-history" data-entity-id="${escapeHtml(item.id)}">Ver versiones</button><div data-m44-pdf-history aria-live="polite" class="m26-wide"></div></div>`
    :'';
  return `<article class="m26-client-content-card" ${entity==='report'?'data-m44-pdf-card':''} data-client-content="${escapeHtml(entity)}" data-client-session-executable="${executable?'true':'false'}"><div><p class="m26-eyebrow">${escapeHtml(view.eyebrow||'IBERFIT')}</p><h3>${escapeHtml(view.title||item.title||'Contenido IBERFIT')}</h3>${clientContentBody(view)}</div>${sessionAction}${reportAction}</article>`;
}
function publicationCard(item,entity,{finder=false}={}){
  const actions=item?.publication?.actions||[];
  const previewLabel=entity==='report'?'Revisar vista previa del informe':'Así lo verá el cliente · ver vista previa';
  const preview=`<details class="m26-publication-preview" data-publication-preview-details><summary>${previewLabel}</summary><div class="m26-publication-preview-content"><p class="m26-eyebrow">Contenido completo que recibirá el cliente</p><h4>${escapeHtml(item.clientContent?.title||item.title||'Contenido IBERFIT')}</h4>${clientContentBody(item.clientContent,{preview:true})}</div></details>`;
  const preferredAction=actions.find((action)=>action.action==='publish')||actions.find((action)=>action.action==='approve')||actions[0]||null;
  // A published Coach session must have an immediately recognisable safe
  // removal affordance. It withdraws the plan; it never deletes confirmed history.
  const canWithdrawSession=entity==='session'&&actions.some(action=>action.action==='withdraw');
  const controlsTitle=canWithdrawSession?'Gestionar publicación · Quitar esta sesión de la planificación · conservar historial'
    :`Gestionar publicación${preferredAction?` · ${preferredAction.label}`:''}`;
  const publicationActions=canWithdrawSession?actions.filter(action=>action.action!=='withdraw'):actions;
  const controls=publicationActions.length?`<details class="m26-publication-actions"><summary>${escapeHtml(controlsTitle)}</summary><div class="m26-stack">${publicationActions.map((action)=>publicationActionControl(action,entity,item)).join('')}</div></details>`:'';
  // The Coach must be able to find removal from the session itself, without
  // navigating nested publication settings. Reuse the EXACT guarded
  // SESION_CANCELAR action; never issue a raw DELETE or remove confirmed logs.
  const withdrawal=canWithdrawSession
    ?`<details class="m26-publication-actions m26-coach-session-remove" data-coach-session-remove>
      <summary>Eliminar entrenamiento del plan</summary>
      <div class="m26-stack"><p class="m26-eyebrow">Gestionar publicación</p><p class="m26-field-help">Retira la sesión de la planificación activa sin borrar el historial ni las ejecuciones confirmadas. Antes de retirarla, finaliza o cancela cualquier entrenamiento en curso.</p>
        ${publicationActionControl({...actions.find(action=>action.action==='withdraw'),label:'Confirmar retirada del plan'},entity,item)}
      </div></details>`
    :'';
  const issued=entity==='report'&&String(item.statusRaw||'').toLowerCase()==='publicado'
    ?`<div class="m26-inline-actions"><button type="button" data-workflow-action="issue-evolution-pdf" data-entity-id="${escapeHtml(item.id||'')}">Emitir y archivar PDF para el Cliente</button></div>`
    :'';
  const pdfHistory=entity==='report'
    ?`<section class="m26-pdf-history" aria-label="Versiones de informes emitidos"><button type="button" data-workflow-action="show-issued-evolution-history" data-entity-id="${escapeHtml(item.id||'')}">Consultar versiones PDF</button><div data-m44-pdf-history aria-live="polite"></div></section>`
    :'';
  const reuse=entity==='session'?`<div class="m26-inline-actions"><button type="button" data-workflow-action="reuse-session" data-entity-id="${escapeHtml(item.id||'')}">Reutilizar como borrador</button><small>Crea una copia independiente; la sesión original permanece intacta.</small>${item.publication?.status==='published'&&item.publication.visibleToClient!==false&&Array.isArray(item.body?.blocks)&&item.body.blocks.length&&['published','publicado','publicada'].includes(String(item.statusRaw||'').toLowerCase())?`<button type="button" data-workflow-action="download-session-pdf" data-entity-id="${escapeHtml(item.id||'')}">Descargar sesión en PDF</button><small>Incluye las indicaciones previstas. Revisa el PDF antes de compartirlo.</small>`:''}</div>`:'';
  return `<article class="m26-publication-card" ${entity==='report'?'data-m44-pdf-card':''} data-publication-card${finder?` data-plan-finder-record data-plan-finder-state="${escapeHtml(item.publication?.status||"unknown")}" data-plan-finder-date="${escapeHtml(item.scheduledDateAt||item.date||item.clientContent?.dateRange||"")}"`:""}><div class="m26-publication-card-main"><div><p class="m26-eyebrow">${escapeHtml(item.plannedDateLabel||item.dateLabel||'IBERFIT')}</p><h3>${escapeHtml(item.title||'Contenido IBERFIT')}</h3><p>${escapeHtml(publicationVisibilityCopy(item))}</p></div>${badge(item.publication?.statusLabel||item.status||'Sin estado',publicationTone(item.publication?.status))}</div>${preview}${reuse}${issued}${pdfHistory}${controls}${withdrawal}</article>`;
}

/* SIGNATURE Coach · A visible working set, then all previous sessions grouped
 * into native disclosures. The full data and its actions remain in the DOM.
 * Never reorder sessions, modify publication state or hide Client/Admin. */
export const COACH_PLANNING_FOCUS_SESSIONS=2;
export const COACH_PLANNING_VISIBLE_SESSIONS=6;
export const COACH_PLANNING_ARCHIVE_GROUP=18;
export function renderCoachPlanningSessionsProgressive(items=[],entity='session'){
  if(!['planning','session'].includes(entity))throw new Error('COACH_PLANNING_ENTITY_INVALID');
  // Withdrawn sessions are not active prescriptions. Keep their complete
  // records and reuse actions under a separate history disclosure, rather
  // than leaving an "eliminated" workout in the working list.
  const retired=entity==='session'
    ?items.filter(item=>['withdrawn','archived'].includes(item?.publication?.status))
    :[];
  const active=retired.length
    ?items.filter(item=>!['withdrawn','archived'].includes(item?.publication?.status))
    :items;
  const visible=active.slice(0,COACH_PLANNING_VISIBLE_SESSIONS)
    .map((item,index)=>{
      const card=publicationCard(item,entity,{finder:true});
      if(index<COACH_PLANNING_FOCUS_SESSIONS)return card;
      return `<details class="m26-coach-planning-compact" data-coach-planning-compact>
        <summary><span class="m26-coach-planning-compact-title"><small>${escapeHtml(item.plannedDateLabel||item.dateLabel||'IBERFIT')}</small><strong>${escapeHtml(item.title||'Contenido IBERFIT')}</strong></span>
          <span class="m26-coach-planning-compact-meta">${badge(item.publication?.statusLabel||item.status||'Sin estado',publicationTone(item.publication?.status))}<span aria-hidden="true">+</span></span>
        </summary>${card}
      </details>`;
    }).join('');
  const remaining=active.slice(COACH_PLANNING_VISIBLE_SESSIONS);
  if(!remaining.length&&!retired.length)return `<div class="m26-stack" data-plan-finder-scope>${renderCoachPlanFinder(entity,items.length)}${visible}</div>`;
  const groups=[];
  const noun=entity==='planning'?'ciclos':'sesiones';
  const groupNoun=entity==='planning'?'Ciclos':'Sesiones';
  for(let offset=0;offset<remaining.length;offset+=COACH_PLANNING_ARCHIVE_GROUP){
    const slice=remaining.slice(offset,offset+COACH_PLANNING_ARCHIVE_GROUP);
    const from=COACH_PLANNING_VISIBLE_SESSIONS+offset+1;
    const to=from+slice.length-1;
    groups.push(`<details class="m26-coach-planning-batch" data-coach-planning-batch data-coach-archive-size="${slice.length}">
      <summary>${groupNoun} ${from}–${to}<span aria-hidden="true">+</span></summary>
      <div class="m26-stack" data-coach-planning-content></div>
      <template data-coach-planning-template>${slice.map(item=>publicationCard(item,entity,{finder:true})).join('')}</template>
    </details>`);
  }
  const archive=remaining.length?`<details class="m26-coach-planning-archive" data-coach-planning-archive>
      <summary><span><strong>Consultar ${entity==='planning'?'otros':'otras'} ${remaining.length} ${noun}</strong>
        <small>Historial completo, dividido en grupos. Todas las acciones siguen disponibles.</small></span>
        <span aria-hidden="true">+</span></summary>
      <div class="m26-coach-planning-archive-groups">${groups.join('')}</div>
    </details>`:'';
  const retiredGroups=[];
  for(let offset=0;offset<retired.length;offset+=COACH_PLANNING_ARCHIVE_GROUP){
    const slice=retired.slice(offset,offset+COACH_PLANNING_ARCHIVE_GROUP);
    retiredGroups.push(`<details class="m26-coach-planning-batch" data-coach-planning-batch data-coach-archive-size="${slice.length}">
      <summary>Retirados ${offset+1}–${offset+slice.length}<span aria-hidden="true">+</span></summary>
      <div class="m26-stack" data-coach-planning-content></div>
      <template data-coach-planning-template>${slice.map(item=>publicationCard(item,entity,{finder:true})).join('')}</template>
    </details>`);
  }
  const retiredHistory=retired.length?`<details class="m26-coach-planning-archive" data-coach-planning-retired>
      <summary><span><strong>Historial de entrenamientos retirados (${retired.length})</strong>
        <small>Fuera del plan activo. Se conservan las ejecuciones y el contexto para consulta y reutilización.</small></span><span aria-hidden="true">+</span></summary>
      <div class="m26-coach-planning-archive-groups">${retiredGroups.join('')}</div>
    </details>`:'';
  const empty=active.length?'':'<p class="m26-field-help" data-coach-planning-no-active>Sin entrenamientos activos en este plan. Los retirados siguen disponibles en el historial.</p>';
  return `<div class="m26-stack m26-coach-planning-progressive" data-coach-planning-progressive data-coach-planning-entity="${entity}" data-coach-planning-total="${items.length}" data-plan-finder-scope>
    ${renderCoachPlanFinder(entity,items.length)}${visible}${empty}${archive}${retiredHistory}
  </div>`;
}
// Inert HTML templates keep hundreds of historical publication controls out of
// the active DOM until a Coach explicitly opens their batch. Native <details>
// continues to work with keyboard, touch and screen readers; the existing
// delegated publication actions attach when the exact original cards mount.
// No history, metadata, authorization or server operation is discarded.

function publicationList(items,entity,emptyTitle,{clientView=false,canStartSession=true,coachPlanning=false}={}){
  if(!items?.length)return emptyState(emptyTitle,clientView
    ?'Tu entrenador añadirá aquí el contenido cuando esté listo para ti.'
    :'No hay contenido dentro del alcance seleccionado.');
  if(coachPlanning&&!clientView&&['session','planning'].includes(entity))
    return renderCoachPlanningSessionsProgressive(items,entity);
  return `<div class="m26-stack">${items.map(item=>clientView
    ?clientContentCard(item,entity,{canStartSession})
    :publicationCard(item,entity)).join('')}</div>`;
}
function selectedOption(value, expected) {
  return value === expected ? ' selected' : '';
}

function iriDomainState(label, complete, score=null) {
  const hasScore=score!==null&&score!==undefined&&score!==''&&Number.isFinite(Number(score));
  const scoreText=hasScore?`${Number(score).toFixed(1)}/10`:complete?'Registrado':'Sin registro';
  return `<article class="m26-domain-status"><span>${escapeHtml(label)}</span>${badge(scoreText, hasScore||complete ? 'success' : 'neutral')}</article>`;
}

function decisionExcerpt(value,max=420){
  const text=String(value||'').replace(/\s+/gu,' ').trim();
  if(text.length<=max)return text;
  const slice=text.slice(0,Math.max(0,max-1));
  const lastSpace=slice.lastIndexOf(' ');
  return `${slice.slice(0,lastSpace>max*.6?lastSpace:slice.length).trim()}…`;
}
function iriDecisionChangeCopy(entry={}){
  const changes=entry.changes||{};
  const parts=[];
  if(changes.prioritiesAdded?.length)parts.push(`Prioridades añadidas: ${changes.prioritiesAdded.join(' · ')}`);
  if(changes.prioritiesRemoved?.length)parts.push(`Prioridades retiradas: ${changes.prioritiesRemoved.join(' · ')}`);
  if(changes.priorityDetailsChanged)parts.push('Detalle de prioridades actualizado');
  if(changes.planChanged)parts.push('Plan acordado actualizado');
  if(changes.implicationsChanged)parts.push('Implicación para el entrenamiento actualizada');
  if(changes.frequencyChanged)parts.push('Frecuencia revisada');
  if(changes.reevaluationChanged)parts.push('Próxima reevaluación revisada');
  return parts.join(' · ');
}
function iriPriorityDomainLabel(value){
  return ({general:'General',composition:'Composición corporal',mobility:'Movimiento y movilidad',strength:'Fuerza',cardio:'Cardio',recovery:'Recuperación / contexto',adherence:'Adherencia',other:'Otro'})[String(value||'').toLowerCase()]||'General';
}
function iriPriorityStatusLabel(value){
  return ({active:'Activa',maintain:'Mantener',completed:'Completada',paused:'En pausa'})[String(value||'').toLowerCase()]||'Activa';
}
function iriDecisionPriorities(entry={}){
  const records=Array.isArray(entry.priorityRecords)?entry.priorityRecords.filter((item)=>item?.label).slice(0,4):[];
  if(records.length)return `<div class="m26-stack">${records.map((item)=>`<article class="m26-panel m26-panel-soft"><div class="m26-panel-heading"><div><p class="m26-eyebrow">${escapeHtml(iriPriorityDomainLabel(item.domain))}</p><h4>${escapeHtml(item.label)}</h4></div>${badge(iriPriorityStatusLabel(item.status),item.status==='completed'?'success':item.status==='paused'?'warning':'neutral')}</div>${item.rationale?`<p><strong>Motivo:</strong> ${escapeHtml(decisionExcerpt(item.rationale,300))}</p>`:''}${item.target?`<p><strong>Objetivo:</strong> ${escapeHtml(decisionExcerpt(item.target,260))}</p>`:''}${item.strategy?`<p><strong>Estrategia:</strong> ${escapeHtml(decisionExcerpt(item.strategy,360))}</p>`:''}${item.reviewDate?`<p><strong>Revisión:</strong> ${escapeHtml(item.reviewDate)}</p>`:''}</article>`).join('')}</div>`;
  return Array.isArray(entry.priorities)&&entry.priorities.length
    ?`<ul>${entry.priorities.slice(0,4).map((item)=>`<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    :'<p>Sin prioridades registradas.</p>';
}
function iriDecisionLogPanel(log={}){
  const entries=Array.isArray(log.entries)?log.entries.slice(-1):[];
  const content=entries.length
    ?`<div class="m26-stack">${entries.map((entry)=>{
        const priorities=iriDecisionPriorities(entry);
        const changeCopy=iriDecisionChangeCopy(entry);
        return `<article class="m26-list-card m26-iri-decision-entry">
          <div>
            <p class="m26-eyebrow">${escapeHtml(entry.assessmentDate||'Sin fecha')} · ${escapeHtml(entry.label||'Decisión IRI')}</p>
            <h3>Prioridades</h3>
            ${priorities}
            ${entry.trainingImplications?`<p><strong>Implicación para el entrenamiento:</strong> ${escapeHtml(decisionExcerpt(entry.trainingImplications))}</p>`:''}
            ${entry.initialPlan?`<p><strong>Plan acordado:</strong> ${escapeHtml(decisionExcerpt(entry.initialPlan))}</p>`:''}
            <p><strong>Frecuencia:</strong> ${escapeHtml(entry.recommendedFrequency||'Sin registro')} · <strong>Próxima reevaluación:</strong> ${escapeHtml(entry.reevaluationDate||'Por definir')}</p>
            ${changeCopy?`<small>${escapeHtml(changeCopy)}</small>`:''}
          </div>
          ${badge(entry.label||'Decisión IRI',entry.changes?.changed?'pending':'neutral')}
        </article>`;
      }).join('')}</div>`
    :emptyState('Sin decisiones confirmadas','Revisión del Coach obligatoria');
  return `<section class="m26-panel m26-panel-soft m26-iri-decision-log" data-iri-decision-log>
    <div class="m26-panel-heading"><div><p class="m26-eyebrow">Decisión inicial</p><h2>Qué se decidió y por qué</h2><p>Contexto IRI confirmado</p></div>${badge(Number(log.count||0)===1?'1 decisión':`${Number(log.count||0)} decisiones`,'neutral')}</div>
    ${content}
  </section>`;
}

function requiredLabel(labelText,required){return `${escapeHtml(labelText)}${required?' <span class="m26-required" aria-hidden="true">*</span>':''}`;}
function iriInput(labelText,name,{type='text',value='',min=null,max=null,step=null,required=false,wide=false,help='',readonly=false}={}){
  const attributes=[`name="${escapeHtml(name)}"`,`type="${escapeHtml(type)}"`,min!==null?`min="${escapeHtml(min)}"`:'',max!==null?`max="${escapeHtml(max)}"`:'',step!==null?`step="${escapeHtml(step)}"`:'',required?'required aria-required="true"':'',readonly?'readonly':''].filter(Boolean).join(' ');
  return `<label${wide?' class="m26-wide"':''}>${requiredLabel(labelText,required)}<input ${attributes} value="${escapeHtml(value)}">${help?`<small>${escapeHtml(help)}</small>`:''}</label>`;
}
function iriTextarea(labelText,name,{wide=true,max=1200,placeholder='',required=false,value=''}={}){return `<label${wide?' class="m26-wide"':''}>${requiredLabel(labelText,required)}<textarea name="${escapeHtml(name)}" maxlength="${max}" placeholder="${escapeHtml(placeholder)}"${required?' required aria-required="true"':''}>${escapeHtml(Array.isArray(value)?value.join(', '):value)}</textarea></label>`;}
function iriSelect(labelText,name,options,{value='',wide=false,required=false}={}){return `<label${wide?' class="m26-wide"':''}>${requiredLabel(labelText,required)}<select name="${escapeHtml(name)}"${required?' required aria-required="true"':''}>${options.map(([key,labelText])=>`<option value="${escapeHtml(key)}"${key===value?' selected':''}>${escapeHtml(labelText)}</option>`).join('')}</select></label>`;}
function iriFieldSection(kicker,title,copy=''){
  return `<div class="m26-wide m26-iri-field-section-heading"><span>${escapeHtml(kicker)}</span><div><strong>${escapeHtml(title)}</strong>${copy?`<small>${escapeHtml(copy)}</small>`:''}</div></div>`;
}
function iriMeasureFlow(items=[]){
  return `<ol class="m26-iri-measure-flow" aria-label="Secuencia de medición">${items.map((item,index)=>`<li><span>${index+1}</span><strong>${escapeHtml(item)}</strong></li>`).join('')}</ol>`;
}
function iriStructuredPriorityEditor(){
  const domains=[['general','General'],['composition','Composición corporal'],['mobility','Movimiento y movilidad'],['strength','Fuerza'],['cardio','Cardio'],['recovery','Recuperación / contexto'],['adherence','Adherencia'],['other','Otro']];
  const statuses=[['active','Activa'],['maintain','Mantener'],['completed','Completada'],['paused','En pausa']];
  return `<section class="m26-wide m26-panel m26-panel-soft" data-iri-structured-priorities><div class="m26-panel-heading"><div><p class="m26-eyebrow">Decisión IRI</p><h4>Prioridades estructuradas</h4><p>Enriquece hasta las cuatro primeras prioridades escritas arriba. Los campos vacíos permanecen vacíos: IBERFIT no inventa motivos, objetivos ni estrategias.</p></div></div><div class="m26-test-cards">${[1,2,3,4].map((slot)=>`<section><h4>Prioridad ${slot}</h4><div class="m26-field-grid">${iriSelect('Dominio',`priority${slot}Domain`,domains)}${iriSelect('Estado',`priority${slot}Status`,statuses)}${iriTextarea('Motivo',`priority${slot}Rationale`,{max:600})}${iriTextarea('Objetivo medible',`priority${slot}Target`,{max:400})}${iriTextarea('Estrategia',`priority${slot}Strategy`,{max:800})}${iriInput('Fecha de revisión',`priority${slot}ReviewDate`,{type:'date'})}</div></section>`).join('')}</div></section>`;
}
function iriSegmentalEditor(body={}){
  const labels={muscleKg:'Masa muscular (kg)',fatKg:'Masa grasa (kg)',muscleReferencePercent:'Músculo · referencia del equipo (%)',fatReferencePercent:'Grasa · referencia del equipo (%)'};
  return `<details class="m26-wide m26-panel m26-panel-soft" data-iri-segmental><summary>Distribución corporal segmental · opcional</summary><p>Transcribe únicamente los valores del informe del equipo. Los porcentajes son referencias del equipo, no porcentajes del peso corporal. Deja vacíos los datos no medidos.</p>${SEGMENTAL_REGIONS.map(([region,label])=>`<fieldset><legend>${escapeHtml(label)}</legend><div class="m26-field-grid">${SEGMENTAL_FIELDS.map(field=>iriInput(labels[field],segmentalFieldName(region,field),{type:'number',min:0,max:field.endsWith('Kg')?350:1000,step:.1,value:body.segmental?.[region]?.[field]??''})).join('')}</div></fieldset>`).join('')}</details>`;
}
function iriStep(index,key,title,copy,content){return `<section class="m26-iri-step${index===0?' is-active':''}" data-iri-step="${escapeHtml(key)}" data-iri-stage-number="${index+1}" aria-labelledby="iri-step-title-${index}"${index===0?'':' hidden'}><div class="m26-form-section-title m26-iri-stage-heading"><span>${index+1}</span><div><small>Etapa ${index+1} de 8</small><h3 id="iri-step-title-${index}" tabindex="-1">${escapeHtml(title)}</h3><p>${escapeHtml(copy)}</p></div></div>${content}<div class="m26-step-validation" data-iri-step-validation="${escapeHtml(key)}" role="status" aria-live="polite"></div></section>`;}
function trialInputs(prefix,labelText,{min=0,max=30}={}){return `<fieldset class="m26-trials"><legend>${escapeHtml(labelText)}</legend><div>${[1,2,3].map((index)=>iriInput(`Intento ${index}`,`${prefix}${index}`,{type:'number',min,max,step:.1})).join('')}</div></fieldset>`;}
function protocolList(title,items){return `<section class="m26-protocol-section"><h4>${escapeHtml(title)}</h4><ul>${(items||[]).map((item)=>`<li>${escapeHtml(item)}</li>`).join('')}</ul></section>`;}
function protocolVisualFrame(title,kind,final=false){
  const stroke='#e3c878',ink='#f8f0dc',muted='#8fae9e';
  const floor=`<line x1="12" y1="92" x2="148" y2="92" stroke="${muted}" stroke-width="2"/>`;
  const person=(x,y,pose='stand')=>pose==='seat'?`<circle cx="${x}" cy="${y-36}" r="7" fill="none" stroke="${ink}" stroke-width="3"/><path d="M${x} ${y-29} L${x} ${y-6} L${x+22} ${y-6} M${x} ${y-18} L${x+19} ${y-12} M${x+22} ${y-6} L${x+22} ${y+14}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`:`<circle cx="${x}" cy="${y-52}" r="7" fill="none" stroke="${ink}" stroke-width="3"/><path d="M${x} ${y-45} L${x} ${y-16} M${x} ${y-34} L${x-14} ${y-18} M${x} ${y-34} L${x+14} ${y-18} M${x} ${y-16} L${x-12} ${y+8} M${x} ${y-16} L${x+12} ${y+8}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  let drawing='';
  if(kind==='wall-lunge')drawing=`${floor}<line x1="125" y1="18" x2="125" y2="92" stroke="${stroke}" stroke-width="4"/>${person(final?88:103,84)}<path d="M${final?88:103} 50 Q${final?112:111} 58 125 62" fill="none" stroke="${stroke}" stroke-width="4"/>`;
  else if(kind==='seated-reach')drawing=`${floor}<rect x="108" y="65" width="28" height="27" rx="3" fill="none" stroke="${stroke}" stroke-width="3"/>${person(52,78,'seat')}<path d="M52 60 L${final?116:88} 60" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='supine-leg')drawing=`<line x1="18" y1="70" x2="142" y2="70" stroke="${muted}" stroke-width="5"/><circle cx="48" cy="55" r="7" fill="none" stroke="${ink}" stroke-width="3"/><path d="M55 58 L92 62 L${final?126:110} ${final?82:45} M82 61 L68 38" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='hip-rotation')drawing=`${floor}${person(78,78,'seat')}<path d="M78 72 Q${final?45:62} 82 ${final?38:54} 91 M78 72 Q${final?112:95} 82 ${final?120:102} 91" fill="none" stroke="${stroke}" stroke-width="4"/>`;
  else if(kind==='squat')drawing=`${floor}${final?`<circle cx="78" cy="36" r="7" fill="none" stroke="${ink}" stroke-width="3"/><path d="M78 43 L66 64 L91 69 M66 64 L49 90 M91 69 L110 90 M70 52 L48 55 M86 52 L111 48" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`:`${person(78,84)}<line x1="112" y1="28" x2="112" y2="92" stroke="${stroke}" stroke-width="4"/>`}`;
  else if(kind==='chair-stand')drawing=`${floor}<path d="M45 60 L45 92 M45 72 L70 72 L70 92" fill="none" stroke="${stroke}" stroke-width="4"/>${final?person(92,84):person(63,78,'seat')}`;
  else if(kind==='push')drawing=`${floor}<circle cx="${final?38:42}" cy="${final?66:52}" r="6" fill="none" stroke="${ink}" stroke-width="3"/><path d="M${final?44:48} ${final?68:55} L118 ${final?74:70} L136 90 M65 ${final?70:58} L${final?58:72} 90 M112 ${final?74:68} L105 90" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='trx-row')drawing=`${floor}<line x1="132" y1="18" x2="132" y2="92" stroke="${stroke}" stroke-width="4"/><path d="M132 26 L${final?91:70} 48 M132 26 L${final?91:70} 52" stroke="${stroke}" stroke-width="2"/><circle cx="${final?82:61}" cy="${final?42:46}" r="6" fill="none" stroke="${ink}" stroke-width="3"/><path d="M${final?82:61} ${final?49:53} L${final?68:48} 78 L42 91 M${final?75:55} 62 L${final?91:70} 50" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='plank')drawing=`${floor}<circle cx="38" cy="${final?64:58}" r="6" fill="none" stroke="${ink}" stroke-width="3"/><path d="M44 ${final?66:61} L118 ${final?72:70} L137 90 M62 ${final?68:63} L55 90" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='posterior-chain')drawing=`<path d="M25 70 L85 70 L85 92" fill="none" stroke="${muted}" stroke-width="5"/><circle cx="${final?116:88}" cy="${final?44:58}" r="6" fill="none" stroke="${ink}" stroke-width="3"/><path d="M82 68 L${final?110:95} ${final?50:61} L${final?138:125} ${final?44:60}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`;
  else if(kind==='treadmill')drawing=`${floor}<path d="M18 82 L141 82 L128 96 L31 96 Z" fill="none" stroke="${stroke}" stroke-width="4"/><circle cx="82" cy="30" r="7" fill="none" stroke="${ink}" stroke-width="3"/><path d="M82 37 L76 58 L98 69 M77 47 L59 62 M76 58 L55 81 M98 69 L118 81" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/><path d="M26 75 L132 75" stroke="${muted}" stroke-width="2" stroke-dasharray="7 5"/>`;
  else if(kind==='step-test')drawing=`${floor}<rect x="92" y="62" width="45" height="30" rx="2" fill="none" stroke="${stroke}" stroke-width="4"/>${person(final?100:58,84)}<path d="M${final?100:58} 68 L${final?112:83} ${final?62:90}" stroke="${stroke}" stroke-width="4"/>`;
  else drawing=`${floor}${person(78,84)}<rect x="104" y="30" width="28" height="40" rx="4" fill="none" stroke="${stroke}" stroke-width="3"/>`;
  return `<figure class="m26-protocol-frame"><svg viewBox="0 0 160 110" role="img" aria-label="${escapeHtml(title)}"><rect width="160" height="110" rx="12" fill="#0b2a1e"/>${drawing}<text x="10" y="14" fill="${stroke}" font-size="8" font-family="system-ui">${escapeHtml(title)}</text></svg><figcaption>${escapeHtml(title)}</figcaption></figure>`;
}
function protocolMetaFields(protocol){
  const existingVariants=new Set(['bodyCompositionMethod','pushVariant','posteriorChainProtocol','cardioProtocol']);
  const existingValidity=new Set(['chairStandValid','squat60Valid','pushValid','trxValid','cardioValid']);
  const existingStopReasons=new Set(['cardioStopReason']);
  const variant=existingVariants.has(protocol.form.variant)?'':iriSelect('Variante exacta',protocol.form.variant,protocol.variants.map((item)=>[item.id,item.label]),{value:protocol.defaultVariant});
  const valid=existingValidity.has(protocol.form.valid)?'':`<label class="m26-consent"><input type="checkbox" name="${escapeHtml(protocol.form.valid)}"> Ejecución válida <small>IBERFIT decide por separado si admite baremo externo.</small></label>`;
  const stop=existingStopReasons.has(protocol.form.stop)?'':iriTextarea('Motivo de suspensión o finalización',protocol.form.stop,{value:''});
  return `<fieldset class="m26-protocol-record"><legend>Trazabilidad del registro</legend><div class="m26-field-grid">${variant}${iriTextarea('Configuración exacta',protocol.form.configuration,{value:'',placeholder:'Material, altura, superficie, calzado, apoyos y cualquier ajuste que deba repetirse.'})}${valid}${iriTextarea('Motivo de adaptación',protocol.form.adaptation,{value:'',placeholder:'Déjalo vacío cuando se aplique el protocolo estándar sin cambios.'})}${stop}</div><p>Se guardarán automáticamente: nombre exacto, área, lado, fecha y versión <strong>${escapeHtml(protocol.version)}</strong>.</p></fieldset>`;
}
function protocolGuide(protocol,{includeMeta=true}={}){
  const visual=protocol.visual||{};
  const accessibleName=protocol.id==='chair-stand-30s'?'Silla 30 segundos':protocol.name;
  return `<details class="m26-protocol-card" data-iri-protocol="${escapeHtml(protocol.id)}"><summary aria-label="${escapeHtml(accessibleName)} · ver protocolo"><span><small>${escapeHtml(protocol.area)}</small><strong>${escapeHtml(protocol.name)}</strong><em>${escapeHtml(protocol.summary)}</em></span><b>Ver protocolo</b></summary><div class="m26-protocol-sheet"><header><div><p class="m26-eyebrow">Protocolo técnico · ${escapeHtml(protocol.version)}</p><h3>${escapeHtml(protocol.name)}</h3><p>${escapeHtml(protocol.summary)}</p></div><button type="button" data-iri-register-target="${escapeHtml(protocol.form.target)}">Registrar resultado</button></header><div class="m26-protocol-purpose"><article><span>Qué evalúa</span><p>${escapeHtml(protocol.evaluates)}</p></article><article><span>Qué no permite diagnosticar</span><p>${escapeHtml(protocol.doesNotDiagnose)}</p></article></div><details class="m26-protocol-demo"><summary>Ver demostración</summary><div class="m26-protocol-frames" aria-label="Secuencia técnica animada de ${escapeHtml(protocol.name)}">${protocolVisualFrame(visual.start||'Posición inicial',visual.kind,false)}<span class="m26-protocol-motion" aria-hidden="true"><i></i><b>→</b><small>secuencia</small></span>${protocolVisualFrame(visual.finish||'Posición final',visual.kind,true)}</div><div class="m26-protocol-validity"><p><strong>✓ Válido:</strong> ${escapeHtml(visual.validCue||'Se mantiene la configuración definida.')}</p><p><strong>✕ Inválido:</strong> ${escapeHtml(visual.invalidCue||'Se modifica la configuración o se pierde el criterio técnico.')}</p></div><small>Esquema técnico propio de IBERFIT. No se utiliza una fotografía o vídeo genérico. Un vídeo solo se incorporará cuando corresponda exactamente a esta versión del protocolo.</small></details><div class="m26-protocol-sections">${protocolList('Material y configuración',protocol.material)}${protocolList('Posición inicial',protocol.startPosition)}${protocolList('Cómo realizarla',protocol.steps)}${protocolList('Qué debe observar el Coach',protocol.observe)}${protocolList('Resultado válido',protocol.valid)}${protocolList('Errores que invalidan',protocol.invalid)}${protocolList('Cuándo detenerla',protocol.stop)}${protocolList('Qué debe registrarse',protocol.record)}${protocolList('Cómo se interpreta',protocol.interpretation)}</div>${includeMeta?protocolMetaFields(protocol):''}<button type="button" class="m26-primary-action m26-protocol-register" data-iri-register-target="${escapeHtml(protocol.form.target)}">Cerrar y registrar resultado</button></div></details>`;
}
function protocolGrid(step){const label=step==='fuerza'?'Protocolos de fuerza: tren inferior, empuje, Remo TRX y core':step==='movilidad'?'Protocolos de movilidad: Rodilla a pared y movilidad estructurada':`Protocolos de ${step}`;const protocols=iriProtocolsForStep(step).filter((protocol)=>protocol.id!=='legacy-iberfit-three-minute-step-adapted');return `<div class="m26-protocol-grid" data-iri-protocol-grid="${escapeHtml(step)}" aria-label="${escapeHtml(label)}">${protocols.map((protocol)=>protocolGuide(protocol,{includeMeta:step!=='cardio'})).join('')}</div>`;}

export function renderIriRoute(vm) {
  const noTrainingService=lacksTrainingSurface(vm.serviceKind);const current=vm.current||{};const summary=vm.currentSummary;const profile=vm.profile||{};const sourceProfile=vm.sourceProfile?.body&&typeof vm.sourceProfile.body==='object'?vm.sourceProfile.body:(vm.sourceProfile||{});const currentBody=current?.body&&typeof current.body==='object'?current.body:current;const personProfile=currentBody?.personProfile&&typeof currentBody.personProfile==='object'?currentBody.personProfile:{};const interview=currentBody?.interview&&typeof currentBody.interview==='object'?currentBody.interview:{};const seed=(...items)=>items.find((item)=>item!==undefined&&item!==null&&item!==''&&(!Array.isArray(item)||item.length))??'';const seedList=(...items)=>{const value=seed(...items);return Array.isArray(value)?value.join(', '):value;};const sexValue=seed(current.sexForNorms,current.sex_for_norms,personProfile.sexForNorms,sourceProfile.sexForNorms,profile.sexForNorms);const iriConfirmed=summary?.confirmed===false?false:Boolean(initialIriCompletionReceipt(current)||summary?.confirmed===true);
  const personContext=`<section class="m26-panel m26-panel-soft m26-iri-person m26-iri-context-strip">
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">${noTrainingService?'Evaluación IRI independiente':'Primera sesión · diagnóstico'}</p>
        <div class="m26-guidance-inline"><h2>${current.id?'Evaluación vinculada al expediente':'Evaluación todavía no preparada'}</h2>${renderGuidanceTrigger('iri',{label:'Ayuda sobre la evaluación IRI'})}</div>
        <p>La ficha del cliente es la fuente operativa. La evaluación confirmada conserva su fotografía diagnóstica; el seguimiento posterior permanece separado.</p>
      </div>
      ${current.id?badge('IRI vinculado','success'):badge('Falta entidad IRI remota','warning')}
    </div>
    <div class="m26-iri-context-glance">
      <span><small>Modalidad</small><strong>${escapeHtml(profile.modalityLabel||'Por definir')}</strong></span>
      <span><small>Objetivo</small><strong>${escapeHtml(seed(personProfile.primaryObjective,sourceProfile.primaryObjective,sourceProfile.objective,profile.primaryObjective)||'Por registrar')}</strong></span>
      <span><small>Evaluación</small><strong>${escapeHtml(String(current.assessmentDate||current.evaluatedAt||'').slice(0,10)||'Por fechar')}</strong></span>
      <span><small>Estado</small><strong>${escapeHtml(iriConfirmed?'Confirmada':'En preparación')}</strong></span>
    </div>
    <details class="m26-iri-context-details">
      <summary>Ver datos canónicos del expediente</summary>
      <div class="m26-field-grid">${field('Fecha de nacimiento',profile.birthDate)}${field('Sexo utilizado para baremos',profile.sexForNormsLabel)}${field('Correo',profile.email)}${field('Teléfono',profile.phone)}${field('Modalidad',profile.modalityLabel)}${field('Dirección',[profile.trainingAddress,profile.commune].filter(Boolean).join(' · '))}</div>
    </details>
  </section>`
  const steps=[];
  steps.push(iriStep(0,'perfil','Expediente y datos esenciales','Verifica los datos canónicos del expediente antes de las pruebas. Si los corriges aquí, se sincronizan al confirmar el IRI.',`<p class="m26-required-note"><strong>* Campos obligatorios.</strong> Los opcionales se indican expresamente.</p><div class="m26-field-grid">${iriFieldSection('Identidad','Quién estamos evaluando','Datos personales y baremos utilizados en esta evaluación.')}${iriInput('Fecha de evaluación','assessmentDate',{type:'date',value:String(current.assessmentDate||current.evaluatedAt||'').slice(0,10),required:true})}${iriInput('Fecha de nacimiento','birthDate',{type:'date',value:profile.birthDate||'',required:true})}${iriSelect('Sexo para baremos','sexForNorms',[['','Seleccionar'],['female','Mujer'],['male','Hombre']],{value:sexValue,required:true})}${iriInput('Identidad de género','genderIdentity',{value:seed(personProfile.genderIdentity,sourceProfile.genderIdentity,profile.genderIdentity)})}${iriInput('Pronombres','pronouns',{value:seed(personProfile.pronouns,sourceProfile.pronouns,profile.pronouns)})}${iriInput('Correo electrónico','email',{type:'email',value:profile.email||'',required:true})}${iriInput('Teléfono','phone',{value:profile.phone||'',required:true})}${iriSelect('Canal preferido','preferredContactChannel',[['WhatsApp','WhatsApp'],['Correo electrónico','Correo electrónico'],['Teléfono','Teléfono']],{value:seed(personProfile.preferredContactChannel,sourceProfile.preferredContactChannel,profile.preferredContactChannel,'WhatsApp')})}${iriInput('Horario de contacto','preferredContactTime',{value:seed(personProfile.preferredContactTime,sourceProfile.preferredContactTime,profile.preferredContactTime)})}${iriInput('Zona horaria','timezone',{value:seed(personProfile.timezone,sourceProfile.timezone,profile.timezone,'America/Santiago')})}${iriFieldSection('Servicio','Cómo se prestará el servicio',noTrainingService?'Sin servicio de entrenamiento activo no se exige frecuencia ni duración de entrenamiento.':'Datos operativos para la planificación posterior.')}${iriSelect('Modalidad','modality',[['presencial','Presencial'],['hibrido','Híbrido'],['online','Online']],{value:profile.modality||'presencial',required:true})}${iriInput('Frecuencia semanal','weeklyFrequency',{type:'number',min:1,max:14,value:profile.weeklyFrequency||(noTrainingService?'':2),required:!noTrainingService})}${iriInput('Duración habitual (min)','sessionDurationMinutes',{type:'number',min:20,max:240,value:profile.sessionDurationMinutes||(noTrainingService?'':60),required:!noTrainingService})}${iriFieldSection('Entorno','Dónde y con qué se entrenará','Registra la realidad de terreno para que el plan sea ejecutable.')}${iriInput('Comuna o sector','commune',{value:seed(personProfile.commune,sourceProfile.commune,profile.commune)})}${iriInput('Dirección de entrenamiento','trainingAddress',{value:seed(personProfile.trainingAddress,sourceProfile.trainingAddress,profile.trainingAddress),wide:true})}${iriInput('Tipo de lugar','locationType',{value:seed(personProfile.locationType,sourceProfile.locationType,profile.locationType)})}${iriInput('Horario preferido','preferredSchedule',{value:seed(personProfile.preferredSchedule,sourceProfile.preferredSchedule,profile.preferredSchedule)})}${iriTextarea('Instrucciones de acceso','accessInstructions',{value:seed(personProfile.accessInstructions,sourceProfile.accessInstructions,profile.accessInstructions)})}${iriTextarea('Material disponible','equipment',{placeholder:'TRX, mancuernas, banco, bandas…',value:seedList(personProfile.equipment,sourceProfile.equipment,sourceProfile.equipmentAvailable,profile.equipment)})}${iriFieldSection('Objetivos','Qué debe conseguir el proceso','El objetivo principal orienta la evaluación; los secundarios añaden contexto sin sustituirlo.')}${iriTextarea('Objetivo principal','primaryObjective',{max:600,required:true,value:seed(personProfile.primaryObjective,sourceProfile.primaryObjective,sourceProfile.objective,profile.primaryObjective)})}${iriTextarea('Objetivos secundarios','secondaryObjectives',{max:800,placeholder:'Separados por comas',value:seedList(personProfile.secondaryObjectives,sourceProfile.secondaryObjectives,profile.secondaryObjectives)})}${iriFieldSection('Contacto de apoyo','Información de seguridad','Datos de contacto disponibles si la situación lo requiere.')}${iriInput('Contacto de emergencia','emergencyContactName',{value:seed(personProfile.emergencyContactName,sourceProfile.emergencyContactName,profile.emergencyContactName)})}${iriInput('Relación','emergencyContactRelation',{value:seed(personProfile.emergencyContactRelation,sourceProfile.emergencyContactRelation,profile.emergencyContactRelation)})}${iriInput('Teléfono de emergencia','emergencyContactPhone',{value:seed(personProfile.emergencyContactPhone,sourceProfile.emergencyContactPhone,profile.emergencyContactPhone)})}</div>`));
  steps.push(iriStep(1,'entrevista','Entrevista y seguridad','Registra el contexto que condicionará la evaluación y la planificación.',`<div class="m26-field-grid">${iriFieldSection('Contexto','Experiencia y disponibilidad','Lo que condiciona la adherencia y la selección de pruebas.')}${iriSelect('Experiencia de entrenamiento','trainingExperience',[['','Seleccionar'],['Inicial','Inicial'],['Intermedia','Intermedia'],['Avanzada','Avanzada']],{required:true,value:seed(interview.trainingExperience,currentBody.trainingExperience,sourceProfile.trainingExperience,sourceProfile.experienceLevel)})}${iriInput('Disponibilidad real','availability',{required:true,value:seed(interview.availability,currentBody.availability,sourceProfile.availability,sourceProfile.preferredSchedule,profile.preferredSchedule)})}${iriFieldSection('Estado actual','Cómo llega hoy','Sueño, estrés y energía contextualizan la sesión; no son diagnósticos.')}${iriInput('Sueño percibido (0–10)','sleepScore',{type:'number',min:0,max:10,step:.1,help:'0 = muy malo · 10 = excelente'})}${iriInput('Estrés percibido (0–10)','stressScore',{type:'number',min:0,max:10,step:.1,help:'0 = nada de estrés · 10 = estrés máximo'})}${iriInput('Energía percibida (0–10)','energyScore',{type:'number',min:0,max:10,step:.1,help:'0 = sin energía · 10 = energía máxima'})}${iriFieldSection('Historia','Qué debemos conocer antes de probar','Entrenamiento previo, preferencias, antecedentes y restricciones declaradas.')}${iriTextarea('Historial de entrenamiento','trainingHistory',{value:seed(interview.trainingHistory,currentBody.trainingHistory,sourceProfile.trainingHistory)})}${iriTextarea('Entrenamiento actual','currentTraining',{value:seed(interview.currentTraining,currentBody.currentTraining,sourceProfile.currentTraining)})}${iriTextarea('Preferencias','preferences',{value:seed(interview.preferences,currentBody.preferences,sourceProfile.preferences)})}${iriTextarea('Antecedentes declarados','healthHistory',{value:seed(interview.healthHistory,currentBody.healthHistory,sourceProfile.healthHistory)})}${iriTextarea('Restricciones o precauciones','restrictions',{value:seed(interview.restrictions,currentBody.restrictions,sourceProfile.restrictions)})}${iriTextarea('Dolor actual','currentPain',{value:seed(interview.currentPain,currentBody.currentPain,sourceProfile.currentPain,sourceProfile.pain)})}${iriTextarea('Observaciones del cribado','screeningNotes',{value:seed(interview.screeningNotes,currentBody.screeningNotes,sourceProfile.screeningNotes)})}${iriFieldSection('Consentimientos','Antes de empezar las pruebas','Confirma seguridad declarada y aceptación de la evaluación física.')}<label class="m26-wide m26-consent"><input type="checkbox" name="screeningAccepted" required> He comprobado que no existen síntomas actuales o condiciones declaradas que obliguen a aplazar las pruebas. Esta evaluación no sustituye una valoración clínica.</label><label class="m26-wide m26-consent"><input type="checkbox" name="physicalAssessmentConsent"> La persona ha aceptado realizar esta evaluación física IRI y comprende que no sustituye una valoración clínica.</label></div>`));
  steps.push(iriStep(2,'composicion','Bioimpedancia y composición corporal','Registra el método, el dispositivo y las condiciones. La bioimpedancia se usa como seguimiento descriptivo y no como puntuación.',`${protocolGrid('composicion')}<label class="m26-skip"><input type="checkbox" name="bodyCompositionSkipped"> No realizada</label><p class="m26-skip-help">Al marcarla se desactivan todas las mediciones y pasa a ser obligatorio indicar el motivo. El borrador se conserva. El IRI puede confirmarse cuando existan al menos dos dominios objetivos completos.</p><div class="m26-field-grid">${iriInput('Peso (kg)','weightKg',{type:'number',min:20,max:350,step:.1})}${iriInput('Talla (cm)','heightCm',{type:'number',min:100,max:230,step:.1})}${iriInput('IMC calculado','bmiPreview',{readonly:true})}${iriInput('Grasa corporal (%)','bodyFatPercent',{type:'number',min:1,max:80,step:.1})}${iriInput('Masa grasa (kg)','fatMassKg',{type:'number',min:.1,max:250,step:.1,help:'Registra este valor sólo si lo entrega la máquina; no lo confundas con masa libre de grasa.'})}${iriInput('Masa libre de grasa / masa magra (kg)','leanMassKg',{type:'number',min:1,max:250,step:.1,help:'Debe ser mayor o igual que la masa muscular y, si hay peso, no puede superarlo.'})}${iriInput('Masa muscular (kg)','muscleMassKg',{type:'number',min:1,max:250,step:.1})}${iriInput('Agua corporal (%)','bodyWaterPercent',{type:'number',min:10,max:80,step:.1})}${iriInput('Cintura (cm)','waistCm',{type:'number',min:30,max:250,step:.1})}${iriInput('Grasa visceral','visceralFatLevel',{type:'number',min:0,max:100})}${iriSelect('Método de medición','bodyCompositionMethod',[['','Seleccionar'],['bioimpedancia-segmental','Bioimpedancia segmental'],['bioimpedancia-tetrapolar','Bioimpedancia tetrapolar'],['antropometria','Antropometría'],['otro','Otro método']])}${iriInput('Equipo y modelo','bodyCompositionDevice',{help:'Registra marca y modelo para comparar futuras mediciones.'})}${iriTextarea('Condiciones de medición','measurementConditions',{placeholder:'Hora, hidratación, ingesta previa, ejercicio reciente y cualquier condición que afecte la comparación.'})}<label class="m26-wide">Informe externo PDF o imagen<input type="file" name="bodyCompositionAttachment" accept="application/pdf,image/png,image/jpeg"><small>PDF, JPG o PNG · máximo 50 MB. Seleccionar el archivo no lo guarda: pulsa «Subir y guardar informe» y espera la confirmación.</small></label><input type="hidden" name="bodyCompositionAttachmentName"><input type="hidden" name="bodyCompositionAttachmentType"><input type="hidden" name="bodyCompositionAttachmentSize">${iriTextarea('Motivo de no realización','bodyCompositionSkipReason')}${iriTextarea('Observaciones','bodyCompositionNotes')}${iriSegmentalEditor(currentBody.bodyComposition||currentBody.body_composition)}</div>`));
  steps.push(iriStep(3,'movilidad','Movilidad y patrones de movimiento','Mediciones en centímetros y observación estructurada; no se estiman grados.',`${protocolGrid('movilidad')}<label class="m26-skip"><input type="checkbox" name="mobilitySkipped"> No realizada</label><p class="m26-skip-help">Al marcarla se desactivan las pruebas y pasa a ser obligatorio indicar el motivo.</p><div class="m26-measure-grid"><section class="m26-iri-subtest" data-iri-subtest="ankle"><label class="m26-skip"><input type="checkbox" name="ankleSkipped"> Rodilla a pared · no realizada</label>${iriTextarea('Motivo','ankleSkipReason',{placeholder:'Ej. dolor, seguridad, tiempo o imposibilidad de montar la prueba.'})}${trialInputs('ankleLeft','Rodilla a pared · izquierda')}${trialInputs('ankleRight','Rodilla a pared · derecha')}</section><section class="m26-iri-subtest" data-iri-subtest="posterior-mobility"><label class="m26-skip"><input type="checkbox" name="posteriorMobilitySkipped"> Cadena posterior · no realizada</label>${iriTextarea('Motivo','posteriorMobilitySkipReason',{placeholder:'Ej. sin banco/superficie compatible o prueba no indicada.'})}${trialInputs('posteriorLeft','Back-saver · izquierda',{min:-50,max:80})}${trialInputs('posteriorRight','Back-saver · derecha',{min:-50,max:80})}</section></div><div class="m26-computed-grid"><div><span>Mejor tobillo izquierdo</span><strong data-iri-computed="ankle-left">—</strong></div><div><span>Mejor tobillo derecho</span><strong data-iri-computed="ankle-right">—</strong></div><div><span>Asimetría tobillo</span><strong data-iri-computed="ankle-diff">—</strong></div><div><span>Asimetría cadena posterior</span><strong data-iri-computed="posterior-diff">—</strong></div></div><div class="m26-content-grid m26-iri-live-norms"><p class="m26-norm-result" data-iri-norm="ankleLeft" role="status">Registra el tobillo izquierdo para interpretar.</p><p class="m26-norm-result" data-iri-norm="ankleRight" role="status">Registra el tobillo derecho para interpretar.</p></div><div class="m26-field-grid">${iriTextarea('Dolor en prueba de tobillo','anklePain')}${iriTextarea('Compensaciones de tobillo','ankleCompensation')}${iriTextarea('Dolor en cadena posterior','posteriorPain')}${iriSelect('Thomas modificado · izquierda','thomasLeft',[['','Seleccionar'],['Sin limitación visible','Sin limitación visible'],['Limitación leve','Limitación leve'],['Limitación evidente','Limitación evidente'],['Dolor','Dolor'],['No evaluable','No evaluable']])}${iriSelect('Thomas modificado · derecha','thomasRight',[['','Seleccionar'],['Sin limitación visible','Sin limitación visible'],['Limitación leve','Limitación leve'],['Limitación evidente','Limitación evidente'],['Dolor','Dolor'],['No evaluable','No evaluable']])}${iriInput('Control pélvico','thomasPelvicControl')}${iriInput('Dolor Thomas','thomasPain')}<label class="m26-skip"><input type="checkbox" name="hipRotationSkipped"> Rotación de cadera · no realizada</label>${iriTextarea('Motivo','hipRotationSkipReason')}${iriSelect('Rotación de cadera','hipRotationResult',[['','Seleccionar'],['Simétrica','Simétrica'],['Asimetría leve','Asimetría leve'],['Asimetría evidente','Asimetría evidente'],['Limitación bilateral','Limitación bilateral'],['Dolor','Dolor'],['No evaluable','No evaluable']])}${iriTextarea('Compensación en rotación','hipRotationCompensation')}${iriTextarea('Dolor en rotación','hipRotationPain')}<label class="m26-skip"><input type="checkbox" name="mobilitySquatSkipped"> Sentadilla observacional · no realizada</label>${iriTextarea('Motivo','mobilitySquatSkipReason')}${iriSelect('Sentadilla asistida · profundidad','squatDepth',[['','Seleccionar'],['Completa','Completa'],['Paralela','Paralela'],['Parcial','Parcial'],['No evaluable','No evaluable']])}${iriInput('Talones','squatHeels')}${iriInput('Rodillas','squatKnees')}${iriInput('Tronco','squatTrunk')}${iriInput('Desplazamiento lateral','squatShift')}${iriInput('Respuesta a elevación o apoyo','squatAssistanceResponse')}${iriInput('Dolor en sentadilla','squatPain')}${iriTextarea('Motivo de no realización','mobilitySkipReason')}${iriTextarea('Observaciones de movilidad','mobilityNotes')}</div>`));
  steps.push(iriStep(4,'fuerza','Fuerza por patrones','Cada variante se registra como un protocolo distinto. No se mezclan baremos incompatibles.',`${protocolGrid('fuerza')}<label class="m26-skip"><input type="checkbox" name="strengthSkipped"> No realizada</label><p class="m26-skip-help">Al marcarla se desactivan las pruebas y pasa a ser obligatorio indicar el motivo. El borrador se conserva. El IRI puede confirmarse cuando existan al menos dos dominios objetivos completos.</p><div class="m26-test-cards"><section><h4>Tren inferior</h4><label class="m26-skip"><input type="checkbox" name="lowerBodySkipped"> No realizado</label>${iriTextarea('Motivo','lowerBodySkipReason',{placeholder:'Ej. dolor, seguridad o ausencia de una variante válida.'})}<h4>Silla 30 segundos</h4><div class="m26-field-grid">${iriInput('Repeticiones válidas','chairStand30s',{type:'number',min:0,max:100})}${iriInput('Altura de silla (cm)','chairHeightCm',{type:'number',min:30,max:70,step:.1})}<label class="m26-consent"><input type="checkbox" name="chairStandValid"> Ejecución válida</label>${iriTextarea('Observaciones','chairStandNotes')}</div><p class="m26-norm-result" data-iri-norm="chairStand30s" role="status">Introduce un resultado válido para interpretar.</p></section><section><h4>Sentadilla libre · 60 s</h4><p>Alternativa de campo para tren inferior. Es un punto de partida reproducible y no hereda los baremos del Chair Stand.</p><div class="m26-field-grid">${iriInput('Repeticiones válidas','squat60Repetitions',{type:'number',min:0,max:200})}${iriInput('Criterio de profundidad','squat60DepthCriterion',{help:'Ej.: paralelo visual, pliegue de cadera a nivel de rodilla o toque a una referencia.'})}${iriInput('Base / colocación de pies','squat60Stance')}<label class="m26-consent"><input type="checkbox" name="squat60Valid"> Ejecución válida durante 60 s</label>${iriTextarea('Observaciones','squat60Notes')}</div></section><section><h4>Empuje</h4><label class="m26-skip"><input type="checkbox" name="pushSkipped"> No realizado</label><div class="m26-field-grid">${iriTextarea('Motivo','pushSkipReason')}${iriSelect('Variante','pushVariant',[['','Seleccionar'],['standard','Flexión estándar'],['incline','Flexión inclinada'],['knees','Apoyo de rodillas']])}${iriInput('Duración si fue cronometrada (s)','pushDurationSeconds',{type:'number',min:1,max:600})}${iriInput('Repeticiones válidas','pushUps',{type:'number',min:0,max:200})}${iriInput('Altura de apoyo (cm)','pushSupportHeightCm',{type:'number',min:0,max:180,step:.1})}<label class="m26-consent"><input type="checkbox" name="pushValid"> Ejecución válida</label>${iriTextarea('Observaciones','pushNotes')}</div><p class="m26-norm-result" data-iri-norm="pushUps" role="status">Introduce un resultado válido para interpretar.</p></section><section><h4>Tracción TRX</h4><label class="m26-skip"><input type="checkbox" name="trxSkipped"> No realizada</label><div class="m26-field-grid">${iriTextarea('Motivo','trxSkipReason')}${iriInput('Repeticiones válidas','trxRowRepetitions',{type:'number',min:0,max:200})}${iriInput('Duración si fue cronometrada (s)','trxDurationSeconds',{type:'number',min:1,max:600})}${iriInput('Altura de asas (cm)','trxHandleHeightCm',{type:'number',min:0,max:250,step:.1})}${iriInput('Talones al anclaje vertical (cm)','trxHeelDistanceCm',{type:'number',min:0,max:300,step:.1})}${iriInput('Ángulo corporal aprox. (°)','trxBodyAngleDeg',{type:'number',min:0,max:90,step:1,help:'Opcional; si puedes medirlo con el móvil mejora la reproducibilidad.'})}${iriInput('Posición / marca de pies','trxPosition',{help:'Ej.: talones sobre marca a 110 cm de la vertical del anclaje.'})}<label class="m26-consent"><input type="checkbox" name="trxValid"> Ejecución válida</label>${iriTextarea('Observaciones','trxNotes')}</div></section><section><h4>Tronco</h4><label class="m26-skip"><input type="checkbox" name="coreSkipped"> No realizado</label><div class="m26-field-grid">${iriTextarea('Motivo','coreSkipReason')}${iriInput('Plancha frontal (s)','frontPlankSeconds',{type:'number',min:0,max:1800})}${iriInput('Plancha lateral izquierda (s)','sidePlankLeftSeconds',{type:'number',min:0,max:1800})}${iriInput('Plancha lateral derecha (s)','sidePlankRightSeconds',{type:'number',min:0,max:1800})}${iriInput('Calidad técnica','coreQuality')}${iriInput('Dolor','corePain')}</div></section><section><h4>Cadena posterior · opcional</h4><div class="m26-field-grid">${iriSelect('Protocolo','posteriorChainProtocol',[['','No realizado'],['sorensen-standard','Biering–Sørensen estándar'],['sorensen-45','Sørensen modificado 45°'],['ito','Ito separado']])}${iriInput('Tiempo (s)','posteriorChainSeconds',{type:'number',min:0,max:1800})}<label class="m26-consent"><input type="checkbox" name="posteriorEquipmentCompatible"> Equipo compatible con el protocolo registrado</label>${iriTextarea('Motivo de no realización','posteriorNotPerformedReason')}${iriInput('Dolor','posteriorChainPain')}</div></section></div><div class="m26-field-grid">${iriTextarea('Motivo de no realización de fuerza','strengthSkipReason')}${iriTextarea('Observaciones generales','strengthNotes')}</div>`));
  steps.push(iriStep(5,'cardio','Capacidad de esfuerzo','Elige el protocolo según el objetivo, la persona y el material disponible. 1MSTS y YMCA miden constructos relacionados pero no son intercambiables.',`${protocolGrid('cardio')}${iriMeasureFlow(['Elegir protocolo','Registrar configuración','Ejecutar y medir','Comprobar recuperación'])}<label class="m26-skip"><input type="checkbox" name="cardioSkipped"> No realizada</label><p class="m26-skip-help">Mantén el mismo protocolo y configuración en futuras comparaciones. No se aplican baremos de un protocolo a otro.</p><div class="m26-cardio-hero"><div><span>Protocolo seleccionado</span><strong data-iri-cardio-title>Selecciona una prueba</strong><small data-iri-cardio-subtitle>IBERFIT mostrará únicamente los campos que corresponden al protocolo.</small></div><div data-iri-timer="cardio" aria-live="polite"><strong>00:00</strong><span data-iri-cardio-timer-copy>El temporizador se configura al elegir la prueba.</span><div class="m26-timer-actions"><button type="button" data-iri-timer-action="start">Iniciar</button><button type="button" data-iri-timer-action="pause">Pausar</button><button type="button" data-iri-timer-action="reset">Reiniciar</button></div></div></div><div class="m26-field-grid">${iriSelect('Protocolo','cardioProtocol',[['','Seleccionar según objetivo'],['1msts-standard','1MSTS · 60 s · capacidad funcional'],['ymca-3min-standard','YMCA Step Test · 3 min · fitness cardiorrespiratorio'],['treadmill-3min-field','Cinta · 3 min · recuperación individual'],['iberfit-3min-adapted','Histórico IBERFIT adaptado · sólo continuidad']],{required:true})}<section class="m26-wide m26-cardio-protocol-fields" data-iri-cardio-panel="1msts-standard"><h4>1MSTS · Sit-to-Stand de 1 minuto</h4><p>Referencia funcional reproducible. Para compararla con valores chilenos, utiliza una silla de 43–46 cm y conserva la configuración.</p><div class="m26-field-grid">${iriInput('Altura de silla (cm)','cardioChairHeightCm',{type:'number',min:30,max:70,step:.1})}${iriInput('Repeticiones completas','oneMinuteSitToStandRepetitions',{type:'number',min:0,max:120})}</div><p class="m26-norm-result" data-iri-norm="oneMinuteSitToStandRepetitions" role="status">Completa un 1MSTS válido para interpretar.</p></section><section class="m26-wide m26-cardio-protocol-fields" data-iri-cardio-panel="step"><h4 data-iri-cardio-step-title>Step test · 3 minutos</h4><p data-iri-cardio-step-copy>El YMCA exige 30,5 cm, 96 bpm y 180 s; los registros adaptados históricos no comparten sus baremos.</p><div class="m26-field-grid">${iriInput('Altura del escalón (cm)','stepHeightCm',{type:'number',min:30.5,max:30.5,step:.1,value:30.5,readonly:true})}${iriInput('Cadencia (pulsos/min)','cadenceBpm',{type:'number',min:96,max:96,value:96,readonly:true})}</div></section><section class="m26-wide m26-cardio-protocol-fields" data-iri-cardio-panel="treadmill-3min-field"><h4>Cinta · 3 minutos · perfil de recuperación</h4><p>Registra la carga real utilizada. Es un punto de partida individual reproducible; no se aplican puntos de corte de otras pruebas de esfuerzo.</p><div class="m26-field-grid">${iriInput('Velocidad (km/h)','treadmillSpeedKmh',{type:'number',min:.5,max:30,step:.1})}${iriInput('Inclinación (%)','treadmillInclinePercent',{type:'number',min:0,max:30,step:.1})}${iriSelect('Modo','treadmillLocomotionMode',[['','Seleccionar'],['walk','Caminar'],['jog','Trote suave'],['run','Correr']])}${iriSelect('Método de FC','cardioHrMethod',[['','Seleccionar'],['chest-strap','Banda pectoral'],['watch','Reloj/sensor óptico'],['treadmill','Sensor de la cinta'],['manual','Manual'],['other','Otro']])}${iriSelect('Recuperación tras parar','cardioRecoveryMode',[['','Seleccionar'],['standing-passive','De pie · pasiva'],['walking-active','Caminando · activa'],['seated-passive','Sentado · pasiva'],['other-documented','Otra · documentada']])}</div></section>${iriInput('Duración (s)','cardioDurationSeconds',{type:'number',min:60,max:180,readonly:true})}${iriInput('FC reposo · opcional','restingHr',{type:'number',min:30,max:220})}${iriInput('FC final','stepFinalHr',{type:'number',min:30,max:240})}${iriInput('FC al minuto','stepOneMinuteHr',{type:'number',min:30,max:240})}${iriInput('FC a los 2 minutos · opcional','twoMinuteHr',{type:'number',min:30,max:220})}${iriInput('HRR 1 min · calculada','deltaFcPreview',{readonly:true})}${iriInput('HRR 2 min · calculada','deltaFc2Preview',{readonly:true})}${iriInput('RPE final (0–10)','cardioRpe',{type:'number',min:0,max:10,step:.1})}<label class="m26-consent"><input type="checkbox" name="cardioValid"> Protocolo completado con criterios válidos</label>${iriTextarea('Configuración exacta','cardioConfiguration',{placeholder:'Silla/escalón/cinta, calzado, superficie, velocidad, inclinación, recuperación y cualquier condición que deba repetirse.'})}${iriTextarea('Motivo de adaptación','cardioAdaptationReason',{placeholder:'Déjalo vacío si se realizó exactamente el protocolo estándar.'})}${iriTextarea('Síntomas','cardioSymptoms')}${iriTextarea('Motivo de finalización','cardioStopReason')}${iriTextarea('Motivo de no realización','cardioSkipReason')}${iriTextarea('Observaciones','cardioNotes')}</div>`));
  steps.push(iriStep(6,'fotografia','Fotogrametría · opcional','Cuatro vistas privadas para documentar medidas geométricas reproducibles. No condiciona la validez del IRI; si existen capturas consentidas, se integran automáticamente en el informe correspondiente.',`<div data-iri-photogrammetry-host><div class="m26-photo-loading" role="status">Preparando fotogrametría privada…</div></div>`));
  steps.push(iriStep(7,'revision','Diagnóstico y entrega','Separa datos objetivos, interpretación profesional y próximos pasos.',`<section class="m26-iri-decision-desk"><header class="m26-iri-decision-heading"><div><p class="m26-eyebrow">Mesa de decisión</p><h4>De la evidencia al plan</h4><p>Revisa cobertura, comparabilidad y prioridades antes de emitir cualquier documento.</p></div></header><section class="m26-comparability" data-iri-comparability role="status" aria-live="polite">La comparabilidad se comprobará al registrar la configuración de cada prueba.</section><section class="m26-panel m26-panel-soft m26-wide" data-iri-score-summary><p>Calculando puntuación funcional con los baremos compatibles…</p></section><div class="m26-review-summary"><div><span>Completitud</span><strong data-iri-computed="completion">0%</strong></div><div><span>Recuperación FC</span><strong data-iri-computed="delta">—</strong></div><div><span>Documento cliente</span><strong>Dinámico según evidencias</strong></div><div><span>Documento interno</span><strong>Expediente técnico + anexos</strong></div></div><div class="m26-field-grid">${iriTextarea('Fortalezas','diagnosisStrengths',{max:1000,placeholder:'Una por línea',required:true})}${iriTextarea('Prioridades','diagnosisPriorities',{max:1000,placeholder:'Una por línea',required:true})}${iriStructuredPriorityEditor()}${iriTextarea('Interpretación del Coach','coachInterpretation',{max:2200,required:true})}${iriTextarea('Implicaciones para el entrenamiento','trainingImplications',{max:2200})}${iriTextarea('Plan inicial','initialPlan',{max:2200,required:true})}${iriInput('Frecuencia recomendada','recommendedFrequency')}${iriInput('Fecha de reevaluación','reevaluationDate',{type:'date'})}<label class="m26-wide m26-consent"><input type="checkbox" name="normContextAccepted" required> He verificado la fecha de nacimiento y el sexo utilizados para los baremos y confirmo que corresponden a esta persona.</label><label class="m26-wide m26-consent"><input type="checkbox" name="reviewAccepted" required> He revisado el contenido, los protocolos, las limitaciones y la coherencia del diagnóstico.</label></div><section class="m26-report-choice"><article><img src="/m26/assets/brand/2027/iberfit-isotipo-dorado.svg" alt=""><div><h4>Versión Cliente</h4><p>Resumen visual, comprensible y accionable.</p></div><button type="button" data-workflow-action="generate-client-iri-report"${iriConfirmed?'':' disabled aria-disabled="true" title="Confirma primero la evaluación IRI"'}>Generar PDF Cliente</button><button type="button" class="m26-primary-action" data-workflow-action="issue-client-iri-report"${iriConfirmed?'':' disabled aria-disabled="true" title="Confirma primero la evaluación IRI"'}>Emitir y archivar Cliente</button></article><article><img src="/m26/assets/brand/2027/iberfit-isotipo-dorado.svg" alt=""><div><h4>Versión Coach / Admin</h4><p>Datos completos, protocolos, validez y trazabilidad.</p></div><button type="button" data-workflow-action="generate-coach-iri-report"${iriConfirmed?'':' disabled aria-disabled="true" title="Confirma primero la evaluación IRI"'}>Generar PDF interno</button><button type="button" data-workflow-action="issue-coach-iri-report"${iriConfirmed?'':' disabled aria-disabled="true" title="Confirma primero la evaluación IRI"'}>Emitir y archivar interno</button></article></section>${iriConfirmed?'':'<p class="m26-notice is-warning">Los informes se habilitan únicamente después de confirmar y verificar la evaluación en el expediente.</p>'}</section>`));
  const editor=vm.canEdit?`<form class="m26-panel m26-iri-wizard m26-iri-assessment-workspace" data-workflow-form="iri" data-iri-step-index="0"><input type="hidden" name="entityId" value="${escapeHtml(current.id||'')}"><input type="hidden" name="canonicalClientRevision" value="${escapeHtml(vm.canonicalClientRevision??0)}"><input type="hidden" name="canonicalProfileRevision" value="${escapeHtml(vm.canonicalProfileRevision??0)}"><nav class="m26-stepper" aria-label="Etapas del Diagnóstico IRI">${['Expediente','Entrevista','Composición','Movilidad','Fuerza','Cardio','Fotografía','Revisión'].map((labelText,index)=>`<button type="button" data-iri-step-jump="${index}" data-iri-step-label="${escapeHtml(labelText)}"${index===0?' class="is-active"':''} aria-current="${index===0?'step':'false'}"><span>${index+1}</span><small>${labelText}</small></button>`).join('')}</nav><section class="m26-notice is-warning m26-iri-remote-conflict" data-iri-remote-conflict hidden role="alert" aria-live="assertive"><div><strong>Cambios en otro dispositivo</strong><p data-iri-remote-conflict-copy>IBERFIT ha detectado dos borradores distintos y no sobrescribirá ninguno automáticamente.</p></div><div class="m26-inline-actions"><button type="button" data-iri-remote-conflict-action="keep-local">Usar este dispositivo</button><button type="button" data-iri-remote-conflict-action="use-remote">Recuperar respaldo remoto</button></div></section><div class="m26-progress-track"><i data-iri-progress data-progress-step="1"></i></div><section class="m26-iri-setup" data-iri-setup><button type="button" class="m26-iri-setup-toggle" data-iri-setup-toggle disabled aria-disabled="true" aria-expanded="false" aria-controls="m26-iri-setup-content">Preparación rápida de terreno</button><div id="m26-iri-setup-content" data-iri-setup-content hidden><p>Aplica sólo la configuración de la prueba. Ajusta alturas, apoyos, tiempo y carga al material real.</p><div class="m26-timer-actions"><button type="button" data-iri-setup-preset="floor">Sin banco · colchoneta</button><button type="button" data-iri-setup-preset="knees">Empuje con rodillas</button><button type="button" data-iri-setup-preset="trx">TRX · 100 cm · 60 s</button><button type="button" data-iri-setup-preset="treadmill">Cinta · 3 min</button></div><p data-iri-preset-status role="status" aria-live="polite"></p></div></section>${steps.join('')}<div class="m26-wizard-actions"><button type="button" data-workflow-action="iri-prev" disabled aria-disabled="true">Anterior</button><button type="button" data-workflow-action="save-iri-draft">Guardar borrador</button><button type="button" class="m26-primary-action" data-workflow-action="iri-next">Validar y continuar</button><button type="submit" class="m26-primary-action" data-workflow-action="complete-iri" hidden${current.id?'':' disabled aria-disabled="true"'}>Confirmar evaluación IRI</button></div>${current.id?'':'<p class="m26-notice is-warning">El expediente debe devolver una entidad IRI remota antes de poder confirmar. El borrador y los informes internos pueden prepararse igualmente.</p>'}${workflowStatus('iri')}</form>`:'';
  const domainCards=summary?`<div class="m26-domain-grid">${iriDomainState('Movilidad',summary.domains.mobility,summary.domainScores?.mobility?.score10)}${iriDomainState('Fuerza funcional',summary.domains.strength,summary.domainScores?.strength?.score10)}${iriDomainState('Capacidad funcional',summary.domains.cardio,summary.domainScores?.cardio?.score10)}</div>`:emptyState('Sin evaluación confirmada','Los datos ausentes se mantienen como “Sin registro”.');
  return `<div class="m26-route m26-iri-route m26-iri-workspace">
    <section class="m26-route-intro m26-iri-hero">
      <div><p class="m26-eyebrow">${noTrainingService?'Evaluación IRI independiente':'Primera sesión y diagnóstico'}</p><h2>Índice de Rendimiento IBERFIT</h2><p>Proceso guiado de 8 etapas. La fotogrametría es opcional. IBERFIT convierte datos reproducibles en decisiones de entrenamiento y mantiene una entrega distinta para Cliente y Coach.</p></div>
      <div class="m26-iri-hero-state">${badge(summary?summary.processLabel||summary.coverageLabel:'Pendiente',summary?.confirmed?'success':'warning')}<small>8 etapas · fotogrametría opcional</small></div>
    </section>
    ${personContext}
    ${editor}
    <details class="m26-iri-prior-context"${vm.canEdit?'':' open'}>
      <summary><span><small>Contexto confirmado</small><strong>Diagnóstico inicial y decisiones anteriores</strong></span><b>Ver trazabilidad</b></summary>
      ${iriDecisionLogPanel(vm.decisionLog)}
      <section class="m26-content-grid">
        <article class="m26-panel m26-panel-soft"><p class="m26-eyebrow">Última evaluación confirmada</p><h2>${escapeHtml(summary?.dateLabel||'Sin fecha')}</h2><p>${escapeHtml(summary?.processLabel||'No hay evaluación confirmada.')}</p>${summary?.score10!==null&&summary?.score10!==undefined?`<div class="m26-iri-score-hero"><span>Puntuación funcional IRI</span><strong>${Number(summary.score10).toFixed(1)}/10</strong><small>${escapeHtml(summary.coverageLabel)}</small></div>`:`<p>${escapeHtml(summary?.coverageLabel||'Los dominios puntuables aún no tienen cobertura suficiente.')}</p>`}${domainCards}<p class="m26-notice">La puntuación global sólo aparece con al menos 2 de 3 dominios puntuables y siempre muestra su cobertura.</p><p class="m26-notice">Composición corporal: ${summary?.domains?.bodyComposition?'registrada':'sin registro'} · descriptiva y fuera de la nota funcional.</p></article>
        <section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Punto de partida</p><h2>Diagnóstico IRI inicial</h2></div>${badge(vm.baselineRecord?'Registrado':'Pendiente',vm.baselineRecord?'success':'neutral')}</div>${vm.baselineRecord?recordList([vm.baselineRecord],'Sin diagnóstico IRI inicial'):emptyState('Sin diagnóstico IRI inicial','El IRI se registra una sola vez como punto de partida. Las reevaluaciones pertenecen a Seguimiento.')}</section>
      </section>
    </details>
  </div>`;
}

function iriPlanningContextPanel(seed){
  if(!seed)return '';
  const priorities=Array.isArray(seed.priorities)&&seed.priorities.length
    ?`<ul>${seed.priorities.slice(0,4).map((item)=>`<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    :'<p>Sin prioridades registradas.</p>';
  const frequency=seed.suggestedWeeklyFrequency
    ?`${seed.suggestedWeeklyFrequency} sesiones/semana`
    :'Por revisar';
  const duration=seed.suggestedSessionDurationMinutes
    ?`${seed.suggestedSessionDurationMinutes} min`
    :'Por revisar';
  return `<section class="m26-panel m26-panel-soft" data-iri-planning-context>
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Contexto IRI confirmado</p>
        <h2>Base para este ciclo</h2>
        <p><strong>Evaluación confirmada:</strong> ${escapeHtml(seed.sourceAssessmentDate||'Sin fecha')}</p>
        <p>IBERFIT propone estos datos como punto de partida; no crea, valida ni publica un plan automáticamente.</p>
      </div>
      ${badge('Revisión del Coach obligatoria','warning')}
    </div>
    <div class="m26-content-grid">
      <article class="m26-panel"><h3>Prioridades confirmadas</h3>${priorities}</article>
      <article class="m26-panel"><h3>Decisión de entrenamiento</h3><p>${escapeHtml(seed.trainingImplications||'Sin implicación específica registrada.')}</p><p><strong>Frecuencia orientativa:</strong> ${escapeHtml(frequency)} · <strong>Duración del expediente:</strong> ${escapeHtml(duration)}</p><p><strong>Próxima reevaluación:</strong> ${escapeHtml(seed.reevaluationDate||'Por definir')}</p></article>
    </div>
  </section>`;
}

function renderMeasurableGoalFields(cycle,options=[]){
  const g=goalMeasurementFormFields(cycle);
  const input=(name,label,type='text',attrs='')=>`<label>${label}<input name="${name}" type="${type}" ${attrs} value="${escapeHtml(g[name])}"></label>`;
  const opts=Object.entries(GOAL_UNITS).map(([id,label])=>`<option value="${id}"${selectedOption(g.goalUnit,id)}>${escapeHtml(label)}</option>`).join('');
  const choices=options.map(x=>`<option value="${escapeHtml(x.ref)}"${selectedOption(g.goalEvidenceRef,x.ref)}>${escapeHtml(x.metric+' · '+x.value+' '+GOAL_UNITS[x.unit]+' · '+x.date)}</option>`).join('');
  const unavailable=g.goalEvidenceRef&&!options.some(x=>x.ref===g.goalEvidenceRef)?`<option value="${escapeHtml(g.goalEvidenceRef)}" selected>Referencia inicial no disponible</option>`:'';
  return `<details class="m26-panel-soft" data-m26-measurable-goal${Object.values(g).some(Boolean)?' open':''}>
    <summary>Meta medible del ciclo (opcional)</summary>
    <p>Define una medición comparable y su plazo. Estos datos forman parte de la planificación compartida al publicarla; no incluyas notas privadas. La línea base es declarada, no una medición automáticamente verificada.</p>
    <div class="m26-field-grid">
      <label class="m26-wide">Medición inicial vinculada (opcional)<select name="goalEvidenceRef"><option value="">Sin vínculo automático · revisión manual</option>${choices}${unavailable}</select><small>Si vinculas una medición, se copiarán su indicador, unidad, valor y fecha inicial. Las comparaciones usarán el protocolo registrado.</small></label>
      ${input('goalMetric','Indicador','text','maxlength="80" placeholder="Ej. Sentadilla con barra"')}
      <label>Unidad de medida<select name="goalUnit"><option value="">Seleccionar unidad</option>${opts}</select></label>
      <label>Dirección de la meta<select name="goalDirection"><option value="">Seleccionar dirección</option><option value="increase"${selectedOption(g.goalDirection,'increase')}>Aumentar</option><option value="decrease"${selectedOption(g.goalDirection,'decrease')}>Reducir</option></select></label>
      ${input('goalBaseline','Valor inicial','number','min="0" max="1000000" step="any" inputmode="decimal"')}
      ${input('goalBaselineDate','Fecha de medición inicial','date')}
      ${input('goalTarget','Valor objetivo','number','min="0" max="1000000" step="any" inputmode="decimal"')}
      ${input('goalDeadline','Plazo de la meta','date')}
      <label class="m26-wide">Protocolo de comparación<textarea name="goalProtocol" maxlength="180" placeholder="Ej. Misma variante, equipo, repeticiones y técnica">${escapeHtml(g.goalProtocol)}</textarea></label>
    </div>
    <small>Completa todos los campos para guardar una meta medible, o déjalos todos vacíos. El logro requiere una medición comparable y revisión profesional.</small>
  </details>`;
}

export function renderPlanningRoute(vm){
  const isClient=vm.role==='client';
  const clientContextBar=!isClient?professionalClientContextBar(vm.clientContext,{activeArea:'planificacion'}):'';
  if(lacksTrainingSurface(vm.serviceKind)){
    return `<div class="m26-route" data-service-kind="none">${clientContextBar}
      <section class="m26-route-intro"><div><p class="m26-eyebrow">Sin entrenamiento activo</p><h2>Sin planificación de entrenamiento</h2><p>Esta persona no tiene un servicio de entrenamiento activo. Su evaluación IRI y su informe permanecen disponibles sin crear ciclos, frecuencia ni programación de entrenamiento.</p></div>${badge('Sin entrenamiento','neutral')}</section>
      <section class="m26-panel m26-panel-soft"><p>Si posteriormente inicia entrenamiento, IBERFIT activa el servicio sobre la misma persona. El IRI inicial se conserva como punto de partida.</p><div class="m26-action-grid"><button type="button" class="m26-primary-action" data-m26-area="iri">Abrir IRI</button><button type="button" data-m26-area="informes">Ver informe IRI</button></div></section>
    </div>`;
  }
  const upcomingCycle=!isClient&&vm.canEdit&&!vm.currentCycle?vm.nextCycle:null;
  const editorCycle=vm.currentCycle||upcomingCycle;
  const cycle=editorCycle?.body&&typeof editorCycle.body==='object'?{...editorCycle,...editorCycle.body}:(editorCycle||{});
  const seed=!isClient?vm.iriPlanningSeed||null:null;
  const profile=vm.profile||{};
  const cycleGoal=String(cycle.goal||cycle.objetivo||'').trim();
  const suggestedGoal=!cycleGoal?String(seed?.suggestedGoal||profile.primaryObjective||'').trim():'';
  const cycleModality=String(cycle.modality||cycle.modalidad||seed?.suggestedModality||profile.modality||'').toLowerCase();
  const weeklyFrequency=cycle.weeklyFrequency||cycle.weekly_frequency||seed?.suggestedWeeklyFrequency||profile.weeklyFrequency||'';
  const sessionDuration=cycle.sessionDurationMinutes||cycle.session_duration_minutes||seed?.suggestedSessionDurationMinutes||profile.sessionDurationMinutes||'';
  const cycleName=String(cycle.name||cycle.nombre||'').trim();
  const hasCycle=Boolean(editorCycle?.id||cycle.id||cycleName);
  const approvedCycles=Number(vm.cycleCounts?.approved||0);
  const publishedSessions=Number(vm.sessionCounts?.published||0);
  const totalSessions=Array.isArray(vm.sessions)?vm.sessions.length:0;
  const guidedReady=(vm.sessions||[]).some((item)=>{
    const session=item?.raw||item;
    return sessionReadyToStart(session)&&actorCanExecuteSession({role:'client',session});
  });
  const editor=vm.canEdit?`<form id="m26-planning-cycle-editor" class="m26-panel m26-panel-soft m26-planning-cycle-editor" data-workflow-form="planning"${suggestedGoal?' data-iri-seeded="true"':''} data-guided-required-form>
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">${upcomingCycle?'Próximo ciclo':hasCycle?'Ciclo actual':'Primer paso'}</p>
        <h2>${upcomingCycle?'Revisar próximo ciclo':hasCycle?'Revisar ciclo de entrenamiento':'Crear ciclo de entrenamiento'}</h2>
        <p>Define el marco del trabajo. Validar crea una versión interna; aprobar y publicar siguen siendo decisiones separadas.</p>
      </div>
      ${hasCycle?badge('Borrador editable','neutral'):''}
    </div>
    <label class="m26-wide">Borradores guardados
      <select data-plan-draft-choice aria-label="Elegir borrador de ciclo"><option value="">Crear un ciclo nuevo</option></select>
      <small>Selecciona un ciclo anterior para recuperarlo o prepara uno nuevo. Los borradores se guardan por separado.</small>
    </label>
    <section class="m26-notice m26-draft-recovery" data-draft-recovery-prompt hidden aria-label="Edición recuperable"><div class="m26-draft-recovery-message" role="status" aria-live="polite"><strong>Edición recuperable</strong><p data-draft-recovery-copy></p></div><div class="m26-inline-actions"><button type="button" class="m26-primary-action" data-draft-recovery-action="restore-draft-recovery">Recuperar como copia privada</button><button type="button" data-draft-recovery-action="discard-draft-recovery">Descartar recuperación</button></div></section>
    <input type="hidden" name="entityId" value="${escapeHtml(editorCycle?.id||cycle.id||'')}">
    <div class="m26-field-grid">
      <label>Nombre del ciclo<input name="name" maxlength="120" value="${escapeHtml(cycleName)}" required></label>
      <label>Inicio<input type="date" name="startDate" value="${escapeHtml(String(cycle.startDate||cycle.start_date||'').slice(0,10))}" required></label>
      <label>Fin<input type="date" name="endDate" value="${escapeHtml(String(cycle.endDate||cycle.end_date||'').slice(0,10))}" required></label>
      <label>Modalidad<select name="modality" required><option value="">Seleccionar modalidad</option><option value="presencial"${selectedOption(cycleModality,'presencial')}>Presencial</option><option value="hibrido"${selectedOption(cycleModality,'hibrido')}>Híbrido</option><option value="online"${selectedOption(cycleModality,'online')}>Online</option></select></label>
      <label>Frecuencia semanal<input type="number" name="weeklyFrequency" min="1" max="14" value="${escapeHtml(weeklyFrequency)}" placeholder="Ej. 2" required></label>
      <label>Duración habitual (min)<input type="number" name="sessionDurationMinutes" min="20" max="240" value="${escapeHtml(sessionDuration)}" placeholder="Ej. 60" required></label>
      <label class="m26-wide">Objetivo<textarea name="goal" maxlength="500" required>${escapeHtml(cycleGoal||suggestedGoal)}</textarea>${suggestedGoal?'<small>Propuesta inicial desde el IRI confirmado. Revisa y adapta antes de validar.</small>':''}</label>
    </div>
    ${renderMeasurableGoalFields(cycle,vm.goalBaselineOptions||[])}
    <p class="m26-field-help" data-guided-required-progress aria-live="polite"></p>
    <div class="m26-inline-actions">
      <button type="button" data-workflow-action="save-plan-draft">Guardar borrador</button><button type="button" data-draft-conflict-copy data-workflow-action="copy-plan-conflict" hidden>Guardar una copia privada</button>
      <button type="submit" class="m26-primary-action" data-workflow-action="validate-plan">${hasCycle?'Validar cambios':'Validar borrador'}</button>
      ${hasCycle?'<button type="button" data-workflow-action="open-session-builder">Construir sesión</button>':''}
    </div>
    ${workflowStatus('planning')}
  </form>`:'';
  const planningNextStep=upcomingCycle?'Revisar próximo ciclo':!hasCycle?'Definir ciclo':!totalSessions?'Crear primera sesión':publishedSessions<totalSessions?'Revisar publicación':guidedReady?'Ver entrenamiento disponible':'Programar próxima cita';
  const planningNextCopy=upcomingCycle?'El próximo ciclo aún no comienza. Revisa las fechas y el objetivo antes de preparar sus sesiones.':!hasCycle?'Fija un objetivo, periodo y frecuencia de trabajo para orientar las sesiones.':!totalSessions?'Construye la primera sesión desde el catálogo y revisa su prescripción.':publishedSessions<totalSessions?'Revisa qué contenido está aprobado y publícalo expresamente cuando esté listo.':guidedReady?'El entrenamiento guiado ya está disponible para el Cliente. Puedes revisar su prescripción y después seguir sus resultados sin crear una cita ficticia.':'Si la sesión es presencial, coordina una cita confirmada antes de iniciarla.';
  const planningNextControl=upcomingCycle?'<a class="m26-primary-action" href="#m26-planning-cycle-editor">Revisar próximo ciclo</a>':!hasCycle
    ?'<a class="m26-primary-action" href="#m26-planning-cycle-editor">Definir ciclo</a>'
    :!totalSessions
      ?'<button type="button" class="m26-primary-action" data-workflow-action="open-session-builder">Crear sesión</button>'
      :publishedSessions<totalSessions
        ?'<a class="m26-primary-action" href="#m26-planning-publications">Revisar publicaciones</a>'
        :guidedReady
          ?'<button type="button" class="m26-primary-action" data-m26-area="sesion">Ver entrenamiento disponible</button>'
          :'<button type="button" class="m26-primary-action" data-m26-area="agenda">Abrir agenda</button>';
  const title=isClient?'Tu planificación':'Planificación';
  const copy=isClient?clientPlanningIntro({serviceActive:vm.serviceActive,hasCycle,sessionCount:totalSessions}):'Del ciclo a la sesión: primero decide el marco, después construye y publica solo cuando esté revisado.';
  const nextAction=!isClient
    ?`<section class="m26-planning-next" aria-label="Siguiente decisión de planificación">
        <div>
          <p class="m26-eyebrow">Siguiente decisión</p>
          <h3>${escapeHtml(planningNextStep)}</h3>
          <p>${escapeHtml(planningNextCopy)}</p>
        </div>
        <div class="m26-planning-next-metrics">
          <span><small>Ciclos aprobados</small><strong>${escapeHtml(approvedCycles)}</strong></span>
          <span><small>Sesiones</small><strong>${escapeHtml(totalSessions)}</strong></span>
          <span><small>Publicadas</small><strong>${escapeHtml(publishedSessions)}</strong></span>
        </div>
        <ol class="m32-planning-journey" aria-label="Progreso del ciclo hasta el entrenamiento">
          <li data-m32-ready="${hasCycle}">1. Ciclo</li>
          <li data-m32-ready="${totalSessions>0}">2. Sesión</li>
          <li data-m32-ready="${publishedSessions>0}">3. Publicación</li>
          <li>4. ${guidedReady?'Entrenamiento autónomo':'Agenda y ejecución'}</li>
        </ol>
        <div class="m26-inline-actions">${planningNextControl}</div>
      </section>`
    :'';
  const cycleSummary=!isClient&&hasCycle?`<section class="m26-planning-current-cycle" aria-label="${upcomingCycle?'Marco del próximo ciclo':'Marco del ciclo actual'}">
    <div><span>${upcomingCycle?'Próximo ciclo':'Ciclo'}</span><strong>${escapeHtml(cycleName||'Sin nombre')}</strong></div>
    <div><span>Modalidad</span><strong>${escapeHtml(cycleModality?(cycleModality==='hibrido'?'Híbrido':cycleModality==='online'?'Online':'Presencial'):'Por definir')}</strong></div>
    <div><span>Frecuencia</span><strong>${weeklyFrequency?`${escapeHtml(weeklyFrequency)} / semana`:'Por definir'}</strong></div>
    <div><span>Duración</span><strong>${sessionDuration?`${escapeHtml(sessionDuration)} min`:'Por definir'}</strong></div>
  </section>`:'';
  const clientPlanGuideAttribute=isClient&&(hasCycle||vm.sessions.length)
    ?' data-m26-client-guide="plan-surface"'
    :'';
  const clientPlanAction=isClient
    ?`<button type="button" class="m26-client-plan-next" data-client-plan-next data-m26-area="${vm.serviceActive===false?'sesion':totalSessions?'sesion':'actividad'}">${vm.serviceActive===false?'Ver mis sesiones':totalSessions?'Ver mis sesiones':'Registrar cómo estoy'}</button>`
    :'';
  return `<div class="m26-route m26-planning-workbench-v2" data-planning-workbench-v2>
    ${clientContextBar}
    <section class="m26-route-intro m26-planning-intro"${clientPlanGuideAttribute}>
      <div><p class="m26-eyebrow">Planificación</p><h2>${title}</h2><p>${copy}</p></div>
      ${badge(countLabel(vm.sessions.length,'sesión','sesiones'),'neutral')}
      ${clientPlanAction}
    </section>
    ${nextAction}
    ${cycleSummary}
    ${renderPeriodizationBoard(vm.periodization,{role:vm.role,compact:isClient,datedDecision:vm.rc39?.training360})}
    ${!isClient?iriPlanningContextPanel(seed):''}
    ${editor}
    ${!isClient?'<p class="m26-planning-publication-note">Aprobar no lo hace visible para el cliente.</p>':''}
    <section id="m26-planning-publications" class="m26-content-grid m26-planning-publication-grid" tabindex="-1">
      <section class="m26-panel">
        <div class="m26-panel-heading"><div><p class="m26-eyebrow">Ciclos</p><h2>${isClient?'Tu plan vigente':'Versiones y publicación'}</h2></div>${!isClient?badge(`${approvedCycles} aprobados`,'neutral'):''}</div>
        ${publicationList(vm.cycles,'planning',isClient?'Aún no hay un plan disponible':'Sin ciclos preparados',{clientView:isClient,coachPlanning:vm.role==='coach'})}
      </section>
      <section class="m26-panel">
        <div class="m26-panel-heading"><div><p class="m26-eyebrow">Sesiones</p><h2>${isClient?'Sesiones de tu plan':'Sesiones del ciclo'}</h2></div>${!isClient?badge(`${publishedSessions} publicadas`,'success'):''}</div>
        ${vm.role==='coach'?'<p class="m26-field-help m26-coach-planning-order">Entrenamientos ordenados por fecha: primero las próximas citas confirmadas, después las fechas pasadas y los que aún no están programados. Abre uno para revisarlo, reutilizarlo o eliminarlo del plan sin perder ejecuciones confirmadas.</p>':''}
        ${publicationList(vm.sessions,'session',isClient?'Aún no hay sesiones disponibles':'Sin sesiones preparadas',{clientView:isClient,canStartSession:vm.serviceActive!==false,coachPlanning:vm.role==='coach'})}
      </section>
    </section>
  </div>`;
}
export function renderAgendaRoute(vm) {
  const options = vm.clients
    .map((item) => {
      const address = [item.profile?.trainingAddress, item.profile?.commune]
        .filter(Boolean)
        .join(' · ');
      return `<option value="${escapeHtml(item.id)}" data-training-address="${escapeHtml(address)}" data-client-modality="${escapeHtml(item.profile?.modality || '')}" data-session-duration="${escapeHtml(item.profile?.sessionDurationMinutes || '')}"${item.id === vm.selectedClientId ? ' selected' : ''}>${escapeHtml(item.name)}</option>`;
    })
    .join('');
  const activeClientId=vm.clients.some(client=>client.id===vm.selectedClientId)
    ?vm.selectedClientId:'';
  const linkedSessions=(vm.linkableSessions||[]).map(session=>
    `<option value="${escapeHtml(session.id)}" data-client-id="${escapeHtml(session.clientId)}" data-modality="${escapeHtml(session.deliveryModality||'')}" data-session-duration="${escapeHtml(session.durationMinutes??'')}"${session.clientId===activeClientId?'':' disabled'}>${escapeHtml(session.title||'Sesión publicada')}</option>`
  ).join('');
  const linkedSessionField=`<label class="m26-wide">Entrenamiento vinculado (opcional)
    <select name="sessionId" aria-describedby="m26-linked-session-help">
      <option value="">Sin entrenamiento vinculado</option>${linkedSessions}
    </select>
    <small id="m26-linked-session-help">Vincula una sesión publicada para que la cita y el entrenamiento correspondan al mismo cliente. Puedes crear citas sin entrenamiento.</small>
  </label>`;
  const form = `<form class="m26-panel m26-panel-soft" data-workflow-form="appointment" data-guided-required-form><div class="m26-panel-heading"><div><p class="m26-eyebrow">Agenda</p><h2>Crear propuesta de cita</h2><p>La propuesta permanece interna hasta que la cita sea confirmada.</p></div></div><div class="m26-field-grid"><label>Cliente<select name="clientId" required><option value="">Seleccionar cliente</option>${options}</select></label>${linkedSessionField}<label>Modalidad de esta cita<select name="modality" required aria-describedby="m26-appointment-guidance"><option value="">Seleccionar modalidad</option><option value="presencial">Presencial</option><option value="guiada_en_app">Guiada en la aplicación</option><option value="online" disabled>Online en directo · opción futura</option></select></label><label>Inicio<input type="datetime-local" name="startAt" required></label><label>Fin<input type="datetime-local" name="endAt" required></label><label class="m26-wide">Ubicación<input name="location" maxlength="300" autocomplete="street-address" aria-describedby="m26-location-help"></label><p id="m26-appointment-guidance" class="m26-field-help m26-wide">IBERFIT propone modalidad y duración cuando el expediente las confirma. Cualquier cambio manual prevalece.</p><p id="m26-location-help" class="m26-field-help m26-wide">La dirección habitual del expediente se propone automáticamente para citas presenciales.</p></div><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><button type="submit" class="m26-primary-action" data-workflow-action="create-appointment">Crear propuesta de cita</button>${workflowStatus('appointment')}</form>`;

  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Agenda del entrenador</p><h2>Citas y propuestas</h2><p>Las propuestas son internas. El cliente solo recibe citas confirmadas.</p></div>${badge(countLabel(vm.appointments.length, 'registro', 'registros'), 'neutral')}</section><section class="m26-panel"><div class="m26-stack">${vm.appointments.length ? (vm.role==='coach'?renderCoachProgressiveRecords(vm.appointments,(item)=>appointmentCard(item,{canManage:true,canCancel:true}),{visible:6,batch:18,kind:'agenda',label:'Citas y propuestas'}):vm.appointments.map((item)=>appointmentCard(item,{canManage:['admin','coach'].includes(String(vm.role||'')),canCancel:vm.role==='coach'})).join('')) : emptyState('Agenda vacía', 'No hay citas ni propuestas registradas.')}</div></section>${form}</div>`;
}

function nextSessionPrepDate(value){
  return value
    ?formatIberfitDate(value,{locale:IBERFIT_UI_LOCALE,includeTime:'auto'})||String(value)
    :'Sin fecha confirmada';
}
function nextSessionPrepCheckin(prep){
  const row=prep?.progress?.latestCheckin;
  if(!row)return '<p class="m26-next-session-empty">Sin registro de bienestar confirmado.</p>';
  const freshness=classifyPreparationCheckin(prep);
  const statusLabels={recent:'Registro de las últimas 72 horas',historical:'Registro anterior a las últimas 72 horas',unverified:'Fecha no verificable',missing:'Fecha no verificable'};
  const status=`<p class="m26-next-session-checkin-status" data-checkin-freshness="${freshness}">${statusLabels[freshness]}</p>`;
  // Reuse canonical normalization, including bounded legacy numeric strings.
  const scores=checkinValues(row);
  const parts=[
    ['Energía',scores.energy],
    ['Sueño',scores.sleep],
    ['Estrés',scores.stress],
    ['Dolor',scores.pain],
    ['Fatiga',scores.fatigue],
    ['Motivación',scores.motivation],
  ].filter(([,value])=>value!==null);
  if(!parts.length)return status+'<p class="m26-next-session-empty">Check-in registrado sin valores comparables.</p>';
  return `${status}<div class="m26-next-session-signal-grid">${parts.map(([label,value])=>`<span><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}/10</strong></span>`).join('')}</div>`;
}
function nextSessionPrepDeviceContext(prep){
  const context=prep?.deviceContext;
  if(!context||Number(context.daysWithData||0)<=0)return '';
  const days=Number(context.recentDays||0);
  const metrics=context.metrics||{};
  const values=context.status==='recent'
    ?[
      ['Pasos diarios',metrics.steps,''],
      ['Sueño',Number.isFinite(metrics.sleepMinutes)?formatSleepDuration(metrics.sleepMinutes):null,''],
      ['FC reposo',metrics.restingHeartRate,'lpm'],
    ].filter(([,value])=>value!==null&&value!==undefined&&value!=='')
    :[];
  const cells=values.length
    ?`<div class="m26-next-session-signal-grid">${values.map(([label,value,unit])=>`<span><small>${escapeHtml(label)}</small><strong>${escapeHtml(value)}${unit?` ${escapeHtml(unit)}`:''}</strong></span>`).join('')}</div>`
    :'';
  const description=context.status==='multiple-sources'
    ?'Existen fuentes recientes superpuestas. No se suman ni promedian valores de relojes diferentes.'
    :context.status==='historical'
      ?'Hay registros históricos, pero ninguno sirve como contexto reciente de la próxima sesión.'
      :`${days} día${days===1?'':'s'} con registros recientes de una sola fuente. Valores medios de esos días.`;
  return `<div class="m26-next-session-device-context" data-next-session-device-context>
    <p><strong>Actividad y descanso registrados</strong></p>
    <p>${escapeHtml(description)}</p>
    ${cells}
    <small>Datos diarios incorporados con permiso. No son mediciones en directo ni acreditan una conexión automática. No modifican el plan.</small>
  </div>`;
}
function renderPreparationStrengthHistory(rows){
  if(!Array.isArray(rows)||rows.length<3)return '';
  return `<details class="m26-next-session-strength-detail m26-preparation-progression" data-coach-strength-history><summary>Historial comparable de fuerza</summary>
    <p class="m26-data-footnote">Series registradas, no necesariamente todas las prescritas. Volumen: repeticiones × carga externa total. No mide fatiga.</p>
    <ol>${rows.slice(0,6).map(row=>`<li><strong>${escapeHtml(nextSessionPrepDate(row.completedAt))}</strong><dl class="m26-next-session-plan-counts">
      <div><dt>Series / repeticiones</dt><dd>${escapeHtml(row.sets)} / ${escapeHtml(row.reps)}</dd></div>
      <div><dt>Carga registrada (kg)</dt><dd>${escapeHtml(row.minKg===row.maxKg?row.minKg:`${row.minKg}–${row.maxKg}`)}</dd></div>
      <div><dt>Volumen registrado (kg·rep)</dt><dd>${escapeHtml(row.volumeKg)}</dd></div>
      <div><dt>RPE medio</dt><dd>${escapeHtml(row.averageRpe)}</dd></div></dl></li>`).join('')}</ol>
    <p class="m26-data-footnote">Mismo contexto registrado; las cargas y las series pueden variar. No implica una mejora ni una recomendación de carga.</p></details>`;
}
function renderPreparationAdherenceDetail(detail){
  if(!detail)return '';
  const labels=[['Citas cumplidas',detail.fulfilled],['Ausencias del cliente',detail.missed],['Citas sin resolver',detail.unresolved],['Ausencias del Coach',detail.coachAbsence],['Ejecuciones sin cita cumplida vinculada',detail.standalone]];
  return `<details class="m26-next-session-strength-detail" data-coach-adherence-detail><summary>Desglose de adherencia</summary><dl class="m26-next-session-plan-counts">${labels.map(([label,value])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>
    ${detail.needsVerification?'<p class="m26-data-footnote">Hay datos pendientes de verificación.</p>':''}<p class="m26-data-footnote">Solo historial cargado. Una cita sin resolver no equivale a una ausencia; la actividad autónoma no aumenta las citas cumplidas.</p></details>`;
}
function nextSessionPrepExerciseRows(prep,{isCoach=false}={}){
  const rows=Array.isArray(prep?.exerciseMemory)?prep.exerciseMemory:[];
  if(!rows.length)return '<p class="m26-next-session-empty">Todavía no hay cargas confirmadas de sesiones anteriores.</p>';
  return `<div class="m26-next-session-loads">${rows.slice(0,6).map((item)=>{
    const metrics=[
      item.lastLoad?item.lastLoad:null,
      Number.isFinite(item.averageRpe)?`RPE ${item.averageRpe}`:null,
      Number.isFinite(item.averageRir)?`RIR ${item.averageRir}`:null,
    ].filter(Boolean).join(' · ');
    const relevant=isCoach&&item.inPreparedSession===true;
    const review=relevant?item.progressionReview:null;
    const title=review&&({
      'progress-review':'Valorar progresión',
      'recovery-review':'Revisar recuperación y exigencia',
      'maintain-review':'Valorar mantener la prescripción',
    })[review.kind];
    const detail=title?`<details class="m26-next-session-strength-detail m26-preparation-progression" data-coach-preparation-progression><summary>${escapeHtml(title)}</summary>
      <p>${escapeHtml(review.sets)} <span>series registradas</span> · ${escapeHtml(review.load)} ${escapeHtml(review.unit)}</p>
      <dl class="m26-next-session-plan-counts">
      <div><dt>Repeticiones totales anteriores</dt><dd>${escapeHtml(review.previous.totalReps)}</dd></div>
      <div><dt>Repeticiones totales recientes</dt><dd>${escapeHtml(review.latest.totalReps)}</dd></div>
      <div><dt>RPE medio anterior</dt><dd>${escapeHtml(review.previous.averageRpe)}</dd></div>
      <div><dt>RPE medio reciente</dt><dd>${escapeHtml(review.latest.averageRpe)}</dd></div></dl>
      <small>${escapeHtml(review.pointsUsed)} <span>exposiciones comparables revisadas</span></small>
      <p class="m26-data-footnote">Misma carga y contexto registrados en el historial. Confirma técnica, material y recuperación actuales antes de ajustar la prescripción.</p>
      </details>`:'';
    return `<article${relevant?' data-coach-prepared-exercise':''}><div><strong>${escapeHtml(item.exerciseName||item.exerciseId)}</strong><small>${escapeHtml(nextSessionPrepDate(item.completedAt))}</small>${relevant?'<small class="m26-prepared-exercise-label">En la sesión preparada</small>':''}</div><span>${escapeHtml(metrics||'Exposición confirmada')}</span>${detail}${relevant?renderPreparationStrengthHistory(item.strengthHistory):''}</article>`;
  }).join('')}</div>`;
}
function nextSessionPrepDecisionRows(prep,{isCoach=false}={}){
  const continuity=isCoach&&prep?.decisionContinuity?.clientId===prep.clientId?prep.decisionContinuity:null;
  const rows=continuity?.open??(Array.isArray(prep?.decisions?.open)?prep.decisions.open:[]);
  const priorityLabels={overdue:'Revisión vencida',today:'Revisión hoy','by-appointment':'Hasta el día de la cita',later:'Revisión posterior',undated:'Sin fecha de revisión'};
  const outcomeLabels={improved:'Mejoró',stable:'Estable',worse:'Empeoró',mixed:'Mixto',not_assessable:'No evaluable'};
  const openMarkup=rows.length?`<div class="m26-next-session-decisions">${rows.map(item=>`<article><div><strong>${item.signalSummary?`<span data-m26-user-content>${escapeHtml(item.signalSummary)}</span>`:'Señal registrada'}</strong>${badge(priorityLabels[item.reviewPriority]||(item.reviewAt?`Revisar ${item.reviewAt}`:'Pendiente'),['overdue','today'].includes(item.reviewPriority)?'warning':'neutral')}</div>${continuity&&item.reviewAt?`<small>${escapeHtml(nextSessionPrepDate(item.reviewAt))}</small>`:''}<p><b>Decisión</b> · ${item.decisionSummary?`<span data-m26-user-content>${escapeHtml(item.decisionSummary)}</span>`:'Sin detalle'}</p><p><b>Intervención</b> · ${item.interventionSummary?`<span data-m26-user-content>${escapeHtml(item.interventionSummary)}</span>`:'Sin detalle'}</p><p><b>Esperado</b> · ${item.expectedOutcome?`<span data-m26-user-content>${escapeHtml(item.expectedOutcome)}</span>`:'Sin detalle'}</p></article>`).join('')}</div>`:'<p class="m26-next-session-empty">Sin decisiones Action Outcome abiertas.</p>';
  if(!continuity)return openMarkup;
  const recent=continuity.recent;
  const extra=continuity.openCount-rows.length;
  return `<div class="m26-prep-decision-continuity" data-prep-decision-continuity>
    ${continuity.pendingByAppointment?`<p><strong>${escapeHtml(continuity.pendingByAppointment)}</strong> · <span>${continuity.appointmentDay?'Revisiones previstas hasta el día de la cita':'Revisiones previstas hasta hoy'}</span></p>`:''}
    ${openMarkup}
    ${extra>0?`<small><span>Más decisiones en el expediente</span> · ${escapeHtml(extra)}</small>`:''}
    <details class="m26-prep-decision-history"><summary><span>Resultados documentados · 28 días</span><strong>${escapeHtml(continuity.recentCount)}</strong></summary>
      ${recent.length?`<div class="m26-next-session-decisions">${recent.map(item=>`<article><div><strong>${escapeHtml(outcomeLabels[item.outcomeStatus])}</strong><small>${escapeHtml(nextSessionPrepDate(item.reviewedAt))}</small></div><p><b>Decisión</b> · ${item.decisionSummary?`<span data-m26-user-content>${escapeHtml(item.decisionSummary)}</span>`:'Sin detalle'}</p><p><b>Intervención</b> · ${item.interventionSummary?`<span data-m26-user-content>${escapeHtml(item.interventionSummary)}</span>`:'Sin detalle'}</p><p><b>Resultado observado</b> · <span data-m26-user-content>${escapeHtml(item.outcomeSummary)}</span></p><p><b>Evidencia registrada</b> · <span data-m26-user-content>${escapeHtml(item.outcomeEvidence)}</span></p></article>`).join('')}</div>${continuity.recentCount>recent.length?`<small><span>Más resultados en el expediente</span> · ${escapeHtml(continuity.recentCount-recent.length)}</small>`:''}`:'<p class="m26-next-session-empty">Sin resultados documentados en este periodo.</p>'}
      <small>Historial cargado. La evidencia registrada no demuestra causalidad.</small>
    </details>
    ${continuity.excludedClosedCount?`<p class="m26-data-footnote"><span>Cierres fuera de los indicadores por documentación insuficiente</span> · ${escapeHtml(continuity.excludedClosedCount)}</p>`:''}
    ${continuity.unverifiedCount?`<p class="m26-data-footnote"><span>Seguimientos pendientes de verificación</span> · ${escapeHtml(continuity.unverifiedCount)}</p>`:''}
    <button type="button" class="m26-text-action" data-m26-coach-action="true" data-m26-client-id="${escapeHtml(prep.clientId)}" data-m26-target-area="expediente" data-m26-target-focus="action-outcome">Consultar seguimiento completo</button>
  </div>`;
}
function exactVisiblePublishedSession(sessions,sessionId){
  if(!sessionId||!Array.isArray(sessions))return false;
  return sessions.some((item)=>String(item?.id||'')===String(sessionId)
    &&item?.publication?.status==='published'
    &&item?.publication?.visibleToClient!==false);
}
export function renderCoachSinceLastReview(review){
  if(review?.available!==true)return '';
  const value=Number.isSafeInteger(review.confirmedSessions)
    &&review.confirmedSessions>=0?review.confirmedSessions:null;
  const message=value===null
    ?'No hay evidencia suficiente para contar sesiones tras la revisión.'
    :value===0
      ?'No constan nuevas ejecuciones fechadas y confirmadas en el historial cargado.'
      :value+' '+(value===1?'sesión confirmada':'sesiones confirmadas')
        +' desde el día siguiente de la última revisión.';
  return '<section class="m26-coach-review-delta" data-m26-coach-review-delta aria-label="Cambios desde la última revisión del Coach">'
    +'<div><span class="m26-eyebrow">Seguimiento profesional</span>'
    +'<h3>Desde la última revisión</h3>'
    +'<p>'+escapeHtml(message)+'</p>'
    +'<small>Revisión registrada: '+escapeHtml(review.reviewedAt)
    +(review.latestSessionAt?' · Última sesión: '+escapeHtml(review.latestSessionAt):'')
    +'</small></div>'
    +'<p class="m26-data-footnote">Solo ejecuciones confirmadas con fecha real dentro de este expediente. El IRI inicial permanece separado. No se atribuye causalidad ni se ajusta el plan automáticamente.</p>'
    +'</section>';
}
// Reuse the canonical completion model; a count of performed sets alone is
// not proof that the original prescription was followed.
function renderNextSessionPlanEvidence(last){
  const model=last?.planEvidence;
  if(model?.kind==='verified'){
    const c=model.coverage;
    const cell=(label,value)=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
    const rows=Array.isArray(c.strengthDetail)?c.strengthDetail:[];
    const showValue=v=>v==null?'Sin dato':escapeHtml(v);
    const detail=rows.length?`<details class="m26-next-session-strength-detail"><summary>Repeticiones y cargas por serie</summary>
      <p class="m26-data-footnote">Valores originales y registrados. Cargas realizadas solo si están verificadas en kg; no se convierten unidades ni se presupone la misma técnica o base de carga.</p>
      <ol>${rows.map(r=>`<li><strong>${escapeHtml(r.exerciseName||'Ejercicio sin nombre en catálogo')} · <span>Serie</span> ${escapeHtml(r.setNumber)}</strong>
      <dl class="m26-next-session-plan-counts">
      <div><dt>Repeticiones previstas</dt><dd>${showValue(r.plannedReps)}</dd></div>
      <div><dt>Repeticiones registradas</dt><dd>${showValue(r.actualReps)}</dd></div>
      <div><dt>Carga prevista</dt><dd>${showValue(r.plannedLoad)}</dd></div>
      <div><dt>Carga registrada (kg)</dt><dd>${r.actualLoadKg==null?'Sin dato':escapeHtml(r.actualLoadKg)+' kg'}${r.actualLoadBasis?`<small>${escapeHtml(r.actualLoadBasis)}</small>`:''}</dd></div></dl></li>`).join('')}</ol>
      ${c.strengthDetailTotal>rows.length?'<small>Vista parcial de las series vinculadas al plan.</small>':''}</details>`:'';
    return `<section class="m26-next-session-series-evidence" data-m26-coach-plan-executed data-m26-coach-plan-coverage="verified" aria-label="Correspondencia con la prescripción original">
      <strong>Correspondencia con la prescripción original</strong>
      <dl class="m26-next-session-plan-counts">
      ${cell('Series previstas',c.plannedSets)}
      ${cell('Series previstas registradas',c.matchedRecordedSets)}
      ${cell('Series previstas omitidas',c.matchedSkippedSets)}
      ${cell('Series previstas sin correspondencia',c.unresolvedPlannedSets)}
      ${c.unlinkedRecordedSets?cell('Otros registros de series',c.unlinkedRecordedSets):''}
      ${c.unlinkedSkippedSets?cell('Otras omisiones registradas',c.unlinkedSkippedSets):''}
      </dl>
      ${detail}
      <small>La correspondencia describe registros y omisiones, no el cumplimiento de intensidad, técnica ni objetivos. Las sustituciones y los cambios del plan se revisan por separado.</small>
    </section>`;
  }
  if(model?.kind==='invalid')return '<p class="m26-data-footnote" data-m26-coach-plan-coverage="invalid">La prescripción original contiene datos incompatibles; no se certifica la comparación.</p>';
  if(model?.kind==='pending')return '<p class="m26-data-footnote" data-m26-coach-plan-coverage="pending">Registro local: la comparación todavía no está confirmada.</p>';
  const notice=model?.kind==='unverified'?'<p class="m26-data-footnote" data-m26-coach-plan-coverage="unverified">No se puede verificar la correspondencia de todas las series con el plan original.</p>':'';
  const facts=last?.seriesEvidence;
  if(!facts)return notice;
  const parts=[facts.recordedSets+' registradas',facts.skippedSets?facts.skippedSets+' omitidas expresamente':null,facts.unrecordedSets?facts.unrecordedSets+' sin registro':null].filter(Boolean).join(' · ');
  return notice+'<div class="m26-next-session-series-evidence" data-m26-coach-plan-executed>'+
    '<strong>Recuento descriptivo de la ejecución; no acredita correspondencia con el plan.</strong>'+
    '<p>'+escapeHtml(parts)+'</p><small>Plan original: '+escapeHtml(facts.plannedSets)+
    ' series · Ejecución: '+escapeHtml(facts.executionSets)+
    ' series. Solo resultados confirmados; los datos ausentes no cuentan como realizados.</small></div>';
}
function renderNextSessionPreparation(prep,{canStartSession=true,role='coach',publishedSessions=[],contextOnly=false,preparedScopeVerified=false}={}){
  if(!prep)return '';
  const appointment=prep.appointment;
  const session=prep.session||{};
  const adherence=Number.isFinite(prep?.progress?.adherencePercent)
    ?`${prep.progress.adherencePercent}%`
    :'—';
  const reasons=Array.isArray(prep.reviewReasons)?prep.reviewReasons:[];
  const feedback=prep?.lastExecution?.feedback||{};
  const feedbackParts=[
    Number.isFinite(prep?.progress?.lastExecutionRpe)?`RPE sesión ${prep.progress.lastExecutionRpe}`:null,
    feedback.comment||null,
    feedback.pain?'Dolor registrado en la última sesión':null,
    feedback.painNotes||null,
  ].filter(Boolean);
  const iri=prep.iri;
  const isCoach=String(role||'').trim().toLowerCase()==='coach';
  const premiumReview=isCoach?buildCoachSessionReviewCues(prep):null;
  const advisory=Boolean(premiumReview?.items?.length);
  const tone=prep.reviewRequired||advisory?'warning':'success';
  const premiumReviewMarkup=advisory
    ?'<section class="m26-next-session-premium-review" data-premium-coach-review aria-labelledby="m26-premium-coach-review-title">'
      +'<div><p class="m26-eyebrow">Decisión personalizada · Coach</p><h3 id="m26-premium-coach-review-title">Qué conviene contrastar hoy</h3>'
      +'<p>Señales recientes que pueden justificar una conversación antes de adaptar la sesión.</p></div>'
      +'<ul>'+premiumReview.items.map((item)=>`<li data-coach-cue="${escapeHtml(item.kind)}"><strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.detail)}</p><small>${escapeHtml(item.sourceLabel)}</small>
        ${item.observations.length?(item.kind==='trend'?`<table class="m26-coach-cue-comparison" aria-label="Comparación de cuatro registros de bienestar"><thead><tr><th scope="col">Indicador</th><th scope="col">Promedio anterior</th><th scope="col">Promedio reciente</th></tr></thead><tbody>${item.observations.map(row=>`<tr><th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.previous)}/10</td><td>${escapeHtml(row.recent)}/10</td></tr>`).join('')}</tbody></table>`:`<dl class="m26-coach-cue-observations">${item.observations.map(row=>`<div><dt>${escapeHtml(row.label)}</dt><dd><b>${escapeHtml(row.value)}/10</b></dd></div>`).join('')}</dl>`):''}</li>`).join('')+'</ul>'
      +'<small>Información contextual, no evaluación clínica. No se modifican cargas, ejercicios, horarios ni publicaciones automáticamente.</small>'
      +'</section>'
    :'';
  const reviewAction=prep.reviewRequired
    ?isCoach
      ?`<button type="button" class="m26-primary-action" data-m26-coach-action="true" data-m26-client-id="${escapeHtml(prep.clientId||'')}" data-m26-target-area="expediente" data-m26-target-focus="action-outcome">Revisar seguimiento antes de entrenar</button>`
      :'<button type="button" class="m26-primary-action" data-m26-area="expediente">Revisar seguimiento antes de entrenar</button>'
    :'';
  const builderClass=prep.reviewRequired?'':' class="m26-primary-action"';
  const canReusePrepared=Boolean(session.startable===true&&exactVisiblePublishedSession(publishedSessions,session.id));
  const builderAction=canReusePrepared
    ?`<button type="button"${builderClass} data-workflow-action="reuse-session" data-entity-id="${escapeHtml(session.id)}">Adaptar una copia de esta sesión</button>`
    :`<button type="button"${builderClass} data-workflow-action="open-session-builder">Continuar o crear sesión</button>`;
  return `<section class="m26-panel m26-next-session-prep" data-next-session-preparation tabindex="-1">
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Preparar próxima sesión</p>
        <h2>Contexto operativo antes de entrenar</h2>
        <p>Reúne datos confirmados para reducir búsquedas y ayudar al Coach a revisar el contexto antes de decidir.</p>
      </div>
      ${badge(prep.reviewRequired?'Revisión del Coach requerida':advisory?'Contexto para contrastar':'Contexto listo',tone)}
    </div>
    <div class="m26-next-session-summary">
      <article>
        <span>Próxima sesión</span>
        <strong>${session.title?`<span data-m26-user-content>${escapeHtml(session.title)}</span>`:'Sin sesión preparada'}</strong>
        <small>${escapeHtml(appointment?nextSessionPrepDate(appointment.startAt):'Sin cita futura confirmada')}</small>
      </article>
      <article>
        <span>Adherencia · 28 días</span>
        <strong>${escapeHtml(adherence)}</strong>
        <small>${escapeHtml(scheduledCompletionCopy(prep.progress))}</small>
      </article>
      <article>
        <span>Calidad de contexto</span>
        <strong>${escapeHtml(prep.progress.dataQuality||'limitada')}</strong>
        <small>${escapeHtml(`${prep.evidence.exerciseMemories} ejercicios con memoria · ${prep.decisions.openCount} decisiones abiertas`)}</small>
      </article>
      <article>
        <span>Última ejecución</span>
        <strong>${escapeHtml(prep.progress.lastExecutionRpe==null?'Sin RPE':`RPE ${prep.progress.lastExecutionRpe}`)}</strong>
        <small>${escapeHtml(nextSessionPrepDate(prep.progress.lastExecutionAt))}</small>
      </article>
    </div>
    ${isCoach?renderPreparationAdherenceDetail(prep.progress?.adherenceDetail):''}
    ${renderCoachSinceLastReview(prep.sinceLastReview)}
    ${reasons.length?`<div class="m26-next-session-review"><strong>Antes de iniciar, revisa</strong><ul>${reasons.map((item)=>`<li>${escapeHtml(item.label)}</li>`).join('')}</ul></div>`:''}
    ${premiumReviewMarkup}
    <div class="m26-next-session-actions">
      ${reviewAction}
      ${contextOnly?'<a class="m26-text-action" href="#m26-coach-session-cards">Consultar sesiones preparadas</a>':builderAction}
      ${prep.reviewRequired?'':'<button type="button" data-m26-area="expediente">Abrir expediente completo</button>'}
      ${!contextOnly&&canStartSession&&canReusePrepared?`<button type="button" data-workflow-action="start-published-session" data-entity-id="${escapeHtml(session.id)}">Comenzar entrenamiento preparado</button>`:''}
    </div>
    ${isCoach&&preparedScopeVerified?(prep.preparedOutline===null&&session.id?'<p class="m26-field-help" data-coach-outline-unverified>No se pudo verificar la estructura de la sesión preparada. Consulta la prescripción original.</p>':renderPreparedSessionOutline(prep.preparedOutline)):''}
    <div class="m26-next-session-grid">
      <article class="m26-next-session-card">
        <div class="m26-next-session-card-head"><div><p class="m26-eyebrow">Bienestar</p><h3>Último registro de bienestar</h3></div><small>${escapeHtml(nextSessionPrepDate(prep.progress.latestCheckinAt))}</small></div>
        ${nextSessionPrepCheckin(prep)}
        ${nextSessionPrepDeviceContext(prep)}
      </article>
      <article class="m26-next-session-card">
        <div class="m26-next-session-card-head"><div><p class="m26-eyebrow">Última sesión</p><h3>Comentarios y esfuerzo</h3></div><small>${escapeHtml(nextSessionPrepDate(prep.progress.lastExecutionAt))}</small></div>
        <p>${escapeHtml(feedbackParts.join(' · ')||'Sin feedback final confirmado.')}</p>
        ${isCoach?renderNextSessionPlanEvidence(prep.lastExecution):renderNextSessionPlanEvidence(prep.lastExecution?{...prep.lastExecution,planEvidence:null}:null)}
      </article>
      <article class="m26-next-session-card">
        <div class="m26-next-session-card-head"><div><p class="m26-eyebrow">Punto de partida</p><h3>Diagnóstico IRI inicial</h3></div><small>${escapeHtml(iri?nextSessionPrepDate(iri.assessmentDate):'Sin IRI confirmado')}</small></div>
        <p>${escapeHtml(iri?.label||iri?.detail||'Sin contexto IRI disponible.')}</p>
        ${iri?.detail&&iri.detail!==iri.label?`<small>${escapeHtml(iri.detail)}</small>`:''}
      </article>
      <article class="m26-next-session-card">
        <div class="m26-next-session-card-head"><div><p class="m26-eyebrow">Criterio pendiente</p><h3>${isCoach&&prep.decisionContinuity?'Decisiones y resultados':'Decisiones abiertas'}</h3></div>${badge(countLabel(isCoach&&prep.decisionContinuity?prep.decisionContinuity.openCount:prep.decisions.openCount,'abierta','abiertas'),prep.decisions.overdueCount?'warning':'neutral')}</div>
        ${nextSessionPrepDecisionRows(prep,{isCoach})}
      </article>
    </div>
    <article class="m26-next-session-card m26-next-session-load-card">
      <div class="m26-next-session-card-head"><div><p class="m26-eyebrow">Memoria de ejecución</p><h3>Cargas y esfuerzo recientes por ejercicio</h3></div><small>Datos confirmados</small></div>
      ${nextSessionPrepExerciseRows(prep,{isCoach})}
    </article>
    <p class="m26-data-footnote">${escapeHtml(prep.safety.note)} La revisión del Coach es obligatoria antes de convertir este contexto en una decisión.</p>
  </section>`;
}

export function renderSessionsRoute(vm){
  const isClient=vm.role==='client';
  // Only the QA-gated U60 Client calendar is injected here by application.js.
  // Place it INSIDE the existing route scroller, never after the mobile dock.
  const qaDatedPanel=isClient&&typeof vm.qaDatedPanel==='string'?vm.qaDatedPanel:'';
  const serviceActive=vm.serviceActive!==false;
  const clientContextBar=!isClient?professionalClientContextBar(vm.clientContext,{activeArea:'sesion'}):'';
  const resumeLocal=vm.detachedReviewAvailable===true&&serviceActive&&vm.clientId&&['client','coach'].includes(vm.role)
    ?'<section class="m26-panel m26-panel-soft" data-resume-local-workout><h3>¿Se interrumpió tu entrenamiento?</h3><p>Continúa una sesión guardada en este dispositivo, sin iniciar otra.</p><button type="button" class="m26-text-action" data-session-action="resume-local-workout">Recuperar entrenamiento</button><p role="status" aria-live="polite" data-resume-local-workout-status></p></section>':'';
  const detachedReview=vm.detachedReviewAvailable===true&&serviceActive&&vm.clientId&&['client','coach'].includes(vm.role)
    ?'<details class="m26-panel m26-panel-soft" data-session-conflict-review><summary>Revisar copias locales</summary><p>Consulta las copias de sesiones disponibles en este dispositivo, sin iniciar un entrenamiento.</p><button type="button" class="m26-text-action" data-session-action="review-detached-copies">Comprobar copias</button><p role="status" aria-live="polite" data-session-conflict-review-status></p></details>':'';
  if(lacksTrainingSurface(vm.serviceKind)){
    return `<div class="m26-route" data-service-kind="none">${clientContextBar}
      <section class="m26-route-intro"><div><p class="m26-eyebrow">Sin entrenamiento activo</p><h2>Sin sesiones de entrenamiento</h2><p>El IRI puede completarse y generar sus informes sin crear, programar ni ejecutar sesiones de entrenamiento.</p></div>${badge('Sin entrenamiento activo','neutral')}</section>
      <section class="m26-panel m26-panel-soft"><div class="m26-action-grid"><button type="button" class="m26-primary-action" data-m26-area="iri">Abrir / completar IRI</button><button type="button" data-m26-area="informes">Informes IRI</button></div></section>
      ${qaDatedPanel}
    </div>`;
  }
  const clientSessionGuideAttribute=isClient&&vm.sessions.length
    ?' data-m26-client-guide="session-surface"'
    :'';
  const clientRunnableSession=isClient?(vm.sessions||[]).find((item)=>item?.canClientStart===true&&item?.id):null;
  const coachRunnableSession=!isClient?(vm.sessions||[]).find((item)=>sessionReadyToStart(item?.raw||item)&&item?.id):null;
  const hasPublishedSession=isClient?Boolean(clientRunnableSession):Boolean(coachRunnableSession);
  const hasConflictingAppointment=vm.nextSessionPreparation?.session?.source==='appointment-mismatch';
  const preparedSession=!isClient?vm.nextSessionPreparation?.session:null;
  const mayStartDirectly=hasPublishedSession&&!hasConflictingAppointment&&(!preparedSession||preparedSession.startable===true)&&(!preparedSession?.id||exactVisiblePublishedSession(vm.sessions,preparedSession.id)&&sessionReadyToStart((vm.sessions||[]).find((item)=>item?.id===preparedSession.id)?.raw||(vm.sessions||[]).find((item)=>item?.id===preparedSession.id)));
  const preparedSessionAttribute=preparedSession?.id?` data-entity-id="${escapeHtml(preparedSession.id)}"`:(clientRunnableSession||coachRunnableSession)?.id?` data-entity-id="${escapeHtml((clientRunnableSession||coachRunnableSession).id)}"`:'';
  const directStart=serviceActive&&isClient&&!clientRunnableSession
    ?'<p class="m26-field-help" role="status">No tienes una sesión autónoma disponible para iniciar. Las sesiones presenciales las dirige tu Coach.</p>'
    :serviceActive
      ?`<button type="button" class="m26-primary-action" data-workflow-action="start-published-session"${preparedSessionAttribute}${mayStartDirectly?'':' disabled aria-disabled="true"'}>${isClient?'Iniciar sesión guiada':'Iniciar sesión programada'}</button>`
      :`<span class="m26-field-help" role="status">Entrenamiento en pausa · consulta las sesiones disponibles</span>`;
  const primary=vm.canBuild
    ?`<div class="m26-inline-actions"><button type="button" data-workflow-action="open-session-builder">Continuar o crear sesión</button>${directStart}</div>`
    :directStart;
  const prep=!isClient?renderNextSessionPreparation(vm.nextSessionPreparation,{canStartSession:serviceActive,role:vm.role,publishedSessions:vm.sessions,preparedScopeVerified:vm.role==='coach'&&Boolean(vm.clientId)&&vm.clientId===vm.nextSessionPreparation?.clientId}):'';
  const pausedNotice=!serviceActive?'<section class="m26-notice is-warning" role="status"><strong>Entrenamiento en pausa</strong><p>Puedes consultar planificación, historial y contexto. Reanuda el servicio antes de iniciar una nueva sesión.</p></section>':'';
  const coachStartReadiness=!isClient&&serviceActive&&!mayStartDirectly
    ?`<section class="m26-coach-start-readiness" role="status" data-coach-start-readiness>
       <div><strong>${hasConflictingAppointment?"Revisar la cita vinculada":hasPublishedSession?"Preparación pendiente":"No hay una sesión iniciable"}</strong>
       <p>${hasConflictingAppointment?"La sesión seleccionada no coincide con la cita prevista; revisa la vinculación antes de empezar.":hasPublishedSession?"Comprueba el estado de publicación y la preparación de la siguiente sesión.":"Prepara y publica una sesión válida antes de comenzar el entrenamiento."}</p></div>
       <button type="button" class="m26-text-action" data-m26-area="${hasConflictingAppointment?"agenda":"planificacion"}">${hasConflictingAppointment?"Revisar agenda":"Revisar planificación"}</button>
     </section>`
    :'';
  const deviceSessionContext=isClient&&vm.wearableContext?.summary&&Number(vm.wearableContext.summary.daysWithData||0)>0
    ?`<section class="m26-session-device-context" aria-label="Actividad confirmada junto al entrenamiento">
      <div><p class="m26-eyebrow">CONTEXTO · ÚLTIMOS SIETE DÍAS</p><h3>Tu actividad y recuperación</h3>
      <p>Información confirmada para consultar junto a tus sesiones, sin modificar la planificación.</p></div>
      ${deviceConfirmedStats(vm.wearableContext.summary)}
      <button type="button" data-m26-area="actividad">Ver mis dispositivos</button>
      </section>`
    :'';
  return `<div class="m26-route">${clientContextBar}<section class="m26-route-intro"${clientSessionGuideAttribute}><div><p class="m26-eyebrow">Motor de sesiones</p><h2>${isClient?'Tus sesiones guiadas':'Construcción y publicación de sesiones'}</h2><p>${isClient?'Elige la sesión preparada para ti y sigue las indicaciones paso a paso.':'Construye desde el catálogo, revisa la vista previa y controla de forma expresa qué recibe el cliente.'}</p></div>${primary}</section>${pausedNotice}${resumeLocal}${coachStartReadiness}${deviceSessionContext}${prep}${vm.role==='coach'&&vm.clientId&&serviceActive?'<section class="m26-panel" data-connected360-coach-activity hidden></section>':''}<section class="m26-content-grid"><section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">${isClient?'Disponibles':'Ciclo de publicación'}</p><h2>${isClient?'Sesiones para realizar':'Sesiones del expediente'}</h2></div>${!isClient?badge(`${vm.sessionCounts?.published||0} publicadas`,'success'):''}</div>${publicationList(vm.sessions,'session',isClient?'No hay sesiones disponibles':'Sin sesiones preparadas',{clientView:isClient,canStartSession:serviceActive})}</section><section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Historial</p><h2>${isClient?'Tus sesiones realizadas':'Ejecuciones confirmadas'}</h2></div></div>${recordList(vm.executions,'Sin ejecuciones confirmadas')}</section></section>${!isClient?'<p class="m26-notice">Los borradores locales no aparecen como publicados: se recuperan con “Continuar o crear sesión”.</p>':''}${detachedReview}${detachedReview&&vm.protectedRecoveryReviewAvailable===true?renderProtectedRecoveryReview():''}${workflowStatus('session')}${qaDatedPanel}</div>`;
}
// Sort the already authorized publication projection by report period, not
// creation time or title. Undated legacy reports remain accessible.
export function orderClientReports(items=[]){
  return [...(Array.isArray(items)?items:[])].sort((a,b)=>
    String(b?.clientContent?.reportPeriodEnd||'').localeCompare(String(a?.clientContent?.reportPeriodEnd||'')));
}
function clientIriEvidenceDetails(diagnosis){
  const domains=diagnosis?.domains||{};
  const rows=[['Movilidad','mobility'],['Fuerza funcional','strength'],['Capacidad funcional','cardio'],['Composición corporal','bodyComposition']];
  return `<details class="m26-client-iri-detail" data-client-iri-detail><summary>Ver diagnóstico</summary>
    <p>Tu diagnóstico inicial es el punto de partida. Las mediciones posteriores pertenecen a tu seguimiento.</p>
    <dl>${rows.map(([label,key])=>`<div><dt>${escapeHtml(label)}</dt><dd>${domains[key]===true?'Registro disponible':'No disponible en esta vista'}</dd></div>`).join('')}</dl>
    <p>Consulta los documentos emitidos para conocer los resultados completos de la evaluación.</p>
  </details>`;
}
export function renderReportsRoute(vm){
  const isClient=vm.role==='client';
  const reports=isClient?orderClientReports(vm.reports):vm.reports;
  const endedHistory=isClient&&Array.isArray(vm.endedTrainingHistory)
    ?renderCompletedSessionHistory({executions:vm.endedTrainingHistory},{hideEmpty:true})||
      '<section class="m26-panel m26-rc39-history" aria-label="Historial de entrenamientos"><div class="m26-panel-heading"><div><h3>Historial de entrenamientos</h3><p>No hay sesiones confirmadas disponibles en esta vista.</p></div></div></section>'
    :'';
  const iriId=vm.latestIri?.id||'';
  const confirmedIriId=vm.iriDiagnosis?.confirmed===true?String(vm.iriDiagnosis.assessmentId||iriId||''):'';
  const diagnosis=confirmedIriId?vm.iriDiagnosis:null;
  const clientDiagnosis=isClient&&diagnosis?`<section class="m26-panel m26-iri-diagnosis-card" data-iri-diagnosis data-assessment-id="${escapeHtml(diagnosis.assessmentId)}"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Documento principal</p><h2>Diagnóstico IRI</h2><p>Evaluación confirmada · ${escapeHtml(diagnosis.dateLabel)}</p></div>${badge(`Revisión ${diagnosis.revision}`,'success')}</div><div class="m26-iri-diagnosis-meta">${field('Fecha de evaluación',diagnosis.dateLabel)}${field('Clasificación',diagnosis.classification)}${field('Estado',diagnosis.processLabel)}${field('Versión o revisión',`Revisión ${diagnosis.revision}`)}</div>${clientIriEvidenceDetails(diagnosis)}<div class="m26-external-report-actions">${diagnosis.previewAvailable!==false?`<button type="button" data-workflow-action="generate-client-iri-report" data-assessment-id="${escapeHtml(diagnosis.assessmentId)}">Vista previa actual</button>`:''}<button type="button" class="m26-primary-action" data-workflow-action="refresh-issued-iri-history">Ver versiones emitidas</button></div><div data-iri-issued-history aria-live="polite"></div>${workflowStatus('iri-report')}<div data-iri-external-report-host data-assessment-id="${escapeHtml(diagnosis.assessmentId)}"></div></section>`:isClient?`<section class="m26-notice"><strong>Diagnóstico IRI pendiente</strong><p>Tu diagnóstico aparecerá aquí cuando la evaluación esté confirmada.</p></section>`:'';
  const iriDocuments=!isClient&&confirmedIriId?`<section class="m26-panel m26-panel-soft m26-iri-report-access" data-iri-report-assessment="${escapeHtml(confirmedIriId)}"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Diagnóstico inicial confirmado</p><h2>Documentos del IRI</h2><p>Se generan directamente desde la evaluación remota confirmada. No es necesario volver a completar el formulario.</p></div>${badge('Listos para generar','success')}</div><div class="m26-action-grid"><button type="button" data-workflow-action="generate-client-iri-report">Vista previa Cliente</button><button type="button" data-workflow-action="generate-coach-iri-report">Vista previa Coach / Admin</button><button type="button" class="m26-primary-action" data-workflow-action="issue-client-iri-report">Emitir y archivar Cliente</button><button type="button" data-workflow-action="issue-coach-iri-report">Emitir y archivar Coach / Admin</button></div><div class="m26-inline-actions"><button type="button" data-workflow-action="refresh-issued-iri-history">Actualizar versiones emitidas</button></div><div data-iri-issued-history aria-live="polite"></div>${workflowStatus('iri-report')}</section>`:'';
  // Confirmed baseline documents are independent of training history.
  // This mode only exists for the verified QA Coach when a selected-client
  // archive is not loaded. Never present partial history as zero reports.
  if(vm.initialIriOnly===true){
    const pending='<section class="m26-notice" role="status"><strong>Diagnóstico IRI pendiente de confirmar</strong><p>Solo se emiten documentos de evaluaciones iniciales confirmadas.</p></section>';
    return `<div class="m26-route" data-iri-baseline-only="true"><section class="m26-route-intro"><div><p class="m26-eyebrow">Diagnóstico IRI</p><h2>Documentos del diagnóstico inicial</h2><p>El diagnóstico confirmado está disponible. Los informes de evolución requieren verificar primero el historial del cliente.</p></div></section>${iriDocuments||pending}</div>`;
  }
  const editor=vm.canManage&&hasTrainingSurface(vm.serviceKind)?`<form class="m26-panel m26-panel-soft m26-report-editor" data-workflow-form="report-approval" data-guided-required-form><div class="m26-panel-heading"><div><p class="m26-eyebrow">Edición profesional</p><h2>Preparar informe IBERFIT</h2><p>Los informes de entrenamiento se preparan desde sesiones confirmadas, sin depender del IRI inicial. Vista previa y borrador privado antes de publicar.</p></div>${badge('Formato A4 premium','neutral')}</div><input type="hidden" name="assessmentId" value="${escapeHtml(confirmedIriId)}"><input type="hidden" name="reportType" value=""><input type="hidden" name="premiumEvidenceSignature" value=""><input type="hidden" name="entityId" value="">${!confirmedIriId?'<div class="m26-notice" role="status"><strong>Evolución sin IRI inicial</strong><p>Puedes preparar, guardar y previsualizar un informe de entrenamiento. La aprobación se habilita al seleccionar un formato compatible con evidencia confirmada. La entrega al cliente siempre requiere una publicación posterior y expresa.</p></div>':''}<label class="m26-report-draft-picker">Borradores guardados<select data-report-draft-choice aria-label="Elegir borrador de informe"><option value="">Preparar un informe nuevo</option></select></label><section class="m26-notice m26-draft-recovery" data-draft-recovery-prompt hidden aria-label="Edición recuperable"><div class="m26-draft-recovery-message" role="status" aria-live="polite"><strong>Edición recuperable</strong><p data-draft-recovery-copy></p></div><div class="m26-inline-actions"><button type="button" class="m26-primary-action" data-draft-recovery-action="restore-draft-recovery">Recuperar como copia privada</button><button type="button" data-draft-recovery-action="discard-draft-recovery">Descartar recuperación</button></div></section><div class="m26-field-grid"><label class="m26-wide">Título<input name="title" maxlength="140" value="Informe de evolución IBERFIT" required></label><label>Inicio del periodo<input type="date" name="periodStart" required></label><label>Fin del periodo<input type="date" name="periodEnd" required></label><label class="m26-wide">Resumen del periodo<textarea name="summary" maxlength="2500" required></textarea></label><label class="m26-wide">Conclusiones<textarea name="conclusions" maxlength="2500" required></textarea></label><label class="m26-wide">Recomendaciones y próximos pasos<textarea name="recommendations" maxlength="2500" required></textarea></label></div><section class="m26-report-preview" aria-label="Criterios de revisión del informe"><p class="m26-eyebrow">Revisión previa</p><h3>Comprobación editorial</h3><p>Confirma que el texto distingue datos objetivos, interpretación profesional y próximos pasos; evita diagnósticos y afirmaciones no respaldadas.</p><label><input type="checkbox" name="reviewAccepted" required> He revisado íntegramente el contenido y confirmo que está listo para aprobación interna.</label></section><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><div class="m26-inline-actions"><button type="button" data-workflow-action="save-report-draft">Guardar borrador</button><button type="button" data-draft-conflict-copy data-workflow-action="copy-report-conflict" hidden>Guardar una copia privada</button><label class="m26-premium-coach-comment"><span>Comentario del coach</span><textarea name="coachComment" maxlength="2500" placeholder="Interpretación profesional, contexto o próximos pasos que quieras dejar registrados."></textarea></label><button type="submit" class="m26-primary-action" data-workflow-action="approve-report" ${confirmedIriId?'':'disabled aria-disabled="true" title="Selecciona primero un informe de entrenamiento con evidencia confirmada"'}>Aprobar informe interno</button></div>${workflowStatus('report')}</form>`:'';
  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Documentación</p><h2>${isClient?'Tus informes IBERFIT':'Informes y publicación'}</h2><p>${isClient?'Consulta tus informes de entrenamiento y, por separado, tu diagnóstico inicial y su documento de bioimpedancia.':'Los documentos del IRI se generan desde la evaluación confirmada. Los informes de evolución mantienen un ciclo separado de aprobación y publicación.'}</p></div>${badge(countLabel(vm.reports.length,'informe','informes'),'neutral')}</section>${endedHistory}${clientDiagnosis}${iriDocuments}<section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Seguimiento</p><h2>Informes de evolución</h2>${isClient?'<p>Los informes con periodo confirmado aparecen del más reciente al más antiguo.</p>':''}</div></div>${publicationList(reports,'report',isClient?'Aún no hay informes disponibles':'Sin informes de evolución preparados',{clientView:isClient})}</section>${editor}${!editor?workflowStatus('report'):''}</div>`;
}
export function renderIntelligenceRoute(vm){
  if(lacksTrainingSurface(vm.serviceKind)){
    return `<div class="m26-route" data-service-kind="none">
      <section class="m26-route-intro"><div><p class="m26-eyebrow">Sin entrenamiento activo</p><h2>Propuestas de entrenamiento no activadas</h2><p>La inteligencia de planificación no genera sesiones ni progresiones mientras la persona no tenga un servicio de entrenamiento activo.</p></div>${badge('Sin entrenamiento activo','neutral')}</section>
      <section class="m26-panel m26-panel-soft"><div class="m26-action-grid"><button type="button" class="m26-primary-action" data-m26-area="iri">Revisar IRI</button><button type="button" data-m26-area="informes">Ver informe IRI</button></div></section>
    </div>`;
  }
  const profile=vm.profile||{};
  const experience=String(profile.experienceLevel||'').trim().toLowerCase();
  const normalizedExperience=experience.startsWith('inic')?'inicial':experience.startsWith('inter')?'intermedio':experience.startsWith('avanz')?'avanzado':'';
  const equipment=Array.isArray(profile.equipment)?profile.equipment.join(', '):'';
  const form=vm.canGenerate?`<form class="m26-panel m26-panel-soft" data-workflow-form="intelligence" data-guided-required-form><div class="m26-panel-heading"><div><p class="m26-eyebrow">La IA propone</p><h2>Generar propuesta de sesión</h2><p>IBERFIT reutiliza solo datos confirmados del expediente. Lo que falte queda pendiente para revisión del Coach.</p></div></div><input type="hidden" name="proposalClientId" value="${escapeHtml(vm.clientId||'')}"><div class="m26-field-grid"><label class="m26-wide">Pregunta o criterio del entrenador<textarea name="coachQuestion" maxlength="1200" placeholder="Ej.: Analiza los datos disponibles, señala limitaciones y propón próximos pasos sin publicar nada."></textarea></label><label>Objetivo<input name="goal" value="${escapeHtml(profile.primaryObjective||'')}" placeholder="Objetivo de esta propuesta" required></label><label>Duración (min)<input type="number" min="20" max="120" name="durationMinutes" value="${escapeHtml(profile.sessionDurationMinutes||'')}" placeholder="Ej. 60" required></label><label>Experiencia<select name="experience" required><option value="">Seleccionar experiencia</option><option value="inicial"${selectedOption(normalizedExperience,'inicial')}>Inicial</option><option value="intermedio"${selectedOption(normalizedExperience,'intermedio')}>Intermedio</option><option value="avanzado"${selectedOption(normalizedExperience,'avanzado')}>Avanzado</option></select></label><label>Modalidad<select name="modality" required><option value="">Seleccionar modalidad</option><option value="hibrido"${selectedOption(profile.modality,'hibrido')}>Híbrido</option><option value="online"${selectedOption(profile.modality,'online')}>En línea</option><option value="presencial"${selectedOption(profile.modality,'presencial')}>Presencial</option></select></label><label>Edad calculada<input type="number" name="ageYears" value="${escapeHtml(vm.ageYears??'')}" readonly aria-describedby="m26-age-help"></label><p id="m26-age-help" class="m26-field-help">Se calcula automáticamente desde la fecha de nacimiento del expediente.</p><label>Material para esta sesión<input name="equipment" value="${escapeHtml(equipment)}" maxlength="1200" placeholder="Ej. mancuernas, banda" aria-describedby="m26-proposal-equipment-help"></label><label>Espacio disponible<select name="space"><option value="unspecified">Sin especificar</option><option value="limited">Reducido, sin desplazamientos ni saltos</option></select></label><p id="m26-proposal-equipment-help" class="m26-wide m26-field-help">Puedes quitar material del perfil habitual. Si dejas el campo vacío, se propondrá solo peso corporal. Separa los materiales con comas.</p></div><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><button type="submit" class="m26-primary-action" data-workflow-action="generate-intelligence">Generar propuesta revisable</button>${vm.ageYears==null?'<p class="m26-notice is-warning">No hay fecha de nacimiento confirmada. La propuesta podrá generarse, pero no aplicará baremos dependientes de la edad.</p>':''}${workflowStatus('intelligence')}<div data-intelligence-preview aria-live="polite"></div>${renderProposalRecovery()}</form>`:'';
  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Motor IBERFIT</p><h2>Inteligencia con criterio</h2><p>Usa adherencia, recuperación y carga histórica. Nunca publica ni progresa cargas automáticamente.</p></div>${badge(vm.alerts.some((x)=>x.severity==='critical')?'Revisión requerida':'Contexto disponible',vm.alerts.some((x)=>x.severity==='critical')?'danger':'success')}</section>${form}<section class="m26-panel"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Historial</p><h2>Propuestas confirmadas</h2></div></div>${recordList(vm.runs,'Sin propuestas remotas')}</section></div>`;
}
/* RC71_0_CHALLENGE_SETTINGS_RENDER_BEGIN */
function rc71ChallengeStatus(item){
  if(!item.available){
    return badge('Pendiente de datos','neutral');
  }

  if(item.completed){
    return badge('Completado','success');
  }

  return badge(`${item.progress??0}%`,'neutral');
}

function rc71ChallengeCard(item){
  const current=item.current===null
    ? '—'
    : `${item.current} ${item.unit||''}`.trim();

  const target=item.target===null
    ? 'Sin objetivo activo'
    : `Objetivo ${item.target} ${item.unit||''}`.trim();

  return `<article class="m26-challenge-card${item.completed?' is-complete':''}">
    <div class="m26-challenge-head">
      <div>
        <p class="m26-eyebrow">Reto personal</p>
        <h3>${escapeHtml(item.title)}</h3>
      </div>
      ${rc71ChallengeStatus(item)}
    </div>
    <p>${escapeHtml(item.detail)}</p>
    <div class="m26-challenge-value">
      <strong>${escapeHtml(current)}</strong>
      <small>${escapeHtml(target)}</small>
    </div>
    ${item.available
      ? `<progress max="100" value="${escapeHtml(item.progress??0)}" aria-label="${escapeHtml(item.title)} ${escapeHtml(item.progress??0)}%">${escapeHtml(item.progress??0)}%</progress>`
      : ''
    }
  </article>`;
}

export function renderChallengesRoute(vm){
  if(!vm.clientId){
    return `<div class="m26-route">${emptyState(
      'Sin contexto para retos',
      'Selecciona un cliente autorizado para ver sus retos.'
    )}</div>`;
  }

  const challenges=Array.isArray(vm.challenges)
    ? vm.challenges
    : [];

  const activeChallenges=challenges.filter((item)=>item?.available===true);
  const challengeGuideAttribute=activeChallenges.length
    ?' data-m26-client-guide="challenge-surface"'
    :'';

  const cards=challenges.length
    ? challenges.map(rc71ChallengeCard).join('')
    : emptyState(
        'Todavía no hay retos activos',
        'Los retos aparecerán a partir de datos confirmados.'
      );

  return `<div class="m26-route m26-challenges-route">
    <section class="m26-route-intro" data-m26-community-intro${challengeGuideAttribute}>
      <div>
        <p class="m26-eyebrow">IBERFIT · Retos y comunidad</p>
        <h2>Constancia, objetivos y comunidad con criterio</h2>
        <p>Retos personales construidos con datos confirmados. La comunidad se activa de forma explícita y nunca convierte datos de salud en contenido público.</p>
      </div>
      ${badge(
        vm.social?.visibility==='private'
          ? 'Privado'
          : 'Compartido',
        'neutral'
      )}
    </section>

    <section class="m26-challenge-grid">
      ${cards}
    </section>

    <section class="m26-content-grid">
      <div class="m26-panel">
        <div class="m26-panel-heading">
          <div>
            <p class="m26-eyebrow">Comunidad IBERFIT</p>
            <h2>Compartir solo cuando aporta valor</h2>
          </div>
          ${badge(vm.social?.sharingEnabled?'Compartir manual habilitado':'Privado por defecto',vm.social?.sharingEnabled?'neutral':'success')}
        </div>
        <p>${vm.social?.sharingEnabled?'Tienes activo el permiso para compartir manualmente con '+escapeHtml(vm.social.audience==='coach'?'tu Coach':'alcance privado')+'.':'Tus retos e hitos permanecen privados.'} IBERFIT no publica automáticamente ni expone un ranking público.</p><p class="m26-data-footnote">Los futuros retos de grupo requerirán invitación y participación explícitas. Hasta entonces, la app no simula comunidad ni posiciones que no existan.</p><button type="button" data-m26-area="ajustes">Revisar privacidad social</button>
      </div>

      <aside class="m26-panel m26-panel-soft">
        <p class="m26-eyebrow">Siguiente paso</p>
        <h2>Usa el reto como contexto, no como presión</h2>
        <p>Revisa tu evolución o completa tus registros para mantener el seguimiento con datos reales.</p>
        <div class="m26-inline-actions">
          <button type="button" class="m26-primary-action" data-m26-area="progreso">Ver progreso</button>
          <button type="button" data-m26-area="actividad">Actividad y wearables</button>
        </div>
      </aside>
    </section>
  </div>`;
}

export function renderSettingsRoute(vm){
  const languageOptions=(vm.languageOptions||[])
    .map(item=>
      `<option value="${escapeHtml(item.value)}"${item.value===vm.language?' selected':''}>${escapeHtml(item.label)}</option>`
    )
    .join('');

  const localeOptions=(vm.localeOptions||[])
    .map(item=>
      `<option value="${escapeHtml(item.value)}"${item.value===vm.locale?' selected':''}>${escapeHtml(item.label)}</option>`
    )
    .join('');

  const plannedLanguages=(vm.plannedLanguages||[])
    .filter((item)=>!item.complete)
    .map((item)=>`<span class="m26-badge is-neutral" aria-disabled="true">${escapeHtml(item.label)} · próximamente</span>`)
    .join('');

  const preferences=vm.preferences||{};
  const social=preferences.social||{};
  const notifications=preferences.notifications||{};
  const checked=(value)=>value?' checked':'';
  const wearableNote=vm.hasClientContext
    ? (vm.wearableConnections===0?'No hay fuentes confirmadas':vm.wearableConnections+' fuente'+(vm.wearableConnections===1?'':'s')+' registrada'+(vm.wearableConnections===1?'':'s'))
    : 'No hay contexto de cliente seleccionado';
  const wearableSources=vm.role==='client'&&Array.isArray(vm.wearableSources)?vm.wearableSources:[];
  const sourceRows=wearableSources.map(item=>'<li><strong>'+escapeHtml(item.label)+'</strong><span>'+escapeHtml(item.mode==='confirmed_import'?'Datos incorporados manualmente · no sincroniza solo':castilianStatusLabel(item.status))+' · '+escapeHtml(item.lastSyncedAt?item.lastSyncedAt.slice(0,10):'Sin actualización confirmada')+'</span></li>').join('');
  const settingsSummary=vm.wearableSnapshot?.summary||null;
  const settingsStats=settingsSummary&&Number(settingsSummary.daysWithData||0)>0?deviceConfirmedStats(settingsSummary):'';

  const notificationToggle=(key,label,copy)=>
    `<label class="m26-consent">
      <input
        type="checkbox"
        data-m26-preference="notifications.${escapeHtml(key)}"
        ${checked(Boolean(notifications[key]))}
      >
      <span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(copy)}</small></span>
    </label>`;

  return `<div class="m26-route m26-settings-route">
    <section class="m26-settings-intro">
      <div>
        <p class="m26-eyebrow">Preferencias</p>
        <h2>Tu cuenta y experiencia</h2>
        <p>Ajusta cómo quieres usar IBERFIT sin mezclar estas preferencias con decisiones de entrenamiento, datos clínicos o permisos operativos.</p>
      </div>
    </section>

    <div class="m26-settings-layout">
      <nav class="m26-settings-rail" aria-label="Secciones de ajustes">
        <p class="m26-eyebrow">Ajustes</p>
        ${vm.role==='client'?'<a href="#m26-settings-avatar">Mi foto</a>':''}
        <a href="#m26-settings-experience">Experiencia</a>
        <a href="#m26-settings-notifications">Avisos</a>
        <a href="#m26-settings-privacy">Privacidad y datos</a>
        <a href="#m26-settings-analytics">Analítica opcional</a>
        ${vm.role==='client'?'<a href="#m26-settings-devices">Dispositivos y salud</a>':''}
        <a href="#m26-settings-account">Cuenta y acceso</a>
      </nav>

      <div class="m26-settings-content">
        ${vm.role==='client'&&vm.identity?.clientId?`<section class="m26-settings-section m26-avatar-settings-section" id="m26-settings-avatar">
          <header><p class="m26-eyebrow">Tu identidad en IBERFIT</p><h3>Mi foto de perfil</h3>
            <p>Opcional. La verás junto a tu nombre y podrá verla tu Coach asignado y el equipo de administración autorizado. No se usa en el diagnóstico IRI.</p></header>
          <div class="m26-avatar-settings-editor">
            <span class="m26-avatar-settings-preview" aria-hidden="true" data-iberfit-avatar-client="${escapeHtml(vm.identity.clientId)}">${escapeHtml(String(vm.identity.name||'I').slice(0,1).toUpperCase())}</span>
            <div class="m26-avatar-settings-commands">
              <label class="m26-avatar-upload-label">Elegir fotografía
                <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" data-iberfit-avatar-upload>
              </label>
              <button type="button" class="m26-text-action" data-iberfit-avatar-remove>Quitar foto</button>
              <small>JPG, PNG, WebP o HEIC (si el dispositivo lo admite). La fotografía se adapta en tu dispositivo a un formato pequeño y se eliminan sus metadatos.</small>
              <p data-iberfit-avatar-status role="status" aria-live="polite"></p>
            </div>
          </div>
        </section>`:''}
        <section class="m26-settings-section" id="m26-settings-experience">
          <header>
            <p class="m26-eyebrow">Experiencia</p>
            <h3>Idioma, formato y movimiento</h3>
            <p>Adapta la interfaz y los formatos a tu forma de usar IBERFIT.</p>
          </header>
          <div class="m26-settings-field-grid">
            <label>
              <span>Idioma de la interfaz</span>
              <select data-m26-ui-language>${languageOptions}</select>
              <small>Solo aparecen idiomas con traducción completa.</small>
            </label>
            <label>
              <span>Región y formato</span>
              <select data-m26-ui-locale data-m26-language>${localeOptions}</select>
              <small>Cambia fechas y números, no el idioma de los textos.</small>
            </label>
            ${renderMotionPreferenceControl(preferences.motionMode,{language:vm.language})}
          </div>
          ${plannedLanguages?`<div class="m26-settings-coming-soon"><span>Idiomas previstos</span><div>${plannedLanguages}</div></div>`:''}
        </section>

        <section class="m26-settings-section" id="m26-settings-notifications">
          <header>
            <p class="m26-eyebrow">Avisos</p>
            <h3>Solo lo que merece interrumpirte</h3>
            <p>Elige qué novedades quieres recibir. Los conflictos de sincronización esenciales siguen visibles siempre dentro de la app.</p>
          </header>
          <div class="m26-settings-consent-grid">
            ${notificationToggle('sessionReminders','Próxima sesión','Recordatorio de una sesión confirmada.')}
            ${notificationToggle('scheduleChanges','Cambios de agenda','Cambios confirmados en fecha u hora.')}
            ${notificationToggle('planPublished','Plan publicado','Cuando el Coach publica una planificación.')}
            ${notificationToggle('coachMessages','Mensajes del Coach','Avisos asociados a comunicación real del Coach.')}
            ${notificationToggle('challenges','Retos','Cambios relevantes en retos privados.')}
            ${notificationToggle('milestones','Hitos','Hitos calculados únicamente desde datos confirmados.')}
          </div>
          <p class="m26-data-footnote">Estas preferencias registran consentimiento. No se solicita permiso push ni se promete entrega push hasta que exista el servicio.</p>
        </section>

        <section class="m26-settings-section" id="m26-settings-privacy">
          <header>
            <p class="m26-eyebrow">Privacidad y datos</p>
            <h3>Compartir es una decisión explícita</h3>
            <p>IBERFIT mantiene la experiencia privada por defecto y separa claramente comunidad, dispositivos y datos de entrenamiento.</p>
          </header>

          <div class="m26-settings-split">
            <div class="m26-settings-subsection">
              <h4>Retos y comunidad</h4>
              <label class="m26-consent">
                <input type="checkbox" data-m26-preference="social.sharingEnabled"${checked(Boolean(social.sharingEnabled))}>
                <span><strong>Permitir compartir manualmente</strong><small>Nunca publica por sí solo.</small></span>
              </label>
              <label>
                <span>Alcance</span>
                <select data-m26-preference="social.audience"${social.sharingEnabled?'':' disabled aria-disabled="true"'}>
                  <option value="private"${social.audience==='private'?' selected':''}>Solo yo</option>
                  <option value="coach"${social.audience==='coach'?' selected':''}>Mi Coach</option>
                </select>
              </label>
              <label class="m26-consent">
                <input type="checkbox" data-m26-preference="social.shareSessionSummary"${checked(Boolean(social.shareSessionSummary))}${social.sharingEnabled?'':' disabled aria-disabled="true"'}>
                <span><strong>Resumen de sesiones</strong><small>Autoriza compartirlo manualmente con el alcance elegido.</small></span>
              </label>
              <label class="m26-consent">
                <input type="checkbox" data-m26-preference="social.shareMilestones"${checked(Boolean(social.shareMilestones))}${social.sharingEnabled?'':' disabled aria-disabled="true"'}>
                <span><strong>Hitos</strong><small>Solo hitos confirmados; nunca peso, IMC, dolor, IRI o datos clínicos.</small></span>
              </label>
            </div>

            <div class="m26-settings-subsection" id="m26-settings-devices">
              <div class="m26-settings-subsection-heading">
                <div>
                  <h4>Dispositivos y salud</h4>
                  <p>${escapeHtml(wearableNote)}</p>
                </div>
                <button type="button" data-m26-area="actividad">${vm.role==='client'?'Ver mis dispositivos':'Ver seguimiento'}</button>
              </div>
              ${vm.role==='client'
                ?(settingsStats||'<p class="m26-data-footnote">Sin datos de actividad confirmados todavía.</p>')
                 +(sourceRows?'<ul class="m26-settings-device-sources">'+sourceRows+'</ul>':'<p class="m26-data-footnote">Sin fuentes vinculadas. El cliente puede vincular una fuente certificada desde Actividad.</p>')
                 +'<p class="m26-data-footnote">Importar un archivo no vincula el reloj. La conexión automática solo estará habilitada con una integración certificada.</p>'
                :'<p class="m26-data-footnote">Solo el cliente controla sus fuentes y permisos. El Coach consulta únicamente el seguimiento autorizado.</p>'}
              <div class="m26-settings-privacy-note">
                ${badge('Privacidad activa','success')}
                <p>Retos privados por defecto, preferencias aisladas por cuenta, publicación automática desactivada, ranking público desactivado y notas privadas del entrenador fuera de la vista del cliente.</p>
              </div>
            </div>
          </div>
        </section>

        ${renderPosthogConsentPanel()}

        <section class="m26-settings-section m26-settings-account" id="m26-settings-account" data-settings-card="account">
          <header>
            <p class="m26-eyebrow">Cuenta y acceso</p>
            <h3>${escapeHtml(vm.identity?.name||'Cuenta IBERFIT')}</h3>
            <p>${escapeHtml(vm.identity?.roleLabel||vm.role||'')}</p>
          </header>
          <dl class="m26-account-summary">
            <div><dt>Correo de acceso</dt><dd>${escapeHtml(vm.identity?.email||'No disponible')}</dd></div>
            <div><dt>Sesión</dt><dd>Acceso recordado de forma segura en este dispositivo</dd></div>
          </dl>
          <div class="m26-settings-account-actions">
            <button type="button" class="m26-primary-action" data-m26-action="account-password-recovery">Cambiar contraseña</button>
            <button type="button" data-m26-action="logout">Cerrar sesión en este dispositivo</button>
            <button type="button" class="m26-danger-action" data-m26-action="logout-clear-device">Cerrar sesión y borrar datos de este dispositivo</button>
            <button type="button" class="m26-danger-action" data-m26-action="logout-all-sessions">Revocar sesiones en todos los dispositivos</button>
          </div>
          <p class="m26-data-footnote">El cambio de contraseña se inicia mediante un enlace seguro enviado al correo de acceso, sin cerrar esta sesión. Cerrar sesión o borrar este dispositivo afecta únicamente a este equipo. “Revocar sesiones en todos los dispositivos” invalida la renovación de acceso de las demás sesiones de esta cuenta y requiere confirmación explícita.</p>
        </section>
      </div>
    </div>
  </div>`;
}
/* RC71_2_CHALLENGE_SETTINGS_RENDER_END */


export function renderLibraryRoute(vm){
  const groups=renderExerciseLibraryGroups(vm.catalog,vm.mediaMap,{role:vm.role||'coach'});
  const credit=vm.mediaMap?renderExerciseMediaCredit():'';
  const canCreate=['coach','admin'].includes(String(vm.role||''));
  const creation=canCreate?`<details class="m26-panel m26-panel-soft m26-library-create-disclosure" data-exercise-create-panel><summary class="m26-library-create-trigger"><span><small>Catálogo IBERFIT</small><strong>Crear ejercicio personalizado</strong></span><span class="m26-library-create-open">Abrir o cerrar</span></summary><div class="m26-library-create-body"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Catálogo IBERFIT</p><h2>Crear ejercicio personalizado</h2><p>Añádelo una sola vez al catálogo canónico. Quedará disponible inmediatamente para planificar sesiones y pendiente de revisión profesional.</p></div>${badge('Coach · Admin','neutral')}</div><form data-exercise-create-form data-guided-required-form><div class="m26-field-grid"><label>Nombre del ejercicio<input name="nameEs" required minlength="2" maxlength="160" autocomplete="off" spellcheck="false"></label><label>Patrón<select name="pattern" required><option value="">Selecciona</option><option value="sentadilla">Sentadilla</option><option value="bisagra">Bisagra</option><option value="empuje horizontal">Empuje horizontal</option><option value="empuje vertical">Empuje vertical</option><option value="tracción horizontal">Tracción horizontal</option><option value="tracción vertical">Tracción vertical</option><option value="core">Core</option><option value="movilidad">Movilidad</option><option value="potencia">Potencia</option><option value="complementario">Complementario</option></select></label><label>Objetivo<select name="intent" required><option value="">Selecciona</option><option value="fuerza">Fuerza</option><option value="hipertrofia">Hipertrofia</option><option value="técnica">Técnica</option><option value="movilidad">Movilidad</option><option value="potencia">Potencia</option><option value="acondicionamiento">Acondicionamiento</option></select></label><label>Material<input name="equipment" required minlength="2" maxlength="80" placeholder="Ej. mancuerna, TRX, sin material"></label><label>Dificultad<select name="difficulty" required><option value="">Selecciona</option><option value="inicial">Inicial</option><option value="media">Media</option><option value="avanzada">Avanzada</option></select></label><label>Musculatura principal<input name="primaryMuscles" maxlength="960" placeholder="Ej. glúteos, cuádriceps"></label></div><details><summary>Completar indicaciones técnicas</summary><div class="m26-field-grid"><label>Musculatura secundaria<input name="secondaryMuscles" maxlength="960" placeholder="Separada por comas"></label><label>Claves técnicas<textarea name="cues" maxlength="2880" rows="3" placeholder="Una por línea o separadas por comas"></textarea></label><label>Ejecución<textarea name="instructionsEs" maxlength="4800" rows="4" placeholder="Pasos de ejecución"></textarea></label><label>Precauciones<textarea name="precautions" maxlength="2880" rows="3" placeholder="Solo cuando corresponda"></textarea></label></div></details><div class="m26-notice"><strong>Catálogo, no texto libre</strong><p>El ejercicio se crea con un ID estable IBERFIT, sin imagen hasta su validación. Las sesiones siguen aceptando únicamente ejercicios presentes en el catálogo.</p></div><p class="m26-field-help" data-guided-required-progress aria-live="polite"></p><button type="submit" class="m26-primary-action">Crear y añadir al catálogo</button><p data-exercise-create-status role="status" aria-live="polite"></p></form></div></details>`:'';
  return `<div class="m26-route"><section class="m26-route-intro"><div><p class="m26-eyebrow">Biblioteca visual</p><h2>Ejercicios IBERFIT</h2><p>Organizados por musculatura principal, con indicaciones y referencias visuales validadas. El catálogo sigue siendo la fuente canónica y no admite escritura libre en las sesiones.</p></div>${badge(`${vm.total} ejercicios`,'neutral')}</section>${creation}<section class="m26-panel"><div class="m26-library-controls"><label>Buscar ejercicio<input type="search" data-library-search autocomplete="off" spellcheck="false" aria-describedby="m26-library-status"></label><label>Material<select data-library-filter="equipment"><option value="">Todo</option><option value="sin material">Sin material</option><option value="trx">TRX</option><option value="mancuerna">Mancuernas</option><option value="banda">Bandas</option><option value="máquina">Máquina</option></select></label><label>Patrón<select data-library-filter="pattern"><option value="">Todos</option><option value="sentadilla">Sentadilla</option><option value="empuje">Empuje</option><option value="tracción">Tracción</option><option value="bisagra">Bisagra</option><option value="core">Core</option></select></label><label>Referencia visual<select data-library-filter="visual"><option value="">Todas</option><option value="with-image">Con imagen validada</option><option value="without-image">Sin imagen</option><option value="with-video">Con vídeo aprobado</option><option value="without-video">Sin vídeo disponible</option><option value="with-both">Con imagen y vídeo</option></select></label><button type="button" data-library-clear>Limpiar filtros</button></div><p id="m26-library-status" data-library-status role="status" aria-live="polite" aria-atomic="true">Mostrando los ${vm.total} ejercicios del catálogo, agrupados por musculatura principal. Escribe para filtrar.</p><div class="m26-library-groups" data-library-grid>${groups||emptyState('Biblioteca no cargada','No se pudo leer el catálogo local.')}</div>${credit}</section></div>`;
}

function renderIntelligenceDecisionBrief(brief){
  if(!brief)return '';

  const tone=
    brief.confidence==='alta'
      ?'success'
      :brief.confidence==='media'
        ?'neutral'
        :'warning';

  const signals=(brief.signals||[])
    .map(
      (item)=>`<li>${escapeHtml(item)}</li>`
    )
    .join('');

  const limitations=(brief.limitations||[])
    .map(
      (item)=>`<li>${escapeHtml(item)}</li>`
    )
    .join('');

  return `<section
    class="m26-panel m26-panel-soft"
    data-m26-intelligence-copilot
    aria-labelledby="m26-intelligence-copilot-title"
  >
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Copiloto IBERFIT · inteligencia explicable</p>
        <h2 id="m26-intelligence-copilot-title">${escapeHtml(brief.headline)}</h2>
        <p>Resume señales confirmadas y las convierte en contexto revisable para el entrenador.</p>
      </div>
      ${badge(`Confianza ${brief.confidence}`,tone)}
    </div>

    <div class="m26-content-grid">
      <article>
        <h3>Señales utilizadas</h3>
        <ul>${signals}</ul>
      </article>

      <article>
        <h3>Limitaciones del dato</h3>
        ${
          limitations
            ?`<ul>${limitations}</ul>`
            :'<p>Sin limitaciones relevantes detectadas en este resumen.</p>'
        }
      </article>
    </div>

    <div class="m26-notice">
      <strong>Siguiente paso sugerido</strong>
      <p>${escapeHtml(brief.nextStep)}</p>
    </div>

    <p class="m26-data-footnote">${escapeHtml(brief.safetyNote)}</p>
  </section>`;
}

function injectIntelligenceDecisionBrief(markup,brief){
  const panel=renderIntelligenceDecisionBrief(brief);

  if(!panel)return markup;

  return String(markup||'').replace(
    /<div class="m26-route[^"]*">/,
    (root)=>`${root}${panel}`
  );
}
// The canonical RC39 route owns start/appointment/recurrence controls.
 // Pass the existing evidence-only preparation surface rather than creating
 // another start path or a second computation of the client's context.
export function renderCoachSessionPreparationContext(vm){
  const prep=vm?.nextSessionPreparation;
  const owner=String(vm?.clientId||'').trim();
  if(vm?.kind!=='sesion'||vm.role!=='coach'||vm.rc39?.role!=='coach'||!owner||
    String(prep?.clientId||'').trim()!==owner||prep?.kind!=='next-session-preparation')return '';
  return renderNextSessionPreparation(prep,{role:'coach',canStartSession:false,contextOnly:true,preparedScopeVerified:true});
}
function renderRouteContent(vm) {
  const admin=renderAdminRoute(vm);
  if(admin!==null)return admin;
  const communication=renderCommunicationRoute(vm);
  if(communication!==null)return communication;
  const rc39=renderRc39Route(vm,{renderCoachPreparation:renderCoachSessionPreparationContext});
  if(rc39!==null)return rc39;
  if (vm.kind === 'hoy') return renderHoyRoute(vm);
  if (vm.kind === 'clientes') return renderClientsRoute(vm);
  if (vm.kind === 'expediente') return renderExpedienteRoute(vm);
  if (vm.kind === 'progreso') return renderProgressRoute(vm);
  if (vm.kind === 'iri') return renderIriRoute(vm);
  if (vm.kind === 'planificacion') return renderPlanningRoute(vm);
  if (vm.kind === 'agenda') return renderAgendaRoute(vm);
  if (vm.kind === 'sesion') return renderSessionsRoute(vm);
  if (vm.kind === 'informes') return renderReportsRoute(vm);
  if (vm.kind === 'inteligencia') return injectIntelligenceDecisionBrief(renderIntelligenceRoute(vm),vm.decisionBrief);
  if (vm.kind === 'biblioteca') return renderLibraryRoute(vm);
  if (vm.kind === 'actividad') return renderActivityRoute(vm);
  if (vm.kind === 'notas') return renderPrivateNotesRoute(vm);
  if (vm.kind === 'verificacion') return renderVerificationRoute(vm);
  return `<section class="m26-route-placeholder"><p class="m26-eyebrow">${escapeHtml(vm.title || 'IBERFIT')}</p><h2>${escapeHtml(vm.title || 'Módulo')}</h2><p>Esta sección no está disponible. Vuelve al menú principal.</p></section>`;
}
/* M26_CLIENT_BOTTOM_NAV_V2 */
const CLIENT_BOTTOM_NAV_ITEMS = Object.freeze([
  {key:'hoy',label:'Hoy',area:'hoy',activeKinds:['hoy']},
  {key:'planificacion',label:'Planificación',shortLabel:'Plan',area:'planificacion',activeKinds:['planificacion']},
  {key:'sesiones',label:'Sesiones',shortLabel:'Sesión',area:'sesion',activeKinds:['sesion']},
  {key:'progreso',label:'Progreso',shortLabel:'Avance',area:'progreso',activeKinds:['progreso']},
]);
const CLIENT_BOTTOM_NAV_MORE_KINDS = Object.freeze(['informes','actividad','mensajes','retos','ajustes']);

function clientBottomNavIcon(name){
  const icons={
    hoy:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M20.7 5.4a10.8 10.8 0 1 0 5.9 16.8A11.8 11.8 0 0 1 20.7 5.4Z"/><path d="M25.8 5.5v3.2M24.2 7.1h3.2M7.4 7.6 5.8 5.9M5.6 17.4H2.9M9.6 3.2 8.7.8"/></svg>`,
    planificacion:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="m5.2 6.2 20.9 20.9M26.8 5.8 5.9 26.7"/><circle cx="5.2" cy="6.2" r="2.1"/><circle cx="26.8" cy="5.8" r="2.1"/><circle cx="5.9" cy="26.7" r="2.1"/><circle cx="26.1" cy="27.1" r="2.1"/><path d="m13.6 11.9 2.6-2.6 2.5 2.5-2.6 2.6M13.5 20.2l2.6-2.6 2.5 2.5-2.6 2.6"/></svg>`,
    sesiones:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="20.8" cy="5.7" r="2.8"/><path d="m18.7 10.1-4.8 5.1-6.2-1.4M18.2 11.1l4 5.4 4.9-3.2M16.1 15.2l-2 6.3-5.6 5.1M19 16.4l-1.1 6.1 5.5 4.1M4.2 27.1h23.6M5.8 8.6h6.5"/><path d="M7.2 8.6v4.7M10.8 8.6v5.5"/></svg>`,
    progreso:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M4.5 25.8 12 18.2l5.1 4.3L27.4 9.2"/><path d="M21.7 9.2h5.7v5.7"/><path d="M4.5 28.1h23"/></svg>`,
    informes:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M8 3.5h11l6 6V28H8zM19 3.5V10h6M12 16h9M12 21h9"/></svg>`,
    mensajes:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M6 5.5h20v17H14l-6 5v-5H6zM11 12h10M11 17h7"/></svg>`,
    mas:`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="7" cy="16" r="2.3" fill="currentColor" stroke="none"/><circle cx="16" cy="9" r="2.3" fill="currentColor" stroke="none"/><circle cx="16" cy="23" r="2.3" fill="currentColor" stroke="none"/><circle cx="25" cy="16" r="2.3" fill="currentColor" stroke="none"/><path d="M29 7.2v4M27 9.2h4"/></svg>`,
  };
  return icons[name]||icons.mas;
}

function clientBottomNavItem(item,currentKind,{adherenceReview=false,progressReady=false}={}){
  const active=item.activeKinds.includes(currentKind);
  const guideAttribute=item.area==='progreso'
    ?adherenceReview
      ?' data-m26-client-guide="adherence-entry"'
      :progressReady
        ?' data-m26-client-guide="progress-entry"'
        :''
    :'';
  return `<button type="button" class="m26-client-bottom-nav-item${active?' is-active':''}" data-m26-area="${escapeHtml(item.area)}"${guideAttribute} aria-label="${escapeHtml(item.label)}"${active?' aria-current="page"':''}><span class="m26-client-bottom-nav-icon" aria-hidden="true">${clientBottomNavIcon(item.key)}</span><span class="m26-client-bottom-nav-label m26-client-bottom-nav-label-full" aria-hidden="true">${escapeHtml(item.label)}</span><span class="m26-client-bottom-nav-label m26-client-bottom-nav-label-compact" aria-hidden="true">${escapeHtml(item.shortLabel||item.label)}</span></button>`;
}

function clientBottomNavMore(currentKind,allowed,primaryAreas){
  const active=CLIENT_BOTTOM_NAV_MORE_KINDS.includes(currentKind)&&allowed.has(currentKind)&&!primaryAreas.has(currentKind);
  const destinations=[
    ['informes','Informes','Evaluaciones y evolución compartida'],
    ['actividad','Mi actividad','Bienestar, deportes y dispositivos'],
    ['mensajes','Mensajes','Habla con tu entrenador'],
    ['retos','Retos y comunidad','Constancia, objetivos e hitos'],
    ['ajustes','Ajustes','Preferencias y privacidad'],
  ].filter(([area])=>allowed.has(area)&&!primaryAreas.has(area)).map(([area,label,detail])=>
    `<button type="button" role="menuitem" data-m26-area="${escapeHtml(area)}"${currentKind===area?' aria-current="page"':''}><span>${escapeHtml(label)}</span><small>${escapeHtml(detail)}</small></button>`).join('');
  return `<details class="m26-client-bottom-nav-more${active?' is-active':''}"><summary class="m26-client-bottom-nav-item${active?' is-active':''}" tabindex="0" aria-haspopup="menu" aria-controls="m26-client-bottom-nav-menu" aria-expanded="false"><span class="m26-client-bottom-nav-icon" aria-hidden="true">${clientBottomNavIcon('mas')}</span><span class="m26-client-bottom-nav-label">Más</span></summary><div id="m26-client-bottom-nav-menu" class="m26-client-bottom-nav-menu" role="menu" aria-label="Más opciones">${destinations}<button type="button" role="menuitem" data-m26-client-context-guide-open><span>Guía IBERFIT</span><small>Explica esta pantalla cuando lo necesites</small></button></div></details>`;
}



export function renderClientBottomNav(vm){
  // Communication can legitimately render a recoverable unavailable state.
  // Keep the true route kind for retry, but reflect its current section.
  const routeKind=String(vm?.kind||'hoy');
  const currentKind=['communication','communication-unavailable'].includes(routeKind)
    ?'mensajes':routeKind;
  const guidance={
    adherenceReview:
      currentKind==='hoy'&&
      vm?.clientGuide?.adherenceReview===true,
    progressReady:
      currentKind==='hoy'&&
      vm?.clientGuide?.progressReady===true,
  };
  const allowed=new Set(Array.isArray(vm?.clientNavigationAreas)?vm.clientNavigationAreas:
    [...CLIENT_BOTTOM_NAV_ITEMS.map(item=>item.area),...CLIENT_BOTTOM_NAV_MORE_KINDS]);
  const items=CLIENT_BOTTOM_NAV_ITEMS.filter(item=>allowed.has(item.area));
  // An IRI-only client needs reports, contact and account, not training
  // shortcuts that send them back to the reports page.
  if(allowed.has('informes')&&!allowed.has('planificacion')){
    for(const [area,label,key] of [['informes','Informes','informes'],['mensajes','Mensajes','mensajes']]){
      if(allowed.has(area))items.push({area,label,key,activeKinds:[area]});
    }
  }
  const primaryAreas=new Set(items.map(item=>item.area));
  return `<div class="m26-client-bottom-nav-layer"><nav class="m26-client-bottom-nav"${items.length===3?' data-client-nav-size="four"':items.length===1?' data-client-nav-size="two"':items.length===2?' data-client-nav-size="three"':''} aria-label="Navegación principal de la aplicación cliente">${items.map((item)=>clientBottomNavItem(item,currentKind,guidance)).join('')}${clientBottomNavMore(currentKind,allowed,primaryAreas)}</nav></div>`;
}

function renderClientRouteShell(vm,content){
  return `<div class="m26-client-route-shell" data-client-bottom-nav-route="${escapeHtml(vm?.kind||'hoy')}">${content}${renderClientBottomNav(vm)}</div>`;
}

export function renderRouteView(vm) {
  let content;
  if (vm.kind === 'retos') content=renderChallengesRoute(vm);
  else if (vm.kind === 'ajustes') content=renderSettingsRoute(vm);
  else content=renderRouteContent(vm);
  return vm.role==='client'?renderClientRouteShell(vm,content):content;
}
