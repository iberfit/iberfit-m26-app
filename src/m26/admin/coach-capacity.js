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
// Capacity is nominal recurring hours; occupancy is explicitly attributed
// agenda time, not a count of clients, not attendance or workload, not an
// assertion that all appointments were returned by the current projection.
export function buildCoachWeeklyCapacity({coachId,availability,appointments,now=new Date(),timeZone='America/Santiago'}={}){
 const week=coachCapacityWeek(now,timeZone);
 if(!id(coachId)||!week||!Array.isArray(availability)||!Array.isArray(appointments))return null;
 const own=availability.filter(row=>field(row,'coachUserId','coach_user_id')===coachId&&row.active===true);
 const slots=own.map(row=>normalizeCoachAvailabilitySlot(row,coachId)).filter(Boolean).sort((a,b)=>((a.weekday+6)%7)-((b.weekday+6)%7)||a.startMinute-b.startMinute);
 const validSlots=slots.length===own.length&&new Set(slots.map(row=>row.id)).size===slots.length;
 const nominalDays=[1,2,3,4,5,6,0].map((weekday,index)=>{
  const items=slots.filter(row=>row.weekday===weekday);
  return {weekday,date:shiftDay(week.from,index),minutes:mergedLength(items.map(row=>[row.startMinute,row.endMinute])),slots:Object.freeze(items)};
 });
 const capacityMinutes=validSlots&&slots.length?nominalDays.reduce((sum,day)=>sum+day.minutes,0):null;
 const booked=[],completed=[],proposed=[];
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
  const span=[Math.max(start,week.start),Math.min(end,week.end)];
  if(kind==='proposed')proposed.push(span);
  else{booked.push(span);if(kind==='completed')completed.push(span);}
 }
 const boundaries=new Map([[week.from,week.start],[week.until,week.end]]);
 const occupiedByDay=dailyAgendaMinutes(week,booked,boundaries);
 const completedByDay=dailyAgendaMinutes(week,completed,boundaries);
 const proposedByDay=dailyAgendaMinutes(week,proposed,boundaries);
 const days=nominalDays.map(day=>{
  const occupiedMinutes=occupiedByDay.get(day.date)||0;
  const completedMinutes=completedByDay.get(day.date)||0;
  const proposedMinutes=proposedByDay.get(day.date)||0;
  return Object.freeze({...day,occupiedMinutes,completedMinutes,proposedMinutes,
   nominalExcessMinutes:validSlots&&day.minutes>0?Math.max(0,occupiedMinutes-day.minutes):null});
 });
 const occupiedMinutes=mergedLength(booked)/60000;
 const completedMinutes=mergedLength(completed)/60000;
 const proposedMinutes=mergedLength(proposed)/60000;
 const percent=capacityMinutes>0?Math.round(occupiedMinutes/capacityMinutes*100):null;
 return Object.freeze({week,days:Object.freeze(days),validSlots,capacityMinutes,occupiedMinutes,completedMinutes,proposedMinutes,
  identifiedPercent:percent,unattributed,uncertain,coverage:'visible-agenda-only'});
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
