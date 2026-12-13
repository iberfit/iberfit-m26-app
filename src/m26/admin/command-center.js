import {trainingServiceStatusFrom} from '../domain/training-service.js';
import {deriveAdminOperationsTriage} from './operation-triage.js';
import {evidenceNumber} from '../domain/evidence-signal.js';
import {buildCoachWeeklyCapacity} from './coach-capacity.js';
const KIND_RANK=Object.freeze({critical:0,warning:1,process:2,info:3,clear:4});

function arr(value){return Array.isArray(value)?value:[];}
function text(value,fallback=''){const clean=String(value??'').trim();return clean||fallback;}
function number(value){return evidenceNumber(value,{min:0});}
export function coachCapacityEvidence(coach={}){
  const capacityHours=number(coach?.capacityHours);
  const assignedHours=number(coach?.assignedHours);
  const raw=capacityHours!==null&&capacityHours>0&&assignedHours!==null?assignedHours/capacityHours:null;
  const loadRatio=raw!==null&&Number.isFinite(raw)&&Number.isFinite(raw*100)?raw:null;
  return Object.freeze({capacityHours,assignedHours,loadRatio,loadPercent:loadRatio===null?null:Math.round(loadRatio*100)});
}
// Weekly visible agenda and legacy assigned hours have different time bases.
// Never silently replace an invalid schedule with a previous capacity figure.
export function coachLoadDisplayEvidence(coach={}){
  const weekly=coach.weeklyCapacity;
  if(weekly&&weekly.validSlots!==true)return Object.freeze({basis:'invalid-weekly',ratio:null,percent:null,status:'unknown'});
  if(weekly?.capacityMinutes>0){
    const raw=Number.isFinite(weekly.capacityMinutes)&&Number.isFinite(weekly.occupiedMinutes)&&weekly.occupiedMinutes>=0
      ?weekly.occupiedMinutes/weekly.capacityMinutes:null;
    const ratio=raw!==null&&Number.isFinite(raw)&&Number.isFinite(raw*100)?raw:null;
    return Object.freeze({basis:'weekly',ratio,percent:ratio===null?null:Math.round(ratio*100),
      status:ratio===null?'unknown':ratio>=1?'full':ratio>=.85?'near':'unknown'});
  }
  const {loadRatio:ratio,loadPercent:percent}=coachCapacityEvidence(coach);
  return Object.freeze({basis:ratio===null?'unknown':'legacy',ratio,percent,
    status:ratio===null?'unknown':ratio>=1?'full':ratio>=.85?'near':'available'});
}
function stageKind(stage){if(stage==='onboarding'||stage==='evaluation')return 'warning';if(stage==='planning'||stage==='scheduling')return 'process';return 'clear';}
function stageLabel(stage){if(stage==='onboarding')return 'Alta incompleta';if(stage==='evaluation')return 'IRI pendiente';if(stage==='planning')return 'Planificación pendiente';if(stage==='scheduling')return 'Próxima cita pendiente';return 'Seguimiento activo';}

export function deriveAdminCommandCenter({clients=[],coaches=[],tasks=[],operationTriage=null,availability=null,appointments=null,now=new Date(),timeZone='America/Santiago'}={}){
  const sourceClients=arr(clients);
  const serviceStatus=(client)=>trainingServiceStatusFrom(client);
  const peopleWithoutTraining=sourceClients.filter((client)=>serviceStatus(client)==='none'||serviceStatus(client)==='ended');
  const trainingClients=sourceClients.filter((client)=>['active','paused'].includes(serviceStatus(client)));
  const pausedClients=trainingClients.filter((client)=>serviceStatus(client)==='paused');
  const activeTrainingClients=trainingClients.filter((client)=>serviceStatus(client)==='active');
  const normalizedClients=activeTrainingClients.map((client)=>{
    const experience=client?.experience||{};
    const stage=text(experience.stage,'active');
    const assignments=arr(client?.assignments);
    const assigned=assignments.length>0;
    const nextAction=client?.nextAction||{};
    const adaptive=client?.adaptiveExperience||{};
    const adaptiveKind=['critical','warning'].includes(text(adaptive.kind).toLowerCase())?text(adaptive.kind).toLowerCase():null;
    const kind=!assigned?'critical':adaptiveKind||stageKind(stage);
    return Object.freeze({
      clientId:text(client?.id),
      clientName:text(client?.name,'Cliente'),
      stage,
      stageLabel:text(experience.stageLabel,stageLabel(stage)),
      experiencePriority:Number.isFinite(Number(experience.priority))?Number(experience.priority):5,
      assigned,
      coachNames:Object.freeze(arr(client?.coachNames).map((x)=>text(x)).filter(Boolean)),
      kind,
      adaptiveReview:adaptive.coachReviewRequired===true,
      action:Object.freeze(!assigned
        ?{area:'admin-equipo',label:'Asignar coach',reason:'El cliente no tiene un Coach activo asignado.'}
        :{area:text(nextAction.area,'admin-clientes'),label:text(nextAction.label,'Revisar cliente'),reason:text(nextAction.reason,stageLabel(stage))}),
    });
  }).filter((client)=>client.clientId);

  const priorities=normalizedClients
    .filter((client)=>client.kind!=='clear')
    .sort((a,b)=>{
      if(KIND_RANK[a.kind]!==KIND_RANK[b.kind])return KIND_RANK[a.kind]-KIND_RANK[b.kind];
      if(a.experiencePriority!==b.experiencePriority)return a.experiencePriority-b.experiencePriority;
      return a.clientName.localeCompare(b.clientName,'es',{sensitivity:'base'});
    });

  const coachLoad=arr(coaches).map((coach)=>{
    const {capacityHours:capacity,assignedHours,loadRatio:ratio,loadPercent}=coachCapacityEvidence(coach);
    const weeklyCapacity=buildCoachWeeklyCapacity({coachId:text(coach?.userId||coach?.id),availability,appointments,now,timeZone});
    const display=coachLoadDisplayEvidence({capacityHours:capacity,assignedHours,weeklyCapacity});
    return Object.freeze({
      coachUserId:text(coach?.userId||coach?.id),
      coachName:text(coach?.name||coach?.email,'Coach'),
      clientCount:number(coach?.clientCount)??0,
      capacityHours:capacity,
      assignedHours,
      loadRatio:ratio,
      loadPercent,
      weeklyCapacity,
      display,
      status:display.status,
    });
  }).sort((a,b)=>{
    const rank={weekly:0,legacy:1,'invalid-weekly':2,unknown:2};
    return rank[a.display.basis]-rank[b.display.basis]||
      (b.display.ratio??-1)-(a.display.ratio??-1)||a.coachName.localeCompare(b.coachName,'es',{sensitivity:'base'});
  });

  const operations=operationTriage||deriveAdminOperationsTriage({tasks,now,timeZone});
  const openTasks=operations.open.map(item=>item.task);
  const criticalTasks=operations.open.filter(item=>item.priorityRank<=1).map(item=>item.task);

  const countStage=(stage)=>normalizedClients.filter((client)=>client.stage===stage).length;
  const summary=Object.freeze({
    totalClients:trainingClients.length,
    activeClients:activeTrainingClients.length,
    pausedClients:pausedClients.length,
    peopleWithoutTraining:peopleWithoutTraining.length,
    evaluatedWithoutTraining:peopleWithoutTraining.filter((client)=>client?.experience?.readiness?.iriConfirmed===true).length,
    unassignedClients:normalizedClients.filter((client)=>!client.assigned).length,
    onboardingPending:countStage('onboarding'),
    iriPending:activeTrainingClients.filter((client)=>{
      const experience=client?.experience||{};
      return experience.stage==='evaluation'||(
        experience?.readiness?.iriRecommended===true&&
        experience?.readiness?.iriConfirmed!==true
      );
    }).length,
    planningPending:countStage('planning'),
    schedulingPending:countStage('scheduling'),
    openTasks:openTasks.length,
    criticalTasks:criticalTasks.length,
    coachesNearCapacity:coachLoad.filter((coach)=>coach.status==='near'||coach.status==='full').length,
  });

  const nextDecision=priorities[0]||null;

  return Object.freeze({
    summary,
    priorities:Object.freeze(priorities),
    coachLoad:Object.freeze(coachLoad),
    criticalTasks:Object.freeze(criticalTasks),
    nextDecision,
  });
}


// The home action uses only existing global administrative routes and the
// same triaged evidence shown below it. Weekly occupancy is a lower bound.
export function adminPrimaryDecision(commandCenter={},triage={},{canOpenAgenda=true}={}){
  const open=arr(triage?.open);
  if(open.some(item=>item.priorityRank<=1||item.overdue||item.dueToday))
    return {area:'admin-operaciones',kind:'urgent',title:'Resolver incidencias prioritarias',detail:'Incidencias verificadas pendientes de decisión',label:'Ver incidencias'};
  if(triage?.unverifiedCount>0)
    return {area:'admin-operaciones',kind:'verification',title:'Verificar incidencias pendientes',detail:'Hay registros que necesitan revisión antes de actuar',label:'Ver incidencias'};
  if(commandCenter?.summary?.unassignedClients>0)
    return {area:'admin-equipo',kind:'unassigned',title:'Asignar entrenador a clientes',detail:'Hay clientes activos sin entrenador asignado',label:'Ver equipo'};
  const priorities=arr(commandCenter?.priorities);
  if(priorities.length)
    return {area:'admin-clientes',kind:'client',title:'Revisar seguimiento de clientes',detail:'Hay recorridos de clientes que requieren una decisión',label:'Ver clientes'};
  if(canOpenAgenda&&arr(commandCenter?.coachLoad).some(item=>Number.isFinite(item?.weeklyCapacity?.overlapMinutes)&&item.weeklyCapacity.overlapMinutes>0))
    return {area:'admin-agenda',kind:'agenda-overlap',title:'Revisar citas coincidentes',detail:'Hay citas confirmadas o completadas que coinciden en la agenda visible',label:'Ver agenda'};
  // A lightly occupied week can still contain a day requiring review.
  // Use only explicitly identified agenda time and a valid configured week.
  if(arr(commandCenter?.coachLoad).some(item=>{
    const weekly=item?.weeklyCapacity;
    return weekly?.validSlots===true&&Number.isFinite(weekly.capacityMinutes)&&weekly.capacityMinutes>0&&
      arr(weekly.days).some(day=>Number.isFinite(day?.occupiedMinutes)&&day.occupiedMinutes>0&&
        (day.minutes===0||day.nominalExcessMinutes>0));
  }))
    return {area:'admin-equipo',kind:'capacity',title:'Revisar ocupación del equipo',detail:'Hay citas identificadas en días sin horario o por encima de la capacidad nominal diaria',label:'Ver equipo'};
  if(arr(commandCenter?.coachLoad).some(item=>item?.weeklyCapacity?.outsideScheduleMinutes>0))
    return {area:'admin-equipo',kind:'capacity',title:'Revisar ocupación del equipo',detail:'Hay citas identificadas fuera de los tramos configurados',label:'Ver equipo'};
  if(arr(commandCenter?.coachLoad).some(item=>{
    const evidence=coachLoadDisplayEvidence(item);
    return evidence.basis==='weekly'&&['near','full'].includes(evidence.status);
  }))
    return {area:'admin-equipo',kind:'capacity',title:'Revisar ocupación del equipo',detail:'La ocupación semanal identificada se acerca o supera la capacidad nominal',label:'Ver equipo'};
  return {area:'admin-operaciones',kind:'routine',title:'Revisar la operación',detail:'Consultar tareas abiertas y trazabilidad',label:'Ver operaciones'};
}
