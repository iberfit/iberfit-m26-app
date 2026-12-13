import {civilDateInTimeZone,parseCivilDate,parseDateValue} from '../domain/civil-date.js';
import {normalizeAppointmentStatus} from '../domain/appointment.js';

// Existing V26 availability table is empty in QA and PROD at introduction.
// Define Sunday=0 explicitly; do not reinterpret historical rows silently.
export const COACH_AVAILABILITY_DAYS=Object.freeze(['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado']);
export const COACH_AVAILABILITY_MODES=Object.freeze(['presencial','guiada_en_app','videollamada']);
const field=(r,camel,snake)=>r?.[camel]??r?.[snake];
const id=v=>typeof v==='string'?v.trim():'';
const HOUR=3600000,DAY=86400000;
function shiftDay(day,delta){
 const civil=parseCivilDate(day);
 if(!civil)return null;
 return new Date(Date.UTC(civil.year,civil.month-1,civil.day+delta)).toISOString().slice(0,10);
}
// Find the first instant of the civil date, including midnight DST changes.
function civilBoundary(day,timeZone){
 const pivot=Date.parse(day+'T00:00:00Z');
 let low=pivot-2*DAY,high=pivot+2*DAY;
 while(high-low>1){
  const mid=Math.floor((low+high)/2);
  if(civilDateInTimeZone(new Date(mid),timeZone)<day)low=mid;
  else high=mid;
 }
 return high;
}
export function coachCapacityWeek(now=new Date(),timeZone='America/Santiago'){
 const at=parseDateValue(now);
 if(!at)return null;
 try{
  const today=civilDateInTimeZone(at,timeZone);
  const weekday=new Date(today+'T00:00:00Z').getUTCDay();
  const from=shiftDay(today,-((weekday+6)%7)),until=shiftDay(from,7);
  return Object.freeze({from,until,through:shiftDay(until,-1),start:civilBoundary(from,timeZone),end:civilBoundary(until,timeZone),timeZone});
 }catch{return null;}
}
export function normalizeCoachAvailabilitySlot(row,coachId){
 if(!row||field(row,'coachUserId','coach_user_id')!==coachId||row.active!==true)return null;
 if(['coachUserId','coach_user_id'].some(key=>row[key]!=null&&row[key]!==coachId)||
 ['start','end'].some(key=>row[key+'Minute']!=null&&row[key+'_minute']!=null&&row[key+'Minute']!==row[key+'_minute']))return null;
 const weekday=row.weekday,startMinute=field(row,'startMinute','start_minute'),endMinute=field(row,'endMinute','end_minute');
 if(!id(row.id)||!Number.isInteger(weekday)||weekday<0||weekday>6||
 !Number.isInteger(startMinute)||!Number.isInteger(endMinute)||startMinute<0||endMinute>1440||endMinute<=startMinute||
 !COACH_AVAILABILITY_MODES.includes(row.mode)||!Number.isSafeInteger(row.revision)||row.revision<0)return null;
 return Object.freeze({id:row.id,weekday,startMinute,endMinute,mode:row.mode,location:typeof row.location==='string'?row.location.slice(0,500):'',revision:row.revision});
}
function mergedIntervals(intervals){
 const sorted=intervals.map(x=>[...x]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const merged=[];
 for(const [start,end] of sorted){
  const last=merged.at(-1);
  if(last&&start<=last[1])last[1]=Math.max(last[1],end);
  else merged.push([start,end]);
 }
 return merged;
}
function mergedLength(intervals){
 return mergedIntervals(intervals).reduce((sum,[start,end])=>sum+end-start,0);
}
// Most appointments occupy a single civil day. Resolve interior midnight
// boundaries only for spans that actually cross a day, sharing the result
// across booked/completed/proposed. Never assume that a civil day is 24h.
function intersectionLength(a,b){
 let i=0,j=0,total=0;
 while(i<a.length&&j<b.length){
  const [x,y]=a[i],[start,end]=b[j];
  total+=Math.max(0,Math.min(y,end)-Math.max(x,start));
  if(y<=end)i++;else j++;
 }
 return total;
}
function dailyAgendaMinutes(week,intervals,boundaries){
 const totals=new Map();
 for(const [start,end] of mergedIntervals(intervals)){
  let day=civilDateInTimeZone(start,week.timeZone);
  const last=civilDateInTimeZone(end-1,week.timeZone);
  let cursor=start;
  // A clipped weekly span can visit at most seven civil days.
  for(let offset=0;offset<7;offset++){
   if(!day||!last||day>last||day>=week.until||cursor>=end)break;
   let stop=end;
   const next=shiftDay(day,1);
   if(day!==last){
    if(!boundaries.has(next))boundaries.set(next,civilBoundary(next,week.timeZone));
    stop=Math.min(end,boundaries.get(next));
   }
   totals.set(day,(totals.get(day)||0)+Math.max(0,stop-cursor)/60000);
   cursor=stop;
   day=next;
  }
 }
 return totals;
}
function coachForAppointment(row){
 const values=['coachUserId','coach_user_id','coachId','coach_id','trainerUserId','trainer_user_id'].map(key=>id(row?.[key])).filter(Boolean);
 return new Set(values).size===1?values[0]:null;
}
function explicitInstant(value){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u.test(value)||!parseCivilDate(value.slice(0,10)))return null;
 const at=Date.parse(value);return Number.isFinite(at)?at:null;
}
// Reuse canonical appointment aliases; never promote pending, rescheduled or
// no-show records into booked/completed time by inference.
const statusKind=status=>({
 confirmada:'booked',realizada:'completed',propuesta:'proposed',cancelada:'cancelled'
})[normalizeAppointmentStatus(status)]||null;
// All agenda metrics use the same coherent identity evidence. Occupancy
// remains a union; incompatible copies cannot manufacture occupied time.
function overlapInstant(row,keys){
 const fields=record=>keys.map(key=>record?.[key]).filter(value=>value!=null&&value!=='');
 const flat=fields(row);
 if(!flat.length)return null;
 const values=[...flat,...fields(row?.body)];
 const parsed=values.map(value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)?explicitInstant(value):null);
 return parsed[0]!==null&&parsed.every(value=>value===parsed[0])?parsed[0]:null;
}
function coherentAppointments(appointments,coachId){
 const byId=new Map();
 for(const row of appointments){
  const key=id(row?.id);
  if(!key)continue;
  const owner=coachForAppointment(row),kind=statusKind(row?.status);
  if(owner!==coachId||!kind||kind==='cancelled'){byId.set(key,null);continue;}
  const aliases=['coachUserId','coach_user_id','coachId','coach_id','trainerUserId','trainer_user_id'];
  const ownerValues=[row,row?.body].flatMap(record=>aliases.map(alias=>record?.[alias])).filter(value=>value!=null&&value!=='');
  const statuses=[row?.estado,row?.body?.status,row?.body?.estado].filter(value=>value!=null&&value!=='');
  const coherent=ownerValues.every(value=>id(value)===coachId)&&statuses.every(value=>statusKind(value)===kind)&&
   (row?.body?.id==null||id(row.body.id)===key);
  const start=overlapInstant(row,['startAt','start_at','startsAt','starts_at']);
  const end=overlapInstant(row,['endAt','end_at','endsAt','ends_at']);
  const valid=coherent&&start!==null&&end!==null&&end>start;
  // Only the identity, owner, status and timing participate. No private fields
  // are copied into the projection. Contradictory copies fail closed.
  const evidence=valid?{kind,start,end}:null;
  if(!byId.has(key))byId.set(key,evidence);
  else{
   const old=byId.get(key);
   if(!old||!evidence||old.kind!==kind||old.start!==start||old.end!==end)byId.set(key,null);
  }
 }
 return byId;
}
function coincidenceIntervals(byId,week){
 const events=new Map();
 for(const item of byId.values()){
  if(!item||item.kind==='proposed')continue;
  const start=Math.max(item.start,week.start),end=Math.min(item.end,week.end);
  if(start>=end)continue;
  events.set(start,(events.get(start)||0)+1);events.set(end,(events.get(end)||0)-1);
 }
 let active=0,previous=null;
 const overlaps=[];
 for(const time of [...events.keys()].sort((a,b)=>a-b)){
  if(active>=2&&previous!==null&&previous<time)overlaps.push([previous,time]);
  active+=events.get(time);previous=time;
 }
 return overlaps;
}
// Capacity is nominal recurring hours; occupancy is explicitly attributed
// agenda time, not a count of clients, not attendance or workload, not an
// assertion that all appointments were returned by the current projection.
export function buildCoachWeeklyCapacity({coachId,availability,appointments,now=new Date(),timeZone='America/Santiago'}={}){
 const week=coachCapacityWeek(now,timeZone);
 if(!id(coachId)||!week||!Array.isArray(availability)||!Array.isArray(appointments))return null;
 const own=availability.filter(row=>[row?.coachUserId,row?.coach_user_id].includes(coachId)&&row.active===true);
 const slots=own.map(row=>normalizeCoachAvailabilitySlot(row,coachId)).filter(Boolean).sort((a,b)=>((a.weekday+6)%7)-((b.weekday+6)%7)||a.startMinute-b.startMinute);
 const ownIds=new Set(own.map(row=>id(row.id)).filter(Boolean)),ownRows=new Set(own);
 const validSlots=slots.length===own.length&&new Set(slots.map(row=>id(row.id))).size===slots.length&&
 !availability.some(row=>ownIds.has(id(row?.id))&&!ownRows.has(row));
 const nominalDays=[1,2,3,4,5,6,0].map((weekday,index)=>{
  const items=slots.filter(row=>row.weekday===weekday);
  return {weekday,date:shiftDay(week.from,index),minutes:mergedLength(items.map(row=>[row.startMinute,row.endMinute])),slots:Object.freeze(items)};
 });
 const capacityMinutes=validSlots&&slots.length?nominalDays.reduce((sum,day)=>sum+day.minutes,0):null;
 const booked=[],completed=[],proposed=[];
 const coherent=coherentAppointments(appointments,coachId),seen=new Set();
 let unattributed=0,uncertain=0;
 for(const appointment of appointments){
  const owner=coachForAppointment(appointment);
  if(owner&&owner!==coachId)continue;
  const kind=statusKind(appointment?.status);
  if(kind==='cancelled')continue;
  const start=explicitInstant(appointment?.startAt??appointment?.start_at??appointment?.startsAt??appointment?.starts_at);
  const end=explicitInstant(appointment?.endAt??appointment?.end_at??appointment?.endsAt??appointment?.ends_at);
  if(start!==null&&end!==null&&end>start&&(end<=week.start||start>=week.end))continue;
  if(!kind||start===null||end===null||end<=start){uncertain++;continue;}
  if(!owner){unattributed++;continue;}
  const key=id(appointment?.id),verified=coherent.get(key);
  if(!verified){uncertain++;continue;}
  if(seen.has(key))continue;
  seen.add(key);
  const span=[Math.max(verified.start,week.start),Math.min(verified.end,week.end)];
  if(kind==='proposed')proposed.push(span);
  else{booked.push(span);if(kind==='completed')completed.push(span);}
 }
 const boundaries=new Map([[week.from,week.start],[week.until,week.end]]);
 const occupiedByDay=dailyAgendaMinutes(week,booked,boundaries);
 const completedByDay=dailyAgendaMinutes(week,completed,boundaries);
 const proposedByDay=dailyAgendaMinutes(week,proposed,boundaries);
 const overlaps=coincidenceIntervals(coherent,week);
 const overlapByDay=dailyAgendaMinutes(week,overlaps,boundaries);
 const occupiedIntervals=mergedIntervals(booked);
 const hasSchedule=capacityMinutes>0;
 const boundary=day=>{
  if(!boundaries.has(day))boundaries.set(day,civilBoundary(day,week.timeZone));
  return boundaries.get(day);
 };
 const days=nominalDays.map(day=>{
  const occupiedMinutes=occupiedByDay.get(day.date)||0;
  const completedMinutes=completedByDay.get(day.date)||0;
  const proposedMinutes=proposedByDay.get(day.date)||0;
  // On a clock-change day, a nominal wall-clock slot may not map uniquely
  // to elapsed time. Do not infer its intersections. Preserve occupied time.
  let insideScheduleMinutes=null,outsideScheduleMinutes=null,scheduleUnclassifiedMinutes=hasSchedule?0:null;
  if(hasSchedule){
   if(!occupiedMinutes){insideScheduleMinutes=0;outsideScheduleMinutes=0;}
   else if(!day.slots.length){insideScheduleMinutes=0;outsideScheduleMinutes=occupiedMinutes;}
   else{
    const start=boundary(day.date),end=boundary(shiftDay(day.date,1));
    if(end-start!==DAY)scheduleUnclassifiedMinutes=occupiedMinutes;
    else{
     const configured=mergedIntervals(day.slots.map(slot=>[start+slot.startMinute*60000,start+slot.endMinute*60000]));
     insideScheduleMinutes=intersectionLength(configured,occupiedIntervals)/60000;
     outsideScheduleMinutes=Math.max(0,occupiedMinutes-insideScheduleMinutes);
    }
   }
  }
  return Object.freeze({...day,occupiedMinutes,completedMinutes,proposedMinutes,insideScheduleMinutes,outsideScheduleMinutes,scheduleUnclassifiedMinutes,overlapMinutes:overlapByDay.get(day.date)||0,
   nominalExcessMinutes:validSlots&&day.minutes>0?Math.max(0,occupiedMinutes-day.minutes):null});
 });
 const occupiedMinutes=mergedLength(booked)/60000;
 const completedMinutes=mergedLength(completed)/60000;
 const proposedMinutes=mergedLength(proposed)/60000;
 const percent=capacityMinutes>0?Math.round(occupiedMinutes/capacityMinutes*100):null;
 return Object.freeze({week,days:Object.freeze(days),validSlots,capacityMinutes,occupiedMinutes,completedMinutes,proposedMinutes,
  insideScheduleMinutes:hasSchedule?days.reduce((n,d)=>n+(d.insideScheduleMinutes??0),0):null,
  outsideScheduleMinutes:hasSchedule?days.reduce((n,d)=>n+(d.outsideScheduleMinutes??0),0):null,
  scheduleUnclassifiedMinutes:hasSchedule?days.reduce((n,d)=>n+d.scheduleUnclassifiedMinutes,0):null,
  identifiedPercent:percent,overlapMinutes:mergedLength(overlaps)/60000,overlapDays:days.filter(day=>day.overlapMinutes>0).length,unattributed,uncertain,coverage:'visible-agenda-only'});
}
export function coachAvailabilityMinute(value,{end=false}={}){
 const m=/^(\d{2}):(\d{2})$/u.exec(String(value??'').trim());
 if(!m)return null;
 const h=Number(m[1]),minute=Number(m[2]);
 return minute<60&&(h<24||end&&h===24&&minute===0)?h*60+minute:null;
}
export function coachAvailabilityClock(value){
 return Number.isInteger(value)&&value>=0&&value<=1440?String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0'):'';
}
