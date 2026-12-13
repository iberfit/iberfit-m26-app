import {formatSleepDuration} from './duration-format.js';
import {observedCivilDayRuns,parseCivilDate} from '../domain/civil-date.js';
const DAY=/^\d{4}-\d\d-\d\d$/u;
const bpm=n=>typeof n==='number'&&Number.isFinite(n)&&n>=25&&n<=240?n:null;
const WORKOUT_SPORTS=Object.freeze({
  running:'Carrera',interval_running:'Carrera por intervalos',hiit:'HIIT',
  cycling:'Ciclismo',walking:'Caminata',strength:'Fuerza',swimming:'Natación',other:'Otro entrenamiento',
});
const workoutDate=new Intl.DateTimeFormat('es-CL',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'America/Santiago'});
const decimal=new Intl.NumberFormat('es-CL',{maximumFractionDigits:2});
const workoutDayKey=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Santiago'});
const workoutDayLabel=new Intl.DateTimeFormat('es-CL',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'America/Santiago'});
const workoutTime=new Intl.DateTimeFormat('es-CL',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'America/Santiago'});
function localWorkoutDay(stamp){
  const parts=Object.fromEntries(workoutDayKey.formatToParts(stamp).map(({type,value})=>[type,value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function observedInstant(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value))return null;
  // Date.parse normalizes dates such as 30 February; reject those before
  // applying the offset, so malformed observations cannot become real workouts.
  const day=value.slice(0,10),civil=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(civil.getTime())||civil.toISOString().slice(0,10)!==day)return null;
  const hour=Number(value.slice(11,13)),minute=Number(value.slice(14,16)),second=Number(value.slice(17,19));
  if(hour>23||minute>59||second>59)return null;
  const stamp=Date.parse(value);return Number.isFinite(stamp)?stamp:null;
}
function observedDuration(ms){
  const seconds=Math.floor(ms/1000),hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60);
  return [hours?hours+' h':'',minutes?minutes+' min':'',!hours&&seconds%60?seconds%60+' s':''].filter(Boolean).join(' ')||'Menos de 1 s';
}
// Health Connect V46 reports elapsed timestamps and distance aggregated from
// the same data origin. Neither proves moving time or a device-reported pace.
// Keep an explicitly estimated, total-time pace separate from active pace.
function observedElapsedRunningPaceSeconds(sport,ms,meters){
  if(!['running','interval_running'].includes(sport)||typeof meters!=='number'
    ||!Number.isFinite(meters)||meters<100||meters>500000)return null;
  const secondsPerKm=Math.round(ms/meters);
  if(!Number.isSafeInteger(secondsPerKm)||secondsPerKm<60||secondsPerKm>3600)return null;
  return secondsPerKm;
}
function observedElapsedSwimPaceSeconds(sport,ms,meters){
  if(sport!=='swimming'||typeof meters!=='number'||!Number.isFinite(meters)||meters<100||meters>500000)return null;
  const pace=Math.round(ms/(10*meters));
  return Number.isSafeInteger(pace)&&pace>=15&&pace<=1200?pace:null;
}
// Speed is descriptive: the time basis is explicit, never inferred moving time.
function observedCyclingSpeedKmh(sport,seconds,meters){
  if(sport!=='cycling'||typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<=0||
    typeof meters!=='number'||!Number.isFinite(meters)||meters<100||meters>500000)return null;
  const speed=meters/seconds*3.6;
  if(speed<0.1||speed>140)return null;
  return Math.round(speed*10)/10;
}
function formatPace(secondsPerKm){
  return Math.floor(secondsPerKm/60)+':'+String(secondsPerKm%60).padStart(2,'0');
}
// Only the current owner-scoped server response feeds this list. The contract
// contains up to ten observations, not a complete historical activity feed.
// Do not infer physical watch identity or completed IBERFIT training.
export function connected360WorkoutHistory(p,{now=new Date()}={}){
  if(p?.ok!==true||p.provider!=='health_connect'||!Array.isArray(p.exerciseEvidence)
    ||p.exerciseEvidence.length>10||!Number.isFinite(now?.getTime?.()))return Object.freeze([]);
  const rows=[];
  for(const row of p.exerciseEvidence){
    if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(WORKOUT_SPORTS,row.sport)
      ||row.linkedToTraining===true||(row.provider!=null&&row.provider!=='health_connect'))continue;
    const start=observedInstant(row.startedAt),end=observedInstant(row.endedAt);
    if(start===null||end===null||start>=end||end-start>86400000||end>now.getTime()+300000)continue;
    const d=row.distanceMeters, distance=typeof d==='number'&&Number.isFinite(d)&&d>=0&&d<=500000
      ?decimal.format(d>=1000?d/1000:d)+(d>=1000?' km':' m'):null;
    // The existing summary does not yet expose avgBpm. Accept it only from
    // the owner-scoped server DTO with a current grant and positive observed sample coverage.
    const authorizationState=['current','retained'].includes(row.authorizationState)?row.authorizationState:'unknown';
    const average=authorizationState==='current'?bpm(row.avgBpm):null;
    const averageLabel=average!==null&&Number.isSafeInteger(row.heartRateSamples)&&row.heartRateSamples>0&&row.heartRateSamples<=200000
      ?'FC media '+decimal.format(average)+' lpm':null;
    const elapsedPaceSecondsPerKm=observedElapsedRunningPaceSeconds(row.sport,end-start,d);
    const elapsedPaceSecondsPer100m=observedElapsedSwimPaceSeconds(row.sport,end-start,d);
    const elapsedSpeedKmh=observedCyclingSpeedKmh(row.sport,(end-start)/1000,d);
    const metrics=[observedDuration(end-start),distance,averageLabel,
      elapsedSpeedKmh===null?null:'Velocidad total estimada '+decimal.format(elapsedSpeedKmh)+' km/h',
      elapsedPaceSecondsPerKm===null?null:'Ritmo total estimado '+formatPace(elapsedPaceSecondsPerKm)+' min/km',
      elapsedPaceSecondsPer100m===null?null:'Ritmo total estimado '+formatPace(elapsedPaceSecondsPer100m)+' min/100 m'].filter(Boolean);
    rows.push({start,orderAt:start,source:'imported',authorizationState,label:WORKOUT_SPORTS[row.sport],
      measurements:Object.freeze({elapsedSeconds:(end-start)/1000,
        distanceMeters:distance===null?null:d,averageBpm:averageLabel===null?null:average,
        elapsedPaceSecondsPerKm,...(row.sport==='swimming'?{elapsedPaceSecondsPer100m}:{}),
        ...(row.sport==='cycling'?{elapsedSpeedKmh}:{})}),
      dayKey:localWorkoutDay(start),dayLabel:workoutDayLabel.format(start),
      dayDetail:[workoutTime.format(start),...metrics].join(' · '),
      detail:[workoutDate.format(start),...metrics].join(' · ')});
  }
  return Object.freeze(rows.sort((a,b)=>b.start-a.start).map(({start,...row})=>Object.freeze(row)));
}
// Editorial display of already formatted, authorized observations. No new
// calculations, and keep the complete original text if the format changes.
export function connected360ActivityDisplayParts(row){
  if(row?.source!=='imported'||typeof row.dayDetail!=='string')return null;
  const [time,...parts]=row.dayDetail.split(' · ');
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time)||!parts.length)return null;
  const metrics=[];
  for(const part of parts){
    const labelled=part.match(/^(Duración activa|Duración total|FC media|Ritmo activo estimado|Ritmo total estimado|Velocidad activa estimada|Velocidad total estimada) (.+)$/u);
    if(labelled){metrics.push({label:labelled[1],value:labelled[2]});continue;}
    if(/^\d+(?:[.,]\d+)? (?:km|m)$/u.test(part)){
      metrics.push({label:'Distancia',value:part});continue;
    }
    if(/^(?:Menos de 1 s|\d+ (?:h|min|s)(?: \d+ (?:min|s))*)$/u.test(part)){
      metrics.push({label:'Duración total',value:part});continue;
    }
    return null;
  }
  return {time,metrics};
}

// Presentation order only: retain every reported value and its time basis.
export function connected360ActivityMetricPresentation(row){
  const display=connected360ActivityDisplayParts(row);
  if(!display)return null;
  const endurance=['Carrera','Carrera por intervalos','Ciclismo','Natación','Caminata'].includes(row.label);
  const rank=label=>endurance
    ?label==='Distancia'?0:label.startsWith('Ritmo')||label.startsWith('Velocidad')?1:label.startsWith('Duración')?2:3
    :label.startsWith('Duración')?0:label==='FC media'?1:label==='Distancia'?2:3;
  return {time:display.time,metrics:display.metrics.map((metric,index)=>({metric,index}))
    .sort((a,b)=>rank(a.metric.label)-rank(b.metric.label)||a.index-b.index)
    .map(({metric})=>({...metric,label:metric.label==='FC media'?'Frecuencia cardíaca media':metric.label}))};
}

// The caller supplies only reconciled, confirmed canonical execution dates.
// An imported record is not proof that it represents a different workout.
// Keep provenance explicit and never calculate combined counts or adherence.
function confirmedTrainingRows(confirmed,now,minTime=-Infinity){
  if(!Array.isArray(confirmed)||!Number.isFinite(now?.getTime?.()))return [];
  const rows=[],end=now.getTime();
  for(const record of confirmed){
    const at=observedInstant(record?.completedAt);
    if(at===null||at<minTime||at>end)continue;
    const label=typeof record.title==='string'&&record.title.trim()
      ?record.title.trim().slice(0,120):'Entrenamiento IBERFIT';
    rows.push(Object.freeze({source:'iberfit',orderAt:at,label,
      dayKey:localWorkoutDay(at),dayLabel:workoutDayLabel.format(at),
      dayDetail:'Finalizado '+workoutTime.format(at),
      detail:workoutDate.format(at)+' · Ejecución confirmada'}));
  }
  return rows.sort((a,b)=>b.orderAt-a.orderAt);
}
export function connected360RecentTrainingRows(confirmed,{now=new Date()}={}){
  return Object.freeze(confirmedTrainingRows(confirmed,now,now?.getTime?.()-7*86400000).slice(0,20));
}
// Only canonical, already loaded executions. This is not a remote history RPC.
export function connected360TrainingArchivePage(confirmed,{now=new Date(),day='',page=0,limit=20}={}){
  if(!Number.isSafeInteger(page)||page<0||!Number.isSafeInteger(limit)||limit<1||limit>20||
    typeof day!=='string'||(day!==''&&parseCivilDate(day)?.iso!==day))return null;
  const all=confirmedTrainingRows(confirmed,now).filter(row=>!day||row.dayKey===day);
  const last=Math.max(0,Math.ceil(all.length/limit)-1),current=Math.min(page,last);
  return Object.freeze({rows:Object.freeze(all.slice(current*limit,(current+1)*limit)),
    total:all.length,page:current,hasNext:current<last,hasPrevious:current>0});
}
// A selected date can display at most ten already-loaded own sessions alongside
// a single imported page (up to twenty). No inferred cross-source identity.
export function connected360SelectedDayTimeline(imported,confirmed,{day,now=new Date()}={}){
  if(!day||!Array.isArray(imported)||imported.length>20)return null;
  const own=connected360TrainingArchivePage(confirmed,{day,now,limit:10});
  if(!own)return null;
  const observed=connected360FilterActivityRows(imported,'','',day).filter(row=>row.source==='imported');
  return Object.freeze({rows:Object.freeze([...observed,...own.rows].sort((a,b)=>b.orderAt-a.orderAt)),ownTotal:own.total});
}
export function connected360RecentTimeline(imported,confirmed){
  if(!Array.isArray(imported)||imported.length>10||!Array.isArray(confirmed)||confirmed.length>20)
    return Object.freeze([]);
  if(imported.some(row=>row?.source!=='imported')||confirmed.some(row=>row?.source!=='iberfit'))
    return Object.freeze([]);
  return Object.freeze([...imported,...confirmed].sort((a,b)=>b.orderAt-a.orderAt));
}
// Use the timeline's civil day; do not present yesterday's activity as today's.
export function connected360TodayRows(rows,{now=new Date()}={}){
  if(!Array.isArray(rows)||!Number.isFinite(now?.getTime?.()))return Object.freeze([]);
  const today=localWorkoutDay(now.getTime());
  return Object.freeze(rows.filter(row=>row?.source==='imported'&&row.dayKey===today&&Number.isFinite(row.orderAt)&&row.orderAt<=now.getTime()).sort((a,b)=>b.orderAt-a.orderAt));
}
// Filter only the rows loaded and authorized on this page; never imply a server-wide search.
export function connected360ActivitySource(row){
  if(row?.source==='iberfit')return 'iberfit';
  if(row?.source!=='imported')return null;
  if(row.provider==='apple_health')return 'apple_health';
  // Existing V46 owner DTOs omit the provider on individual observations.
  return row.provider==null||row.provider==='health_connect'?'health_connect':null;
}
export function connected360FilterActivityRows(rows,filter='',source='',day=''){
  if(!Array.isArray(rows)||rows.length>30||typeof filter!=='string'||
    !['','iberfit','health_connect','apple_health'].includes(source)||typeof day!=='string'||
    (day!==''&&parseCivilDate(day)?.iso!==day))return Object.freeze([]);
  return Object.freeze(rows.filter(row=>connected360ActivitySource(row)!==null&&(filter===''||row?.label===filter)&&
    (source===''||connected360ActivitySource(row)===source)&&
    (day===''||(row?.dayKey===day&&Number.isFinite(row.orderAt)&&
      Math.abs(row.orderAt)<=8640000000000000&&localWorkoutDay(row.orderAt)===day))));
}
// Page-local time overlap is an observation, not identity reconciliation.
// No stable provider identifiers are exposed by this view. Preserve every row,
// never infer an imported interval from a canonical workout completion date.
export function connected360ActivityOverlapRows(rows){
  if(!Array.isArray(rows)||rows.length>30)return Object.freeze([]);
  const intervals=[];
  for(const row of rows){
    const start=row?.orderAt,seconds=row?.measurements?.elapsedSeconds;
    if(row?.source!=='imported'||!connected360ActivitySource(row)
      ||!Object.values(WORKOUT_SPORTS).includes(row.label)
      ||!Number.isSafeInteger(start)||Math.abs(start)>8640000000000000-86400000
      ||typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<=0||seconds>86400
      ||row.dayKey!==localWorkoutDay(start))continue;
    const end=start+Math.round(seconds*1000);
    if(end>start)intervals.push({row,start,end});
  }
  const marked=new Set();
  for(let i=0;i<intervals.length;i++)for(let j=i+1;j<intervals.length;j++){
    const a=intervals[i],b=intervals[j];
    if(a.row!==b.row&&a.start<b.end&&b.start<a.end){marked.add(a.row);marked.add(b.row);}
  }
  return Object.freeze(rows.filter(row=>marked.has(row)));
}

// Group by the same Chilean civil date used for visible training timestamps.
// A session spanning midnight belongs to its start day; never combine sessions.
export function connected360WorkoutDays(rows,{beforeStartedAt=null}={}){
  if(!Array.isArray(rows)||rows.length>30)return Object.freeze([]);
  const groups=new Map();
  const before=observedInstant(beforeStartedAt);
  const continuedDay=before===null?null:localWorkoutDay(before);
  for(const row of rows){
    if(!DAY.test(row?.dayKey||'')||typeof row.dayLabel!=='string'
      ||typeof row.dayDetail!=='string'||!row.dayDetail
      ||!(row.source==='imported'&&connected360ActivitySource(row)!==null&&Object.values(WORKOUT_SPORTS).includes(row.label)
        ||row.source==='iberfit'&&typeof row.label==='string'&&row.label.trim()&&row.label.length<=120))
      return Object.freeze([]);
    if(!groups.has(row.dayKey))groups.set(row.dayKey,{
      dayKey:row.dayKey,label:row.dayLabel,continued:row.dayKey===continuedDay,rows:[],
    });
    groups.get(row.dayKey).rows.push(row);
  }
  return Object.freeze([...groups.values()].sort((a,b)=>b.dayKey.localeCompare(a.dayKey))
    .map(day=>Object.freeze({...day,rows:Object.freeze(day.rows)})));
}
// A positive-only training continuity observation, not a workload/recovery
// score. Count unique civil days, never sessions or minutes across sources.
// The limited recent response can establish presence, never absence of exercise.
function previousCivilDay(day){
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
export function connected360ActivityContinuity(rows,{now=new Date()}={}){
  if(!Array.isArray(rows)||rows.length>30||!Number.isFinite(now?.getTime?.()))return null;
  const observed=new Set(),running=new Set();
  for(const row of rows){
    if(!row||!['imported','iberfit'].includes(row.source)
      ||!Number.isFinite(row.orderAt)||row.orderAt>now.getTime()
      ||row.dayKey!==localWorkoutDay(row.orderAt))return null;
    // Legacy/retained owner history stays visible but cannot become
    // current device-derived readiness context without a verified grant.
    if(row.source==='imported'&&row.authorizationState!=='current')continue;
    observed.add(row.dayKey);
    if(row.source==='imported'&&['Carrera','Carrera por intervalos'].includes(row.label))
      running.add(row.dayKey);
  }
  return connected360ObservedDayContinuity(observed,running,{now,
    source:rows.every(row=>row.source==='iberfit')?'confirmed_iberfit_execution':'recent_authorized_activity'});
}
// Shared positive-only day calculation for authorized date-only Coach data
// and timestamped owner observations. Never infer a rest day or load.
// Merge only evidence of observed civil days, never raw workout identities,
 // duration, distance, heart rate, adherence or counts of sessions.
export function connected360OwnerProviderContinuity({apple=[],android=[],confirmed=[],now=new Date()}={}){
 if(!Array.isArray(apple)||apple.length>10||!Array.isArray(android)||android.length>10
   ||!Array.isArray(confirmed)||confirmed.length>20||!Number.isFinite(now?.getTime?.()))return null;
 const observed=new Set(),running=new Set();
 for(const [rows,provider] of [[apple,'apple_health'],[android,'health_connect'],[confirmed,'iberfit']]){
  for(const row of rows){
   if(!row||!Number.isFinite(row.orderAt)||row.orderAt>now.getTime()||row.dayKey!==localWorkoutDay(row.orderAt))return null;
   if(provider==='iberfit'){
    if(row.source!=='iberfit')return null;
    observed.add(row.dayKey);continue;
   }
   if(row.source!=='imported'||(provider==='apple_health'?row.provider!=='apple_health':row.provider!=null&&row.provider!=='health_connect')
      ||!['current','retained','unknown'].includes(row.authorizationState))return null;
   if(row.authorizationState!=='current')continue;
   observed.add(row.dayKey);
   if(['Carrera','Carrera por intervalos'].includes(row.label))running.add(row.dayKey);
  }
 }
 return connected360ObservedDayContinuity(observed,running,{now,source:apple.length||android.length?'recent_authorized_activity':'confirmed_iberfit_execution'});
}
export function connected360ObservedDayContinuity(observed,running,{now=new Date(),source}={}){
  if(!(observed instanceof Set)||!(running instanceof Set)||!Number.isFinite(now?.getTime?.())
    ||![...running].every(day=>observed.has(day))
    ||!['confirmed_iberfit_execution','recent_authorized_activity','coach_authorized_activity'].includes(source))return null;
  const today=localWorkoutDay(now),yesterday=previousCivilDay(today);
  // Anchor to today or yesterday only; never revive an old series as current.
  function streak(days){
    const end=days.has(today)?today:days.has(yesterday)?yesterday:null;
    if(!end)return null;
    let start=end;
    for(let i=0;i<6;i++)start=previousCivilDay(start);
    const run=observedCivilDayRuns([...days].filter(day=>day>=start&&day<=end)).at(-1);
    return run&&run.days>=5&&run.periodEnd===end?run:null;
  }
  const any=streak(observed),run=streak(running);
  if(!any&&!run)return null;
  // The observation is an advisory context, not an automatic exercise
  // prescription, diagnosis, claim of no recovery, or retention alert.
  // Preserve the more specific running observation even when there is a
  // longer mixed-activity streak. Keep both counts available for reports.
  const chosen=run?{...run,discipline:'running'}:{...any,discipline:'mixed'};
  return Object.freeze({...chosen,kind:'observed_activity_continuity',
    activityDays:any?.days??null,runningDays:run?.days??null,
    source,coverage:'partial',
    interpretation:'presence_only',recommendation:'review_recovery_with_coach',
    automaticPlanChange:false});
}
// V48 page contract: keyset pagination, no raw source keys or device IDs.
// Keep the legacy seven-day summary bounded at ten; a history page is separate.
const HISTORY_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const HISTORY_UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;
export const CONNECTED360_ACTIVITY_PAGE_SIZE=20;
function activityCursor(value){
  if(!value||typeof value!=='object'||Array.isArray(value)
    ||typeof value.id!=='string'||!HISTORY_UUID.test(value.id)
    ||typeof value.startedAt!=='string'||!HISTORY_UTC.test(value.startedAt)
    ||observedInstant(value.startedAt)===null)
    throw new Error('M26_V48_ACTIVITY_CURSOR_INVALID');
  return Object.freeze({id:value.id,startedAt:value.startedAt});
}
export function connected360ActivityPageParams(cursor=null){
  const c=cursor===null?null:activityCursor(cursor);
  return {p_before_started_at:c?.startedAt??null,p_before_id:c?.id??null};
}
// V48/V55 accept a lexicographic upper bound, not a reference to a stored
// row. Seek to the first instant of the next Santiago civil day with the
// minimum UUID: all records on that next day are excluded, including ties.
// A DST midnight can be skipped; find the civil boundary, not a fixed offset.
export function connected360ActivityDateCursor(day,{now=new Date()}={}){
  if(typeof day!=='string'||parseCivilDate(day)?.iso!==day||
    !Number.isFinite(now?.getTime?.())||day>localWorkoutDay(now.getTime()))
    throw new Error('M26_ACTIVITY_DATE_INVALID');
  const next=new Date(day+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const nextDay=next.toISOString().slice(0,10);
  if(parseCivilDate(nextDay)?.iso!==nextDay)throw new Error('M26_ACTIVITY_DATE_INVALID');
  let low=next.getTime()-36*3600000,high=next.getTime()+36*3600000;
  while(high-low>1){
    const mid=low+Math.floor((high-low)/2);
    if(localWorkoutDay(mid)<nextDay)low=mid;else high=mid;
  }
  if(localWorkoutDay(high)!==nextDay||localWorkoutDay(high-1)!==day)
    throw new Error('M26_ACTIVITY_DATE_BOUNDARY_INVALID');
  return activityCursor({startedAt:new Date(high).toISOString().replace(/\.(\d{3})Z$/u,(_,milliseconds)=>`.${milliseconds}000Z`),
    id:'00000000-0000-0000-0000-000000000000'});
}
// The RPC is still the existing, owner-scoped 20-record keyset page. Never
// advance into older days when a date is selected. Do not merge providers or
// claim completeness of device imports; this is only the stored history.
export function connected360ActivityDatePage(page,day=''){
  if(!Array.isArray(page?.rows)||page.rows.length>CONNECTED360_ACTIVITY_PAGE_SIZE||
    !Object.hasOwn(page,'nextCursor')||typeof day!=='string'||(day&&parseCivilDate(day)?.iso!==day))
    throw new Error('M26_ACTIVITY_DATE_PAGE_INVALID');
  if(!day)return Object.freeze({matchingCount:page.rows.length,nextCursor:page.nextCursor});
  if(page.rows.some(row=>row?.source!=='imported'||!Number.isFinite(row.orderAt)||
      row.dayKey!==localWorkoutDay(row.orderAt)||row.dayKey>day))
    throw new Error('M26_ACTIVITY_DATE_PAGE_INVALID');
  const matchingCount=connected360FilterActivityRows(page.rows,'','',day).length;
  return Object.freeze({matchingCount,nextCursor:matchingCount===page.rows.length&&matchingCount>0?page.nextCursor:null});
}
function strictlyEarlier(a,b){
  return a.startedAt<b.startedAt||(a.startedAt===b.startedAt&&a.id<b.id);
}
// Shared keyset mechanics only. Provider-specific envelope, fields, metrics
// and error contracts stay in their separate validators.
function collectObservedActivityPage(p,cursor,{fail,formatRow,validateRow,validateNext}){
  let previous=cursor===null?null:activityCursor(cursor);
  // The previous anchor may have been edited since the last page. Reject
  // its replay even if the new timestamp satisfies the keyset ordering.
  const rows=[],seen=new Set(previous?[previous.id]:[]);
  for(const row of p.exerciseEvidence){
    validateRow?.(row);
    const key=activityCursor(row);
    if(seen.has(key.id)||(previous&&!strictlyEarlier(key,previous)))fail();
    rows.push(formatRow(row));
    seen.add(key.id);previous=key;
  }
  let nextCursor=null;
  if(p.nextCursor!==null){
    validateNext?.(p.nextCursor);
    const next=activityCursor(p.nextCursor);
    if(rows.length!==CONNECTED360_ACTIVITY_PAGE_SIZE||!previous
      ||next.id!==previous.id||next.startedAt!==previous.startedAt)fail();
    nextCursor=next;
  }
  return Object.freeze({rows:Object.freeze(rows),nextCursor});
}
export function connected360ActivityPage(p,{cursor=null,now=new Date()}={}){
  const fail=()=>{throw new Error('M26_V48_ACTIVITY_PAGE_INVALID');};
  if(p?.ok!==true||p.schema!=='iberfit.connected360.activity-page.v1'
    ||p.provider!=='health_connect'||!Array.isArray(p.exerciseEvidence)
    ||p.exerciseEvidence.length>CONNECTED360_ACTIVITY_PAGE_SIZE
    ||!Object.hasOwn(p,'nextCursor')||!Number.isFinite(now?.getTime?.()))fail();
  return collectObservedActivityPage(p,cursor,{fail,validateRow:row=>{
    // Unlike the legacy summary, the paginated RPC always declares the
    // authorization generation and the absence of a canonical training link.
    if(!row||!['current','retained'].includes(row.authorizationState)||row.linkedToTraining!==false
      ||!HISTORY_UTC.test(row.endedAt||''))fail();
  },formatRow:row=>{
    const formatted=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[row]},{now});
    if(formatted.length!==1)fail();
    return Object.freeze({...formatted[0],provider:'health_connect'});
  }});
}
// Describe only the bounded list received from the server, not the user's
// total activity. Do not sum durations or distances across potential overlaps.
export function connected360AppleRecentRows(rows,options={}){
 return connected360RecentOwnerRows(rows,{...options,provider:'apple_health'});
}
export function connected360RecentOwnerRows(rows,{now=new Date(),limit=10,provider}={}){
 if(!Array.isArray(rows)||rows.length>20||!Number.isFinite(now?.getTime?.())||!Number.isInteger(limit)||limit<1||limit>10)return Object.freeze([]);
 const today=localWorkoutDay(now.getTime());let start=today;for(let day=0;day<6;day++)start=previousCivilDay(start);
 if(!['apple_health','health_connect'].includes(provider)||rows.some(row=>row?.source!=='imported'||(provider==='apple_health'?row.provider!==provider:row.provider!=null&&row.provider!==provider)||!['current','retained'].includes(row.authorizationState)||!Number.isFinite(row.orderAt)||row.orderAt>now.getTime()||row.dayKey!==localWorkoutDay(row.orderAt)))return Object.freeze([]);
 return Object.freeze(rows.filter(row=>row.dayKey>=start&&row.dayKey<=today).sort((a,b)=>b.orderAt-a.orderAt).slice(0,limit));
}
// A bounded recent presentation, not cross-device workout deduplication.
// Keep provenance and never compute combined session or metric totals.
export function connected360DualOwnerRecentView({apple=[],android=[],confirmed=[],now=new Date()}={}){
 const a=connected360RecentOwnerRows(apple,{now,provider:'apple_health'});
 const h=connected360RecentOwnerRows(android,{now,provider:'health_connect'});
 if(!Array.isArray(confirmed)||confirmed.length>20||confirmed.some(r=>r?.source!=='iberfit'||!Number.isFinite(r.orderAt)||r.orderAt>now.getTime()||r.dayKey!==localWorkoutDay(r.orderAt)))return null;
 const rows=Object.freeze([...a,...h,...confirmed].sort((a,b)=>b.orderAt-a.orderAt).slice(0,30));
 return Object.freeze({rows,apple:a,android:h,continuity:connected360OwnerProviderContinuity({apple:a,android:h,confirmed,now}),coverage:'partial'});
}
export function connected360WorkoutMix(rows){
  if(!Array.isArray(rows)||rows.length>10)return Object.freeze([]);
  const sports=new Map(),allowed=new Set(Object.values(WORKOUT_SPORTS));
  // Count observed dates and retain ranges only. No combined totals, averages
  // across sources, or claims of comparable performance.
  const fields=[
    ['distanceMeters','Distancia registrada',0,500000,(v,sport)=>sport==='Natación'||v<1000?decimal.format(v)+' m':decimal.format(v/1000)+' km'],
    ['elapsedSeconds','Duración total registrada',0.001,86400,v=>observedDuration(v*1000)],
    ['elapsedPaceSecondsPerKm','Ritmo total estimado',60,3600,v=>formatPace(v)+' min/km'],
    ['elapsedPaceSecondsPer100m','Ritmo total estimado',15,1200,v=>formatPace(v)+' min/100 m'],
    ['averageBpm','FC media registrada',25,240,v=>decimal.format(v)+' lpm'],
    ['activeSeconds','Duración activa registrada',0.001,86400,v=>observedDuration(v*1000)],
    ['activePaceSecondsPerKm','Ritmo activo estimado',60,3600,v=>formatPace(v)+' min/km'],
    ['activePaceSecondsPer100m','Ritmo activo estimado',15,1200,v=>formatPace(v)+' min/100 m'],
    ['elapsedSpeedKmh','Velocidad total estimada',0.1,140,v=>decimal.format(v)+' km/h'],
    ['activeSpeedKmh','Velocidad activa estimada',0.1,140,v=>decimal.format(v)+' km/h'],
  ];
  for(const row of rows){
    if(!allowed.has(row?.label)||typeof row.detail!=='string'||!row.detail)return Object.freeze([]);
    if(!sports.has(row.label))sports.set(row.label,{label:row.label,detail:row.detail,latestAt:-Infinity,days:new Set(),measures:new Map(),sources:new Set(),generations:new Set()});
    if(row.source!=='imported'||!Number.isFinite(row.orderAt)||row.dayKey!==localWorkoutDay(row.orderAt))continue;
    const provider=connected360ActivitySource(row);
    if(!provider)return Object.freeze([]);
    const generation=['current','retained','unknown'].includes(row.authorizationState)?row.authorizationState:'unknown';
    const group=sports.get(row.label);group.days.add(row.dayKey);
    group.sources.add(provider);group.generations.add(generation);
    if(row.orderAt>group.latestAt){group.latestAt=row.orderAt;group.detail=row.detail;}
    for(const [key,label,min,max,format] of fields){
      if(key.startsWith('active')&&row.provider!=='apple_health')continue;
      if(row.provider==='apple_health'&&(key.startsWith('elapsedPace')||key==='elapsedSpeedKmh'||key==='averageBpm'))continue;
      if(key==='averageBpm'&&generation!=='current')continue;
      if(['elapsedSpeedKmh','activeSpeedKmh'].includes(key)&&row.label!=='Ciclismo')continue;
      const value=row.measurements?.[key];
      if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)continue;
      if(['elapsedPaceSecondsPerKm','activePaceSecondsPerKm'].includes(key)&&(!['Carrera','Carrera por intervalos'].includes(row.label)||!Number.isSafeInteger(value)))continue;
      if(['elapsedPaceSecondsPer100m','activePaceSecondsPer100m'].includes(key)&&(row.label!=='Natación'||!Number.isSafeInteger(value)))continue;
      if(!group.measures.has(key))group.measures.set(key,{label,min:value,max:value,days:new Set(),format});
      const metric=group.measures.get(key);
      metric.min=Math.min(metric.min,value);metric.max=Math.max(metric.max,value);metric.days.add(row.dayKey);
    }
  }
  return Object.freeze([...sports.values()].map(({days,measures,sources,generations,latestAt,...row})=>{
    // A range is descriptive only within a single provider and authorization
    // class. Preserve the latest observation and day coverage even when mixed.
    const rangeBoundary=sources.size>1?'mixed-provider':generations.size>1?'mixed-authorization':null;
    return Object.freeze({...row,observedDays:days.size||null,rangeBoundary,
      ranges:Object.freeze(rangeBoundary?[]:[...measures].filter(([,metric])=>metric.days.size>=2)
        .map(([key,metric])=>{
          const dates=[...metric.days].sort((a,b)=>a<b?-1:a>b?1:0);
          const low=metric.format(metric.min,row.label),high=metric.format(metric.max,row.label);
          return Object.freeze({key,label:metric.label,min:metric.min,max:metric.max,observedDays:dates.length,
            firstObservedDay:dates[0],lastObservedDay:dates.at(-1),text:metric.min===metric.max?low:low+' — '+high});
        })),
    });
  }));
}
export function formatConnected360ProductionSummary(p,{nativeAvailable=true}={}){
  if(!p||p.ok!==true||p.provider!=='health_connect'||
    !Array.isArray(p.heartRateDaily)||!Array.isArray(p.exerciseEvidence)
    ||(p.dailyHealth!==undefined&&!Array.isArray(p.dailyHealth)))
    throw new Error('M26_V46_PROD_SUMMARY_INVALID');
  const days=p.heartRateDaily.slice(0,7).filter(x=>DAY.test(String(x?.date||'')));
  days.sort((a,b)=>b.date.localeCompare(a.date));
  const day=days[0],activities=p.exerciseEvidence.slice(0,10).length;
  const daily=(p.dailyHealth||[]).slice(0,7).filter(x=>DAY.test(String(x?.date||'')))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const latest=daily[0];
  if(!day&&activities===0&&!latest)return nativeAvailable?'Todavía no hay mediciones sincronizadas en IBERFIT. Comprueba los permisos de Android. Al volver a abrir IBERFIT se intentará sincronizar automáticamente.':'Todavía no hay mediciones sincronizadas en IBERFIT. Conecta tu actividad desde la aplicación Android compatible si deseas importarla.';
  const minimum=bpm(day?.minBpm),maximum=bpm(day?.maxBpm);
  const count=Number.isSafeInteger(day?.samples)&&day.samples>=0&&day.samples<=200000?day.samples:null;
  const general=day?'FC general del '+day.date+(count!==null?' · '+count+' mediciones':'')+
    (minimum!==null&&maximum!==null&&minimum<=maximum?' · rango '+minimum+'–'+maximum+' lpm':''):
    'Sin frecuencia cardíaca general registrada';
  const steps=Number.isInteger(latest?.steps)&&latest.steps>=0?
    latest.steps.toLocaleString('es-CL')+' pasos':'Sin dato';
  const sleep=latest?.sleepMinutes==null?null:formatSleepDuration(latest.sleepMinutes);
  const rest=bpm(latest?.restingHeartRate);
  const dailyText=latest?' Actividad diaria del '+latest.date+
    ': pasos '+steps+', sueño '+(sleep??'Sin dato')+
    ', FC en reposo '+(rest===null?'Sin dato':rest+' lpm'):'';
  return general+'. Actividades observadas (7 días): '+activities+
    (latest?'.'+dailyText:'')+
    '. No son entrenamientos confirmados. La FC general no equivale a FC en reposo; el origen físico del reloj no está verificado.';
}

/** Coalesce view replacement reads. Only short-lived in-memory data, never a
 * durable health cache. A fresh native receipt or privacy event retires it. */
export function createConnected360SummaryReader({now=()=>Date.now(),ttlMs=15000}={}){
  if(typeof now!=='function'||!Number.isSafeInteger(ttlMs)||ttlMs<0||ttlMs>15000)
    throw new Error('M26_V46_SUMMARY_CACHE_INVALID');
  let epoch=0,current=null;
  function clear(){epoch++;current=null;}
  function read(key,load,{force=false}={}){
    if(typeof key!=='string'||!key||typeof load!=='function')return Promise.reject(new Error('M26_V46_SUMMARY_READ_INVALID'));
    if(current?.key!==key||force)clear();
    const timestamp=now();
    if(current?.pending)return current.pending;
    if(current?.value&&Number.isFinite(timestamp)&&timestamp>=current.at&&timestamp-current.at<ttlMs)
      return Promise.resolve(current.value);
    const version=epoch;
    const entry={key,pending:null,value:null,at:null};
    current=entry;
    const pending=Promise.resolve().then(()=>{
      if(current!==entry||epoch!==version)throw new Error('M26_V46_SUMMARY_READ_RETIRED');
      return load();
    }).then(value=>{
      // A retired read must not deliver private data even to its original caller.
      if(current!==entry||epoch!==version)throw new Error('M26_V46_SUMMARY_READ_RETIRED');
      entry.value=value;entry.at=now();
      return value;
    },error=>{
      // Never surface an obsolete account's error payload to a new session.
      if(current!==entry||epoch!==version)throw new Error('M26_V46_SUMMARY_READ_RETIRED');
      throw error;
    }).finally(()=>{if(current===entry)entry.pending=null;});
    entry.pending=pending;
    return pending;
  }
  return Object.freeze({read,clear});
}


// Apple owner history V55: strict provider-specific DTO. Reuse existing
// formatting and microsecond cursor machinery, never relax the Android DTO.
// Active and elapsed pace are different measurements, never substituted.
export function connected360AppleActivityPage(p,{cursor=null,now=new Date()}={}){
 const fail=()=>{throw Error('M26_V55_APPLE_HISTORY_INVALID');};
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 if(!exact(p,['ok','schema','provider','exerciseEvidence','nextCursor'])||p.ok!==true
 ||p.schema!=='iberfit.connected360.apple.activity-page.v1'||p.provider!=='apple_health'
 ||!Array.isArray(p.exerciseEvidence)||p.exerciseEvidence.length>CONNECTED360_ACTIVITY_PAGE_SIZE
 ||!Number.isFinite(now?.getTime?.()))fail();
 return collectObservedActivityPage(p,cursor,{fail,
 validateRow:row=>{
  if(!exact(row,['id','sport','startedAt','endedAt','activeSeconds','distanceMeters','authorizationState','linkedToTraining'])
  ||!['running','cycling','walking','strength','hiit','swimming','other'].includes(row.sport)
  ||!['current','retained'].includes(row.authorizationState)||row.linkedToTraining!==false
  ||!HISTORY_UTC.test(row.endedAt||''))fail();
 },
 formatRow:row=>formatAppleObservedActivity(row,now,fail),
 validateNext:cursor=>{if(!exact(cursor,['id','startedAt']))fail();}
 });
}

function formatAppleObservedActivity(row,now,fail){
  const start=observedInstant(row.startedAt),end=observedInstant(row.endedAt);
  const elapsed=(end-start)/1000,active=row.activeSeconds,distance=row.distanceMeters;
  if(start===null||end===null
  ||elapsed<=0||elapsed>86400||end>now.getTime()||(active!==null&&(typeof active!=='number'||!Number.isFinite(active)||active<=0||active>elapsed+1))
  ||(distance!==null&&(typeof distance!=='number'||!Number.isFinite(distance)||distance<0||distance>500000)))fail();
  const unit=row.sport==='swimming'?100:row.sport==='running'?1000:null;
  const pace=unit&&active!==null&&distance!==null&&distance>=100?Math.round(active*unit/distance):null;
  const validPace=Number.isSafeInteger(pace)&&pace>=(unit===100?15:60)&&pace<=(unit===100?1200:3600)?pace:null;
  const activeSpeedKmh=observedCyclingSpeedKmh(row.sport,active,distance);
  const details=[active===null?null:'Duración activa '+observedDuration(active*1000),'Duración total '+observedDuration(end-start),
   activeSpeedKmh===null?null:'Velocidad activa estimada '+decimal.format(activeSpeedKmh)+' km/h',
   distance===null?null:decimal.format(distance>=1000?distance/1000:distance)+(distance>=1000?' km':' m'),
   validPace===null?null:'Ritmo activo estimado '+formatPace(validPace)+(unit===100?' min/100 m':' min/km')].filter(Boolean);
  return Object.freeze({source:'imported',provider:'apple_health',orderAt:start,label:WORKOUT_SPORTS[row.sport],authorizationState:row.authorizationState,
   measurements:Object.freeze({elapsedSeconds:elapsed,activeSeconds:active,distanceMeters:distance,
    ...(unit===100?{activePaceSecondsPer100m:validPace}:unit===1000?{activePaceSecondsPerKm:validPace}:{}),
    ...(row.sport==='cycling'?{activeSpeedKmh}:{})}),
   dayKey:localWorkoutDay(start),dayLabel:workoutDayLabel.format(start),
   dayDetail:[workoutTime.format(start),...details].join(' · '),detail:[workoutDate.format(start),...details].join(' · ')});
 }

// Professional detail has an independent consent purpose; retained owner
// history and weekly/trend responses cannot enter this contract.
export function connected360AppleCoachActivityPage(p,{clientId,cursor=null,now=new Date()}={}){
 const fail=()=>{throw Error('M26_V59_APPLE_COACH_DETAIL_INVALID');};
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 if(!Number.isFinite(now?.getTime?.())||typeof clientId!=='string'||!HISTORY_UUID.test(clientId)
 ||!exact(p,['ok','schema','provider','clientId','purpose','coverage','periodStart','periodEnd','exerciseEvidence','nextCursor'])
 ||p.ok!==true||p.schema!=='iberfit.connected360.apple-coach-activity-page.v1'||p.provider!=='apple_health'
 ||p.clientId!==clientId||p.purpose!=='coaching-apple-activity-detail-v1'||p.coverage!=='partial'
 ||!Array.isArray(p.exerciseEvidence)||p.exerciseEvidence.length>CONNECTED360_ACTIVITY_PAGE_SIZE)fail();
 const today=localWorkoutDay(now.getTime()),first=new Date(today+'T00:00:00Z');
 first.setUTCDate(first.getUTCDate()-29);
 if(p.periodEnd!==today||p.periodStart!==first.toISOString().slice(0,10))fail();
 if(cursor!==null&&!exact(cursor,['id','startedAt']))fail();
 const page=collectObservedActivityPage(p,cursor,{fail,
  validateRow:row=>{
   if(!exact(row,['id','sport','startedAt','endedAt','activeSeconds','distanceMeters'])
    ||!['running','cycling','walking','strength','hiit','swimming','other'].includes(row.sport)
    ||!HISTORY_UTC.test(row.endedAt||''))fail();
   const stamp=observedInstant(row.startedAt);
   if(stamp===null||localWorkoutDay(stamp)<p.periodStart||localWorkoutDay(stamp)>today)fail();
  },
  formatRow:row=>formatAppleObservedActivity({...row,authorizationState:'current'},now,fail),
  validateNext:next=>{if(!exact(next,['id','startedAt']))fail();}
 });
 return Object.freeze({...page,provider:'apple_health',purpose:p.purpose,coverage:'partial',periodStart:p.periodStart,periodEnd:p.periodEnd});
}

// V60 Android detail candidate contract. The professional purpose is distinct
// from owner history, weekly dates and Apple detail. No pulse or active-time
// fields: Health Connect elapsed observations are not moving time.
export function connected360AndroidCoachActivityPage(p,{clientId,cursor=null,now=new Date()}={}){
 const fail=()=>{throw Error('M26_V60_ANDROID_COACH_DETAIL_INVALID');};
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 if(!Number.isFinite(now?.getTime?.())||typeof clientId!=='string'||!HISTORY_UUID.test(clientId)
 ||!exact(p,['ok','schema','provider','clientId','purpose','coverage','periodStart','periodEnd','exerciseEvidence','nextCursor'])
 ||p.ok!==true||p.schema!=='iberfit.connected360.android-coach-activity-page.v1'||p.provider!=='health_connect'
 ||p.clientId!==clientId||p.purpose!=='coaching-health-connect-activity-detail-v1'||p.coverage!=='partial'
 ||!Array.isArray(p.exerciseEvidence)||p.exerciseEvidence.length>CONNECTED360_ACTIVITY_PAGE_SIZE)fail();
 const today=localWorkoutDay(now.getTime()),first=new Date(today+'T00:00:00Z');
 first.setUTCDate(first.getUTCDate()-29);
 if(p.periodEnd!==today||p.periodStart!==first.toISOString().slice(0,10))fail();
 if(cursor!==null&&!exact(cursor,['id','startedAt']))fail();
 const page=collectObservedActivityPage(p,cursor,{fail,
  validateRow:row=>{
   if(!exact(row,['id','sport','startedAt','endedAt','distanceMeters'])||!Object.hasOwn(WORKOUT_SPORTS,row.sport)
   ||!HISTORY_UTC.test(row.endedAt||''))fail();
   const start=observedInstant(row.startedAt),end=observedInstant(row.endedAt),distance=row.distanceMeters;
   if(start===null||end===null||end<=start||end-start>86400000||end>now.getTime()
   ||localWorkoutDay(start)<p.periodStart||localWorkoutDay(start)>today
   ||(distance!==null&&(typeof distance!=='number'||!Number.isFinite(distance)||distance<0||distance>500000)))fail();
  },
  formatRow:row=>{
   const formatted=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[{...row,authorizationState:'current',linkedToTraining:false}]},{now});
   if(formatted.length!==1)fail();
   const {averageBpm,...measurements}=formatted[0].measurements;
   return Object.freeze({...formatted[0],provider:'health_connect',measurements:Object.freeze(measurements)});
  },
  validateNext:next=>{if(!exact(next,['id','startedAt']))fail();}
 });
 return Object.freeze({...page,provider:'health_connect',purpose:p.purpose,coverage:'partial',periodStart:p.periodStart,periodEnd:p.periodEnd});
}

// Calendar and discipline iteration only: callers retain separate DTO shapes,
// generation constraints, consent purposes and error codes.
export function mapClosedAppleTrendPeriods(periods,today,days,parse){
 const shift=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
 return Object.freeze(periods.map((period,index)=>{
  const last=shift(today,-1-index*days),first=shift(last,1-days),kind=index?'previous':'recent';
  return parse(period,{kind,first,last});
 }));
}
export function mapAppleTrendDisciplines(rows,parse){
 const seen=new Set();
 return Object.freeze(rows.map(row=>{
  const value=parse(row,seen);
  seen.add(row.sport);
  return Object.freeze(value);
 }));
}

const APPLE_TREND_WINDOWS=new Set([7,28,90,365]);
const APPLE_TREND_SPORTS=new Set(['running','cycling','walking','strength','hiit','swimming','other']);
export function connected360AppleOwnerTrendParams(days){
 if(!APPLE_TREND_WINDOWS.has(days))throw Error('M26_V57_PERIOD_INVALID');
 return {p_days:days};
}
// Owner only. The server returns observed dates, not session counts,
// activity totals, coverage claims, adherence or recovery diagnoses.
export function connected360AppleOwnerTrends(value,{clientId,days,now=new Date()}={}){
 const fail=()=>{throw Error('M26_V57_APPLE_TRENDS_INVALID');};
 const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 if(!APPLE_TREND_WINDOWS.has(days)||!HISTORY_UUID.test(clientId||'')||!Number.isFinite(now?.getTime?.())
 ||!exact(value,['ok','schema','provider','clientId','windowDays','coverage','periods'])||value.ok!==true
 ||value.schema!=='iberfit.connected360.apple-owner-trends.v1'||value.provider!=='apple_health'
 ||value.clientId!==clientId||value.windowDays!==days||value.coverage!=='observed-only'
 ||!Array.isArray(value.periods)||value.periods.length!==2)fail();
 const today=localWorkoutDay(now.getTime());
 const keys=['observedDays','currentOnlyDays','retainedOnlyDays','mixedDays'];
 function counts(row,limit){
  if(keys.some(k=>!Number.isInteger(row[k])||row[k]<0||row[k]>limit)
  ||row.currentOnlyDays+row.retainedOnlyDays+row.mixedDays!==row.observedDays)fail();
  return Object.fromEntries(keys.map(k=>[k,row[k]]));
 }
 const periods=mapClosedAppleTrendPeriods(value.periods,today,days,(period,{kind,first,last})=>{
  if(!exact(period,['kind','periodStart','periodEnd',...keys,'disciplines'])||period.kind!==kind
  ||period.periodStart!==first||period.periodEnd!==last||!Array.isArray(period.disciplines)||period.disciplines.length>APPLE_TREND_SPORTS.size)fail();
  const totals=counts(period,days);
  const disciplines=mapAppleTrendDisciplines(period.disciplines,(d,seen)=>{
   if(!exact(d,['sport',...keys])||!APPLE_TREND_SPORTS.has(d.sport)||seen.has(d.sport)||!d.observedDays)fail();
   const measures=counts(d,totals.observedDays);
   // A mixed day within one discipline must also be mixed globally.
   // Single-generation discipline days can overlap a globally mixed day.
   if(measures.mixedDays>totals.mixedDays
   ||measures.currentOnlyDays+measures.mixedDays>totals.currentOnlyDays+totals.mixedDays
   ||measures.retainedOnlyDays+measures.mixedDays>totals.retainedOnlyDays+totals.mixedDays)fail();
   return {sport:d.sport,...measures};
  });
  // Each global observed day (including each authorization generation) must
  // be represented by at least one discipline. Never sum as an activity total:
  // different disciplines can share a day, including mixed-generation days.
  if(disciplines.reduce((sum,d)=>sum+d.observedDays,0)<totals.observedDays
  ||disciplines.reduce((sum,d)=>sum+d.currentOnlyDays+d.mixedDays,0)<totals.currentOnlyDays+totals.mixedDays
  ||disciplines.reduce((sum,d)=>sum+d.retainedOnlyDays+d.mixedDays,0)<totals.retainedOnlyDays+totals.mixedDays)fail();
  return Object.freeze({kind,periodStart:first,periodEnd:last,...totals,disciplines});
 });
 return Object.freeze({provider:'apple_health',windowDays:days,coverage:'observed-only',periods,automaticPlanChange:false});
}
