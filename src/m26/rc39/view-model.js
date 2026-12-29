import {
  appointmentConfirmationState,
  buildClientPlanningItems,
  clientSessionProjection,
  appointmentForSession,
  legacyStartNeedsOccurrence,
  sessionRowsById,
} from './session-policy.js';
import {isClientVisibleAppointment} from '../domain/appointment.js';
import {normalizeAuthorizedRoles,canSwitchApplication,requiresRoleChoice} from './multi-role.js';
import {deriveCoachSelfLaunchJourney} from '../onboarding/coach-launch-journey.js';
export {deriveCoachSelfLaunchJourney};
import {computeProgressSummary} from '../engagement/progress-engine.js';
import {buildRetentionHealth} from '../engagement/retention-health.js';
import {buildFollowUpClientScopeIndex} from '../modules/client-followup-scope.js';
import {buildIberfitDecisionBrief} from '../intelligence/decision-brief.js';
import {buildTraining360DecisionPack} from '../intelligence/training360-decision-pack.js';
import {buildCoachWeeklyCapacity} from '../admin/coach-capacity.js';

const field=(record,...keys)=>{
  const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:{};
  for(const key of keys){
    const value=record?.[key]??body?.[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
};
const clone=(value)=>value==null?value:structuredClone(value);
const appointmentId=(record)=>String(field(record,'id','entityId','entity_id')||'');
const clientId=(record)=>String(field(record,'clientId','client_id')||'');
const sessionId=(record)=>String(field(record,'id','entityId','entity_id')||'');
const dateMs=(value)=>{
  const time=value?new Date(value).getTime():NaN;
  return Number.isFinite(time)?time:null;
};
const list=(value)=>Array.isArray(value)?value:[];
const recordId=(record)=>String(field(record,'id','entityId','entity_id')||'').trim();
const recordClientId=(record)=>String(field(record,'clientId','client_id')||recordId(record)).trim();
const statusOf=(record)=>String(field(record,'status','estado')||'').trim().toLowerCase();
const publishedAtOf=(record)=>field(record,'publishedAt','published_at');
const isPublishedSession=(record)=>{
  const status=statusOf(record);
  return status==='publicado'||status==='published'||Boolean(publishedAtOf(record));
};
const COACH_LAUNCH_SELF_COPY=Object.freeze({
  es:Object.freeze({
    eyebrow:'Puesta en marcha',title:'Tu recorrido como Coach',intro:'Solo marcamos como completado lo que puede demostrarse con datos de tu sesión y de tu cartera autorizada.',progress:(done,total)=>`${done} de ${total} hitos verificados`,ready:'Coach listo',pending:'Verificación incompleta',adminTitle:'Verificación operativa pendiente',adminCopy:'IBERFIT solo valida perfil y cuenta cuando el bootstrap autenticado aporta tu email y una membresía activa. Si falta alguna evidencia, la mantiene pendiente.',evidenceTitle:'Evidencia utilizada',evidenceCopy:'Acceso autenticado, clientes dentro de tu alcance, planificación publicada y ejecuciones confirmadas. No se amplían permisos.',nextTitle:'Siguiente paso operativo',noAction:'No necesitas completar otra acción operativa desde esta tarjeta. La verificación restante depende de Administración.',
    milestones:Object.freeze({invited:{label:'Identidad Coach',done:'Identidad autenticada visible',pending:'Identidad no disponible'},activated:{label:'Primer acceso',done:'Sesión autenticada confirmada',pending:'Acceso no confirmado'},profile:{label:'Perfil operativo',done:'Perfil verificado',pending:'Pendiente de verificación administrativa'},client:{label:'Primer cliente',done:'Cliente asignado dentro de tu alcance',pending:'Sin cliente asignado visible'},planning:{label:'Primera planificación',done:'Sesión publicada visible',pending:'Sin planificación publicada visible'},session:{label:'Primera sesión',done:'Ejecución completada y confirmada',pending:'Sin sesión completada confirmada'}}),
    actions:Object.freeze({clients:'Revisar cartera',planning:'Preparar primera planificación',session:'Revisar primera sesión'}),
  }),
  en:Object.freeze({
    eyebrow:'Getting started',title:'Your Coach journey',intro:'A milestone is only marked complete when it can be demonstrated from your authenticated session and authorised portfolio data.',progress:(done,total)=>`${done} of ${total} milestones verified`,ready:'Coach ready',pending:'Verification incomplete',adminTitle:'Operational verification pending',adminCopy:'IBERFIT only validates profile and account when the authenticated bootstrap provides your email and an active membership. Missing evidence stays pending.',evidenceTitle:'Evidence used',evidenceCopy:'Authenticated access, clients in your authorised scope, published planning and confirmed executions. Permissions are not expanded.',nextTitle:'Next operational step',noAction:'There is no further operational action to complete from this card. The remaining verification depends on Administration.',
    milestones:Object.freeze({invited:{label:'Coach identity',done:'Authenticated identity visible',pending:'Identity unavailable'},activated:{label:'First access',done:'Authenticated session confirmed',pending:'Access not confirmed'},profile:{label:'Operational profile',done:'Profile verified',pending:'Pending administrative verification'},client:{label:'First client',done:'Assigned client visible in your scope',pending:'No assigned client visible'},planning:{label:'First plan',done:'Published session visible',pending:'No published planning visible'},session:{label:'First session',done:'Completed confirmed execution',pending:'No confirmed completed session'}}),
    actions:Object.freeze({clients:'Review portfolio',planning:'Prepare first plan',session:'Review first session'}),
  }),
  fr:Object.freeze({
    eyebrow:'Mise en route',title:'Votre parcours Coach',intro:'Une étape est validée uniquement lorsqu’elle peut être démontrée par votre session authentifiée et les données de votre portefeuille autorisé.',progress:(done,total)=>`${done} étapes vérifiées sur ${total}`,ready:'Coach prêt',pending:'Vérification incomplète',adminTitle:'Vérification opérationnelle en attente',adminCopy:'IBERFIT valide le profil et le compte uniquement lorsque le bootstrap authentifié fournit votre e-mail et une adhésion active. Toute preuve manquante reste en attente.',evidenceTitle:'Preuves utilisées',evidenceCopy:'Accès authentifié, clients de votre périmètre autorisé, planification publiée et exécutions confirmées. Aucun droit supplémentaire n’est accordé.',nextTitle:'Prochaine étape opérationnelle',noAction:'Aucune autre action opérationnelle n’est requise depuis cette carte. La vérification restante dépend de l’Administration.',
    milestones:Object.freeze({invited:{label:'Identité Coach',done:'Identité authentifiée visible',pending:'Identité indisponible'},activated:{label:'Premier accès',done:'Session authentifiée confirmée',pending:'Accès non confirmé'},profile:{label:'Profil opérationnel',done:'Profil vérifié',pending:'Vérification administrative en attente'},client:{label:'Premier client',done:'Client affecté visible dans votre périmètre',pending:'Aucun client affecté visible'},planning:{label:'Première planification',done:'Séance publiée visible',pending:'Aucune planification publiée visible'},session:{label:'Première séance',done:'Exécution terminée et confirmée',pending:'Aucune séance terminée confirmée'}}),
    actions:Object.freeze({clients:'Voir le portefeuille',planning:'Préparer la première planification',session:'Voir la première séance'}),
  }),
  pt:Object.freeze({
    eyebrow:'Configuração inicial',title:'O seu percurso como Coach',intro:'Uma etapa só é marcada como concluída quando pode ser demonstrada pela sua sessão autenticada e pelos dados da carteira autorizada.',progress:(done,total)=>`${done} de ${total} etapas verificadas`,ready:'Coach pronto',pending:'Verificação incompleta',adminTitle:'Verificação operacional pendente',adminCopy:'O IBERFIT só valida perfil e conta quando o bootstrap autenticado fornece o seu email e uma associação ativa. Evidência em falta permanece pendente.',evidenceTitle:'Evidência utilizada',evidenceCopy:'Acesso autenticado, clientes no seu âmbito autorizado, planeamento publicado e execuções confirmadas. As permissões não são ampliadas.',nextTitle:'Próximo passo operativo',noAction:'Não existe outra ação operacional a concluir a partir deste cartão. A verificação restante depende da Administração.',
    milestones:Object.freeze({invited:{label:'Identidade Coach',done:'Identidade autenticada visível',pending:'Identidade indisponível'},activated:{label:'Primeiro acesso',done:'Sessão autenticada confirmada',pending:'Acesso não confirmado'},profile:{label:'Perfil operacional',done:'Perfil verificado',pending:'Verificação administrativa pendente'},client:{label:'Primeiro cliente',done:'Cliente atribuído visível no seu âmbito',pending:'Nenhum cliente atribuído visível'},planning:{label:'Primeiro planeamento',done:'Sessão publicada visível',pending:'Nenhum planeamento publicado visível'},session:{label:'Primeira sessão',done:'Execução concluída e confirmada',pending:'Nenhuma sessão concluída confirmada'}}),
    actions:Object.freeze({clients:'Rever carteira',planning:'Preparar primeiro planeamento',session:'Rever primeira sessão'}),
  }),
});
export function coachLaunchSelfCopy(language='es'){
  const key=String(language||'es').trim().toLowerCase();
  return COACH_LAUNCH_SELF_COPY[key]||COACH_LAUNCH_SELF_COPY.es;
}
export function coachLaunchSelfLanguages(){return Object.freeze(Object.keys(COACH_LAUNCH_SELF_COPY));}
const compactAppointment=(record,now)=>Object.freeze({
  raw:clone(record),
  id:appointmentId(record),
  clientId:clientId(record),
  sessionId:String(field(record,'sessionId','session_id')||''),
  title:String(field(record,'title','titulo','name','nombre')||'Sesión IBERFIT'),
  startAt:field(record,'startAt','start_at','scheduledAt','scheduled_at','date'),
  endAt:field(record,'endAt','end_at'),
  location:String(field(record,'location','ubicacion')||''),
  modality:String(field(record,'modality','modalidad')||''),
  status:String(field(record,'status','estado')||''),
  revision:Number(field(record,'revision')||0),
  confirmation:appointmentConfirmationState(record,now),
  changeRequest:clone(field(record,'changeRequest','change_request')),
});
const uniqueText=(values)=>Object.freeze([...new Set(values.map((value)=>String(value||'').trim()).filter(Boolean))]);
const FOLLOWUP_LEVEL_RANK=Object.freeze({critical:0,warning:1,info:2,clear:3});
const RETENTION_LEVEL=Object.freeze({red:'critical',yellow:'warning',green:'clear',insufficient:'info'});
function retentionTopFactor(health){
  return list(health?.factors).find((item)=>item?.status==='red')||list(health?.factors).find((item)=>item?.status==='yellow')||list(health?.factors).find((item)=>item?.status==='green')||list(health?.factors)[0]||null;
}
function enrichClientRetention(client,state,now){
  const id=String(client?.id||'').trim();
  if(!id)return client;
  const retentionHealth=buildRetentionHealth(state,id,{now});
  if(!retentionHealth)return client;
  const followUp=client?.followUp&&typeof client.followUp==='object'?client.followUp:{};
  const currentSignal=followUp?.signal&&typeof followUp.signal==='object'?followUp.signal:{};
  const currentLevel=String(currentSignal.level||'clear');
  const retentionLevel=RETENTION_LEVEL[retentionHealth.band]||'info';
  const retentionDominates=(FOLLOWUP_LEVEL_RANK[retentionLevel]??4)<(FOLLOWUP_LEVEL_RANK[currentLevel]??4);
  const topFactor=retentionTopFactor(retentionHealth);
  const signal=Object.freeze({
    ...currentSignal,
    level:retentionDominates?retentionLevel:currentLevel,
    label:retentionDominates?`Continuidad · ${retentionHealth.label}`:(currentSignal.label||'Seguimiento'),
  });
  const topAlert=retentionDominates
    ?Object.freeze({severity:retentionLevel,title:retentionHealth.nextAction.title,source:'retention-health'})
    :followUp.topAlert||null;
  return Object.freeze({
    ...client,
    retentionHealth,
    followUp:Object.freeze({
      ...followUp,
      signal,
      topAlert,
      retention:Object.freeze({
        band:retentionHealth.band,
        label:retentionHealth.label,
        evidenceCount:retentionHealth.evidenceCount,
        totalDomains:retentionHealth.totalDomains,
        nextAction:retentionHealth.nextAction,
        requiresCoachDecision:retentionHealth.requiresCoachDecision,
        autoPrescription:retentionHealth.autoPrescription,
        autoMessage:retentionHealth.autoMessage,
      }),
    }),
  });
}
function enrichClientsRetention(vm,role,state,now,clientScopeIndex=null){
  if(vm?.kind!=='clientes'||!['coach','admin'].includes(role))return vm;
  // Direct consumers of this view-model also benefit from a single index.
  // The usual route path reuses its ALREADY-built follow-up index instead.
  const scopes=clientScopeIndex||buildFollowUpClientScopeIndex(state,
    list(vm.clients).map(item=>item?.id));
  return Object.freeze({...vm,clients:Object.freeze(list(vm.clients).map((client)=>
    enrichClientRetention(client,scopes.get(String(client?.id||''))||state,now)))});
}
function enrichExpedienteDecision(vm,role,now){
  if(vm?.kind!=='expediente'||(role!=='coach'&&role!=='admin'))return vm;
  const decisionBrief=buildIberfitDecisionBrief({
    summary:vm.progress&&typeof vm.progress==='object'?vm.progress:{},
    alerts:list(vm.alerts),
    now,
  });
  const cockpit=vm.coachCockpit&&typeof vm.coachCockpit==='object'?vm.coachCockpit:{};
  const items=list(cockpit.items);
  const current=items[0]&&typeof items[0]==='object'?items[0]:null;
  const detail=uniqueText([
    current?.detail,
    ...decisionBrief.signals.slice(0,2),
  ]).join(' · ');
  const guidance=uniqueText([
    current?.guidance,
    decisionBrief.nextStep?`Siguiente paso: ${decisionBrief.nextStep}`:'',
    decisionBrief.limitations[0]?`Límite de evidencia: ${decisionBrief.limitations[0]}`:'',
  ]).join(' · ');
  const focus=Object.freeze({
    ...(current||{}),
    kind:current?.kind||'info',
    signalLabel:current?.signalLabel||`Confianza ${decisionBrief.confidence}`,
    reason:current?.reason||decisionBrief.headline,
    detail,
    guidance,
    source:current?.source||'decision-brief',
  });
  return Object.freeze({
    ...vm,
    decisionBrief,
    coachCockpit:Object.freeze({...cockpit,items:Object.freeze([focus,...items.slice(1)])}),
  });
}
function enrichExpedienteRetention(vm,role,state,routeClientId,now){
  if(vm?.kind!=='expediente'||!['coach','admin'].includes(role)||!routeClientId)return vm;
  const retentionHealth=buildRetentionHealth(state,String(routeClientId),{now,summary:vm.progress});
  if(!retentionHealth)return vm;
  const cockpit=vm.coachCockpit&&typeof vm.coachCockpit==='object'?vm.coachCockpit:{};
  const items=list(cockpit.items);
  const current=items[0]&&typeof items[0]==='object'?items[0]:{};
  const topFactor=retentionTopFactor(retentionHealth);
  const detail=uniqueText([
    current.detail,
    `Continuidad · ${retentionHealth.label}`,
    topFactor?.evidence,
  ]).join(' · ');
  const guidance=uniqueText([
    current.guidance,
    `${retentionHealth.nextAction.title}: ${retentionHealth.nextAction.detail}`,
    'Decisión del Coach obligatoria; sin mensajes, prescripción ni renovación automática.',
  ]).join(' · ');
  const focus=Object.freeze({
    ...current,
    detail,
    guidance,
    retentionBand:retentionHealth.band,
    retentionLabel:retentionHealth.label,
    retentionSource:'retention-health',
  });
  return Object.freeze({
    ...vm,
    retentionHealth,
    coachCockpit:Object.freeze({...cockpit,items:Object.freeze([focus,...items.slice(1)])}),
  });
}
// Read-only operational evidence for the authenticated Coach's current week.
// Use the canonical capacity engine over the entire loaded agenda, not the
// selected client's compacted appointments. Never forward slot metadata.
function ownAgendaCapacity(vm,shellVm,state,now){
  const actor=state.identity,viewer=shellVm.identity;
  if(vm.kind!=='agenda'||vm.role!=='coach'||actor?.role!=='coach'||viewer?.role!=='coach'||
     typeof actor.id!=='string'||!actor.id.trim()||actor.id!==viewer.id)return null;
  const result=buildCoachWeeklyCapacity({coachId:actor.id,availability:state.collections?.coachAvailability,
    appointments:state.collections?.appointments,now,timeZone:'America/Santiago'});
  if(!result)return null;
  return Object.freeze({...result,days:Object.freeze(result.days.map(day=>Object.freeze({...day,
    slots:Object.freeze(result.capacityMinutes===null?[]:day.slots.map(({startMinute,endMinute,mode})=>Object.freeze({startMinute,endMinute,mode})))
  })))});
}
export function augmentRc39ViewModel(vm,shellVm,state,now=new Date(),{clientScopeIndex=null,renderOnly=false}={}){
  if(!vm||!shellVm||!state)return vm;
  const role=String(shellVm.identity?.role||state.identity?.role||'');
  const sessions=state.collections?.sessions||[];
  const appointments=state.collections?.appointments||[];
  const routeClientId=role==='client'?state.identity?.clientId:state.selectedClientId;
  // Coach directory/dossier renderers never consume the RC39 calendar or
  // prescription cards. Keep all decision and retention evidence, but do not
  // build hundreds of off-route session previews on every physical click.
  // The full view-model contract remains the default for non-render callers.
  if(renderOnly===true&&role==='coach'&&vm.kind===shellVm.activeArea&&
    ['clientes','expediente'].includes(vm.kind)){
    const retentionVm=enrichClientsRetention(vm,role,state,now,clientScopeIndex);
    const decisionVm=enrichExpedienteDecision(retentionVm,role,now);
    const enrichedVm=enrichExpedienteRetention(decisionVm,role,state,routeClientId,now);
    return Object.freeze({...enrichedVm,rc39:Object.freeze({
      role,clientId:routeClientId||null,generatedAt:new Date(now).toISOString(),
    })});
  }
  const relevantSessions=sessions.filter((item)=>!routeClientId||clientId(item)===String(routeClientId));
  const relevantAppointments=appointments.filter((item)=>!routeClientId||clientId(item)===String(routeClientId));
  // Never expose the Coach's private proposals or withdrawn bookings to
  // Cliente through a session card, calendar projection or operational list.
  const scopedAppointments=role==='client'
    ?relevantAppointments.filter(isClientVisibleAppointment)
    :relevantAppointments;
  // Full prescription history remains available. Narrow the candidate list
  // before each exact canonical status, owner and date selection.
  const appointmentsBySession=sessionRowsById(
    role==='client'?scopedAppointments:relevantAppointments,
  );
  const changeRequestAvailable=state?.environment?.rc39?.appointmentChangeRequests===true;
  // An in-progress prescription is NOT proof that this authenticated Client
  // owns a resumable execution. Require exactly one matching active row from
  // both RLS-scoped bootstrap collections before rendering a Continue action.
  const resumableSessionIds=new Set();
  if(role==='client'&&routeClientId){
    const scoped=state.collections?.sessionExecutions;
    const canonical=state.collections?.m26Entities;
    if(Array.isArray(scoped)&&Array.isArray(canonical)){
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
      const active=(r)=>['activa','en_curso','active'].includes(
        String(field(r,'executionStatus','execution_status','status')||'').toLowerCase());
      const owner=String(routeClientId);
      for(const session of relevantSessions){
        const target=sessionId(session);
        if(!uuid.test(target)||statusOf(session)!=='en_curso')continue;
        const matches=(rows)=>rows.filter(r=>
          String(field(r,'sessionId','session_id'))===target&&
          String(field(r,'clientId','client_id'))===owner&&active(r));
        const current=matches(scoped);
        const remote=matches(canonical.filter(r=>r?.entityType==='session_execution'));
        const currentId=String(field(current[0]||{},'id','executionId','execution_id')||'');
        const remoteId=String(field(remote[0]||{},'entityId','entity_id','id')||'');
        if(current.length===1&&remote.length===1&&uuid.test(currentId)&&currentId===remoteId)
          resumableSessionIds.add(target);
      }
    }
  }
  const canResume=(id)=>role==='client'&&resumableSessionIds.has(String(id||''));
  // U60: repeated prescriptions require a date-scoped executor; R50 resume
  // remains tied to the same confirmed execution across canonical collections.
  const existingOccurrences=state.collections?.trainingOccurrences||
    state.collections?.sessionOccurrences||[];
  const occurrencesBySession=sessionRowsById(existingOccurrences,
    row=>field(row,'sessionId','session_id'));
  const awaitingOccurrenceApi=new Set(relevantSessions.filter(session=>
    legacyStartNeedsOccurrence({
      appointments:appointmentsBySession.get(sessionId(session))||[],
      occurrences:occurrencesBySession.get(sessionId(session))||[],
      sessionId:sessionId(session),clientId:clientId(session),
    })
  ).map(session=>sessionId(session)));
  const recurrenceGuard=(id)=>awaitingOccurrenceApi.has(String(id||''));
  const planningItems=Object.freeze(buildClientPlanningItems({sessions:relevantSessions,appointments:scopedAppointments,now}).map((item)=>Object.freeze({
    ...item,changeRequestAvailable,canClientResume:canResume(item.id),
    canClientStart:recurrenceGuard(item.id)?false:item.canClientStart,
    recurringAwaitingActivation:recurrenceGuard(item.id),
  })));
  const operationalAppointments=(role==='client'?scopedAppointments:appointments).map((item)=>compactAppointment(item,now)).sort((a,b)=>(dateMs(a.startAt)??Number.MAX_SAFE_INTEGER)-(dateMs(b.startAt)??Number.MAX_SAFE_INTEGER));
  const sessionProjections=relevantSessions.map((session)=>{
    const base=clientSessionProjection(session,
      appointmentForSession(appointmentsBySession.get(sessionId(session))||[],session,now),now);
    return Object.freeze({
      ...base,changeRequestAvailable,
      canClientResume:canResume(sessionId(session)),
      canClientStart:recurrenceGuard(base.id)?false:base.canClientStart,
      recurringAwaitingActivation:recurrenceGuard(base.id),
    });
  });
  // Data already scoped by the server and selected Client. This is a
  // non-authoritative decision view, not an access grant or an execution path.
  const decisionRows=Array.isArray(existingOccurrences)?existingOccurrences:[];
  const training360=routeClientId&&decisionRows.length>0
    ?buildTraining360DecisionPack({
      role,clientId:String(routeClientId),sessions:relevantSessions,
      appointments:scopedAppointments,occurrences:decisionRows,
      executions:state.collections?.sessionExecutions||[],now,
    })
    :null;
  const needsPreparation=sessionProjections.filter((item)=>!item.session?.blocks?.length).length;
  const confirmationOpen=operationalAppointments.filter((item)=>item.confirmation.state==='open').length;
  const changeRequests=operationalAppointments.filter((item)=>item.confirmation.state==='change_requested').length;
  // The onboarding panel exists on Hoy only; preserve it there without
  // revalidating every historical execution while opening other routes.
  const coachLaunchJourney=role==='coach'&&shellVm.activeArea==='hoy'
    ?(shellVm.coachLaunchJourney??deriveCoachSelfLaunchJourney({state,identity:shellVm.identity||state.identity,now}))
    :null;
  const retentionVm=enrichClientsRetention(vm,role,state,now,clientScopeIndex);
  const decisionVm=enrichExpedienteDecision(retentionVm,role,now);
  const enrichedVm=enrichExpedienteRetention(decisionVm,role,state,routeClientId,now);
  const coachWeeklyCapacity=ownAgendaCapacity(vm,shellVm,state,now);
  return Object.freeze({...enrichedVm,rc39:Object.freeze({...(coachWeeklyCapacity?{coachWeeklyCapacity}:{}),role,clientId:routeClientId||null,planningItems,appointments:Object.freeze(operationalAppointments),sessionProjections:Object.freeze(sessionProjections),needsPreparation,confirmationOpen,changeRequests,changeRequestAvailable,coachLaunchJourney,...(training360?{training360}:{}),generatedAt:new Date(now).toISOString()})});
}
export function augmentRc39ShellViewModel(vm,state){
  if(!vm||vm.mode!=='authenticated')return vm;
  const authorizedRoles=normalizeAuthorizedRoles(state?.identity||vm.identity);
  const identity=Object.freeze({...vm.identity,email:state?.identity?.email||null,authorizedRoles});
  const snapshotNow=state?.hydration?.serverTime||new Date();
  const coachLaunchJourney=identity.role==='coach'&&vm.activeArea==='hoy'
    ?deriveCoachSelfLaunchJourney({state,identity,now:snapshotNow})
    :null;
  return Object.freeze({...vm,identity,coachLaunchJourney,canSwitchApplication:canSwitchApplication({...identity,authorizedRoles}),needsRoleChoice:requiresRoleChoice({...state?.identity,...identity,authorizedRoles})});
}
