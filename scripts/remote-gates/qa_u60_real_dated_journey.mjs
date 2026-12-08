/**
 * U71: one QA-only authenticated Coach -> Client A -> Coach dated training
 * rehearsal using synthetic QA identities, canonically linked appointments.
 * First attempt is strictly read-only, second rerun may write only if an
 * immutable run/sha/owner/session proof is <=2h. No PROD, no service role.
 * All operations carry deterministic IDs to diagnose partial ACK/retry.
 */
import {createHash} from 'node:crypto';
import {releaseQaAuthSessions,runQaStageWithCleanup} from './release_qa_auth_sessions.mjs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {buildAppointmentCommand,buildConfirmAppointmentCommand,santiagoAppointmentInstant} from '../../src/m26/workflows/agenda-workflow.js';
import {executionResultForStep} from '../../src/m26/workflows/session-execution.js';
const QA='gjztkdwfmunnzhtvxrsu';
const BASE='https://'+QA+'.supabase.co';
const BRANCHES=new Set([
 'feat/u60-training360-r50-reconciled-20261104',
 'feat/iberfit-universal-360-one-release-20261106',
 'feat/iberfit-universal-launch-360-20261112',
 'canary/rc74-4',
 'feat/coach-a-verified-evidence-20261111',
 'feat/iberfit-m1-training-reliability-20261112',
 'feat/iberfit-real-training-360-20261114',
 'feat/real-training-360-one-release-20261117',
 'feat/m26-autonomous-dates-m44-one-prod-release-20261121',
]);
const branchFromRef=ref=>{
 const prefix='refs/heads/';
 const branch=String(ref||'').startsWith(prefix)?String(ref).slice(prefix.length):'';
 assert(BRANCHES.has(branch),'BRANCH_NOT_ALLOWLISTED');
 return branch;
};
// Two explicitly trusted QA U74 run sources: original signed feature lane
// and protected Canary after integration. U71, PR, manual and other workflows
// cannot opt into appointmentless writes even if the env flag is overridden.
export function authorizedAutonomousQaBranch(e,branch){
 return (branch==='feat/m26-autonomous-dates-m44-one-prod-release-20261121'||
  branch==='canary/rc74-4')&&
  e?.GITHUB_WORKFLOW==='IBERFIT U74 Real QA Dated Browser Write E2E'&&
  e?.GITHUB_EVENT_NAME==='push';
}
const REPO='iberfit/iberfit-m26-app';
const FILE='recovery/u71-qa-authenticated-workout/evidence.json';
const PREVIOUS='.tmp/u71-first/evidence.json';
const RENEWAL_PREVIOUS='.tmp/u71-renewal/evidence.json';
const RENEWAL_REASONS=new Set(['U71_CERTIFIED_SOURCE_DATES_OCCUPIED','U71_QA_NO_CONFLICT_FREE_SLOT']);
const U71_WORKFLOW='IBERFIT U71 Real QA Coach Client Coach Dated E2E';
// Exactly one additional read-only/write pair, on protected U71 pushes only.
export function authorizedU71Renewal(e,branch,mode){
 return branch==='canary/rc74-4'&&e?.GITHUB_EVENT_NAME==='push'&&
  e?.GITHUB_WORKFLOW===U71_WORKFLOW&&e?.M26_QA_U74_AUTONOMOUS_NO_APPOINTMENT==='false'&&
  ((e.GITHUB_RUN_ATTEMPT==='3'&&mode==='preflight')||
   (e.GITHUB_RUN_ATTEMPT==='4'&&mode==='apply'));
}
export function u71RenewableFailure(reason){
 return RENEWAL_REASONS.has(reason);
}
export function validateU71RenewalProof(proof,{sha,runId}={}){
 return Boolean(proof?.schema==='iberfit.u71.qa-preflight-renewal.v1'&&
  proof.project==='QA'&&proof.sha===sha&&proof.runId===runId&&
  proof.attempt===2&&proof.stage==='apply'&&
  proof.status==='NO_MUTATION_RENEWAL_REQUIRED'&&proof.writesApplied===false&&
  proof.mutationAttempted===false&&proof.authCleanupVerified===true&&
  proof.prodTouched===false&&proof.appointmentless===false&&
  u71RenewableFailure(proof.reason));
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hash=value=>createHash('sha256').update(String(value)).digest('hex');
function assert(v,code){if(!v)throw Error('U71_'+code);}
export function derivedUuid(run,label){
 const h=hash(String(run)+':u71:'+String(label));
 return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
}
export function chileanClock(now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Santiago',
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  .formatToParts(now).filter(v=>v.type!=='literal').map(v=>[v.type,v.value]));
 const day=[parts.year,parts.month,parts.day].join('-');
 const minute=Number(parts.hour)*60+Number(parts.minute);
 return {day,minute};
}
export function dayOffset(day,n){
 const dt=new Date(day+'T12:00:00Z');dt.setUTCDate(dt.getUTCDate()+n);
 return dt.toISOString().slice(0,10);
}
// Keep current-day server candidate authorization, but choose a valid
// next-day QA appointment if the 25-minute lead passes midnight Santiago.
export function u71PlanningDays({day,minute}={}){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(String(day))&&
  Number.isInteger(minute)&&minute>=0&&minute<1440,'PLANNING_CLOCK_INVALID');
 const rollover=Math.ceil((minute+25)/5)*5>=1440;
 const today=rollover?dayOffset(day,1):day;
 return Object.freeze({candidateDay:day,today,future:dayOffset(today,7),rollover});
}
export function sameClientCalendar(response,owner){
 // Never certify a supposedly empty calendar from a truncated first page:
 // the same QA identities legitimately retain training history.
 const body=response?.body;
 return response?.status===200&&body?.kind==='calendar'
  &&body.hasMore!==true
  &&Number.isSafeInteger(body.count)&&body.count===body.occurrences?.length
  &&Array.isArray(body.occurrences)
  &&body.occurrences.every(o=>o.clientId===owner
    &&!/publishedSnapshot|requestHash|coachPrivateNote|prescriptionSnapshot/.test(JSON.stringify(o)));
}
/**
 * Candidate selection never retires, cancels or reuses an existing QA date.
 * Keep the deterministic source order; only skip a prescription which already
 * owns an occurrence on either requested day (including cancelled dates).
 * Called after authenticated, complete calendar readback.
 */
export function firstAvailableDatedCandidate(candidates,calendar,today,future){
 assert(Array.isArray(candidates)&&Array.isArray(calendar)
   &&/^\d{4}-\d{2}-\d{2}$/.test(String(today))
   &&/^\d{4}-\d{2}-\d{2}$/.test(String(future))
   &&today!==future,'CANDIDATE_READ_INVALID');
 const reserved=new Set();
 for(const row of calendar){
  assert(row&&typeof row==='object'&&!Array.isArray(row)
    &&typeof row.localDate==='string'&&typeof row.sessionId==='string'
    &&UUID.test(row.sessionId),'CANDIDATE_CALENDAR_INVALID');
  if(row.localDate===today||row.localDate===future)
    reserved.add(row.sessionId);
 }
 return candidates.find(row=>row&&UUID.test(row.id)&&!reserved.has(row.id))||null;
}
// Stage two must reuse the immutable synthetic prescription certified by the
// signed read-only first attempt. Never silently switch to a different source.
export function selectCertifiedDatedCandidate(candidates,calendar,today,future,certified=null){
 if(!certified)return firstAvailableDatedCandidate(candidates,calendar,today,future);
 assert(UUID.test(certified.candidateId)&&
  Number.isSafeInteger(certified.candidateRevision)&&certified.candidateRevision>=1,
  'CERTIFIED_SOURCE_INVALID');
 const selected=candidates.find(row=>row.id===certified.candidateId&&
  row.revision===certified.candidateRevision);
 assert(selected,'CERTIFIED_SOURCE_REVISION_CHANGED');
 assert(firstAvailableDatedCandidate([selected],calendar,today,future),
  'CERTIFIED_SOURCE_DATES_OCCUPIED');
 return selected;
}
export function denied(x){
 return [401,403,404].includes(x?.status)||
  (x?.status===200&&['rejected','conflict'].includes(x.body?.kind)
  &&/DENIED|FORBIDDEN|ACCESS|ROLE|OWNER|NOT_FOUND|NOT_ALLOWED/.test(x.body?.reason||''));
}
// This QA-only reader returns ONLY bounded, owner-scoped test metadata.
// It cannot replace real app bootstrap, nor provide a Client UI bypass.
// Reject unexpected keys, other owners, wrong date, duplicates and raw bodies.
export function validatedDatedCandidates(raw,owner,day){
 assert(raw&&typeof raw==='object'&&!Array.isArray(raw)
   &&Object.keys(raw).sort((a,b)=>a.localeCompare(b)).join(',')==='candidates,clientId,count,day,project,schema'
   &&raw.schema==='iberfit.u71.qa.dated-candidates.v1'
   &&raw.project==='QA'&&raw.clientId===owner&&raw.day===day
   &&UUID.test(owner)
   &&Array.isArray(raw.candidates)&&raw.candidates.length<=50
   &&Number.isSafeInteger(raw.count)&&raw.count===raw.candidates.length,
   'BOUNDED_CANDIDATE_RESPONSE_INVALID');
 const seen=new Set();
 for(const item of raw.candidates){
  assert(item&&typeof item==='object'&&!Array.isArray(item)
   &&Object.keys(item).sort((a,b)=>a.localeCompare(b)).join(',')==='clientId,cycleId,duration,id,revision,sets'
   &&UUID.test(item.id)&&UUID.test(item.cycleId)
   &&item.clientId===owner
   &&Number.isSafeInteger(item.revision)&&item.revision>=1
   &&Number.isFinite(item.duration)&&item.duration>=10&&item.duration<=240
   &&Number.isSafeInteger(item.sets)&&item.sets>=1&&item.sets<=15
   &&!seen.has(item.id),'BOUNDED_CANDIDATE_SCOPE_INVALID');
  seen.add(item.id);
 }
 return Object.freeze([...raw.candidates].sort((a,b)=>a.id.localeCompare(b.id))
  .map(item=>Object.freeze({...item})));
}
/**
 * U71 exact-sha, same-owner appointment collision avoidance.
 * Only picks among future <=55-minute Santiago slots; no rounding across DST.
 * Missing schedule coverage/fully occupied window aborts BEFORE any write.
 */
export function chooseUnoccupiedDatedSlot({
 today,future,duration,clockMinute,calendar,fixedTime=null,clockDay=today,nowMs=Date.now(),preferLatest=false
}={}){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(String(today))&&
  /^\d{4}-\d{2}-\d{2}$/.test(String(future))&&
  Array.isArray(calendar)&&calendar.length<=200&&
  Number.isInteger(clockMinute)&&clockMinute>=0&&clockMinute<1440&&
  (clockDay===today||dayOffset(clockDay,1)===today)&&
  Number.isFinite(duration)&&duration>=10&&duration<=240&&
  Number.isFinite(nowMs),'QA_SLOT_INPUT_INVALID');
 const nextDayOffset=clockDay===today?0:1440;
 const from=fixedTime
  ?Number(fixedTime.slice(0,2))*60+Number(fixedTime.slice(3,5))
  :Math.ceil((clockMinute+25)/5)*5-nextDayOffset;
 assert(!fixedTime||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fixedTime),
  'QA_SLOT_CERTIFIED_TIME_INVALID');
 const deadline=fixedTime?from:Math.min(1439,clockMinute+55-nextDayOffset);
 const busy=calendar.filter(row=>row.status!=='cancelada'&&
  (row.startsAt!=null||row.endsAt!=null)).map(row=>{
  const a=Date.parse(String(row.startsAt||'')),
        b=Date.parse(String(row.endsAt||''));
  assert(Number.isFinite(a)&&Number.isFinite(b)&&b>a,
   'QA_CALENDAR_INCOMPLETE_FOR_SLOT');
  return [a,b];
 });
 // Maximize the operator/queue window without changing the existing bounds.
 const step=preferLatest&&!fixedTime?-5:5;
 const begin=step<0?from+5*Math.floor((deadline-from)/5):from;
 for(let n=begin;n>=from&&n<=deadline&&n<1440;n+=step){
  const time=String(Math.floor(n/60)).padStart(2,'0')+':'+
   String(n%60).padStart(2,'0');
  let start1,start2;
  try{
   start1=santiagoAppointmentInstant(today+'T'+time);
   start2=santiagoAppointmentInstant(future+'T'+time);
  }catch{continue;}
  const a=Date.parse(start1),b=Date.parse(start2),width=duration*60000;
  if(a<=nowMs||a-nowMs>=3600000)continue;
  if(busy.some(([x,y])=>(a<y&&a+width>x)||(b<y&&b+width>x)))continue;
  return Object.freeze({time,start1,start2,
   end1:new Date(a+width).toISOString(),end2:new Date(b+width).toISOString()});
 }
 throw Error('U71_QA_NO_CONFLICT_FREE_SLOT');
}

// U74 appointmentless QA dates do not have a current-day appointment time.
// A fixed localTime belongs ONLY to the second date, seven days later.
// Signing the same day and future local time stays stable through shared QA
// queues, while any change of Santiago calendar day fails closed. Never
// use this helper for appointment-linked U71 or a production release.
export function chooseAppointmentlessDateOnlyQaSlot({today,future,duration,
 clockDay=today,fixedTime=null}={}){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(String(today))&&
  /^\d{4}-\d{2}-\d{2}$/.test(String(future))&&
  today===clockDay&&future===dayOffset(today,7)&&
  Number.isSafeInteger(duration)&&duration>=10&&duration<=240&&
  (fixedTime===null||fixedTime==='12:00'),'U74_DATE_ONLY_SLOT_INVALID');
 const time='12:00';
 const start1=santiagoAppointmentInstant(today+'T'+time);
 const start2=santiagoAppointmentInstant(future+'T'+time);
 const a=Date.parse(start1),b=Date.parse(start2);
 assert(Number.isFinite(a)&&Number.isFinite(b)&&b>a,'U74_DATE_ONLY_TIMESTAMP_INVALID');
 return Object.freeze({time,start1,start2,
  end1:new Date(a+duration*60000).toISOString(),
  end2:new Date(b+duration*60000).toISOString()});
}

// Deterministic QA-only payload for the genuine no-appointment product path.
// The time in the signed U74 evidence is an internal immutable proof marker;
// it is NEVER an occurrence time or booking. Timed U71 remains unchanged.
export function buildQaAutonomousDateOnlyPair(today,future){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(String(today))&&
  /^\d{4}-\d{2}-\d{2}$/.test(String(future))&&
  future===dayOffset(today,7),'U74_DATE_ONLY_PAIR_INVALID');
 return Object.freeze([
  Object.freeze({localDate:today}),Object.freeze({localDate:future}),
 ]);
}

function context(mode){
 const e=process.env;
 for(const name of ['M26_QA_ONLY','M26_PROJECT_REF','M26_SUPABASE_URL','M26_SUPABASE_PUBLISHABLE_KEY',
  'M26_QA_COACH_EMAIL','M26_QA_COACH_PASSWORD','M26_QA_CLIENT_A_EMAIL',
  'M26_QA_CLIENT_A_PASSWORD','M26_QA_CLIENT_B_EMAIL','M26_QA_CLIENT_B_PASSWORD',
  'GITHUB_SHA','GITHUB_RUN_ID','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_RUN_ATTEMPT','GH_TOKEN'])
   assert(e[name],'ENV_MISSING_'+name);
 assert(e.M26_QA_ONLY==='true'&&e.M26_PROJECT_REF===QA
  &&new URL(e.M26_SUPABASE_URL).origin===BASE,'NOT_QA');
 const branch=branchFromRef(e.GITHUB_REF);
 const autonomous=e.M26_QA_U74_AUTONOMOUS_NO_APPOINTMENT==='true';
 assert(e.M26_QA_U74_AUTONOMOUS_NO_APPOINTMENT==='true'||e.M26_QA_U74_AUTONOMOUS_NO_APPOINTMENT==='false','MODE_EXPLICIT_REQUIRED');
 assert(!autonomous||authorizedAutonomousQaBranch(e,branch),'AUTONOMOUS_BRANCH_DENIED');
 assert(e.GITHUB_REPOSITORY===REPO
  &&UUID.test(derivedUuid(e.GITHUB_RUN_ID,'check')),'INVALID_RUN_CONTEXT');
 assert(/^[a-f0-9]{40}$/.test(e.GITHUB_SHA),'INVALID_SHA');
 assert((['preflight','preflight-browser'].includes(mode)&&e.GITHUB_RUN_ATTEMPT==='1')
  ||(['apply','prepare-browser','verify-browser'].includes(mode)&&e.GITHUB_RUN_ATTEMPT==='2')
  ||authorizedU71Renewal(e,branch,mode),
  'NON_EXPLICIT_ATTEMPT');
 const key=e.M26_SUPABASE_PUBLISHABLE_KEY;
 assert(key.length>20&&!/service.?role|sb_secret/i.test(key),'PRIVILEGED_KEY_DENIED');
 return {e,key,branch,autonomous,sessions:[],attempt:Number(e.GITHUB_RUN_ATTEMPT),renewalFailure:null,authCleanupVerified:false};
}
async function currentSha(ctx){
 const res=await fetch('https://api.github.com/repos/'+REPO+'/git/ref/heads/'+
  encodeURIComponent(ctx.branch),{
  headers:{Authorization:'Bearer '+ctx.e.GH_TOKEN,Accept:'application/vnd.github+json'},
  signal:AbortSignal.timeout(10000)});
 assert(res.ok,'HEAD_READ_UNAVAILABLE');
 const x=await res.json();
 assert(x.object?.sha===ctx.e.GITHUB_SHA,'BRANCH_HEAD_MOVED');
}
async function http(ctx,path,body={},jwt=null,method='POST'){
 const u=new URL(path,BASE);
 assert(u.origin===BASE&&u.username===''&&u.password==='','HTTP_QA_TARGET');
 const headers={apikey:ctx.key,origin:'https://m26-canary.iberfit.cl'};
 if(jwt)headers.authorization='Bearer '+jwt;
 if(method==='POST')headers['content-type']='application/json';
 // Timeouts on IDENTITY/READ calls are not evidence of a missing or bad
 // authorization. Extend only the single bounded read; NEVER retry commands.
 const readOnly=method==='GET'||path.startsWith('/auth/v1/token?')
  ||(path.startsWith('/rest/v1/rpc/')&&(
    path.includes('iberfit_current_role_v26')||
    path.includes('iberfit_client_id')||
    path.includes('iberfit_environment')||
    path.includes('iberfit_u71_dated_candidates_qa_v1')||
    path.includes('iberfit_occurrence_detail_v1')||
    (path.includes('iberfit_occurrence_api_u60_v1')&&
      ['CALENDARIO','DETALLE'].includes(body.p_action))
  ));
 const routeLabel=path.startsWith('/auth/v1/token')?'HOSTED_AUTH'
  :path.includes('iberfit_u71_dated_candidates_qa_v1')?'BOUNDED_CANDIDATES'
  :path.includes('iberfit_occurrence_api_u60_v1')?'OWNER_U60'
  :path.includes('iberfit_current_role_v26')?'ROLE'
  :path.includes('iberfit_client_id')?'OWNER'
  :path.includes('iberfit_environment')?'ENVIRONMENT':'OTHER';
 try{
  const res=await fetch(u,{method,headers,redirect:'error',
   signal:AbortSignal.timeout(readOnly?26000:18000),
   ...(method==='POST'?{body:JSON.stringify(body)}:{})});
  return {status:res.status,body:await res.json().catch(()=>null)};
 }catch(error){
  if(error?.name==='TimeoutError'||error?.name==='AbortError')
   throw Error('QA_HTTP_'+routeLabel+'_'+(readOnly?'READ':'WRITE')+'_TIMEOUT');
  throw error;
 }
}
// A QA Hosted Auth HTTP 522 is a gateway timeout, never a credential rejection.
// Only password login may make one delayed retry; never repeat a business write.
export async function boundedHostedAuth522Recovery(request,wait=async()=>new Promise(resolve=>setTimeout(resolve,1500))){
 const first=await request();
 if(first.status!==522)return first;
 await wait();
 return request();
}
async function login(ctx,email,password){
 const r=await boundedHostedAuth522Recovery(()=>http(ctx,'/auth/v1/token?grant_type=password',{email,password}));
 assert(r.status===200&&typeof r.body?.access_token==='string','AUTHENTICATION_HTTP_'+r.status);
 const actualEmail=String(r.body?.user?.email||'').trim().toLowerCase();
 const token=r.body.access_token;
 assert(actualEmail===String(email).trim().toLowerCase()
   &&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)
   &&token.length>=100&&token.length<=16384,'QA_AUTH_FIXTURE_IDENTITY_MISMATCH');
 ctx.sessions.push({email:actualEmail,token});
 return {jwt:token,actor:r.body.user?.id};
}
const rpc=(ctx,jwt,name,params)=>http(ctx,'/rest/v1/rpc/'+name,params,jwt);
const u60=(ctx,jwt,action,payload)=>rpc(ctx,jwt,'iberfit_occurrence_api_u60_v1',{p_action:action,p_payload:payload});
// PostgREST may reject a freshly issued Auth JWT as PGRST303 due to clock
// skew (Supabase KB 2026-11-06, fixed upstream in PostgREST >=14.18).
// Do not generalize this to authorization denial or any business writes.
export function isFutureIssuedJwtClockSkew(response){
 return response?.status===401
  &&response?.body?.code==='PGRST303'
  &&/^JWT issued at future\.?$/i.test(String(response?.body?.message||'').trim());
}
export async function boundedReadOnlyJwtClockSkewRecovery(request,wait=async()=>new Promise(
 resolve=>setTimeout(resolve,2500)
)){
 const first=await request();
 if(!isFutureIssuedJwtClockSkew(first))return first;
 await wait();
 return request(); // Exactly one additional READ-ONLY attempt with unchanged JWT.
}
// One additional attempt at most for an explicitly allowlisted identity read.
// Do not stack retry policies: a 522 followed by JWT skew still fails closed.
export async function boundedQaIdentityReadRecovery(request,wait=async()=>new Promise(resolve=>setTimeout(resolve,2500))){
 const first=await request();
 if(first?.status!==522&&!isFutureIssuedJwtClockSkew(first))return first;
 await wait();
 return request();
}
const READ_ONLY_IDENTITY_RPCS=new Set([
 'iberfit_current_role_v26','iberfit_client_id',
 'iberfit_environment','iberfit_u71_dated_candidates_qa_v1',
]);
async function value(ctx,jwt,name,params={}){
 assert(READ_ONLY_IDENTITY_RPCS.has(name),'NON_IDENTITY_READ_BLOCKED');
 const r=await boundedQaIdentityReadRecovery(()=>rpc(ctx,jwt,name,params));
 assert(r.status===200,'IDENTITY_RPC_'+name.toUpperCase()+'_'+r.status);
 return r.body;
}
// Fully owner-scoped cursor pagination. Never mistake a truncated first page
// for the client's complete booked dates. Strict cap protects Supabase Free.
export function boundedQaCalendarPage(response,owner){
 const b=response?.body,rows=b?.occurrences;
 if(response?.status!==200||b?.kind!=='calendar'||b.clientId!==owner||
    !Array.isArray(rows)||!Number.isSafeInteger(b.count)||
    b.count!==rows.length||b.count>50||typeof b.hasMore!=='boolean'||
    rows.some(o=>o?.clientId!==owner||!UUID.test(o.id)||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(o.localDate||''))||
      /publishedSnapshot|requestHash|coachPrivateNote|prescriptionSnapshot/.test(JSON.stringify(o))))
   return false;
 const last=rows.at(-1);
 return b.hasMore
   ? Boolean(last&&b.nextCursor?.localDate===last.localDate&&b.nextCursor?.id===last.id)
   : b.nextCursor==null;
}
async function checkedCalendar(ctx,jwt,owner,start,end){
 const combined=[];let cursor=null;let previous='';
 for(let page=0;page<4;page++){
  const payload={clientId:owner,startDate:start,endDate:end,limit:50,
   ...(cursor?{afterDate:cursor.localDate,afterId:cursor.id}:{})};
  const r=await u60(ctx,jwt,'CALENDARIO',payload);
  assert(boundedQaCalendarPage(r,owner),'CALENDAR_SCOPE_HTTP_'+r.status);
  for(const row of r.body.occurrences){
   const order=row.localDate+'/'+row.id;
   assert(order>previous,'CALENDAR_CURSOR_ORDER_DRIFT');
   previous=order;combined.push(row);
  }
  if(!r.body.hasMore)return combined;
  cursor=r.body.nextCursor;
 }
 throw Error('U71_QA_CALENDAR_PAGE_BUDGET_EXCEEDED');
}
async function save(proof){
 await mkdir('recovery/u71-qa-authenticated-workout',{recursive:true});
 await writeFile(FILE,JSON.stringify(proof,null,2)+'\n',{mode:0o600});
}
async function readbackAppointment(ctx,coachJwt,id,owner,sessionId,status){
 const path='/rest/v1/appointments?select=id,client_id,session_id,status,revision,start_at,end_at&id=eq.'+encodeURIComponent(id);
 const r=await http(ctx,path,{},coachJwt,'GET');
 assert(r.status===200&&Array.isArray(r.body)&&r.body.length===1,'APPOINTMENT_READBACK_HTTP_'+r.status);
 const row=r.body[0];
 assert(row.id===id&&row.client_id===owner&&row.session_id===sessionId
  &&row.status===status&&Number.isInteger(Number(row.revision)),'APPOINTMENT_SCOPE_DRIFT');
 return row;
}
async function canonical(ctx,coachJwt,command){
 const pre=await rpc(ctx,coachJwt,'iberfit_command_preflight_v26',{p_command:command});
 assert(pre.status===200&&pre.body?.kind==='ack','COACH_PREFLIGHT_NOT_ACK_'+pre.status);
 return pre.body;
}
async function authenticatedStage(ctx,certified=null){
 const e=ctx.e;
 // Avoid three simultaneous Hosted Auth requests on the constrained QA Free tier.
 const coach=await login(ctx,e.M26_QA_COACH_EMAIL,e.M26_QA_COACH_PASSWORD);
 const a=await login(ctx,e.M26_QA_CLIENT_A_EMAIL,e.M26_QA_CLIENT_A_PASSWORD);
 const b=await login(ctx,e.M26_QA_CLIENT_B_EMAIL,e.M26_QA_CLIENT_B_PASSWORD);
 assert(new Set([coach.actor,a.actor,b.actor]).size===3,'ACTORS_NOT_SEPARATE');
 // Avoid a seven-RPC burst immediately after the three password logins.
 // Same reads, same authorization, sequential fail-closed validation.
 const roleCoach=await value(ctx,coach.jwt,'iberfit_current_role_v26');
 const roleA=await value(ctx,a.jwt,'iberfit_current_role_v26');
 const roleB=await value(ctx,b.jwt,'iberfit_current_role_v26');
 const clientA=await value(ctx,a.jwt,'iberfit_client_id');
 const clientB=await value(ctx,b.jwt,'iberfit_client_id');
 const environment=await value(ctx,a.jwt,'iberfit_environment');
 const raw=await value(ctx,a.jwt,'iberfit_u71_dated_candidates_qa_v1');
 assert(roleCoach==='coach'&&['client','cliente'].includes(roleA)
  &&['client','cliente'].includes(roleB),'ROLE_MISMATCH');
 assert(UUID.test(clientA)&&UUID.test(clientB)&&clientA!==clientB,'CLIENT_OWNERS');
 assert(environment?.environment==='QA'&&environment.realDataAllowed===false
  &&environment.productionBlocked===true,'ENV_ISOLATION');
 const clock=chileanClock();
 const {candidateDay,today,future}=ctx.autonomous
  ?{candidateDay:clock.day,today:clock.day,future:dayOffset(clock.day,7)}
  :u71PlanningDays(clock);
 const candidates=validatedDatedCandidates(raw,clientA,candidateDay);
 assert(candidates.length>0,'NO_SUITABLE_SYNTHETIC_PRESCRIPTION');
 // The exact available slot is selected from the complete authorised dated
 // calendar after a candidate prescription is chosen; no time conflicts.
 const foreignCandidates=await rpc(ctx,b.jwt,'iberfit_u71_dated_candidates_qa_v1',{});
 assert(denied(foreignCandidates),'CANDIDATE_CROSS_CLIENT_EXPOSED');
 const old=await checkedCalendar(ctx,coach.jwt,clientA,today,future);
 // A real QA portfolio legitimately contains prior dates from other plans.
 // Never erase them or require an empty calendar. Reserve only the TWO
 // intended dates for the chosen prescription, and never start if an
 // unrelated workout is already active for this Client.
 assert(!old.some(row=>row.status==='en_curso'),'QA_CLIENT_ACTIVE_EXECUTION');
 const chosen=selectCertifiedDatedCandidate(candidates,old,today,future,certified);
 assert(chosen,'QA_FIXTURE_SOURCE_DATES_NOT_CLEAN');
 // Appointmentless U74 signs today's DATE and next week's noon, not
 // an artificial 25-minute current-day appointment which can expire in QA.
 const {time,start1,start2,end1,end2}=ctx.autonomous
  ?chooseAppointmentlessDateOnlyQaSlot({today,future,duration:chosen.duration,
    clockDay:clock.day,fixedTime:certified?.localTime||null})
  :chooseUnoccupiedDatedSlot({today,future,duration:chosen.duration,
    clockMinute:clock.minute,clockDay:clock.day,
    calendar:ctx.autonomous?[]:old,fixedTime:certified?.localTime||null,
    preferLatest:!certified});
 const foreign=await u60(ctx,b.jwt,'CALENDARIO',{clientId:clientA,startDate:today,endDate:future,limit:2});
 assert(denied(foreign),'CROSS_CLIENT_SCOPE_BROKEN');
 const appointments=[{date:today,startAt:start1,endAt:end1},{date:future,startAt:start2,endAt:end2}];
 const commands=appointments.map((slot,i)=>{
  const base=buildAppointmentCommand({clientId:clientA,sessionId:chosen.id,
    title:'IBERFIT U71 QA synthetic verified',modality:'guiada_en_app',
    startAt:slot.startAt,endAt:slot.endAt},0);
  return {...base,entityId:derivedUuid(e.GITHUB_RUN_ID,'appointment-'+i),
    operationId:derivedUuid(e.GITHUB_RUN_ID,'appointment-create-'+i)};
 });
 if(!ctx.autonomous)for(const cmd of commands)await canonical(ctx,coach.jwt,cmd);
 const fingerprint=hash(clientA+':'+chosen.id+':'+chosen.revision+':'+today+':'+future+':'+time);
 return {ctx,coach,a,b,clientA,clientB,chosen,appointments,commands,today,future,time,fingerprint};
}
// Bind the browser proof to the actual published prescription of EACH date.
 // Hash only: no raw prescription or client feedback is written to artifacts.
function canonicalU74(value){
 if(Array.isArray(value))return value.map(canonicalU74);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort((a,b)=>a<b?-1:a>b?1:0).map(key=>[key,canonicalU74(value[key])]));
 return value;
}
export function u74PrescriptionFingerprint(snapshot,clientId,sessionId){
 assert(snapshot?.clientId===clientId&&snapshot?.sessionId===sessionId
   &&Array.isArray(snapshot.queue)&&snapshot.queue.length>0
   &&Array.isArray(snapshot.blocks)&&snapshot.blocks.length>0,'UI_PRESCRIPTION_SCOPE_INVALID');
 return hash(JSON.stringify(canonicalU74({clientId,sessionId,queue:snapshot.queue,blocks:snapshot.blocks})));
}
export function verifyU74DatedReadback(first,future,fixture){
 const f=fixture;
 const scoped=(d,id,date)=>d?.kind==='private-occurrence'&&d.occurrence?.id===id
   &&d.occurrence.clientId===f.clientId&&d.occurrence.sessionId===f.sessionId
   &&d.occurrence.localDate===date&&(!f.appointmentless||d.occurrence.appointmentId===null);
 assert(scoped(first,f.occurrenceId,f.localDate)&&scoped(future,f.futureOccurrenceId,f.futureDate),'UI_READBACK_SCOPE_INVALID');
 assert(/^[0-9a-f]{64}$/.test(f.firstPrescriptionHash)&&/^[0-9a-f]{64}$/.test(f.futurePrescriptionHash)
   &&u74PrescriptionFingerprint(first.prescriptionSnapshot,f.clientId,f.sessionId)===f.firstPrescriptionHash
   &&u74PrescriptionFingerprint(future.prescriptionSnapshot,f.clientId,f.sessionId)===f.futurePrescriptionHash,'UI_PRESCRIPTION_CHANGED');
 const e=first.executionBody;
 assert(first.occurrence.status==='completada'&&e?.status==='completada'
   &&UUID.test(e.id)&&e.id===first.occurrence.executionId&&e.clientId===f.clientId
   &&e.sessionId===f.sessionId&&e.occurrenceId===f.occurrenceId
   &&u74PrescriptionFingerprint(e.sourceSnapshot,f.clientId,f.sessionId)===f.firstPrescriptionHash,'UI_EXECUTION_LINEAGE_CHANGED');
 assert(e.results&&typeof e.results==='object'&&!Array.isArray(e.results)
   &&Object.keys(e.results).length===f.stepsExpected
   &&Object.values(e.results).every(row=>row&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length>0)
   &&e.skippedSets&&typeof e.skippedSets==='object'&&!Array.isArray(e.skippedSets)&&Object.keys(e.skippedSets).length===0,'UI_EXECUTION_RESULTS_INVALID');
 // Equal counts alone do not prove that the actual prescribed sets were
 // persisted. Resolve each position through the same domain reader as the
 // player, including repeated exercises in different blocks.
 const queue=first.prescriptionSnapshot.queue;
 const resolved=new Set();
 for(const item of queue){
  const sets=Number(item?.sets);
  assert(typeof item?.exerciseId==='string'&&item.exerciseId.length>0
   &&Number.isSafeInteger(sets)&&sets>=1&&sets<=40,'UI_EXECUTION_QUEUE_INVALID');
  for(let setNumber=1;setNumber<=sets;setNumber++){
   const row=executionResultForStep({queue,results:e.results},item,setNumber);
   assert(row&&row.exerciseId===item.exerciseId&&row.setNumber===setNumber
    &&!resolved.has(row),'UI_EXECUTION_SET_IDENTITY_INVALID');
   resolved.add(row);
   assert(resolved.size<=f.stepsExpected,'UI_EXECUTION_SET_IDENTITY_INVALID');
  }
 }
 assert(resolved.size===f.stepsExpected,'UI_EXECUTION_SET_IDENTITY_INVALID');
 assert(e.feedback?.sessionRpe===7&&e.feedback?.comment==='IBERFIT U74 QA ejecución real sintética','UI_FINAL_FEEDBACK_NOT_PERSISTED');
 assert(future.occurrence.status==='confirmada'&&future.occurrence.revision===f.futureRevision
   &&future.occurrence.executionId===null&&future.executionBody===null,'UI_FUTURE_EXECUTION_CHANGED');
 return true;
}

export function verifyU74OwnerCoachReadback(owner,coach,fixture){
 const f=fixture;
 verifyU74DatedReadback(owner.first,owner.future,f);
 verifyU74DatedReadback(coach.first,coach.future,f);
 assert([owner.first.executionBody.revision,coach.first.executionBody.revision]
   .every(rev=>Number.isSafeInteger(rev)&&rev>=1),'UI_EXECUTION_REVISION_INVALID');
 // Compare only the shared execution contract, never private role-specific fields.
 const evidence=d=>({id:d.executionBody.id,revision:d.executionBody.revision,
   results:d.executionBody.results,skippedSets:d.executionBody.skippedSets,
   sessionRpe:d.executionBody.feedback.sessionRpe,comment:d.executionBody.feedback.comment});
 assert(JSON.stringify(canonicalU74(evidence(owner.first)))===JSON.stringify(canonicalU74(evidence(coach.first))),
   'UI_OWNER_COACH_EXECUTION_DIVERGED');
 return true;
}

async function verifyBrowserWorkout(ctx){
 // READ-ONLY after the real Chromium Client workout, never retry its writes.
 const proof=JSON.parse(await readFile(FILE,'utf8')),f=proof.fixture;
 assert(proof.appointmentless===ctx.autonomous&&f?.appointmentless===ctx.autonomous,'AUTONOMOUS_PROOF_MODE_MISMATCH');
 assert(proof.stage==='prepare-browser'&&proof.project==='QA'
  &&proof.status==='QA_BROWSER_FIXTURE_READY'&&proof.writesApplied===true
  &&proof.sha===ctx.e.GITHUB_SHA&&proof.runId===ctx.e.GITHUB_RUN_ID
  &&f&&[f.clientId,f.occurrenceId,f.futureOccurrenceId,f.sessionId]
    .every(x=>UUID.test(x))&&f.occurrenceId!==f.futureOccurrenceId,
   'UI_PROOF_NOT_SAME_RUN');
 const coach=await login(ctx,ctx.e.M26_QA_COACH_EMAIL,ctx.e.M26_QA_COACH_PASSWORD);
 const a=await login(ctx,ctx.e.M26_QA_CLIENT_A_EMAIL,ctx.e.M26_QA_CLIENT_A_PASSWORD);
 const b=await login(ctx,ctx.e.M26_QA_CLIENT_B_EMAIL,ctx.e.M26_QA_CLIENT_B_PASSWORD);
 const rc=await value(ctx,coach.jwt,'iberfit_current_role_v26');
 const ra=await value(ctx,a.jwt,'iberfit_current_role_v26');
 const rb=await value(ctx,b.jwt,'iberfit_current_role_v26');
 const ca=await value(ctx,a.jwt,'iberfit_client_id');
 const cb=await value(ctx,b.jwt,'iberfit_client_id');
 assert(rc==='coach'&&['client','cliente'].includes(ra)
  &&['client','cliente'].includes(rb)&&ca===f.clientId&&cb!==ca,
  'UI_PROOF_OWNER_DRIFT');
 const calendar=await checkedCalendar(ctx,coach.jwt,f.clientId,f.localDate,f.futureDate);
 const first=calendar.find(r=>r.id===f.occurrenceId);
 const second=calendar.find(r=>r.id===f.futureOccurrenceId);
 assert(first?.sessionId===f.sessionId&&first?.status==='completada'
  &&second?.sessionId===f.sessionId&&second?.status==='confirmada'
  &&(!ctx.autonomous||(f.appointmentless===true&&first.appointmentId===null&&second.appointmentId===null)),
   'UI_COACH_DATES_NOT_INDEPENDENT');
 const detail=await rpc(ctx,coach.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.occurrenceId});
 assert(detail.status===200&&detail.body?.kind==='private-occurrence'
  &&detail.body?.executionBody?.status==='completada'
  &&detail.body?.executionBody?.occurrenceId===f.occurrenceId
  &&(!ctx.autonomous||detail.body?.occurrence?.appointmentId===null)
  &&Object.keys(detail.body?.executionBody?.results||{}).length===f.stepsExpected,
  'UI_COACH_EXECUTION_NOT_COMMITTED');
 const futureDetail=await rpc(ctx,coach.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.futureOccurrenceId});
 assert(futureDetail.status===200,'UI_COACH_FUTURE_DETAIL_UNAVAILABLE');
 // The existing fresh Client A JWT must recover the same durable state as Coach.
 const ownerDetail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.occurrenceId});
 const ownerFuture=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.futureOccurrenceId});
 assert(ownerDetail.status===200&&ownerFuture.status===200,'UI_OWNER_READBACK_UNAVAILABLE');
 verifyU74OwnerCoachReadback({first:ownerDetail.body,future:ownerFuture.body},
  {first:detail.body,future:futureDetail.body},f);
 const forbiddenDetail=await rpc(ctx,b.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.occurrenceId});
 assert(denied(forbiddenDetail),'UI_CROSS_CLIENT_EXECUTION_DETAIL_EXPOSED');
 const forbiddenFuture=await rpc(ctx,b.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:f.clientId,p_occurrence_id:f.futureOccurrenceId});
 assert(denied(forbiddenFuture),'UI_CROSS_CLIENT_FUTURE_DETAIL_EXPOSED');
 const forbidden=await u60(ctx,b.jwt,'CALENDARIO',{
  clientId:f.clientId,startDate:f.localDate,endDate:f.futureDate,limit:10});
 assert(denied(forbidden),'UI_CROSS_CLIENT_SCOPE_EXPOSED');
 proof.checks.push('real_chromium_u60_client_write_lifecycle',
  'coach_readback_first_complete_second_untouched','other_client_denied',
  'published_prescriptions_preserved','completion_feedback_persisted','future_detail_no_execution','cross_owner_execution_detail_denied',
  'fresh_owner_coach_readback_agree','cross_owner_future_detail_denied');
 proof.status='QA_BROWSER_HOSTED_E2E_SUCCESS';
 await save(proof);
 process.stdout.write('IBERFIT_U74_QA_REAL_BROWSER_WRITE_COACH_READBACK_PASS\n');
}
async function main(){
 const mode=process.argv[2];
 assert(['preflight','apply','preflight-browser','prepare-browser','verify-browser'].includes(mode),'STAGE_INVALID');
 const ctx=context(mode);
 try{
  await runQaStageWithCleanup(
    ()=>runStage(ctx,mode),
    ()=>releaseCurrentRun(ctx),
    ()=>process.stderr.write('U71_QA_AUTH_CLEANUP_INCOMPLETE_AFTER_STAGE_FAILURE\n'),
  );
 }catch(error){
  // Only the read-only planning boundary can set renewalFailure.
  // A command/transport failure or incomplete cleanup never qualifies.
  if(ctx.renewalFailure&&ctx.authCleanupVerified){
   await save({schema:'iberfit.u71.qa-preflight-renewal.v1',project:'QA',
    sha:ctx.e.GITHUB_SHA,runId:ctx.e.GITHUB_RUN_ID,attempt:2,stage:'apply',
    status:'NO_MUTATION_RENEWAL_REQUIRED',reason:ctx.renewalFailure,
    mutationAttempted:false,writesApplied:false,authCleanupVerified:true,
    prodTouched:false,appointmentless:false});
  }
  throw error;
 }
}
async function runStage(ctx,mode){
 await currentSha(ctx);
 if(mode==='verify-browser')return await verifyBrowserWorkout(ctx);
 if(ctx.attempt===3){
  const prior=JSON.parse(await readFile(RENEWAL_PREVIOUS,'utf8'));
  assert(validateU71RenewalProof(prior,{sha:ctx.e.GITHUB_SHA,runId:ctx.e.GITHUB_RUN_ID}),
   'RENEWAL_PREVIOUS_MUTATION_OR_PROOF_INVALID');
 }
 // Read prior clock/date BEFORE any authenticated fetch; never pick a new slot
 // for attempt 2. If the certified slot is no longer future, fail without writes.
 const original=['apply','prepare-browser'].includes(mode)
  ?JSON.parse(await readFile(PREVIOUS,'utf8')):null;
 if(original){
  const age=Date.now()-Date.parse(original.createdAt);
  assert(original.schema==='iberfit.u71.qa-authenticated-dated-e2e.v1'
    &&original.stage===(mode==='prepare-browser'?'preflight-browser':'preflight')
    &&original.status==='READY_FOR_EXPLICIT_RERUN'
    &&original.project==='QA'&&original.sha===ctx.e.GITHUB_SHA
    &&original.runId===ctx.e.GITHUB_RUN_ID
    &&original.attempt===ctx.attempt-1
    &&(ctx.attempt!==4||original.renewedAfterAttempt===2)
    &&UUID.test(original.candidateId)
    &&Number.isSafeInteger(original.candidateRevision)
    &&original.candidateRevision>=1
    &&/^\d{4}-\d{2}-\d{2}$/.test(original.localDate)
    &&/^\d{4}-\d{2}-\d{2}$/.test(original.futureDate)
    &&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(original.localTime)
    &&Number.isFinite(age)&&age>=0&&age<7200000,'PREFLIGHT_MISSING_STALE_OR_CHANGED');
 }
 let plan;
 try{
  plan=await authenticatedStage(ctx,original);
 }catch(error){
  if(ctx.attempt===2&&mode==='apply'&&!ctx.autonomous&&
     ctx.branch==='canary/rc74-4'&&ctx.e.GITHUB_EVENT_NAME==='push'&&
     ctx.e.GITHUB_WORKFLOW===U71_WORKFLOW&&u71RenewableFailure(error?.message))
   ctx.renewalFailure=error.message;
  throw error;
 }
 if(original)assert(original.localDate===plan.today
   &&original.futureDate===plan.future&&original.localTime===plan.time,
   'CERTIFIED_DATE_OR_TIME_CHANGED');
 const proof={schema:'iberfit.u71.qa-authenticated-dated-e2e.v1',stage:mode,
   project:'QA',sha:ctx.e.GITHUB_SHA,runId:ctx.e.GITHUB_RUN_ID,
   attempt:ctx.attempt,...(ctx.attempt===3?{renewedAfterAttempt:2}:{}),
   createdAt:new Date().toISOString(),fingerprint:plan.fingerprint,
   candidateId:plan.chosen.id,candidateRevision:plan.chosen.revision,
   localDate:plan.today,futureDate:plan.future,localTime:plan.time,
   sourceFixture:'existing QA synthetic published prescription',
   realJwtForCoachAndTwoClients:true,prodTouched:false,serviceRole:false,
   appointmentless:ctx.autonomous,
   writesApplied:false,checks:['identity_roles_scoped','canary_owner_A_B_distinct',
    'two_calendar_dates_free','native_appointment_preflights_ack','exact_daylight_santiago'],
   status:'PENDING'};
 if(['preflight','preflight-browser'].includes(mode)){
  proof.status='READY_FOR_EXPLICIT_RERUN';
  await save(proof);
  process.stdout.write('IBERFIT_U71_QA_READ_ONLY_PREFLIGHT_READY\n');
  return;
 }
 const old=original;
 const age=Date.now()-Date.parse(old.createdAt);
 assert(old.schema===proof.schema
  &&old.stage===(mode==='prepare-browser'?'preflight-browser':'preflight')
  &&old.status==='READY_FOR_EXPLICIT_RERUN'&&old.project==='QA'
  &&old.sha===proof.sha&&old.runId===proof.runId
  &&old.fingerprint===proof.fingerprint
  &&old.candidateId===proof.candidateId
  &&old.candidateRevision===proof.candidateRevision
  &&old.localDate===proof.localDate&&old.futureDate===proof.futureDate
  &&old.localTime===proof.localTime&&Number.isFinite(age)
  &&age>=0&&age<7200000,'PREFLIGHT_MISSING_STALE_OR_CHANGED');
 proof.status='QA_SYNTHETIC_WRITE_STARTED';await save(proof);
 const {coach,a,b,clientA,clientB,chosen,appointments,commands,today,future}=plan;
 // No broad grant, no DB table writes. These use the SAME production commands.
 if(!ctx.autonomous)for(let i=0;i<commands.length;i++){
  const cmd=commands[i],r=await rpc(ctx,coach.jwt,'iberfit_execute_command_v26',{p_command:cmd});
  assert(r.status===200&&r.body?.kind==='ack','APPOINTMENT_CREATE_ACK_'+i+'_'+r.status);
  proof.checks.push('appointment_created_'+i);await save(proof);
  const typed=await readbackAppointment(ctx,coach.jwt,cmd.entityId,clientA,chosen.id,'propuesta');
  const confirm={...buildConfirmAppointmentCommand({
   clientId:clientA,appointmentId:cmd.entityId},Number(typed.revision)),
   operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'appointment-confirm-'+i)};
  await canonical(ctx,coach.jwt,confirm);
  const res=await rpc(ctx,coach.jwt,'iberfit_execute_command_v26',{p_command:confirm});
  assert(res.status===200&&res.body?.kind==='ack','APPOINTMENT_CONFIRM_ACK_'+i+'_'+res.status);
  await readbackAppointment(ctx,coach.jwt,cmd.entityId,clientA,chosen.id,'confirmada');
  proof.checks.push('appointment_confirmed_'+i);await save(proof);
 }
 const batch={
  type:'OCURRENCIAS_CREAR_LOTE',
  operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'occurrence-batch'),
  clientId:clientA,entityId:chosen.id,baseRevision:chosen.revision,
  payload:{targetClientId:clientA,previewConfirmed:true,
   // Appointmentless U74 is DATE ONLY on BOTH days. Supplying the
   // signed QA time as a future appointment invents a conflicting booking
   // and U32 correctly rejects it. Never alter U32 overlap security.
   dates:ctx.autonomous
    ?buildQaAutonomousDateOnlyPair(today,future)
    :appointments.map((x,i)=>({localDate:x.date,localTime:plan.time,
     appointmentId:commands[i].entityId}))},
 };
 const ack=await u60(ctx,coach.jwt,'CREAR_LOTE',batch);
 assert(ack.status===200&&ack.body?.kind==='ack'&&Number(ack.body.count)===2
   &&ack.body.occurrences?.length===2,'BATCH_NOT_ACK_'+ack.status);
 const occ=ack.body.occurrences.map(x=>x.id);
 assert(occ.every(x=>UUID.test(x))&&occ[0]!==occ[1],'OCCURRENCE_IDENTITIES');
 proof.checks.push(ctx.autonomous?'two_no_appointment_dates_persisted':'two_dates_persisted');await save(proof);
 const retry=await u60(ctx,coach.jwt,'CREAR_LOTE',batch);
 assert(retry.status===200&&retry.body?.kind==='ack'&&retry.body.duplicate===true,
   'BATCH_IDEMPOTENT_REPLAY');
 proof.checks.push('batch_idempotency');
 const before=await checkedCalendar(ctx,a.jwt,clientA,today,future);
 assert(!before.some(row=>occ.includes(row.id)),
   'UNCONFIRMED_DATE_VISIBLE_TO_CLIENT');
 for(let i=0;i<occ.length;i++){
  const command={type:'OCURRENCIA_CONFIRMAR',operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'occ-confirm-'+i),
   clientId:clientA,entityId:occ[i],baseRevision:0};
  const r=await u60(ctx,coach.jwt,'TRANSICION',command);
  assert(r.status===200&&r.body?.kind==='ack'&&r.body.status==='confirmada',
    'OCCURRENCE_CONFIRM_NOT_ACK_'+i+'_'+r.status);
  proof.checks.push('occurrence_confirmed_'+i);await save(proof);
 }
 const visible=await checkedCalendar(ctx,a.jwt,clientA,today,future);
 const ownVisible=visible.filter(row=>occ.includes(row.id));
 assert(ownVisible.length===2&&occ.every(id=>ownVisible.some(x=>x.id===id&&x.status==='confirmada'
  &&(!ctx.autonomous||(x.appointmentId===null&&x.appointmentStatus===null)))),
   'CLIENT_DATES_NOT_VISIBLE');
 proof.checks.push('client_two_independent_confirmed_dates');
 const forbidden=await u60(ctx,b.jwt,'CALENDARIO',{clientId:clientA,startDate:today,endDate:future,limit:10});
 assert(denied(forbidden),'CLIENT_B_OWNER_ISOLATION');
 const detail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(detail.status===200&&detail.body?.kind==='private-occurrence'
  &&detail.body?.occurrence?.id===occ[0]&&detail.body?.occurrence?.clientId===clientA
  &&Array.isArray(detail.body?.prescriptionSnapshot?.queue)
  &&(!ctx.autonomous||detail.body?.occurrence?.appointmentId===null),'CLIENT_PRIVATE_DETAIL_INVALID');
 const foreignDetail=await rpc(ctx,b.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(denied(foreignDetail),'CLIENT_B_PRIVATE_DETAIL_EXPOSED');
 proof.checks.push('owner_scoped_private_detail_and_idor_denied');
 if(mode==='prepare-browser'){
  // Only two QA appointments and confirmed dates: Client UI must perform
  // the actual workout. Never start it from this fixture-preparation stage.
  const steps=detail.body.prescriptionSnapshot.queue.reduce(
   (n,item)=>n+Number(item?.sets||0),0);
  assert(Number.isSafeInteger(steps)&&steps>=1&&steps<=40,
   'UI_FIXTURE_STEPS_OUT_OF_BOUND');
  const futureDetail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{p_client_id:clientA,p_occurrence_id:occ[1]});
  assert(futureDetail.status===200&&futureDetail.body?.kind==='private-occurrence'
    &&futureDetail.body?.occurrence?.id===occ[1]&&futureDetail.body?.occurrence?.clientId===clientA
    &&futureDetail.body?.occurrence?.sessionId===chosen.id&&futureDetail.body?.occurrence?.status==='confirmada'
    &&Number.isSafeInteger(futureDetail.body?.occurrence?.revision)&&futureDetail.body?.occurrence?.executionId===null
    &&futureDetail.body?.executionBody===null,'UI_FUTURE_FIXTURE_NOT_PRISTINE');
  proof.fixture={clientId:clientA,sessionId:chosen.id,
   occurrenceId:occ[0],futureOccurrenceId:occ[1],
   localDate:today,futureDate:future,stepsExpected:steps,
   firstPrescriptionHash:u74PrescriptionFingerprint(detail.body.prescriptionSnapshot,clientA,chosen.id),
   futurePrescriptionHash:u74PrescriptionFingerprint(futureDetail.body.prescriptionSnapshot,clientA,chosen.id),
   futureRevision:futureDetail.body.occurrence.revision,
   appointmentless:ctx.autonomous};
  proof.status='QA_BROWSER_FIXTURE_READY';proof.writesApplied=true;
  await save(proof);
  process.stdout.write('IBERFIT_U74_QA_SYNTHETIC_DATED_BROWSER_FIXTURE_READY\n');
  return;
 }
 const executionId=derivedUuid(ctx.e.GITHUB_RUN_ID,'first-execution');
 const start={type:'OCURRENCIA_INICIAR',operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'occ-start'),
  clientId:clientA,entityId:occ[0],baseRevision:1,payload:{executionId}};
 const started=await u60(ctx,a.jwt,'TRANSICION',start);
 assert(started.status===200&&started.body?.kind==='ack'&&started.body?.status==='en_curso',
   'CLIENT_CANNOT_START_'+started.status);
 // U31 must return the same authoritative clock persisted in the private
 // execution. This detects client-time drift without reading private data
 // for another owner or trusting a local workout timer.
 const startServerAt=Date.parse(String(started.body.serverAt||''));
 assert(Number.isFinite(startServerAt),'U31_START_SERVER_CLOCK_MISSING');
 const startedDetail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(startedDetail.status===200&&
  startedDetail.body?.occurrence?.id===occ[0]&&
  startedDetail.body?.executionBody?.id===executionId&&
  Date.parse(String(startedDetail.body?.executionBody?.startedAt||''))===startServerAt,
  'U31_START_CLOCK_PRIVATE_READ_DRIFT');
 proof.checks.push('first_dated_execution_started',
  'u31_start_ack_and_private_clock_agree');await save(proof);
 const startRetry=await u60(ctx,a.jwt,'TRANSICION',start);
 assert(startRetry.status===200&&startRetry.body?.kind==='ack'&&startRetry.body?.duplicate===true,
   'CLIENT_RETRY_STARTED_TWICE');
 const futureAttempt=await u60(ctx,a.jwt,'TRANSICION',{
  type:'OCURRENCIA_INICIAR',operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'future-start-rejection'),
  clientId:clientA,entityId:occ[1],baseRevision:1,
  payload:{executionId:derivedUuid(ctx.e.GITHUB_RUN_ID,'future-execution')}});
 assert(futureAttempt.status===200&&futureAttempt.body?.kind==='rejected'
  &&futureAttempt.body?.reason==='START_WINDOW_INVALID','FUTURE_DATE_STARTED');
 proof.checks.push('future_date_cannot_start_and_ack_idempotent');
 const block=detail.body.prescriptionSnapshot.blocks?.[0];
 const exerciseId=String(block?.exerciseId||'');
 assert(exerciseId.length>0&&Number.isInteger(chosen.sets)&&chosen.sets>0,'FIRST_EXERCISE_INVALID');
 const initial={[exerciseId+':1']:{reps:10,loadKg:20}};
 const progress=await u60(ctx,a.jwt,'TRANSICION',{
  type:'OCURRENCIA_GUARDAR_PROGRESO',operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'occ-progress'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:1,results:initial,skippedSets:{}}});
 assert(progress.status===200&&progress.body?.kind==='ack'&&
  Number(progress.body.executionRevision)===2,'CLIENT_SET_PROGRESS_NOT_SAVED');
 proof.checks.push('saved_first_set_real_server');await save(proof);
 // U72: real authenticated HTTP pause, separate execution CAS, and second
 // device/read recovery. Never treat a local timer or browser click as ACK.
 const pauseCommand={type:'OCURRENCIA_PAUSAR',
  operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'u72-pause'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:2}};
 const paused=await u60(ctx,a.jwt,'TRANSICION',pauseCommand);
 assert(paused.status===200&&paused.body?.kind==='ack'&&
  paused.body?.status==='en_curso'&&paused.body?.executionStatus==='pausada'&&
  Number(paused.body.executionRevision)===3&&
  Number.isSafeInteger(paused.body.accumulatedActiveMs)&&
  paused.body.activeSince===null,'U72_PAUSE_NOT_CONFIRMED');
 const pausedDetail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(pausedDetail.status===200&&
  pausedDetail.body?.occurrence?.status==='en_curso'&&
  pausedDetail.body?.executionBody?.status==='pausada'&&
  Number(pausedDetail.body?.executionBody?.revision)===3&&
  Number(pausedDetail.body?.executionBody?.accumulatedActiveMs)>=0&&
  pausedDetail.body?.executionBody?.results?.[exerciseId+':1']?.reps===10,
  'U72_PAUSED_PRIVATE_READ_NOT_DURABLE');
 proof.checks.push('u72_pause_confirmed_and_privately_readable');await save(proof);
 const pauseAgain=await u60(ctx,a.jwt,'TRANSICION',pauseCommand);
 assert(pauseAgain.status===200&&pauseAgain.body?.kind==='ack'&&
  pauseAgain.body?.duplicate===true&&
  Number(pauseAgain.body.executionRevision)===3,'U72_PAUSE_REPLAY_NOT_IDEMPOTENT');
 const pausedWrite=await u60(ctx,a.jwt,'TRANSICION',{
  type:'OCURRENCIA_GUARDAR_PROGRESO',
  operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'u72-paused-progress-denied'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:3,results:{},skippedSets:{}}});
 assert(pausedWrite.status===200&&pausedWrite.body?.kind==='rejected'&&
  pausedWrite.body?.reason==='EXECUTION_PAUSED','U72_PAUSED_WRITE_NOT_DENIED');
 const foreignResume=await u60(ctx,b.jwt,'TRANSICION',{
  type:'OCURRENCIA_REANUDAR',
  operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'u72-foreign-resume-denied'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:3}});
 assert(denied(foreignResume),'U72_CROSS_CLIENT_RESUME_NOT_DENIED');
 proof.checks.push('u72_idempotent_pause_write_fence_and_idor_denial');await save(proof);
 const resumed=await u60(ctx,a.jwt,'TRANSICION',{
  type:'OCURRENCIA_REANUDAR',
  operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'u72-resume'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:3}});
 assert(resumed.status===200&&resumed.body?.kind==='ack'&&
  resumed.body?.executionStatus==='en_curso'&&
  Number(resumed.body.executionRevision)===4&&
  resumed.body.activeSince&&
  Number.isFinite(Date.parse(resumed.body.activeSince)),
  'U72_RESUME_NOT_CONFIRMED');
 const resumedDetail=await rpc(ctx,a.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(resumedDetail.status===200&&
  resumedDetail.body?.executionBody?.status==='en_curso'&&
  Number(resumedDetail.body?.executionBody?.revision)===4&&
  resumedDetail.body?.executionBody?.results?.[exerciseId+':1']?.reps===10&&
  resumedDetail.body?.occurrence?.status==='en_curso',
  'U72_RESUMED_PRIVATE_READ_NOT_DURABLE');
 proof.checks.push('u72_resumed_and_prior_progress_preserved');await save(proof);
 const all={...initial};
 for(let i=2;i<=chosen.sets;i++)all[exerciseId+':'+i]={reps:8,loadKg:22};
 const done=await u60(ctx,a.jwt,'TRANSICION',{
  type:'OCURRENCIA_COMPLETAR',operationId:derivedUuid(ctx.e.GITHUB_RUN_ID,'occ-finish'),
  clientId:clientA,entityId:occ[0],baseRevision:2,
  payload:{executionId,executionBaseRevision:4,results:all,skippedSets:{},
   feedback:{sessionRpe:7,comment:'U71 QA synthetic training',pain:false}}});
 assert(done.status===200&&done.body?.kind==='ack'&&done.body.status==='completada',
   'CLIENT_DATED_EXECUTION_NOT_COMPLETED');
 proof.checks.push('first_execution_completed_and_confirmed');await save(proof);
 const coachCalendar=await checkedCalendar(ctx,coach.jwt,clientA,today,future);
 const ownCoachDates=coachCalendar.filter(row=>occ.includes(row.id));
 assert(ownCoachDates.length===2
  &&ownCoachDates.some(x=>x.id===occ[0]&&x.status==='completada')
  &&ownCoachDates.some(x=>x.id===occ[1]&&x.status==='confirmada'),
    'COACH_READBACK_NOT_INDEPENDENT');
 const coachDetail=await rpc(ctx,coach.jwt,'iberfit_occurrence_detail_v1',{
  p_client_id:clientA,p_occurrence_id:occ[0]});
 assert(coachDetail.status===200&&coachDetail.body?.executionBody?.status==='completada'
  &&coachDetail.body?.executionBody?.occurrenceId===occ[0],
    'COACH_EXECUTION_DETAIL_NOT_COMMITTED');
 proof.checks.push('coach_verifies_completed_execution_future_untouched');
 proof.status='QA_HOSTED_AUTHENTICATED_E2E_SUCCESS';proof.writesApplied=true;
 await save(proof);
 process.stdout.write('IBERFIT_U71_QA_HOSTED_COACH_CLIENT_COACH_DATED_E2E_PASS\n');
 }
async function releaseCurrentRun(ctx){
   // Close ONLY JWTs minted by this QA run. This never revokes another
   // process's synthetic fixture, nor mutates PROD or training records.
   const issued=ctx.sessions.length;
   if(issued>0){
     const result=await releaseQaAuthSessions({
       sessions:ctx.sessions,base:BASE,key:ctx.key,projectRef:QA,
       qaOnly:ctx.e.M26_QA_ONLY,
     });
     process.stdout.write('U71_QA_NODE_AUTH_RELEASE='+result.released+'/'+issued+'\n');
     if(result.failed!==0||result.skipped!==0||result.released!==issued)
       throw Error('U71_QA_AUTH_CLEANUP_INCOMPLETE');
   }
   // Mark cleanup only after all current-run leases were released successfully.
   ctx.authCleanupVerified=true;
}
if(process.argv[1]?.endsWith('/qa_u60_real_dated_journey.mjs')){
 main().catch(error=>{
  process.stderr.write('IBERFIT_U71_FAIL_CLOSED:'+String(error?.message||'UNKNOWN').replace(/[^A-Za-z0-9_:]/g,'').slice(0,130)+'\n');
  process.exitCode=1;
 });
}
