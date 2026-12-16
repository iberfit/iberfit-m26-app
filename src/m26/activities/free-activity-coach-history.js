import {FREE_ACTIVITY_SPORTS} from './free-activity.js';

// Server-response contract ONLY. It does not confer access or read the client's
// local archive. The server must recheck current assignment, authenticated coach,
// and independent purpose-specific consent on every page before returning rows.
export const FREE_ACTIVITY_COACH_PURPOSE='coaching-free-activity-summary-v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=()=>{throw Error('M26_FREE_COACH_HISTORY_INVALID');};
const uuid=v=>typeof v==='string'&&UUID.test(v);
const rev=v=>Number.isInteger(v)&&v>=1&&v<=2147483647;
const time=v=>Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
function row(v){
  if(!exact(v,['activityId','origin','sport','endedAt','activeMs','distanceMeters','gpsPartial'])||!uuid(v.activityId)||v.origin!=='self-recorded'||!FREE_ACTIVITY_SPORTS.includes(v.sport)||!time(v.endedAt)||!Number.isSafeInteger(v.activeMs)||!num(v.activeMs,0,86400000)||
    !(v.distanceMeters===null||num(v.distanceMeters,0,3100000))||typeof v.gpsPartial!=='boolean'||(!['running','walking','cycling'].includes(v.sport)&&(v.distanceMeters!==null||v.gpsPartial)))fail();
  return Object.freeze({...v});
}
const after=(x,c)=>!c||x.endedAt<c.endedAt||(x.endedAt===c.endedAt&&x.activityId>c.activityId);
function validCursor(c){return c===null||exact(c,['endedAt','activityId'])&&time(c.endedAt)&&uuid(c.activityId);}
export function freeActivityCoachHistoryRequest({clientId,assignmentId,consentRevision,cursor=null,limit=10}={}){
  if(!uuid(clientId)||!uuid(assignmentId)||!rev(consentRevision)||!validCursor(cursor)||!Number.isInteger(limit)||limit<1||limit>10)fail();
  return Object.freeze({clientId,assignmentId,purpose:FREE_ACTIVITY_COACH_PURPOSE,consentRevision,cursor:cursor===null?null:Object.freeze({...cursor}),limit});
}
// Separate version for a bounded, server-derived overview. Do not silently
// accept v2 in an old reader or mistake a page subtotal for longitudinal data.
const OVERVIEW_MS=28*86400000;
function verifyOverview(value){
  if(!exact(value,['fromMs','toMs','sports'])||!time(value.fromMs)||!time(value.toMs)||value.toMs-value.fromMs!==OVERVIEW_MS||!Array.isArray(value.sports)||value.sports.length>FREE_ACTIVITY_SPORTS.length)fail();
  const seen=new Set();let count=0,activeMs=0;
  const sports=value.sports.map(x=>{if(!exact(x,['sport','count','activeMs'])||!FREE_ACTIVITY_SPORTS.includes(x.sport)||seen.has(x.sport)||!Number.isSafeInteger(x.count)||!num(x.count,1,1000000)||!Number.isSafeInteger(x.activeMs)||!num(x.activeMs,0,x.count*86400000))fail();seen.add(x.sport);count+=x.count;activeMs+=x.activeMs;return Object.freeze({...x});});
  if(count>1000000||!Number.isSafeInteger(activeMs))fail();
  return Object.freeze({fromMs:value.fromMs,toMs:value.toMs,sports:Object.freeze(sports),count,activeMs});
}
export function verifyFreeActivityCoachHistory(value,{request,coachId,includeOverview=false}={}){
  const req=freeActivityCoachHistoryRequest(request);
  if(!uuid(coachId)||!exact(value,['schema','coachId','clientId','assignmentId','purpose','consentRevision','rows','nextCursor',...(includeOverview?['overview']:[])])||value.schema!==`iberfit.free-activity.coach-summary-page.${includeOverview?'v2':'v1'}`||value.coachId!==coachId||value.clientId!==req.clientId||value.assignmentId!==req.assignmentId||value.purpose!==req.purpose||value.consentRevision!==req.consentRevision||!Array.isArray(value.rows)||value.rows.length>req.limit||!validCursor(value.nextCursor))fail();
  const rows=value.rows.map(row);const seen=new Set();let prior=req.cursor;
  for(const entry of rows){if(seen.has(entry.activityId)||!after(entry,prior))fail();seen.add(entry.activityId);prior=entry;}
  if(value.nextCursor!==null&&(!rows.length||rows.length!==req.limit||value.nextCursor.endedAt!==prior.endedAt||value.nextCursor.activityId!==prior.activityId))fail();
  const overview=includeOverview?(req.cursor===null?verifyOverview(value.overview):value.overview===null?null:fail()):null;
  return Object.freeze({rows:Object.freeze(rows),nextCursor:value.nextCursor===null?null:Object.freeze({...value.nextCursor}),...(includeOverview?{overview}:{})});
}
