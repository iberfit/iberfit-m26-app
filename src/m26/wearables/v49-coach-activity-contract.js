import {reportCivilDate,parseCivilDate} from '../domain/civil-date.js';
import {connected360ActivityContinuity,connected360ObservedDayContinuity,mapClosedAppleTrendPeriods,mapAppleTrendDisciplines} from './v46-production-summary.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const SPORTS=new Set(['running','interval_running','hiit','cycling','walking','strength','swimming','other']);
const PURPOSE='coaching-exercise-days-v1';
const APPLE_TREND_PURPOSE='coaching-apple-trends-v1';
const revision=v=>Number.isInteger(v)&&v>=0&&v<=2147483647;
const uuid=v=>typeof v==='string'&&UUID.test(v);
const exact=(value,keys)=>Boolean(value&&typeof value==='object'&&!Array.isArray(value)
  &&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key)));
const fail=()=>{throw new Error('M26_V49_COACH_ACTIVITY_INVALID');};
export function connected360CoachActivityParams(clientId){
  if(!uuid(clientId))fail();
  return {p_client:clientId};
}
export function connected360CoachConsentStatusParams(coachId){
  if(!uuid(coachId))fail();
  return {p_coach:coachId};
}
export function connected360CoachConsentParams({coachId,assignmentId=null,expectedRevision,allow}={}){
  if(!uuid(coachId)||typeof allow!=='boolean'||!revision(expectedRevision)
    ||expectedRevision===2147483647||(allow&&!uuid(assignmentId))
    ||(!allow&&assignmentId!==null))fail();
  return {p_coach:coachId,p_assignment:assignmentId,p_expected_revision:expectedRevision,p_allow:allow};
}
export function verifyConnected360CoachConsentStatus(value){
  if(!exact(value,['ok','recorded','revision','purpose'])||value.ok!==true
    ||typeof value.recorded!=='boolean'||!revision(value.revision)
    ||value.purpose!==PURPOSE||(value.recorded&&value.revision===0))fail();
  // A stored decision is deliberately not an effective authorization.
  return Object.freeze({...value});
}
export function verifyConnected360CoachConsentReceipt(value,params){
  if(!exact(value,['ok','shared','revision'])||value.ok!==true||!params
    ||typeof params.p_allow!=='boolean'||!revision(params.p_expected_revision)
    ||value.shared!==params.p_allow||!revision(value.revision)
    ||(params.p_allow?value.revision!==params.p_expected_revision+1:
      ![params.p_expected_revision,params.p_expected_revision+1].includes(value.revision)))fail();
  return Object.freeze({...value});
}
export function verifyConnected360AppleCoachConsentReceipt(value,params){
  if(!exact(value,['ok','provider','shared','revision'])||value.provider!=='apple_health')fail();
  const {provider,...receipt}=value;
  return Object.freeze({...verifyConnected360CoachConsentReceipt(receipt,params),provider});
}
function startOfWindow(end){
  const d=new Date(end+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()-6);
  return d.toISOString().slice(0,10);
}
// Strict minimized server response, never a persisted or generic client-state
// collection. Date-only observations are not fabricated workout timestamps.
export function verifyConnected360CoachExerciseDays(value,options={}){
  return verifyProviderExerciseDays(value,'health_connect',options);
}
export function verifyConnected360AppleCoachExerciseDays(value,options={}){
  return verifyProviderExerciseDays(value,'apple_health',options);
}
function verifyProviderExerciseDays(value,provider,{clientId,now=new Date()}={}){
  const schema=provider==='apple_health'?'iberfit.connected360.apple-coach-exercise-days.v1':'iberfit.connected360.coach-exercise-days.v1';
  const end=Number.isFinite(now?.getTime?.())?reportCivilDate(now):null;
  if(!end||!uuid(clientId)||!exact(value,['ok','schema','clientId','provider','coverage','periodStart','periodEnd','days'])
    ||value.ok!==true||value.schema!==schema
    ||value.clientId!==clientId||value.provider!==provider||value.coverage!=='partial'
    ||value.periodEnd!==end||value.periodStart!==startOfWindow(end)
    ||!Array.isArray(value.days)||value.days.length>7)fail();
  let previous=null;
  const days=value.days.map(row=>{
    if(!exact(row,['date','sports'])||typeof row.date!=='string'||parseCivilDate(row.date)?.iso!==row.date
      ||row.date<value.periodStart||row.date>value.periodEnd||(previous!==null&&row.date>=previous)
      ||!Array.isArray(row.sports)||!row.sports.length||row.sports.length>SPORTS.size
      ||row.sports.some(s=>!SPORTS.has(s))||new Set(row.sports).size!==row.sports.length)fail();
    previous=row.date;
    return Object.freeze({date:row.date,sports:Object.freeze([...row.sports])});
  });
  return Object.freeze({...value,days:Object.freeze(days)});
}


// Recipient discovery is a separate owner-scoped capability. Never derive
// sharing eligibility from a generic list of coaches or client assignments.
export function verifyConnected360CoachRecipients(value,options={}){
  return verifyProviderRecipients(value,'health_connect',options);
}
export function verifyConnected360AppleCoachRecipients(value,options={}){
  return verifyProviderRecipients(value,'apple_health',options);
}
export function verifyConnected360AppleCoachTrendRecipients(value,options={}){
  return verifyProviderRecipients(value,'apple_health',options,true);
}
export function verifyConnected360AppleCoachDetailRecipients(value,options={}){
  return verifyProviderRecipients(value,'apple_health',options,false,true);
}
export function verifyConnected360AndroidCoachDetailRecipients(value,options={}){
  return verifyProviderRecipients(value,'health_connect',options,false,true);
}
function verifyProviderRecipients(value,provider,{clientId}={},longitudinal=false,detail=false){
  const apple=provider==='apple_health',keys=['ok','schema','clientId','purpose','recipients'];
  if(apple||detail)keys.push('provider');
  if(!uuid(clientId)||!exact(value,keys)
    ||value.ok!==true||value.schema!==(detail?(apple?'iberfit.connected360.apple-coach-detail-recipients.v1':'iberfit.connected360.android-coach-detail-recipients.v1'):longitudinal?'iberfit.connected360.apple-coach-trend-recipients.v1':apple?'iberfit.connected360.apple-coach-recipients.v1':'iberfit.connected360.coach-recipients.v1')
    ||((apple||detail)&&value.provider!==provider)
    ||value.clientId!==clientId||value.purpose!==(detail?(apple?'coaching-apple-activity-detail-v1':'coaching-health-connect-activity-detail-v1'):longitudinal?APPLE_TREND_PURPOSE:apple?'coaching-apple-exercise-days-v1':PURPOSE)
    ||!Array.isArray(value.recipients)||value.recipients.length>20)fail();
  const seen=new Set();
  const recipients=value.recipients.map(row=>{
    if(!exact(row,['coachId','assignmentId','displayName','eligible','recorded','effective','revision'])
      ||!uuid(row.coachId)||seen.has(row.coachId)||typeof row.displayName!=='string'
      ||!row.displayName.trim()||row.displayName.length>160||/[\u0000-\u001f\u007f]/u.test(row.displayName)
      ||typeof row.eligible!=='boolean'||typeof row.recorded!=='boolean'||typeof row.effective!=='boolean'
      ||!revision(row.revision)||(row.recorded&&row.revision===0)
      ||(row.eligible?!uuid(row.assignmentId):row.assignmentId!==null)
      ||(row.effective&&(!row.eligible||!row.recorded))
      ||(!row.eligible&&!row.recorded))fail();
    seen.add(row.coachId);return Object.freeze({...row});
  });
  return Object.freeze({...value,recipients:Object.freeze(recipients)});
}
export function connected360RecipientDecision(recipient,allow,{confirmed=false}={}){
  if(typeof allow!=='boolean'||confirmed!==true||!recipient
    ||(allow?(recipient.eligible!==true||recipient.effective===true):recipient.recorded!==true))fail();
  const decision={coachId:recipient.coachId,assignmentId:allow?recipient.assignmentId:null,
    expectedRevision:recipient.revision,allow};
  connected360CoachConsentParams(decision);
  return Object.freeze(decision);
}


// Opaque lease and route must match before AND after a demand read.
export function sameConnected360CoachScope(a,b){
  return Boolean(a&&b&&a.lease&&a.lease===b.lease&&uuid(a.clientId)
    &&a.clientId===b.clientId&&a.actorId&&a.actorId===b.actorId
    &&['expediente','sesion'].includes(a.area)&&a.area===b.area&&a.provider===b.provider);
}
const labels=Object.freeze({running:'Carrera',interval_running:'Carrera por intervalos',
 hiit:'HIIT',cycling:'Ciclismo',walking:'Caminata',strength:'Fuerza',swimming:'Natación',other:'Otro entrenamiento'});
// Combine positive observations only. Canonical input is a bounded local
// projection of confirmed executions; external input is the exact V49 DTO.
function continuityFromVerified(verified,confirmedRows,now){
 if(!Array.isArray(confirmedRows)||confirmedRows.length>20||confirmedRows.some(r=>r?.source!=='iberfit'||!Number.isFinite(r.orderAt)||r.orderAt>now.getTime()||reportCivilDate(new Date(r.orderAt))!==r.dayKey))fail();
 const canonical=connected360ActivityContinuity(confirmedRows,{now});
 const observed=new Set(confirmedRows.map(r=>r.dayKey)),running=new Set(),externalDays=new Set();
 const bySport=new Map();
 for(const day of verified.days){
  observed.add(day.date);externalDays.add(day.date);
  for(const sport of day.sports){
   const key=sport==='interval_running'?'running':sport;
   if(!bySport.has(key))bySport.set(key,new Set());
   bySport.get(key).add(day.date);
   if(key==='running')running.add(day.date);
  }
 }
 const options={now,source:'coach_authorized_activity'};
 const combined=connected360ObservedDayContinuity(observed,running,options);
 const external=connected360ObservedDayContinuity(externalDays,running,options);
 // A running-specific cue must not conceal a longer general activity window.
 // Both use the same positive-only day engine; never add provider counts.
 const mixed=combined?.discipline==='running'
   ?connected360ObservedDayContinuity(observed,new Set(),options):combined;
 const externalMixed=external?.discipline==='running'
   ?connected360ObservedDayContinuity(externalDays,new Set(),options):external;
 const addsEvidence=mixed&&(!canonical||mixed.days>canonical.days
   ||(mixed.days===canonical.days&&mixed.periodEnd>canonical.periodEnd));
 const runningCue=combined?.discipline==='running'?combined:null;
 const activity=runningCue||(addsEvidence?mixed:canonical);
 const sameWindow=(a,b)=>Boolean(a&&b&&a.days===b.days&&a.periodStart===b.periodStart&&a.periodEnd===b.periodEnd);
 const asCue=(value,basis)=>Object.freeze({days:value.days,discipline:value.discipline,
   periodStart:value.periodStart,periodEnd:value.periodEnd,basis});
 const continuityCues=[];
 // If running spans the entire mixed window, display only the specific cue.
 if(addsEvidence&&!sameWindow(mixed,runningCue))
   continuityCues.push(asCue(mixed,sameWindow(mixed,externalMixed)?'external':'combined'));
 if(runningCue)continuityCues.push(asCue(runningCue,'external'));
 const disciplineCues=[];
 for(const sport of ['cycling','swimming','strength','hiit','walking']){
  const days=bySport.get(sport);
  if(!days)continue;
  const run=connected360ObservedDayContinuity(days,new Set(),{now,source:'coach_authorized_activity'});
  if(run)disciplineCues.push(Object.freeze({sport,label:labels[sport],days:run.days,periodStart:run.periodStart,periodEnd:run.periodEnd}));
 }
 return {activity,external,continuityCues:Object.freeze(continuityCues),disciplineCues:Object.freeze(disciplineCues)};
}
export function connected360CoachContinuity(payload,{clientId,now=new Date(),confirmedRows=[]}={}){
 const verified=verifyConnected360CoachExerciseDays(payload,{clientId,now});
 return continuityFromVerified(verified,confirmedRows,now).activity;
}
export function connected360CoachActivityView(payload,{clientId,now=new Date(),confirmedRows=[]}={}){
 const verified=verifyConnected360CoachExerciseDays(payload,{clientId,now});
 const days=verified.days.map(row=>Object.freeze({date:row.date,sports:Object.freeze(row.sports.map(s=>labels[s]))}));
 const context=continuityFromVerified(verified,confirmedRows,now);
 const activity=context.activity;
 const cue=activity?.source==='coach_authorized_activity'
  ?Object.freeze({days:activity.days,discipline:activity.discipline}):null;
 // Distinguish union from an external-only sequence; never sum sessions,
 // infer inactivity or diagnose inadequate recovery from partial coverage.
 const cueBasis=cue?(activity.discipline==='running'||(context.external?.days===activity.days&&context.external?.periodEnd===activity.periodEnd)?'external':'combined'):null;
 return Object.freeze({days:Object.freeze(days),cue,cueBasis,continuityCues:context.continuityCues,disciplineCues:context.disciplineCues});
}

/** Candidate, positive-only view of independently authorized provider responses.
 * A missing source is never substituted by an empty response. No session
 * counts, totals, biometric measurements or inferred days of rest. */
export function connected360MultiProviderCoachActivityView(payloads,{clientId,now=new Date(),confirmedRows=[]}={}){
 if(!Array.isArray(payloads)||payloads.length<1||payloads.length>2)fail();
 const providers=new Set(),days=new Map();
 for(const raw of payloads){
  const provider=raw?.provider;
  if(providers.has(provider)||!['health_connect','apple_health'].includes(provider))fail();
  const checked=provider==='apple_health'?verifyConnected360AppleCoachExerciseDays(raw,{clientId,now}):verifyConnected360CoachExerciseDays(raw,{clientId,now});
  providers.add(provider);
  for(const row of checked.days){
   if(!days.has(row.date))days.set(row.date,new Map());
   const sports=days.get(row.date);
   for(const sport of row.sports){
    const key=sport==='interval_running'?'running':sport;
    if(!sports.has(key))sports.set(key,new Set());
    sports.get(key).add(provider);
   }
  }
 }
 const ordered=[...days.entries()].sort(([a],[b])=>b.localeCompare(a));
 const merged={days:ordered.map(([date,sports])=>({date,sports:[...sports.keys()]}))};
 const context=continuityFromVerified(merged,confirmedRows,now);
 const activity=context.activity;
 return Object.freeze({coverage:'partial',providers:Object.freeze([...providers].sort((a,b)=>a.localeCompare(b))),
  days:Object.freeze(ordered.map(([date,sports])=>Object.freeze({date,sports:Object.freeze([...sports.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([sport,sources])=>Object.freeze({sport,label:labels[sport],providers:Object.freeze([...sources].sort((a,b)=>a.localeCompare(b)))})))}))),
  cue:activity?.source==='coach_authorized_activity'?Object.freeze({days:activity.days,discipline:activity.discipline,periodStart:activity.periodStart,periodEnd:activity.periodEnd}):null,
  continuityCues:context.continuityCues,disciplineCues:context.disciplineCues,automaticPlanChange:false});
}

export function verifyConnected360AppleCoachTrendConsentReceipt(value,params){
 if(!exact(value,['ok','provider','purpose','shared','revision'])||value.purpose!==APPLE_TREND_PURPOSE)fail();
 const {purpose,...receipt}=value;
 return Object.freeze({...verifyConnected360AppleCoachConsentReceipt(receipt,params),purpose});
}
// Separate, minimized professional trend DTO. Owner history and weekly
// sharing responses are not interchangeable with this purpose.
export function verifyConnected360AppleCoachTrends(value,{clientId,days,now=new Date()}={}){
 const end=Number.isFinite(now?.getTime?.())?reportCivilDate(now):null;
 if(!end||!uuid(clientId)||![7,28,90,365].includes(days)
 ||!exact(value,['ok','schema','provider','clientId','purpose','windowDays','coverage','periods'])
 ||value.ok!==true||value.schema!=='iberfit.connected360.apple-coach-trends.v1'
 ||value.provider!=='apple_health'||value.clientId!==clientId||value.purpose!==APPLE_TREND_PURPOSE
 ||value.windowDays!==days||value.coverage!=='observed-only'||!Array.isArray(value.periods)||value.periods.length!==2)fail();
 const periods=mapClosedAppleTrendPeriods(value.periods,end,days,(row,{kind,first,last})=>{
  if(!exact(row,['kind','periodStart','periodEnd','observedDays','disciplines'])||row.kind!==kind
    ||row.periodStart!==first||row.periodEnd!==last||!Number.isInteger(row.observedDays)||row.observedDays<0||row.observedDays>days
    ||!Array.isArray(row.disciplines)||row.disciplines.length>SPORTS.size)fail();
  const disciplines=mapAppleTrendDisciplines(row.disciplines,(d,seen)=>{
   if(!exact(d,['sport','observedDays'])||!SPORTS.has(d.sport)||d.sport==='interval_running'||seen.has(d.sport)
     ||!Number.isInteger(d.observedDays)||d.observedDays<1||d.observedDays>row.observedDays)fail();
   return {...d};
  });
  if(disciplines.reduce((sum,d)=>sum+d.observedDays,0)<row.observedDays)fail();
  return Object.freeze({...row,disciplines});
 });
 return Object.freeze({provider:'apple_health',purpose:APPLE_TREND_PURPOSE,windowDays:days,coverage:'observed-only',periods,automaticPlanChange:false});
}

export function verifyConnected360AppleCoachDetailConsentReceipt(value,params){
 if(!exact(value,['ok','provider','purpose','shared','revision'])||value.purpose!=='coaching-apple-activity-detail-v1')fail();
 const {purpose,...receipt}=value;
 return Object.freeze({...verifyConnected360AppleCoachConsentReceipt(receipt,params),purpose});
}

export function verifyConnected360AndroidCoachDetailConsentReceipt(value,params){
 if(!exact(value,['ok','provider','purpose','shared','revision'])||value.provider!=='health_connect'||value.purpose!=='coaching-health-connect-activity-detail-v1')fail();
 const {purpose,provider,...receipt}=value;
 return Object.freeze({...verifyConnected360CoachConsentReceipt(receipt,params),purpose,provider});
}
