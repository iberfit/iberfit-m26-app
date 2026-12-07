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
    const status=weeklyCapacity?.capacityMinutes>0?(weeklyCapacity.identifiedPercent>=100?'full':weeklyCapacity.identifiedPercent>=85?'near':'unknown'):ratio==null?'unknown':ratio>=1?'full':ratio>=.85?'near':'available';
    return Object.freeze({
      coachUserId:text(coach?.userId||coach?.id),
      coachName:text(coach?.name||coach?.email,'Coach'),
      clientCount:number(coach?.clientCount)??0,
      capacityHours:capacity,
      assignedHours,
      loadRatio:ratio,
      loadPercent,
      weeklyCapacity,
      status,
    });
  }).sort((a,b)=>{
    const ar=a.loadRatio==null?-1:a.loadRatio;
    const br=b.loadRatio==null?-1:b.loadRatio;
    return br-ar||a.coachName.localeCompare(b.coachName,'es',{sensitivity:'base'});
  });

  const operations=operationTriage||deriveAdminOperationsTriage({tasks});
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
