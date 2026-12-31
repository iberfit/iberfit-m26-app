import {civilDateInTimeZone} from '../domain/civil-date.js';
import {freeActivityOwnerSummary} from './free-activity-history-sync.js';

// Derived exclusively from the already owner-validated, ephemeral preview.
// Calendar days in Santiago, including today; whole sessions assigned to start day.
// No inference about missing days, no cross-source sums, no activity prescription.
const dayMs=86400000;
const sports=new Set(['running','interval_running','walking','cycling','swimming','strength','hiit','mobility','other']);
const distanceSports=new Set(['running','interval_running','walking','cycling','swimming']);
const dayKey=t=>civilDateInTimeZone(new Date(t));
const dayIndex=key=>Date.parse(`${key}T00:00:00.000Z`)/dayMs;
const stamp=n=>new Date(n*dayMs).toISOString().slice(0,10);
const validRow=r=>r&&sports.has(r.sport)&&Number.isSafeInteger(r.start)&&Number.isSafeInteger(r.end)&&r.end>r.start&&r.start>=0;
export const SIGNATURE_ACTIVITY_PERIODS=Object.freeze([7,28,90,365]);
function validateWindowOptions(days,sport,offsetDays){
  if(!SIGNATURE_ACTIVITY_PERIODS.includes(days)||![0,days].includes(offsetDays)||sport!==''&&!sports.has(sport))throw Error('M26_SIGNATURE_ACTIVITY_WINDOW');
}
function prepareWindow(rows,now){
  if(!Array.isArray(rows)||rows.length>1040||!Number.isSafeInteger(now)||now<0)throw Error('M26_SIGNATURE_ACTIVITY_WINDOW');
  const today=dayIndex(dayKey(now));
  if(!Number.isFinite(today))throw Error('M26_SIGNATURE_ACTIVITY_DATE');
  const entries=rows.filter(r=>validRow(r)&&r.end<=now).map(r=>({row:r,day:dayIndex(dayKey(r.start))}));
  const own=entries.filter(e=>e.row.origin==='own'&&e.row.provider==='iberfit');
  // Sort a copy only. For each interval, a preceding overlap exists iff
  // maxPriorEnd > start; a following overlap exists iff next.start < end.
  // Equal endpoints are adjacent, not overlaps. This identifies every
  // ambiguous row (including nested intervals) before any window/sport filter.
  const ordered=[...own].sort((a,b)=>a.row.start-b.row.start);
  const ambiguous=new Set();let maxPriorEnd=-Infinity;
  for(let i=0;i<ordered.length;i++){
    const entry=ordered[i],{start,end}=entry.row;
    if(maxPriorEnd>start||(i+1<ordered.length&&ordered[i+1].row.start<end))ambiguous.add(entry);
    maxPriorEnd=Math.max(maxPriorEnd,end);
  }
  return {today,entries,own,ambiguous};
}
export function signatureActivityWindow(rows,{now,days=28,sport='',offsetDays=0}={}){
  validateWindowOptions(days,sport,offsetDays);
  return summarizeWindow(prepareWindow(rows,now),{days,sport,offsetDays});
}
function summarizeWindow({today,entries,own,ambiguous},{days,sport='',offsetDays=0}){
  const last=today-offsetDays,first=last-days+1;
  const inside=e=>e.day>=first&&e.day<=last&&(!sport||e.row.sport===sport);
  const visible=entries.filter(inside),included=own.filter(e=>inside(e)&&!ambiguous.has(e));
  // Long periods use bounded, contiguous date ranges; the final bucket may
  // be shorter. Every observation belongs to exactly one start-day bucket.
  const bucketDays=days===7?1:days===28?7:days===90?15:30;
  const buckets=Array.from({length:Math.ceil(days/bucketDays)},(_,i)=>({
    startDay:stamp(first+i*bucketDays),endDay:stamp(Math.min(last,first+(i+1)*bucketDays-1)),
    sessions:0,activeSeconds:0,knownActive:0}));
  const bySport=new Map(),activeDays=new Set();let knownActive=0,activeSeconds=0,distanceKnown=0,distanceEligible=0,partialDistance=0;
  for(const {row:r,day} of included){
    let s=bySport.get(r.sport);if(!s){s={sport:r.sport,sessions:0,activeSeconds:0,knownActive:0,distanceMeters:0,distanceKnown:0,distanceEligible:0,partialDistance:0};bySport.set(r.sport,s);}
    const b=buckets[Math.floor((day-first)/bucketDays)];s.sessions++;b.sessions++;activeDays.add(day);
    if(typeof r.activeSeconds==='number'&&Number.isFinite(r.activeSeconds)&&r.activeSeconds>=0&&r.activeSeconds<=(r.end-r.start)/1000+1){knownActive++;activeSeconds+=r.activeSeconds;s.knownActive++;s.activeSeconds+=r.activeSeconds;b.knownActive++;b.activeSeconds+=r.activeSeconds;}
    if(distanceSports.has(r.sport)){distanceEligible++;s.distanceEligible++;if(r.gpsPartial){partialDistance++;s.partialDistance++;}else if(typeof r.distanceMeters==='number'&&Number.isFinite(r.distanceMeters)&&r.distanceMeters>=0){distanceKnown++;s.distanceKnown++;s.distanceMeters+=r.distanceMeters;}}
  }
  return Object.freeze({startDay:stamp(first),endDay:stamp(last),days,rows:Object.freeze(visible.map(e=>e.row)),sessions:included.length,knownActive,activeSeconds:knownActive?activeSeconds:null,daysWithRecords:activeDays.size,
    excludedOverlaps:own.filter(e=>inside(e)&&ambiguous.has(e)).length,externalRecords:visible.filter(e=>e.row.origin!=='own'||e.row.provider!=='iberfit').length,
    distanceKnown,distanceEligible,partialDistance,coverage:'visible-records-only',
    buckets:Object.freeze(buckets.map(b=>Object.freeze({...b,activeSeconds:b.knownActive?b.activeSeconds:null}))),
    bySport:Object.freeze([...bySport.values()].sort((a,b)=>b.sessions-a.sessions||a.sport.localeCompare(b.sport)).map(s=>Object.freeze({...s,activeSeconds:s.knownActive?s.activeSeconds:null,distanceMeters:s.distanceKnown?s.distanceMeters:null})))});
}

// Averages are display-only, never an estimate when GPS is partial or time is
// unknown. Swimming uses 100 m, cycling km/h, walking/running min/km.
export function signatureActivityPace(row){
  if(!distanceSports.has(row?.sport)||row.gpsPartial||!Number.isFinite(row.distanceMeters)||row.distanceMeters<100||!Number.isFinite(row.activeSeconds)||row.activeSeconds<=0)return null;
  if(Number.isFinite(row.elapsedSeconds)&&(row.elapsedSeconds<=0||row.activeSeconds>row.elapsedSeconds+1))return null;
  if(Number.isFinite(row.start)&&Number.isFinite(row.end)&&(row.end<=row.start||row.activeSeconds>(row.end-row.start)/1000+1))return null;
  if(row.sport==='cycling')return Object.freeze({kind:'speed',value:row.distanceMeters/row.activeSeconds*3.6,unit:'km/h'});
  const swimming=row.sport==='swimming';return Object.freeze({kind:'pace',value:Math.round(row.activeSeconds/row.distanceMeters*(swimming?100:1000)),unit:swimming?'min/100 m':'min/km'});
}

// Real QA history adapter. All rows come from the already unlocked owner
// archive. Never truncate silently or include a different owner. No I/O.
function projectArchivedActivityRows(checkpoints,{identity,now}){
  if(!Array.isArray(checkpoints)||checkpoints.length>500||identity?.role!=='client'||!identity.ownerId||!identity.clientId)throw Error('M26_SIGNATURE_ARCHIVE_SCOPE');
  const ids=new Set(),rows=[];let omitted=0;
  for(const cp of checkpoints){
    const s=freeActivityOwnerSummary(cp,identity);
    if(ids.has(s.activityId))throw Error('M26_SIGNATURE_ARCHIVE_DUPLICATE');ids.add(s.activityId);
    const elapsed=s.endedAt-s.startedAt;
    if(elapsed<=0||s.endedAt>now||s.activeMs>elapsed+1000){omitted++;continue;}
    rows.push({origin:'own',provider:'iberfit',sport:s.sport,start:s.startedAt,end:s.endedAt,activeSeconds:s.activeMs/1000,distanceMeters:s.distanceMeters,gpsPartial:s.gpsPartial});
  }
  return {rows,omitted};
}
export function signatureArchivedActivityWindow(checkpoints,{identity,now,days=28}={}){
  const {rows,omitted}=projectArchivedActivityRows(checkpoints,{identity,now});
  return Object.freeze({...signatureActivityWindow(rows,{now,days}),omitted});
}
// Compare adjacent civil periods using the same validated snapshot and same
// observation cutoff. Never filter before detecting own-session overlaps.
// Current period includes today (possibly incomplete); no growth percentage
// or inference about unrecorded days is warranted.
export function signatureArchivedActivityComparison(checkpoints,{identity,now,days=28}={}){
  const {rows,omitted}=projectArchivedActivityRows(checkpoints,{identity,now});
  validateWindowOptions(days,'',0);
  const prepared=prepareWindow(rows,now);
  const current=summarizeWindow(prepared,{days});
  const previous=summarizeWindow(prepared,{days,offsetDays:days});
  return Object.freeze({current:Object.freeze({...current,omitted}),previous,coverage:'visible-records-only',currentDayIncomplete:true});
}
