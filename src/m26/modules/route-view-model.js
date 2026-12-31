import {confirmedCheckinRecordsForClient,confirmedCheckinDate} from '../engagement/progress-engine.js';
import {buildFollowUpClientScopeIndex} from './client-followup-scope.js';
import {buildIberfitDecisionBrief} from '../intelligence/decision-brief.js';
import {buildNextSessionPreparation} from '../intelligence/next-session-prep.js';
import {selectCurrentTrainingCycle} from '../workflows/planning-workflow.js';
import {linkableSessionsForCoachAgenda} from '../workflows/agenda-workflow.js';
export {linkableSessionsForCoachAgenda} from '../workflows/agenda-workflow.js';
import {buildPeriodizationSnapshot} from '../planning/periodization-workbench.js';
import {isVisibleClientCycle} from '../security/role-projection.js';
import {buildGoalBaselineOptions} from '../workflows/report-reassessment-evidence.js';
import { deriveCoachCockpit} from '../experience/coach-cockpit.js';
import {createCommunicationRouteViewModel} from '../communication/view-model.js';
import {createAdminRouteViewModel} from '../admin/view-model.js';
import {adminClientContextBaseArea} from '../admin/navigation.js';
import {augmentRc39ViewModel} from '../rc39/view-model.js';
import {projectEndedClientTrainingHistory} from '../rc39/completed-session-history.js';
import {
  clientsOverview, clientHealthSummary, todayOverview, upcomingAppointments, domainValue, domainDate, domainStatus, recordsForClient, } from './domain-selectors.js';
import {
  computeProgressSummary, progressSummaryHasEvolutionEvidence, buildPlanExecutionSummary, buildProgressTimeline, deriveAdherenceAlerts, adherenceSignal, buildVerificationCenter, engagementCapabilities, listExercisePerformanceMemories, buildExerciseLongitudinalProgress } from '../engagement/index.js';
import {
  projectExercisePerformanceForRole,
} from '../engagement/exercise-performance-engine.js';
import { buildLongitudinalAggregation } from '../intelligence/longitudinal-aggregation.js';
import { clientModalityLabel } from '../domain/modality.js';
import {
  appointmentStatusLabel,
  normalizeAppointmentRecord,
} from '../domain/appointment.js';
import { normalizeClientProfile } from '../domain/client-profile.js';
import {hasTrainingService,trainingServiceActive,trainingServiceStatusFrom} from '../domain/training-service.js';
import {canonicalTrainingRecordsForClient} from '../domain/training-operational-truth.js';
import {
  deriveClientExperience,
  experienceNextAction,
} from '../experience/client-experience.js';
import { buildAdaptiveSessionContext } from '../intelligence/adaptive-context.js';
import {reusableConfirmedSummary,confirmedScheduledCompletion} from '../engagement/progress-continuity.js';
import {evidenceNumber} from '../domain/evidence-signal.js';
import { deriveAdaptiveExperience } from '../experience/adaptive-experience.js';
import { buildWearableViewModel } from '../wearables/view-model.js';
import {buildClientDayContext} from '../experience/client-day-context.js';
import {buildClientFirst28Activation} from '../experience/first28-activation.js';
import {
  IBERFIT_UI_LOCALE,
  castilianStatusLabel,
} from '../ui/castellano.js';
import {
  civilDateInTimeZone,
  formatIberfitDate,
  reportCivilDate,isWithinCivilPeriod,parseDateValue,
} from '../domain/civil-date.js';
import { deriveAgeYears } from '../workflows/iri-profile.js';
import {confirmedFirstSessionDraft,validateFirstSessionDraft} from '../workflows/iri-first-session.js';
import {buildReassessmentReview} from '../workflows/report-reassessment-evidence.js';
import {scoreIriPerformance} from '../norms/iri-scoring.js';
import {buildIri2DecisionLog,buildIriPlanningSeed,initialIriCompletionReceipt,selectInitialIriRecord} from '../workflows/iri-2-longitudinal.js';
import {getIberfitLanguage,iberfitLanguageOptions,iberfitLocaleOptions,iberfitPlannedLanguages} from '../ui/i18n.js';
import {exerciseDisplayName} from '../exercises/names.js';
import {readIberfitExperiencePreferences,socialPolicyFromPreferences,notificationConsentFromPreferences} from '../ui/preferences.js';
import {
  publicationSummary,
  publicationCounts,
} from '../workflows/publication-workflow.js';
import { clientContentView } from '../publication/client-content.js';
import {actorCanExecuteSession,sessionHasExecutableBlocks,sessionReadyToStart} from '../rc39/session-policy.js';

function clone(value) {
  return value == null ? value : structuredClone(value);
}
function qaStage(stage){
  try{
    const hook=globalThis.__IBERFIT_M26_QA_STAGE__;
    if(typeof hook==='function')void hook(stage);
  }catch{}
}

function dateLabel(value) {
  return (
    formatIberfitDate(value, {
      locale: IBERFIT_UI_LOCALE,
      includeTime: 'auto',
    }) || 'Sin fecha'
  );
}

function text(record, ...keys) {
  return domainValue(record, ...keys);
}

function statusLabel(record, fallback = 'Estado no informado') {
  return castilianStatusLabel(domainStatus(record), fallback);
}

function compactAppointment(record) {
  const appointment = normalizeAppointmentRecord(record);

  return {
    id: appointment.id,
    clientId: appointment.clientId,
    sessionId: appointment.sessionId,
    title: appointment.title,
    date: appointment.startAt,
    dateLabel: dateLabel(appointment.startAt),
    status: appointmentStatusLabel(appointment.status),
    statusRaw: appointment.status,
    revision: Number(text(record, 'revision') || 0),
    location: appointment.location,
    modality: appointment.modalityLabel,
  };
}

function objectiveMeasurement(value) {
  if (value == null || value === '') return false;
  if (Number.isFinite(Number(value))) return true;
  if (Array.isArray(value)) return value.some(objectiveMeasurement);
  if (!value || typeof value !== 'object') return false;
  return Object.values(value).some(objectiveMeasurement);
}

function compactIri(record) {
  if (!record) return null;
  const body = record?.body && typeof record.body === 'object' ? record.body : record || {};
  const liveScoring = scoreIriPerformance(body);

  const stepFinalHr = text(record, 'stepFinalHr', 'step_final_hr');
  const stepOneMinuteHr = text(
    record,
    'stepOneMinuteHr',
    'step_one_minute_hr'
  );
  const cardio = text(record,'cardio') || {};
  const bodyComposition = text(
    record,
    'bodyComposition',
    'body_composition'
  );
  const mobility = text(record,'mobility') || {};
  const strengthPatterns = text(
    record,
    'strengthPatterns',
    'strength_patterns'
  );
  const normScoring = text(record, 'normScoring', 'norm_scoring');
  const domains = Object.freeze({
    cardiovascular:
      (cardio?.protocol === '1msts-standard' &&
        cardio?.valid === true &&
        Number(cardio?.durationSeconds) === 60 &&
        Number.isFinite(Number(cardio?.repetitions))) ||
      (['ymca-3min-standard','iberfit-3min-adapted'].includes(String(cardio?.protocol||'')) &&
        cardio?.valid === true &&
        Number(cardio?.durationSeconds) === 180 &&
        Number.isFinite(Number(cardio?.stepHeightCm)) &&
        Number.isFinite(Number(cardio?.cadenceBpm)) &&
        Number.isFinite(Number(cardio?.finalHr ?? stepFinalHr)) &&
        Number.isFinite(Number(cardio?.oneMinuteHr ?? stepOneMinuteHr))) ||
      (!cardio?.protocol &&
        stepFinalHr != null &&
        stepFinalHr !== '' &&
        stepOneMinuteHr != null &&
        stepOneMinuteHr !== '' &&
        Number.isFinite(Number(stepFinalHr)) &&
        Number.isFinite(Number(stepOneMinuteHr))),
    bodyComposition: objectiveMeasurement(bodyComposition),
    strength: objectiveMeasurement(strengthPatterns),
  });
  const coverageCount = Object.values(domains).filter(Boolean).length;
  const assessmentDate = text(
    record,
    'assessmentDate',
    'assessment_date',
    'evaluatedAt',
    'evaluated_at'
  );
  const firstSessionCompletedAt = initialIriCompletionReceipt(record);
  const ageYears = Number(
    text(record, 'ageYears', 'age_years') ?? normScoring?.context?.ageYears
  );
  const sexForNorms =
    text(record, 'sexForNorms', 'sex_for_norms') ??
    normScoring?.context?.sexForNorms ??
    null;
  const status = statusLabel(record);
  // The completed initial-session evidence is authoritative. Free-text status
  // can include negative status labels, which do not prove completion.
  const confirmed=Boolean(firstSessionCompletedAt);

  return Object.freeze({
    id: text(record, 'id'),
    assessmentDate: assessmentDate || null,
    dateLabel: dateLabel(assessmentDate),
    status,
    confirmed,
    processCompleted: confirmed,
    processLabel: confirmed
      ? '7 de 7 etapas completadas'
      : coverageCount > 0
        ? 'Evaluación en preparación'
        : 'Evaluación no iniciada',
    coverageCount,
    coverageLabel: liveScoring.global?.available
      ? `${liveScoring.global.coverage.scoredDomains} de 3 dominios puntuables · confianza ${liveScoring.global.confidence==='high'?'alta':'moderada'}`
      : 'Cobertura insuficiente para nota global',
    domains:Object.freeze({
      mobility: objectiveMeasurement(mobility),
      strength: domains.strength,
      cardio: domains.cardiovascular,
      bodyComposition: domains.bodyComposition,
    }),
    normContextReady: liveScoring.context?.ok === true,
    sexForNorms: liveScoring.context?.sexForNorms || sexForNorms,
    ageYears: Number.isFinite(Number(liveScoring.context?.ageYears)) ? Number(liveScoring.context.ageYears) : Number.isFinite(ageYears) ? ageYears : null,
    score100: liveScoring.global?.available ? liveScoring.global.score100 : null,
    score10: liveScoring.global?.available ? liveScoring.global.score10 : null,
    scoreConfidence: liveScoring.global?.confidence || 'insufficient',
    scoreLabel: liveScoring.global?.label || 'Perfil IRI por dominios',
    domainScores: liveScoring.domainScores,
  });
}

function compactIriDiagnosis(record,{role,clientId}={}) {
  const iri = compactIri(record);
  if (!iri) return null;
  const body = record?.body && typeof record.body === 'object' ? record.body : record || {};
  const revision = Number(record?.revision ?? body?.revision ?? 1);
  let previewAvailable=true;
  if(role==='client'){
    try{previewAvailable=validateFirstSessionDraft(confirmedFirstSessionDraft(record,clientId)).ok;}catch{previewAvailable=false;}
  }
  return Object.freeze({
    previewAvailable,
    domains:iri.domains,
    assessmentId: iri.id,
    dateLabel: iri.dateLabel,
    classification:
      text(record, 'classification', 'clasificacion', 'resultClassification') ||
      iri.scoreLabel ||
      'Perfil IRI por dominios',
    processLabel: iri.processLabel,
    coverageLabel: iri.coverageLabel,
    revision: Number.isFinite(revision) && revision > 0 ? revision : 1,
    confirmed: iri.confirmed,
  });
}
function profileFromIri(record) {
  const body = record?.body && typeof record.body === 'object' ? record.body : record || {};
  const profile = body.personProfile || body.person_profile;
  return profile && typeof profile === 'object' && !Array.isArray(profile) ? profile : {};
}

function mergeProfileFallback(primary = {}, fallback = {}) {
  const out = { ...fallback };
  for (const [key, value] of Object.entries(primary || {})) {
    if (value !== undefined && value !== null && value !== '') out[key] = value;
  }
  return out;
}

function compactSummary(summary, role = 'coach', {state=null,now=new Date(),progressSummary=null,adherenceAlerts=null}={}) {
  const client = summary.client || {};
  const profile = normalizeClientProfile(
    mergeProfileFallback(summary.profile || {}, profileFromIri(summary.iri)),
    client
  );

  const experience = deriveClientExperience({
    ...summary,
    profile,
  });

  const structuralNextAction = experienceNextAction(
    experience,
    { role }
  );
  const adaptiveContext=experience.serviceKind==='training'&&experience.trainingServiceStatus==='active'&&state&&client.id
    ?buildAdaptiveSessionContext(state,client.id,{now,summary:progressSummary,alerts:adherenceAlerts})
    :null;
  const adaptiveExperience=deriveAdaptiveExperience({
    experience,
    baseAction:structuralNextAction,
    adaptiveContext,
    role,
  });
  const neutralReview=adaptiveExperience.level==='normal'&&adaptiveExperience.coachReviewRequired===true;
  // Keep routine navigation independent of neutral review; the adaptive
  // signal remains available to the cockpit and training entry policy.
  const nextAction=experience.serviceKind!=='training'||(role==='coach'&&neutralReview)
    ?structuralNextAction:adaptiveExperience.action;

  return {
    id: client.id,
    lifecycleStatus: client.lifecycleStatus||client.lifecycle_status||'',
    name: text(client, 'name', 'nombre') || 'Cliente sin nombre',
    modality:
      profile.modalityLabel ||
      clientModalityLabel(text(client, 'modality', 'modalidad')),
    status: experience.serviceKind==='training'?statusLabel(client):'Sin entrenamiento activo',
    trainingServiceStatus:experience.trainingServiceStatus,
    serviceActive:trainingServiceActive(client),
    access: summary.access
      ? statusLabel(summary.access, 'Acceso registrado')
      : 'Acceso no informado',
    accessKnown: Boolean(summary.access),
    accessStatus: summary.access ? domainStatus(summary.access) : null,
    iri: compactIri(summary.iri),
    cycle: summary.cycle
      ? {
          id: text(summary.cycle, 'id') || null,
          revision: Number(text(summary.cycle, 'revision') || 0),
          updatedAt: text(summary.cycle, 'updatedAt', 'updated_at', 'modifiedAt', 'modified_at') || domainDate(summary.cycle) || null,
          name:
            text(summary.cycle, 'name', 'nombre', 'title', 'titulo') ||
            'Ciclo de entrenamiento',
          status: statusLabel(summary.cycle),
        }
      : null,
    report: summary.report
      ? {
          title:
            text(summary.report, 'title', 'titulo', 'name', 'nombre') ||
            'Informe IBERFIT',
          status: statusLabel(summary.report),
        }
      : null,
    nextAppointment: summary.nextAppointment
      ? compactAppointment(summary.nextAppointment)
      : null,
    counts: clone(summary.counts),
    profile,
    experience,
    adaptiveExperience,
    nextAction,
  };
}

function exerciseLoadDirectionFromCatalog(item){
  const candidates=[
    item?.loadDirection,
    item?.load_direction,
    item?.performance?.loadDirection,
    item?.performance?.load_direction,
    item?.semantics?.loadDirection,
    item?.semantics?.load_direction,
  ];

  const explicit=candidates
    .map((value)=>String(value||'').trim())
    .find(
      (value)=>
        value==='higher-is-better'||
        value==='lower-is-better',
    );

  return explicit||'unknown';
}

function buildExercisePerformanceProjection(
  state,
  clientId,
  role,
  options={},
  {limit=50,historyLimit=36}={},
){
  const ownerClientId=String(clientId||'').trim();
  const normalizedRole=String(role||'').trim().toLowerCase();

  if(!ownerClientId||!['client','coach','admin'].includes(normalizedRole)){
    return Object.freeze([]);
  }

  const viewerClientId=
    normalizedRole==='client'
      ?String(state?.identity?.clientId||'').trim()
      :null;

  if(
    normalizedRole==='client'&&
    (!viewerClientId||viewerClientId!==ownerClientId)
  ){
    return Object.freeze([]);
  }

  const catalog=new Map(
    (options.catalog||[])
      .filter((item)=>item?.id)
      .map((item)=>[
        String(item.id),
        item,
      ]),
  );

  const language=getIberfitLanguage();

  const projected=listExercisePerformanceMemories(
    state,
    ownerClientId,
    {
      limit,
      historyLimit,
    },
  ).map((memory)=>{
    const catalogItem=
      catalog.get(memory.exerciseId)||
      null;

    const projection=
      projectExercisePerformanceForRole(
        memory,
        {
          role:normalizedRole,
          viewerClientId,
          loadDirection:
            exerciseLoadDirectionFromCatalog(
              catalogItem,
            ),
        },
      );

    return Object.freeze({
      ...projection.facts,
      exerciseName:
        catalogItem
          ?exerciseDisplayName(
              catalogItem,
              language,
            )
          :'Ejercicio registrado',
      facts:projection.facts,
      coachAssessment:
        projection.coachAssessment,
    });
  });

  return Object.freeze(projected);
}

function routeClientId(shellVm, state) {
  return shellVm.identity?.role === 'client'
    ? state.identity?.clientId
    : state.selectedClientId;
}
function clientRecord(state,clientId){
  const id=String(clientId||'').trim();
  return (state?.collections?.clients||[]).find((item)=>String(item?.id||'').trim()===id)||null;
}
function professionalClientContext(state,clientId){
  const client=clientRecord(state,clientId);
  if(!client)return null;
  const id=String(client?.id||'').trim();
  const rawProfile=recordsForClient(state,'clientProfiles',id)[0]||null;
  const profile=normalizeClientProfile(rawProfile||{},client||{});
  const rawName=text(client,'name','nombre')||profile?.name||'Cliente';
  const rawModality=text(client,'modality','modalidad')||profile?.modality||'';
  return Object.freeze({
    id,
    name:String(rawName||'Cliente').trim()||'Cliente',
    modality:rawModality?clientModalityLabel(rawModality):'Modalidad por definir',
    primaryObjective:String(profile?.primaryObjective||'').trim()||null,
  });
}
function clientHasTrainingService(state,clientId){
  const client=clientRecord(state,clientId);
  return Boolean(client&&hasTrainingService(client));
}
function clientTrainingServiceActive(state,clientId){
  const client=clientRecord(state,clientId);
  return Boolean(client&&trainingServiceActive(client));
}

function installedCommands(state) {
  const candidates = [
    state?.environment?.commandRegistry,
    state?.environment?.installedCommands,
    state?.canary?.commandRegistry,
    state?.canary?.installedCommands,
  ];
  return candidates.find(Array.isArray) || [];
}

function compactActivity(record) {
  return {
    id: text(record, 'id'),
    clientId: text(record, 'clientId', 'client_id'),
    title: text(record, 'title', 'name', 'nombre') || 'Registro',
    status: statusLabel(record),
    statusRaw: domainStatus(record),
    revision: Number(text(record, 'revision') || 0),
    date: domainDate(record),
    dateLabel: dateLabel(domainDate(record)),
    body: clone(record?.body || record),
    raw: clone(record),
  };
}

// Use the same revision/ownership/confirmation gate as longitudinal evidence.
// A pending, cancelled or future observation must not become "latest confirmed".
export function projectActivityCheckins(state,clientId,now=new Date()){
  const today=reportCivilDate(now);
  if(!today)return [];
  return confirmedCheckinRecordsForClient(state,clientId)
    .map(record=>({record,date:confirmedCheckinDate(record)}))
    .filter(({date})=>isWithinCivilPeriod(date,'0001-01-01',today,now))
    .sort((a,b)=>reportCivilDate(b.date).localeCompare(reportCivilDate(a.date))||parseDateValue(b.date).getTime()-parseDateValue(a.date).getTime())
    .map(({record,date})=>({...compactActivity(record),date,dateLabel:dateLabel(date),body:record}));
}

// Coach planning must behave as a usable chronological list, not depend on
// whichever order a paged bootstrap happened to deliver. This is presentation
// only: all records and their original server revisions are preserved.
// Coach worklist: the appointment is a planned date, not an execution.
// Read only authoritative, confirmed appointments owned by this Client.
// Keep independent dates; never mutate their state or synthesize occurrences.
export function withCoachPlanningSchedule(items=[],appointments=[],now=new Date()){
  const instant=now instanceof Date?now.getTime():Date.parse(String(now));
  const today=Number.isFinite(instant)?instant:Date.now();
  const perSession=new Map();
  for(const original of appointments){
    const ap=normalizeAppointmentRecord(original);
    if(ap.status!=='confirmada'||!ap.sessionId||!ap.clientId)continue;
    const starts=Date.parse(String(ap.startAt||''));
    if(!Number.isFinite(starts))continue;
    const key=ap.clientId+'|'+ap.sessionId;
    let slot=perSession.get(key);
    if(!slot){slot={upcoming:null,past:null};perSession.set(key,slot);}
    if(starts>=today-60_000){
      if(!slot.upcoming||starts<slot.upcoming.time)
        slot.upcoming={time:starts,value:String(ap.startAt)};
    }else if(!slot.past||starts>slot.past.time){
      slot.past={time:starts,value:String(ap.startAt)};
    }
  }
  return items.map(item=>{
    const slot=perSession.get(String(item.clientId||'')+'|'+String(item.id||''));
    const appointment=slot?.upcoming||slot?.past;
    if(!appointment)return item;
    const upcoming=slot?.upcoming===appointment;
    const date=formatIberfitDate(appointment.value,{
      locale:IBERFIT_UI_LOCALE,includeTime:'auto',
    })||'Fecha confirmada';
    return Object.freeze({...item,
      plannedDateLabel:(upcoming?'Próxima fecha confirmada':'Última fecha confirmada')+' · '+date,
      scheduledDateAt:appointment.value,
      scheduledDateKind:upcoming?'upcoming':'past',
    });
  });
}
export function orderCoachPlanningSessions(items=[]) {
  const dateOf=item=>{
    const ms=Date.parse(String(item?.scheduledDateAt||item?.date||''));
    return Number.isFinite(ms)?ms:null;
  };
  const priority=item=>item?.scheduledDateKind==='upcoming'?0
    :item?.scheduledDateKind==='past'?1:2;
  return [...items].sort((a,b)=>{
    const groupA=priority(a),groupB=priority(b);
    if(groupA!==groupB)return groupA-groupB;
    const left=dateOf(a),right=dateOf(b);
    if(left===null&&right===null)return 0;
    if(left===null)return 1;
    if(right===null)return -1;
    return groupA===0?left-right:right-left;
  });
}

function publicationItems(records, entity, role) {
  return records.map((record) => {
    const clientContent = clientContentView(entity, record, {previewForPublication:role!=='client'});
    if (role === 'client') {
      return Object.freeze({
        id: clientContent.id,
        clientId: text(record, 'clientId', 'client_id'),
        title: clientContent.title,
        clientContent,
        ...(entity==='session'?{
          canClientExecute:actorCanExecuteSession({role,session:record})&&sessionHasExecutableBlocks(record),
          canClientStart:actorCanExecuteSession({role,session:record})&&sessionReadyToStart(record),
          sessionStatus:String(text(record,'status','estado')||'').trim().toLowerCase(),
          deliveryOwnership:String(text(record,'deliveryOwnership','delivery_ownership')||''),
          deliveryModality:String(text(record,'deliveryModality','delivery_modality','execution_type')||''),
        }:{}),
      });
    }
    return Object.freeze({
      ...compactActivity(record),
      publication: publicationSummary({ entity, record, role }),
      clientContent,
    });
  });
}

function createRouteViewModelBase(shellVm, state, now = new Date(), options = {}) {
  const area = shellVm.activeArea;

  if (area === 'hoy') {
    qaStage('rc64-hoy-start');
    const overview = todayOverview(state, now);
    qaStage('rc64-hoy-overview-ready');
    const clientId = routeClientId(shellVm, state);
    const selectedHasTraining=clientId?clientHasTrainingService(state,clientId):false;
    // No truncation or permissions inference. Reuse the owner-scoped directory
    // index so per-client 7/28/90 histories no longer rescan the full archive.
    const ownerState=(id)=>options.clientScopeIndex?.get(String(id||''))||state;
    // Frame-local owner evidence. Never cache across hydration, navigation or
    // identity changes; all consumers share the same clock and scope.
    const frameEvidence=new Map();
    const evidenceFor=id=>{
      const key=String(id||'');
      if(!key||!clientHasTrainingService(state,key))return {progressSummary:null,adherenceAlerts:[]};
      if(!frameEvidence.has(key)){
        const scoped=ownerState(key);
        const progressSummary=computeProgressSummary(scoped,key,{now,days:28});
        const adherenceAlerts=deriveAdherenceAlerts(scoped,key,{now,summary:progressSummary});
        frameEvidence.set(key,{progressSummary,adherenceAlerts});
      }
      return frameEvidence.get(key);
    };
    const selectedEvidence=clientId&&selectedHasTraining?evidenceFor(clientId):null;
    const clientProgressSummary=overview.role==='client'?selectedEvidence?.progressSummary??null:null;
    const alerts=selectedEvidence?.adherenceAlerts??[];
    qaStage('rc64-hoy-clients-start');
    const clients=overview.summaries.map(summary=>{
      const id=summary?.client?.id;
      return compactSummary(summary,overview.role,{state:ownerState(id),now,...evidenceFor(id)});
    });
    qaStage('rc64-hoy-clients-ready');

    qaStage('rc64-hoy-cockpit-start');
    const coachCockpit=overview.role==='coach'
      ?deriveCoachCockpit(clients.map(client=>({
        client,
        alerts:client.experience?.serviceKind!=='training'?[]:evidenceFor(client.id).adherenceAlerts,
      })))
      :null;
    qaStage('rc64-hoy-cockpit-ready');

    const challengeSnapshot=
      overview.role==='client'&&clientId&&selectedHasTraining
        ?rc71ChallengeSnapshot(state,clientId,now,{summary:clientProgressSummary})
        :null;
    const challengePreview=
      challengeSnapshot?.challenges?.find((item)=>
        item?.available===true&&
        (
          item.id==='plan'||
          Number(item.current||0)>0
        )
      )||null;
    const clientGuide=
      overview.role==='client'
        ?Object.freeze({
            adherenceReview:alerts.some((item)=>item?.id==='adherence-low'),
            progressReady:progressSummaryHasEvolutionEvidence(clientProgressSummary),
            communicationAvailable:
              state?.communication?.available===true||
              state?.environment?.communication?.available===true,
          })
        :null;

    // Reuse the same owner-scoped in-memory observations for the day context.
    // No additional Supabase request, timer or second wearable aggregation.
    const clientWearableRows=overview.role==='client'&&clientId
      ?recordsForClient(state,'wearableDailySummaries',clientId):[];
    const clientWearables=overview.role==='client'&&clientId&&
      (selectedHasTraining||clientWearableRows.length>0)
      ?buildWearableViewModel({records:clientWearableRows,
        connections:recordsForClient(state,'wearableConnections',clientId),role:'client',now})
      :null;
    const clientDayContext=overview.role==='client'&&clientId
      ?buildClientDayContext({clientId,progress:clientProgressSummary,
        wearables:clientWearables,now}):null;
    const clientFirst28=overview.role==='client'&&clientId
      ?buildClientFirst28Activation({
        clientId,client:clientRecord(state,clientId),
        experience:clients.find(item=>item?.id===clientId)?.experience||null,
        progress:clientProgressSummary,now,
      }):null;
    qaStage('rc64-hoy-ready');

    return Object.freeze({
      kind: 'hoy',
      role: overview.role,
      appointments: Object.freeze(overview.appointments.map(compactAppointment)),
      proposals: Object.freeze(overview.proposals.map(compactAppointment)),
      upcoming: Object.freeze(overview.upcoming.map(compactAppointment)),
      clients: Object.freeze(clients),
      coachCockpit,
      challengePreview:challengePreview?Object.freeze({...challengePreview}):null,
      // Derived once above from confirmed, owner-scoped records.
      clientProgressSummary:overview.role==='client'?clientProgressSummary:null,
      wearables:clientWearables,
      clientDayContext,
      clientFirst28,
      clientGuide,
      operations: Object.freeze(overview.operations),
      alerts: Object.freeze(alerts),
      alertSignal: Object.freeze(adherenceSignal(alerts)),
      serverTime: state?.hydration?.serverTime || null,
    });
  }

  // RC70_1_1_FOLLOWUP_HELPER_BEGIN
function buildClientFollowUpSummary(summary,state,now){
  const client=compactSummary(summary);
  const trainingActive=client.experience?.serviceKind==='training';
  const progress=trainingActive?computeProgressSummary(state,client.id,{now,days:28}):null;
  const alerts=trainingActive?deriveAdherenceAlerts(state,client.id,{now,summary:progress}):[];
  const signal=adherenceSignal(alerts);
  const topAlert=alerts[0]||null;
  return Object.freeze({
    ...client,
    followUp:Object.freeze({
      signal:Object.freeze({...signal}),
      alertCount:alerts.length,
      topAlert:topAlert?Object.freeze({
        severity:topAlert.severity,
        title:topAlert.title,
        source:topAlert.source,
      }):null,
      adherence:trainingActive?(Number.isFinite(progress?.adherence)?progress.adherence:null):null,
      completedSessions:trainingActive?Number(progress?.completedSessions||0):null,
      scheduledCompletedSessions:trainingActive?progress?.scheduledCompletedSessions??null:null,
      plannedSessions:trainingActive?Number(progress?.plannedSessions||0):null,
      dataQuality:trainingActive?(progress?.dataQuality||null):null,
    }),
  });
}
// RC70_1_1_FOLLOWUP_HELPER_END

if (area === 'clientes') {
    const role = String(shellVm.identity?.role || '');
    const directory=clientsOverview(state,now);
    // U38 can contain thousands of events. Compute a single client index
    // before running the existing 7/28/90-day canonical follow-up engines.
    const scopes=options.clientScopeIndex||buildFollowUpClientScopeIndex(
      state,directory.map(item=>item?.client?.id),
    );
    return Object.freeze({
      kind: 'clientes',
      role,
      canCreate: ['admin', 'coach'].includes(role),
      clients: Object.freeze(directory.map((summary)=>
        buildClientFollowUpSummary(
          summary,scopes.get(String(summary?.client?.id||''))||state,now,
        ),
      )),
      selectedClientId: state.selectedClientId || null,
    });
  }

  if (area === 'expediente') {
    const trainingActive=clientHasTrainingService(state,state.selectedClientId);
    const summary = clientHealthSummary(state, state.selectedClientId, now);
    const progress = state.selectedClientId&&trainingActive
      ? computeProgressSummary(state, state.selectedClientId, { now })
      : null;
    const alerts = state.selectedClientId&&trainingActive
      ? deriveAdherenceAlerts(state, state.selectedClientId, { now, summary: progress })
      : [];
    const role = String(shellVm.identity?.role || '');
    const compact = summary
      ? compactSummary(summary, role, {state,now,progressSummary:progress,adherenceAlerts:alerts})
      : null;
    const coachCockpit =
      compact && ['coach', 'admin'].includes(role)
        ? deriveCoachCockpit([
            {
              client: compact,
              alerts,
            },
          ])
        : null;

    const exerciseOwnerId=
      String(state.selectedClientId||'').trim();

    const exercisePerformance=!trainingActive
      ?Object.freeze([])
      :buildExercisePerformanceProjection(
          state,
          exerciseOwnerId,
          role,
          options,
        );

    // Resolve names lazily for the prepared exercises, not the entire catalog.
    const catalogById=new Map(
      ['coach','admin'].includes(role)?(options.catalog||[])
        .filter((item)=>item?.id).map(item=>[String(item.id),item]):[],
    );
    const catalogLanguage=getIberfitLanguage();
    const nextSessionPreparation=
      exerciseOwnerId&&trainingActive&&['admin','coach'].includes(role)
        ?buildNextSessionPreparation(
            state,
            exerciseOwnerId,
            {
              now,
              summary:progress,
              exerciseName:(exerciseId)=>{
                const item=catalogById.get(String(exerciseId));
                return (item?exerciseDisplayName(item,catalogLanguage):null)||String(exerciseId||'Ejercicio');
              },
              exerciseEquipment:role==='coach'?(exerciseId)=>catalogById.get(String(exerciseId))?.equipment:null,
            },
          )
        :null;

    return Object.freeze({exerciseProgress:buildExerciseLongitudinalProgress(state,routeClientId(shellVm,state),{limitPerExercise:36}),
      kind: 'expediente',
      role,
      serviceKind:trainingActive?'training':'none',
      summary: compact,
      progress,
      exercisePerformance,
      nextSessionPreparation,
      coachCockpit,
      alerts: Object.freeze(alerts),
      alertSignal: Object.freeze(adherenceSignal(alerts)),
    });
  }

  if (area === 'progreso') {
    const clientId = routeClientId(shellVm, state);
    const role = String(shellVm.identity?.role || '');
    const trainingActive=clientHasTrainingService(state,clientId);
    const longitudinal = clientId&&trainingActive
      ? buildLongitudinalAggregation(state, clientId, { now })
      : null;
    const summary = !trainingActive?null:(longitudinal?.progress?.d28
      ?? (clientId ? computeProgressSummary(state, clientId, { now, days: 28 }) : null));
    const planExecution = !trainingActive?null:buildPlanExecutionSummary(state, clientId, { now, days: summary?.days||28 });
    const alerts = !trainingActive?[]:deriveAdherenceAlerts(state, clientId, { now, summary,summaries:longitudinal?.progress });
    const exercisePerformance=!trainingActive
      ?Object.freeze([])
      :buildExercisePerformanceProjection(
        state,
        clientId,
        role,
        options,
      );
    const canReview=trainingActive&&['coach','admin'].includes(role)&&state?.identity?.role===role&&String(state?.selectedClientId||'')===String(clientId||'')&&Boolean(clientId);
    const review=canReview?buildReassessmentReview(state,clientId,{now}):null;
    const currentCycle=clientId&&trainingActive?selectCurrentTrainingCycle(recordsForClient(state,'trainingCycles',clientId),{clientId,now}):null;
    const reassessmentReview=review?Object.freeze({periodStart:review.periodStart,periodEnd:review.periodEnd,comparisons:Object.freeze(review.comparisons.map(({label,previous,value,delta,unit,deltaUnit})=>Object.freeze({label,previous,value,delta,unit,deltaUnit})))}):null;
    return Object.freeze({reassessmentReview,exerciseProgress:buildExerciseLongitudinalProgress(state,routeClientId(shellVm,state),{limitPerExercise:36}),
      kind: 'progreso',
      clientId,
      role,
      clientContext:['admin','coach'].includes(role)?professionalClientContext(state,clientId):null,
      serviceKind:trainingActive?'training':'none',
      summary,
      exercisePerformance,
      planExecution,
      longitudinal,
      periodization:clientId&&trainingActive&&(role!=='client'||isVisibleClientCycle(currentCycle,clientId))?buildPeriodizationSnapshot(state,clientId,{cycle:currentCycle,now}):null,
      timeline: Object.freeze(!trainingActive?[]:buildProgressTimeline(state, clientId, { now,confirmedIriOnly:role==='client' })),
      alerts: Object.freeze(alerts),
      signal: Object.freeze(adherenceSignal(alerts)),
    });
  }

  if (area === 'actividad') {
    const clientId = routeClientId(shellVm, state);
    const role = String(shellVm.identity?.role || '');
    const trainingActive=clientHasTrainingService(state,clientId);
    const capabilities = engagementCapabilities(installedCommands(state));
    const wearables = buildWearableViewModel({
      records: recordsForClient(state, 'wearableDailySummaries', clientId),
      connections: recordsForClient(state, 'wearableConnections', clientId),
      role,
      now,
    });
    return Object.freeze({
      kind: 'actividad',
      clientId,
      role,
      serviceKind:trainingActive?'training':'none',
      canManageHabits: trainingActive&&['admin', 'coach'].includes(role),
      capabilities,
      wearables,
      checkins: Object.freeze(
        projectActivityCheckins(state,clientId,now)
      ),
      habits: Object.freeze(
        recordsForClient(state, 'habits', clientId).map(compactActivity)
      ),
      habitLogs: Object.freeze(
        recordsForClient(state, 'habitLogs', clientId).map(compactActivity)
      ),
    });
  }
// RC71_0_ROUTE_VM_CASES_BEGIN
  if(area==='retos'){
    const clientId=routeClientId(shellVm,state);
    const snapshot=rc71ChallengeSnapshot(state,clientId,now);

    return Object.freeze({
      kind:'retos',
      role:String(shellVm.identity?.role||''),
      clientId,
      challenges:snapshot.challenges,
      social:snapshot.social,
      summary:snapshot.summary||null,
    });
  }

  if(area==='ajustes'){
    return rc71SettingsSnapshot(state,shellVm);
  }
  // RC71_0_ROUTE_VM_CASES_END

  if (area === 'notas') {
    const clientId = routeClientId(shellVm, state);
    const capabilities = engagementCapabilities(installedCommands(state));
    return Object.freeze({
      kind: 'notas',
      clientId,
      role:String(shellVm.identity?.role||''),
      capability: capabilities.privateNotes,
      notes: Object.freeze(
        recordsForClient(state, 'privateNotes', clientId).map(compactActivity)
      ),
    });
  }

  if (area === 'iri') {
    const clientId = routeClientId(shellVm, state);
    const sourceIri=state?.collections?.iriAssessments||[];
    const current=selectInitialIriRecord(sourceIri,clientId,{assessmentId:state.selectedIriAssessmentId})||
      selectInitialIriRecord(sourceIri,clientId,{selection:'latest'});
    const rawProfile = recordsForClient(state, 'clientProfiles', clientId)[0] || null;
    const client = (state?.collections?.clients || []).find(
      (item) => item.id === clientId
    );
    const profile = normalizeClientProfile(
      mergeProfileFallback(rawProfile || {}, profileFromIri(current)),
      client || {}
    );
    const confirmedDraft=current&&compactIri(current)?.confirmed
      ?confirmedFirstSessionDraft(current,clientId)
      :null;
    const decisionLog=buildIri2DecisionLog({assessments:confirmedDraft?[confirmedDraft]:[]});

    return Object.freeze({
      kind: 'iri',
      serviceKind:hasTrainingService(client||{})?'training':'none',
      trainingServiceStatus:trainingServiceStatusFrom(client||{}),
      clientId,
      role: shellVm.identity?.role,
      current: clone(current),
      currentSummary: compactIri(current),
      baselineRecord: current?compactActivity(current):null,
      history: Object.freeze([]),
      decisionLog,
      profile,
      sourceProfile: clone(rawProfile),
      canonicalClientRevision: Number(client?.revision ?? client?.body?.revision ?? 0),
      canonicalProfileRevision: Number(rawProfile?.revision ?? rawProfile?.body?.revision ?? 0),
      canEdit: ['admin', 'coach'].includes(
        String(shellVm.identity?.role || '')
      ),
    });
  }

  if (area === 'planificacion') {
    const clientId = routeClientId(shellVm, state);
    const trainingActive=clientHasTrainingService(state,clientId);
    const cycles = recordsForClient(state, 'trainingCycles', clientId);
    const sessions = recordsForClient(state, 'sessions', clientId);
    const role = String(shellVm.identity?.role || '');
    const canEdit=trainingActive&&['admin','coach'].includes(role);
    const rawProfile=recordsForClient(state,'clientProfiles',clientId)[0]||null;
    const client=(state?.collections?.clients||[]).find((item)=>item.id===clientId);
    const profile=normalizeClientProfile(rawProfile||{},client||{});
    // A Client never edits plans. Preparing the professional IRI drafting
    // seed on every Client touch navigation needlessly sorts assessments,
    // normalizes their detail and builds a decision log that is then discarded.
    // Keep the full original editor path for Coach/Admin only.
    let iriPlanningSeed=null;
    if(canEdit){
      const baselineIri=selectInitialIriRecord(state?.collections?.iriAssessments,clientId,{confirmedOnly:true});
      const baselineDraft=baselineIri&&compactIri(baselineIri)?.confirmed
        ?confirmedFirstSessionDraft(baselineIri,clientId)
        :null;
      const decisionLog=buildIri2DecisionLog({assessments:baselineDraft?[baselineDraft]:[]});
      iriPlanningSeed=buildIriPlanningSeed({decisionLog,profile});
    }
    const currentCycle=selectCurrentTrainingCycle(cycles,{clientId,now});
    return Object.freeze({
      kind: 'planificacion',
      clientId,
      role,
      serviceKind:trainingActive?'training':'none',
      serviceActive:clientTrainingServiceActive(state,clientId),
      // Client-only projection: confirmed and visible appointments for the owner.
      // Never expose internal proposals, withdrawn appointments or other clients.
      clientAppointments:Object.freeze(role==='client'&&clientId
        ?upcomingAppointments(state,{clientId,now,limit:3,clientVisibleOnly:true,confirmedOnly:true}).map(compactAppointment)
        :[]),
      canEdit,
      iriPlanningSeed,
      goalBaselineOptions:canEdit?buildGoalBaselineOptions(state,clientId,{now}):[],
      profile,
      clientContext:['admin','coach'].includes(role)?professionalClientContext(state,clientId):null,
      cycles: Object.freeze(publicationItems(cycles, 'planning', role)),
      sessions: Object.freeze(role==='coach'
        ?orderCoachPlanningSessions(withCoachPlanningSchedule(
            publicationItems(sessions, 'session', role),
            recordsForClient(state,'appointments',clientId),now))
        :publicationItems(sessions, 'session', role)),
      cycleCounts: publicationCounts(cycles),
      sessionCounts: publicationCounts(sessions),
      currentCycle: clone(currentCycle),
      nextCycle:canEdit&&!currentCycle?clone(selectCurrentTrainingCycle(cycles,{clientId,now,futureOnly:true})):null,
      periodization:clientId&&trainingActive&&(role!=='client'||isVisibleClientCycle(currentCycle,clientId))?buildPeriodizationSnapshot(state,clientId,{cycle:currentCycle,now}):null,
    });
  }

  if (area === 'agenda') {
    const role = String(shellVm.identity?.role || '');
    const appointments = (state?.collections?.appointments || []).map(
      compactAppointment
    );
    const clients=clientsOverview(state,now)
      .map(summary=>compactSummary(summary,role,{state,now}));
    return Object.freeze({
      kind: 'agenda',
      role: shellVm.identity?.role,
      appointments: Object.freeze(appointments),
      clients: Object.freeze(clients),
      linkableSessions:['coach','admin'].includes(role)
        ?linkableSessionsForCoachAgenda(state,clients.map(c=>c.id))
        :Object.freeze([]),
      selectedClientId: state.selectedClientId || null,
    });
  }

  if (area === 'sesion') {
    const clientId = routeClientId(shellVm, state);
    const trainingActive=clientHasTrainingService(state,clientId);
    const serviceActive=clientTrainingServiceActive(state,clientId);
    const sessions = canonicalTrainingRecordsForClient(state,'sessions',clientId);
    const executions = canonicalTrainingRecordsForClient(state,'executions',clientId);
    const role = String(shellVm.identity?.role || '');
    // Resolve names lazily for the prepared exercises, not the entire catalog.
    const catalogById=new Map(
      ['coach','admin'].includes(role)?(options.catalog||[])
        .filter((item)=>item?.id).map(item=>[String(item.id),item]):[],
    );
    const catalogLanguage=getIberfitLanguage();
    const nextSessionPreparation=
      clientId&&trainingActive&&['admin','coach'].includes(role)
        ?buildNextSessionPreparation(
            state,
            clientId,
            {
              now,
              exerciseName:(exerciseId)=>{
                const item=catalogById.get(String(exerciseId));
                return (item?exerciseDisplayName(item,catalogLanguage):null)||String(exerciseId||'Ejercicio');
              },
              exerciseEquipment:role==='coach'?(exerciseId)=>catalogById.get(String(exerciseId))?.equipment:null,
            },
          )
        :null;
    return Object.freeze({
      kind: 'sesion',
      clientId,
      role,
      serviceKind:trainingActive?'training':'none',
      serviceActive,
      canBuild: trainingActive&&['admin', 'coach'].includes(role),
      clientContext:['admin','coach'].includes(role)?professionalClientContext(state,clientId):null,
      sessions: Object.freeze(publicationItems(sessions, 'session', role)),
      // Passive, already-confirmed activity context; never alters the prescribed session.
      wearableContext:role==='client'
        ?buildWearableViewModel({
            records:recordsForClient(state,'wearableDailySummaries',clientId),
            connections:recordsForClient(state,'wearableConnections',clientId),
            role,
            now,
          })
        :null,
      sessionCounts: publicationCounts(sessions),
      executions: Object.freeze(executions.map(compactActivity)),
      nextSessionPreparation,
    });
  }

  if (area === 'informes') {
    const clientId = routeClientId(shellVm, state);
    const trainingActive=clientHasTrainingService(state,clientId);
    const reports = recordsForClient(state, 'reports', clientId);
    const role = String(shellVm.identity?.role || '');
    const iriSource=state?.collections?.iriAssessments||[];
    const iri=selectInitialIriRecord(iriSource,clientId,{assessmentId:state.selectedIriAssessmentId,confirmedOnly:true})||
      selectInitialIriRecord(iriSource,clientId,{confirmedOnly:true});
    const reportItems = publicationItems(reports, 'report', role);
    return Object.freeze({
      kind: 'informes',
      clientId,
      serviceKind:trainingActive?'training':'none',
      role,
      canManage: ['admin', 'coach'].includes(role),
      reports: Object.freeze(
        role === 'client'
          ? reportItems
          : reportItems.map((item) =>
              Object.freeze({
                ...item,
                visibility: text(item.raw, 'visibility', 'audience') || null,
              })
            )
      ),
      reportCounts: publicationCounts(reports),
      endedTrainingHistory:role==='client'?projectEndedClientTrainingHistory(state,clientId):null,
      latestIri: clone(iri),
      iriDiagnosis: compactIriDiagnosis(iri,{role,clientId}),
    });
  }

  if (area === 'inteligencia') {
    const clientId = routeClientId(shellVm, state);
    const trainingActive=clientHasTrainingService(state,clientId);
    const runs = recordsForClient(state, 'intelligenceRuns', clientId);
    const summary = clientId&&trainingActive
      ? computeProgressSummary(state, clientId, { now })
      : null;
    const alerts = clientId&&trainingActive
      ? deriveAdherenceAlerts(state, clientId, { now, summary })
      : [];
    const rawProfile = recordsForClient(state, 'clientProfiles', clientId)[0] || null;
    const client = (state?.collections?.clients || []).find(
      (item) => item.id === clientId
    );
    const profile = normalizeClientProfile(rawProfile || {}, client || {});
    const birthDate = profile.birthDate;
    let ageYears = null;
    try {
      if (birthDate) ageYears = deriveAgeYears(birthDate, civilDateInTimeZone(now));
    } catch {}

    const decisionBrief=buildIberfitDecisionBrief({
      summary,
      alerts,
      now,
    });

    return Object.freeze({
      kind: 'inteligencia',
      clientId,
      serviceKind:trainingActive?'training':'none',
      role: shellVm.identity?.role,
      runs: Object.freeze(runs.map(compactActivity)),
      summary,
      alerts: Object.freeze(alerts),
      decisionBrief,
      profile,
      ageYears,
      birthDate: birthDate || null,
      canGenerate: trainingActive&&['admin', 'coach'].includes(
        String(shellVm.identity?.role || '')
      ),
    });
  }

  if (area === 'biblioteca') {
    const catalog = Array.isArray(options.catalog) ? options.catalog : [];
    return Object.freeze({
      kind: 'biblioteca',
      role: shellVm.identity?.role,
      catalog: Object.freeze(catalog.map((item) => clone(item))),
      mediaMap: options.mediaMap || null,
      total: catalog.length,
    });
  }

  if (area === 'verificacion') {
    return Object.freeze({ kind: 'verificacion', center: buildVerificationCenter(state) });
  }

  return Object.freeze({ kind: 'placeholder', area, title: shellVm.page.title });
}

export const __routeViewModelInternals = Object.freeze({
  compactIri,
  compactIriDiagnosis,
  compactSummary,
  objectiveMeasurement,
});

/* M26_RC39_ROUTE_VIEW_MODEL_WRAPPER */
// RC71_0_CHALLENGE_VM_BEGIN
function rc71ChallengePercent(current,target){
  const safeCurrent=evidenceNumber(current,{min:0});
  const safeTarget=evidenceNumber(target,{min:0});

  if(
    !Number.isFinite(safeCurrent)||
    !Number.isFinite(safeTarget)||
    safeTarget<=0
  ){
    return null;
  }

  return Math.max(
    0,
    Math.min(
      100,
      Math.round((safeCurrent/safeTarget)*100)
    )
  );
}

function rc71ChallengeItem({
  id,
  title,
  detail,
  current=null,
  target=null,
  unit='',
  available=true,
}){
  const progress=available
    ? rc71ChallengePercent(current,target)
    : null;

  return Object.freeze({
    id,
    title,
    detail,
    current:evidenceNumber(current,{min:0}),
    target:evidenceNumber(target,{min:0}),
    unit,
    available:Boolean(available),
    progress,
    completed:Boolean(
      available&&
      Number.isFinite(progress)&&
      progress>=100
    ),
  });
}

function rc712SocialSnapshot(state){
  const preferences=
    readIberfitExperiencePreferences(
      state?.identity?.id
    );

  return socialPolicyFromPreferences(
    preferences
  );
}

function rc71ChallengeSnapshot(
  state,
  clientId,
  now=new Date(),
  {summary:providedSummary=null}={}
){
  const summary=clientId
    ? reusableConfirmedSummary(providedSummary,clientId,28,{now})
      ??computeProgressSummary(state,clientId,{now,days:28})
    : null;

  const social=
    rc712SocialSnapshot(state);

  if(!summary){
    return Object.freeze({
      clientId,
      challenges:Object.freeze([]),
      social,
    });
  }

  const attendance=confirmedScheduledCompletion(summary);
  const planned=attendance?.planned??null;
  const completed=attendance?.completed??null;
  const checkins=evidenceNumber(summary.checkins,{min:0,integer:true});
  const wearableDays=evidenceNumber(summary.wearable?.daysWithData,{min:0,integer:true});
  const wearableWindow=Number(
    summary.wearable?.days||7
  );
  const planAvailable=attendance!==null;

  return Object.freeze({
    clientId,
    summary,
    challenges:Object.freeze([
      rc71ChallengeItem({
        id:'plan',
        title:'Cumplir tu planificación',
        detail:planAvailable
          ? 'Progreso según sesiones realmente planificadas y confirmadas.'
          : 'Aparecerá cuando exista una planificación confirmada.',
        current:completed,
        target:planned,
        unit:'sesiones',
        available:planAvailable,
      }),
      rc71ChallengeItem({
        id:'bienestar',
        title:'Registrar cómo te sientes',
        detail:'Cuatro registros de bienestar en 28 días ayudan a dar contexto al seguimiento.',
        current:checkins,
        target:4,
        unit:'registros',
        available:checkins!==null,
      }),
      rc71ChallengeItem({
        id:'datos',
        title:'Mantener tus datos conectados',
        detail:wearableDays
          ? 'Continuidad de datos de dispositivo durante la ventana reciente.'
          : 'Conecta o importa un dispositivo para activar este reto.',
        current:wearableDays,
        target:Math.min(5,Math.max(1,wearableWindow)),
        unit:'días con datos',
        available:wearableDays>0,
      }),
    ]),
    social,
  });
}

function rc71SettingsSnapshot(
  state,
  shellVm
){
  const clientId=routeClientId(shellVm,state);
  const identityId=String(
    shellVm.identity?.id||
    state?.identity?.id||
    ''
  );

  const connections=clientId
    ? recordsForClient(
        state,
        'wearableConnections',
        clientId
      )
    : [];

  const language=getIberfitLanguage();
  const preferences=
    readIberfitExperiencePreferences(identityId);

  return Object.freeze({
    kind:'ajustes',
    role:String(shellVm.identity?.role||''),
    identity:Object.freeze({
      id:identityId,
      clientId:String(shellVm.identity?.role||'')==='client'?String(clientId||''):null,
      name:String(shellVm.identity?.name||''),
      email:String(shellVm.identity?.email||state?.identity?.email||''),
      roleLabel:String(
        shellVm.identity?.roleLabel||''
      ),
    }),
    language,
    languageOptions:Object.freeze(
      iberfitLanguageOptions().map(
        (item)=>Object.freeze({...item})
      )
    ),
    plannedLanguages:Object.freeze(
      iberfitPlannedLanguages().map(
        (item)=>Object.freeze({
          value:item.value,
          label:item.nativeLabel,
          complete:Boolean(item.complete),
        })
      )
    ),
    locale:IBERFIT_UI_LOCALE,
    localeOptions:Object.freeze(
      iberfitLocaleOptions(language).map(
        (item)=>Object.freeze({...item})
      )
    ),
    preferences,
    social:rc712SocialSnapshot(state),
    notifications:
      notificationConsentFromPreferences(
        preferences
      ),
    wearableConnections:connections.length,
    // Reuse only confirmed summaries and connection grants; no provider access from Settings.
    wearableSnapshot:String(shellVm.identity?.role||'')==='client'
      ?buildWearableViewModel({
          records:recordsForClient(state,'wearableDailySummaries',clientId),
          connections,
          role:'client',
        })
      :null,
    wearableSources:String(shellVm.identity?.role||'')==='client'
      ?Object.freeze(buildWearableViewModel({records:[],connections,role:'client'}).connections.map(item=>Object.freeze({
          label:item.label,
          provider:item.provider,
          status:item.status,
          mode:item.mode,
          lastSyncedAt:item.lastSyncedAt,
          permissionCount:item.scopes.length,
        })))
      :Object.freeze([]),
    hasClientContext:Boolean(clientId),
    privacy:Object.freeze({
      challengesPrivateByDefault:true,
      automaticSocialPublishing:false,
      publicLeaderboard:false,
      privateCoachNotesVisibleToClient:false,
      preferenceScope:'authenticated-user',
    }),
  });
}
// RC71_2_CHALLENGE_SETTINGS_VM_END


export function createRouteViewModel(shellVm,state,now=new Date(),options={}){
  const adminContextBase=String(shellVm?.identity?.role||'')==='admin'
    ?adminClientContextBaseArea(shellVm?.activeArea)
    :null;
  const effectiveShellVm=adminContextBase
    ?Object.freeze({...shellVm,activeArea:adminContextBase})
    :shellVm;
  // Single-pass client evidence index supports Coach Today and Clients.
  // Client's own independent screen and canonical server-side RLS are unchanged.
  const directoryRole=String(effectiveShellVm?.identity?.role||state?.identity?.role||'');
  const professionalOverview=['clientes','hoy'].includes(effectiveShellVm?.activeArea);
  const clientScopeIndex=professionalOverview&&
    ['coach','admin'].includes(directoryRole)
    ?buildFollowUpClientScopeIndex(state,
      (state?.collections?.clients||[]).map(item=>item?.id))
    :null;
  const rc39=augmentRc39ViewModel(
    createRouteViewModelBase(effectiveShellVm,state,now,
      clientScopeIndex?{...options,clientScopeIndex}:options),
    effectiveShellVm,
    state,
    now,
    {clientScopeIndex,renderOnly:options.renderOnly===true},
  );
  const communication=createCommunicationRouteViewModel(rc39,effectiveShellVm,state);
  if(adminContextBase){
    return Object.freeze({
      ...communication,
      role:'admin',
      adminContext:true,
      adminContextArea:String(shellVm.activeArea),
      adminContextBase,
    });
  }
  let result=createAdminRouteViewModel(communication,shellVm,state,now);
  if(directoryRole==='client'&&shellVm?.navigation){
    const nav=shellVm.navigation;
    const clientNavigationAreas=Object.freeze([...new Set(
      [...(nav.primary||[]),...(nav.context||[]),...(nav.tools||[])].map(item=>item?.key).filter(Boolean)
    )]);
    result=Object.freeze({...result,clientNavigationAreas});
  }
  if(!['planificacion','sesion','agenda'].includes(result?.kind))return result;
  // The catalogue and validated media manifest are presentation-only.
  // They never modify the Client's RLS-projected session data.
  return Object.freeze({...result,sessionPreviewAssets:Object.freeze({
    catalog:Array.isArray(options.catalog)?options.catalog:[],
    mediaMap:options.mediaMap||null,
  })});
}
