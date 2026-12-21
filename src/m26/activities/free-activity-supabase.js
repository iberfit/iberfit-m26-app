import {FREE_ACTIVITY_SYNC_PURPOSE,createFreeActivityHistorySync} from './free-activity-history-sync.js';
import {FREE_ACTIVITY_COACH_PURPOSE,freeActivityCoachHistoryRequest,verifyFreeActivityCoachHistory} from './free-activity-coach-history.js';
import {createOwnerHistorySource} from './free-activity-owner-history-cloud.js';
// Exact QA project only. Production cannot be activated via runtime flags.
const REF='gjztkdwfmunnzhtvxrsu',ORIGIN=`https://${REF}.supabase.co`;
// Only the canonical QA enrollment fixture uses the restricted read/consent surface.
const EXCLUSIVE_QA_CLIENT='57f56a87-d04e-47d5-b1cc-8d4939d7c804';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const fail=code=>{throw Error(`M26_FREE_RPC_${code}`);};
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const validRevision=n=>Number.isInteger(n)&&n>=1&&n<=2147483647;
const valid=s=>s&&['client','coach'].includes(s.role)&&UUID.test(s.actorId||'')&&UUID.test(s.clientId||'')&&s.lease&&typeof s.lease==='object'&&(s.role!=='coach'||s.assignmentId===undefined||UUID.test(s.assignmentId||''));
const same=(a,b)=>valid(b)&&a.role===b.role&&a.actorId===b.actorId&&a.clientId===b.clientId&&a.lease===b.lease&&(a.assignmentId||null)===(b.assignmentId||null);
export function freeActivityRpcQaAvailable(runtime,enabled){return enabled===true&&runtime?.enabled===true&&runtime.host==='m26-canary.iberfit.cl'&&runtime?.qaOnly===true&&runtime?.canary===true&&runtime.projectRef===REF&&runtime.url?.replace(/\/$/,'')===ORIGIN;}
export function createFreeActivitySupabase({runtime,enabled,getScope,getToken,ensureCoachAssurance,fetchImpl=globalThis.fetch,timeoutMs=10000}={}){
 if(!freeActivityRpcQaAvailable(runtime,enabled)||typeof getScope!=='function'||typeof getToken!=='function'||typeof fetchImpl!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)fail('CONFIG');
 const key=runtime.publishableKey||runtime.anonKey;if(typeof key!=='string'||!key||key.startsWith('sb_secret_'))fail('CONFIG');
 let retired=false;const controllers=new Set();
 function scope(){const s=getScope();if(retired||!valid(s))fail('SCOPE');return Object.freeze({...s});}
 async function rpc(op,request,expected,{signal,stillCurrent=()=>true}={}){
  const ctrl=new AbortController();controllers.add(ctrl);const stop=()=>ctrl.abort();signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();
  let timer;const check=()=>{if(ctrl.signal.aborted||retired||!same(expected,getScope())||!stillCurrent())fail('STALE');};
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{stop();reject(Error('M26_FREE_RPC_TIMEOUT'));},timeoutMs);});
  const cancellation=new Promise((_,reject)=>{const abort=()=>reject(Error('M26_FREE_RPC_STALE'));if(ctrl.signal.aborted)abort();else ctrl.signal.addEventListener('abort',abort,{once:true});});
  try{return await Promise.race([deadline,cancellation,(async()=>{check();const token=await getToken();check();if(typeof token!=='string'||!token||token===key)fail('AUTH');if(expected.role==='coach'){if(typeof ensureCoachAssurance!=='function')fail('ASSURANCE');await ensureCoachAssurance(token,expected.actorId);check();}
   const endpoint=expected.clientId===EXCLUSIVE_QA_CLIENT?'iberfit_wear_consent_read_v1':'iberfit_free_activity_v1';
   if(endpoint==='iberfit_wear_consent_read_v1'&&op==='commit')fail('DENIED');
   const response=await fetchImpl(`${ORIGIN}/rest/v1/rpc/${endpoint}`,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{apikey:key,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({p_operation:op,p_request:request}),signal:ctrl.signal});check();
   if(!response.ok)fail(response.status===401||response.status===403?'DENIED':response.status===404?'UNAVAILABLE':response.status===409?'CONFLICT':'HTTP');
   const result=await response.json();check();return result;})()]);}finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);controllers.delete(ctrl);}
 }
 const grantRequest=(s,assignmentId)=>assignmentId?{clientId:s.clientId,purpose:FREE_ACTIVITY_COACH_PURPOSE,assignmentId}:{clientId:s.clientId,purpose:FREE_ACTIVITY_SYNC_PURPOSE};
 function verifyGrant(raw,s,req){const share=req.purpose===FREE_ACTIVITY_COACH_PURPOSE;if(!exact(raw,['purpose','clientId','allowed','revision',...(share?['assignmentId','coachId','assignmentRevision']:['ownerId'])])||raw.purpose!==req.purpose||raw.clientId!==s.clientId||typeof raw.allowed!=='boolean'||!validRevision(raw.revision)||(!share&&raw.ownerId!==s.actorId)||(share&&(raw.assignmentId!==req.assignmentId||!UUID.test(raw.coachId||'')||!validRevision(raw.assignmentRevision)||(s.role==='coach'&&raw.coachId!==s.actorId))))fail('RECEIPT');return Object.freeze({...raw});}
 async function grant({assignmentId,signal}={}){const s=scope();if(s.role==='coach'&&(!UUID.test(s.assignmentId||'')||assignmentId!==s.assignmentId)||assignmentId!==undefined&&!UUID.test(assignmentId||''))fail('SCOPE');const req=grantRequest(s,assignmentId);return verifyGrant(await rpc('grant',req,s,{signal}),s,req);}
 async function setGrant({assignmentId,expectedRevision,expectedCoachId,expectedAssignmentRevision,allowed,signal}={}){const s=scope();if(s.role!=='client'||typeof allowed!=='boolean'||!validRevision(expectedRevision)||(assignmentId!==undefined&&(!UUID.test(assignmentId||'')||!UUID.test(expectedCoachId||'')||!validRevision(expectedAssignmentRevision))))fail('SCOPE');const req=grantRequest(s,assignmentId);const result=verifyGrant(await rpc('set-grant',{...req,expectedRevision,allowed,...(assignmentId?{expectedCoachId,expectedAssignmentRevision}:{})},s,{signal}),s,req);if((assignmentId&&(result.coachId!==expectedCoachId||result.assignmentRevision!==expectedAssignmentRevision))||result.allowed!==allowed||result.revision<expectedRevision||result.revision>expectedRevision+2)fail('RECEIPT');return result;}
 function ownerCall(op,r,opts){const s=scope();if(s.role!=='client'||r?.clientId!==s.clientId)fail('SCOPE');return rpc(op,r,s,opts);}
 async function recipients({signal}={}){const s=scope();const raw=await rpc('recipients',{clientId:s.clientId},s,{signal});if(!exact(raw,['clientId','recipients'])||raw.clientId!==s.clientId||!Array.isArray(raw.recipients)||raw.recipients.length>20)fail('RECEIPT');const seen=new Set(),assignments=new Set();return Object.freeze(raw.recipients.map(x=>{if(!exact(x,['assignmentId','coachId','displayName'])||!UUID.test(x.assignmentId||'')||!UUID.test(x.coachId||'')||typeof x.displayName!=='string'||!x.displayName.trim()||x.displayName.length>160||/[\u0000-\u001f\u007f]/u.test(x.displayName)||seen.has(x.coachId)||assignments.has(x.assignmentId)||(s.role==='coach'&&x.coachId!==s.actorId))fail('RECEIPT');seen.add(x.coachId);assignments.add(x.assignmentId);return Object.freeze({...x});}));}
 async function readCoach(r,opts){const s=scope();const request=freeActivityCoachHistoryRequest(r);if(s.role!=='coach'||request.clientId!==s.clientId||request.assignmentId!==s.assignmentId)fail('SCOPE');const raw=await rpc('coach-history',request,s,opts);verifyFreeActivityCoachHistory(raw,{request,coachId:s.actorId,includeOverview:true});return raw;}
 return Object.freeze({recipients,grant,setGrant,inspect:(r,o)=>ownerCall('inspect',r,o),commit:(r,o)=>ownerCall('commit',r,o),readCoach,destroy(){retired=true;for(const c of controllers)c.abort();controllers.clear();}});
}
// Authenticated owner adapter used by the real free-activity route. Explicit
// consent only; refresh on demand and unlock, no polling, no local grant cache.
// JWT claims here correlate a returned page to the existing in-memory session.
// They do not grant authorization: only the server verifies JWT + DB session.
function correlatedSession(token,actorId){
 try{
  if(typeof token!=='string'||token.length>8192||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token))return null;
  const part=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  const payload=JSON.parse(globalThis.atob(part.padEnd(Math.ceil(part.length/4)*4,'=')));
  return payload?.sub===actorId&&UUID.test(payload.session_id||'')?payload.session_id:null;
 }catch{return null;}
}
export function createFreeActivityOwnerRemote({runtime,identity,getIdentity,getScope,getToken,repository,enabled,onGrant=()=>{},fetchImpl,nativeHistory=null,ownerHistoryEnabled=false,readToken,canReadHistory}={}){
 // Bind the adapter to the original authenticated lease, not just matching IDs.
 // A fresh login for the same person must create a new adapter and read consent.
 const actor=Object.freeze({...identity});
 const readScope=()=>{try{return getScope();}catch{return null;}};
 const initial=readScope();
 if(nativeHistory!==null&&typeof nativeHistory?.acquirePage!=='function')fail('SCOPE');
 if(actor.role!=='client'||!valid(initial)||initial.role!=='client'||initial.actorId!==actor.ownerId||initial.clientId!==actor.clientId||typeof getIdentity!=='function'||typeof onGrant!=='function')fail('SCOPE');
 const expected=Object.freeze({...initial});
 let retired=false,grant=null,epoch=0,busy=false,ownerRead=null;const listeners=new Set();
 const brokerKey=runtime?.publishableKey;
 const cloudEnabled=ownerHistoryEnabled===true&&freeActivityRpcQaAvailable(runtime,enabled)&&typeof brokerKey==='string'&&brokerKey.startsWith('sb_publishable_')&&typeof readToken==='function'&&typeof canReadHistory==='function';
 function cancelOwnerHistory(){const request=ownerRead;ownerRead=null;request?.source?.retire();}
 const current=()=>{if(retired)return false;try{const a=getIdentity();return same(expected,readScope())&&a?.role==='client'&&a.ownerId===actor.ownerId&&a.clientId===actor.clientId;}catch{return false;}};
 // Every RPC (including token refresh) remains fenced to this exact lease.
 const rpc=createFreeActivitySupabase({runtime,enabled,getScope:()=>current()?expected:null,getToken,fetchImpl});
 const check=n=>{if(!current()||n!==epoch)fail('STALE');};
 function publish(v){cancelOwnerHistory();grant=v;try{onGrant(v);}catch{}for(const f of [...listeners]){if(retired||grant!==v)break;try{f();}catch{}}}
 async function update(allowed){if(!current()||(allowed!==undefined&&(!grant||typeof allowed!=='boolean')))fail('SCOPE');if(busy)fail('BUSY');busy=true;const revision=grant?.revision,wasAllowed=grant?.allowed===true,n=++epoch;
  const retireNative=()=>{try{nativeHistory?.invalidate?.();}catch{}};
  if(allowed===false)retireNative();
  try{publish(null);check(n);const v=allowed===undefined?await rpc.grant():await rpc.setGrant({expectedRevision:revision,allowed});check(n);if(wasAllowed&&(!v.allowed||v.revision!==revision))retireNative();publish(v);check(n);return v;}
  catch(e){retireNative();if(current()&&n===epoch)publish(null);throw e;}finally{busy=false;}}
 const getAuthorization=()=>current()?grant:null;
 async function readOwnerHistory(options={}){
  const g=getAuthorization();
  const visible=()=>{try{return canReadHistory()===true;}catch{return false;}};
  if(!cloudEnabled||ownerRead||!visible()||g?.allowed!==true)fail('SCOPE');
  const request={source:null};ownerRead=request;
  const live=()=>ownerRead===request&&current()&&getAuthorization()===g&&visible();
  const check=()=>{if(!live())fail('STALE');};
  try{
   const token=await getToken();check();
   const session=correlatedSession(token,actor.ownerId);if(!session||readToken()!==token)fail('AUTH');
   const getSession=()=>live()&&readToken()===token?{role:'client',project:runtime.projectRef,account:actor.ownerId,client:actor.clientId,session,token}:null;
   const getConsent=()=>live()?{account:actor.ownerId,client:actor.clientId,allowed:true,revision:g.revision}:null;
   request.source=createOwnerHistorySource({enabled:true,origin:'https://'+runtime.host,apiKey:brokerKey,getSession,getConsent,fetchImpl});
   const page=await request.source.page(options);check();if(readToken()!==token)fail('STALE');return page;
  }finally{request.source?.retire();if(ownerRead===request)ownerRead=null;}
 }
 return Object.freeze({ownerHistoryEnabled:cloudEnabled,readOwnerHistory,cancelOwnerHistory,nativeHistoryEnabled:nativeHistory!==null,captureBusy:()=>nativeHistory?.captureBusy?.()===true,getAuthorization,subscribeAuthorization(f){if(retired||typeof f!=='function')fail('SCOPE');listeners.add(f);return()=>listeners.delete(f);},createSync:()=>{if(!current())fail('SCOPE');return createFreeActivityHistorySync({identity:actor,getIdentity:()=>current()?actor:null,getAuthorization,projectRef:runtime.projectRef,repository,transport:rpc,nativeHistory});},refresh:()=>update(),change:async allowed=>{if(typeof allowed!=='boolean')fail('SCOPE');return update(allowed);},destroy(){if(retired)return;retired=true;epoch++;cancelOwnerHistory();grant=null;listeners.clear();try{nativeHistory?.destroy?.();}finally{rpc.destroy();}}});
}
