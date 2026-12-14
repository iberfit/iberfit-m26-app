// Life & Performance 360 · First28 starts at the actual Client record alta.
// This is a coaching orientation, never an execution gate or medical score.
import {trainingServiceActive,normalizeTrainingServiceStatus} from '../domain/training-service.js';
import {reportCivilDate,isWithinCivilPeriod,parseCivilDate} from '../domain/civil-date.js';

function civil(value){return reportCivilDate(value);}
function daysBetween(start,end){
  const from=Date.parse(start+'T12:00:00Z'),to=Date.parse(end+'T12:00:00Z');
  return Math.round((to-from)/86400000);
}
function count(value){
  return Number.isSafeInteger(value)&&value>=0?value:null;
}
// An onboarding prompt is not a service grant. If explicit service fields
// disagree, do not promote an ambiguous record into an active journey.
function consistentService(client){
  const statuses=new Set();
  for(const row of [client,client?.body]){
    if(!row||typeof row!=='object'||Array.isArray(row))continue;
    for(const raw of [row.trainingServiceStatus,row.training_service_status,
      row.serviceStatus,row.service_status,row.trainingService?.status]){
      if(raw==null||raw==='')continue;
      const status=normalizeTrainingServiceStatus(raw,{fallback:null});
      if(status===null)return false;
      statuses.add(status);
    }
  }
  return statuses.size<=1;
}
function enrollmentEvidence(client){
  let day=null,instant=null,selected=null;
  for(const row of [client,client?.body]){
    if(!row||typeof row!=='object'||Array.isArray(row))continue;
    for(const raw of [row.createdAt,row.created_at]){
      if(raw==null||raw==='')continue;
      const dateOnly=parseCivilDate(raw);
      const value=typeof raw==='string'?raw.trim():raw;
      if(!dateOnly&&!(value instanceof Date)&&!(typeof value==='string'&&
        /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)))return null;
      const local=civil(value);
      if(!local||(day!==null&&day!==local))return null;
      day=local;
      if(!dateOnly){
        const ms=new Date(value).getTime();
        if(!Number.isFinite(ms)||(instant!==null&&instant!==ms))return null;
        instant=ms;selected=value;
      }else if(selected===null)selected=dateOnly.iso;
    }
  }
  return selected;
}
export function buildClientFirst28Activation({
  clientId,client=null,experience=null,progress=null,now=new Date(),
}={}){
  const owner=String(clientId||'').trim();
  const record=client?.body&&typeof client.body==='object'&&!Array.isArray(client.body)
    ?{...client,...client.body}:client;
  if(!owner||String(record?.id||'').trim()!==owner||(client?.id!=null&&String(client.id)!==owner)||(client?.body?.id!=null&&String(client.body.id)!==owner)||!consistentService(client)||!trainingServiceActive(record))return null;
  // Prefer the canonical Client alta; a cycle date is a plan, not enrollment.
  const enrollment=enrollmentEvidence(client);
  const joined=civil(enrollment);
  const today=civil(now);
  if(!joined||!today||!isWithinCivilPeriod(enrollment,'0001-01-01',today,now))return null;
  const age=daysBetween(joined,today);
  if(!Number.isInteger(age)||age<0||age>=28)return null;
  const readiness=experience?.serviceKind==='training'?experience?.readiness||{}:{};
  const cycleRegistered=readiness.cycle===true;
  // A partial or other-owner progress cache cannot become a false 'zero'.
  // Preserve legacy undated same-frame summaries; when dates are present,
  // require the current exact rolling window rather than a stale cache.
  const end=now instanceof Date?new Date(now.getTime()):new Date(now);
  const start=new Date(end);start.setUTCDate(start.getUTCDate()-28);
  const dated=progress?.startAt!=null||progress?.endAt!=null;
  const current=!dated||(progress.startAt===start.toISOString()&&progress.endAt===end.toISOString());
  const scoped=String(progress?.clientId||'')===owner&&progress?.days===28&&current?progress:null;
  const sessionSource=scoped?.confirmedWorkoutExecutions===undefined?'legacy-activity':'confirmed-execution';
  const sessions=count(sessionSource==='confirmed-execution'?scoped.confirmedWorkoutExecutions:scoped?.completedSessions);
  const checkins=count(scoped?.checkins);
  const autonomousSessionReady=readiness.autonomousSession===true;
  const next=!cycleRegistered&&!autonomousSessionReady
    ?{area:'planificacion',label:'Consultar mi planificación'}
    :sessions===null||sessions===0
      ?{area:'sesion',label:'Ver mis sesiones'}
      :checkins===null
        ?{area:'actividad',label:'Consultar mi bienestar'}
        :checkins===0
          ?{area:'actividad',label:'Registrar cómo estoy'}
          :{area:'progreso',label:'Ver mi evolución'};
  return Object.freeze({
    clientId:owner,day:age+1,days:28,anchor:'client-enrollment',
    joinedAt:joined,asOf:today,cycleRegistered,
    confirmedSessions:sessions,sessionSource,confirmedCheckins:checkins,
    next:Object.freeze(next),
    // This is a visibility/status projection; it never publishes or prescribes.
    actionsAreNavigationOnly:true,
  });
}
