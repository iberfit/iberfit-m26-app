import {normalizeAppleQaCandidatePage} from './apple-qa-native-channel.js';
import {createAppleExerciseCandidateSync,verifyAppleExerciseStatus} from './v53-apple-authorization-contract.js';
import {runConnected360ForegroundPages,createWearableForegroundSync} from './foreground-sync.js';

const ORIGIN='https://m26-canary.iberfit.cl',HANDLER='iberfitConnected360AppleForegroundQa';
const EVENT='iberfit:connected360-apple-foreground-qa',BINDING='__IBERFIT_APPLE_FOREGROUND_QA_BINDING__';
const PREFIX='iberfit.connected360.apple.foreground.qa.';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function isAppleForegroundQaAvailable(scope=globalThis){
 return scope.location?.origin===ORIGIN&&typeof scope.webkit?.messageHandlers?.[HANDLER]?.postMessage==='function'
  &&typeof scope.crypto?.randomUUID==='function'&&typeof scope.addEventListener==='function';
}
const APPROVAL_KEY='iberfit:connected360:apple-foreground-qa:binding:v1';
// Session ID is used only as a scope discriminator, never as authorization.
// The current authenticated status RPC must succeed before this is used.
function sessionDiscriminator(scope,token){
 try{
  const part=token.split('.')[1];
  if(!part||part.length>16384||typeof scope.atob!=='function')return null;
  const payload=JSON.parse(scope.atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
  return UUID.test(payload.session_id||'')?payload.session_id.toLowerCase():null;
 }catch{return null;}
}
export function createAppleForegroundApprovalBinding({scope=globalThis}={}){
 function clear(){try{scope.localStorage?.removeItem(APPROVAL_KEY);}catch{}}
 async function resolve({identity,token,status,stillCurrent=()=>true}){
  if(!stillCurrent())return null;
  const session=sessionDiscriminator(scope,token);
  if(!session||!UUID.test(identity?.ownerId||'')||!UUID.test(identity?.clientId||'')||!status?.authorized
    ||!UUID.test(status.grantId||'')||!Number.isSafeInteger(status.revocationCursor)
    ||typeof scope.crypto?.subtle?.digest!=='function'){clear();return null;}
  try{
   // Persist only an opaque binding and a local scope digest, not the JWT,
   // identifiers or the grant itself. Native sees only the random binding.
   const bytes=new TextEncoder().encode(JSON.stringify([identity.ownerId,identity.clientId,session,status.grantId,status.revocationCursor]));
   const digest=Array.from(new Uint8Array(await scope.crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
   if(!stillCurrent())return null;
   const existing=JSON.parse(scope.localStorage?.getItem(APPROVAL_KEY)||'null');
   if(shape(existing,['digest','binding'])&&existing.digest===digest&&UUID.test(existing.binding))return existing.binding;
   const binding=scope.crypto.randomUUID();if(!UUID.test(binding))throw Error('M26_V61_RANDOM_REQUIRED');
   scope.localStorage?.setItem(APPROVAL_KEY,JSON.stringify({digest,binding}));
   return binding;
  }catch{if(stillCurrent())clear();return null;}
 }
 return Object.freeze({resolve,clear});
}
export function createAppleForegroundQaChannel({scope=globalThis,getIdentity,getToken,canRun,onState=()=>{},now=()=>Date.now(),approvalBinding=null}={}){
 const sender=scope.webkit?.messageHandlers?.[HANDLER];
 let dead=false,binding=null,identity=null,approved=false,pending=null,epoch=0,session=null,grantScope=null;
 const available=()=>!dead&&isAppleForegroundQaAvailable(scope)&&scope.webkit.messageHandlers[HANDLER]===sender;
 const actor=()=>{const a=getIdentity();if(a?.role!=='client'||!UUID.test(a.ownerId||'')||!UUID.test(a.clientId||''))throw Error('M26_V61_CLIENT_REQUIRED');return {ownerId:a.ownerId,clientId:a.clientId};};
 const same=(a,b)=>a?.ownerId===b?.ownerId&&a?.clientId===b?.clientId;
 const random=()=>{const id=scope.crypto.randomUUID();if(!UUID.test(id))throw Error('M26_V61_RANDOM_REQUIRED');return id;};
 function check(expected,lease,signal){
  if(!available()||!canRun()||signal?.aborted||epoch!==lease||!same(expected,actor()))throw Error('M26_V61_SCOPE_CHANGED');
 }
 function suspend(){epoch++;const p=pending;pending=null;p?.finish(Error('M26_V61_SCOPE_CHANGED'));}
 function invalidate(){
  const previous=binding;suspend();binding=null;identity=null;approved=false;session=null;grantScope=null;
  approvalBinding?.clear();
  if(scope[BINDING]===previous)delete scope[BINDING];
  if(previous&&available())try{sender.postMessage({schema:PREFIX+'request.v1',action:'health.invalidate',requestId:random(),binding:previous});}catch{}
 }
 function onMessage(event){
  const v=event?.detail;
  if(!binding||v?.binding!==binding||!available())return;
  // Native withdrawal must clear the opaque binding even when offline or
  // hidden; only acquisition/ready events require the active network scope.
  if(shape(v,['schema','binding','state'])&&v.schema===PREFIX+'state.v1'&&v.state==='withdrawn'){
   invalidate();onState('withdrawn');return;
  }
  if(!canRun())return;
  try{if(!same(identity,actor())){invalidate();return;}}catch{invalidate();return;}
  if(shape(v,['schema','binding','state'])&&v.schema===PREFIX+'state.v1'&&['ready','withdrawn'].includes(v.state)){
   approved=true;onState('ready');return;
  }
  if(pending&&v?.requestId===pending.id)pending.receive(v);
 }
 function request(action,extra,signal,parse){
  if(pending)throw Error('M26_V61_NATIVE_BUSY');
  const id=random(),expected=identity,lease=epoch;check(expected,lease,signal);
  return new Promise((resolve,reject)=>{
   let timer=null,finished=false;
   const finish=(error,result)=>{
    if(finished)return;finished=true;if(pending?.id===id)pending=null;
    if(timer!==null)scope.clearTimeout(timer);signal?.removeEventListener?.('abort',onAbort);
    if(error)reject(error);else resolve(result);
   };
   const onAbort=()=>finish(Error('M26_V61_SCOPE_CHANGED'));
   pending={id,finish,receive(v){try{
    check(expected,lease,signal);
    if(shape(v,['schema','requestId','binding','error'])&&v.schema===PREFIX+'error.v1')throw Error(v.error==='M26_V54_APPLE_CURSOR_INVALID'?v.error:'M26_V61_NATIVE_READ_FAILED');
    finish(null,parse(v,id));
   }catch(e){finish(e);}}};
   timer=scope.setTimeout(()=>finish(Error('M26_V61_NATIVE_TIMEOUT')),30000);
   signal?.addEventListener?.('abort',onAbort,{once:true});
   if(signal?.aborted){onAbort();return;}
   try{sender.postMessage({schema:PREFIX+'request.v1',action,requestId:id,binding,...extra});}catch(e){finish(e);}
  });
 }
 async function bind({signal,status=null,verifiedSession=null}={}){
  const expected=actor(),lease=epoch;check(expected,lease,signal);
  const token=await getToken();check(expected,lease,signal);
  if(typeof token!=='string'||token.length<10)throw Error('M26_V61_SESSION_REQUIRED');
  if(binding&&!same(identity,expected))invalidate();
  const bindingLease=epoch;
  if(approvalBinding){
   const currentSession=sessionDiscriminator(scope,token);
   if(!currentSession||currentSession!==verifiedSession){invalidate();throw Error('M26_V61_SESSION_CHANGED');}
   const current=()=>{try{check(expected,bindingLease,signal);return true;}catch{return false;}};
   const restored=await approvalBinding.resolve({identity:expected,token,status,stillCurrent:current});
   check(expected,bindingLease,signal);
   if(!restored){invalidate();return false;}
   if(binding!==restored){
    // A different live session/grant rotates the binding in native too.
    suspend();binding=restored;identity=expected;approved=false;scope[BINDING]=binding;
   }
   session=currentSession;grantScope=Object.freeze({grantId:status.grantId,revocationCursor:status.revocationCursor});
  }else if(!binding){binding=random();identity=expected;scope[BINDING]=binding;}
  approved=await request('health.bind',{},signal,v=>{
   if(!shape(v,['schema','requestId','binding','approved'])||v.schema!==PREFIX+'bound.v1'||typeof v.approved!=='boolean')throw Error('M26_V61_BIND_INVALID');
   return v.approved;
  });
  return approved;
 }
 function assertBoundToken(token){
  if(approvalBinding&&(!session||sessionDiscriminator(scope,token)!==session)){invalidate();throw Error('M26_V61_SESSION_CHANGED');}
 }
 function assertBoundGrant(status){
  if(approvalBinding&&(!grantScope||!status?.authorized||status.grantId!==grantScope.grantId||status.revocationCursor!==grantScope.revocationCursor)){invalidate();throw Error('M26_V61_GRANT_CHANGED');}
 }
 async function readCandidatePage({days,cursor=null,signal,status=null}={}){
  if(!approved||!binding||![7,30].includes(days)||(cursor!==null&&!UUID.test(cursor)))throw Error('M26_V61_LOCAL_APPROVAL_REQUIRED');
  const expected=actor(),lease=epoch;
  if(!same(identity,expected)){invalidate();throw Error('M26_V61_SCOPE_CHANGED');}
  const token=await getToken();check(expected,lease,signal);
  if(typeof token!=='string'||token.length<10)throw Error('M26_V61_SESSION_REQUIRED');
  assertBoundToken(token);assertBoundGrant(status);
  return request('health.readPage',{days,cursor},signal,(v,id)=>{
   if(!shape(v,['schema','requestId','binding','page'])||v.schema!==PREFIX+'page.v1')throw Error('M26_V61_PAGE_INVALID');
   return normalizeAppleQaCandidatePage({schema:'iberfit.connected360.apple.qa.candidate.v1',requestId:id,page:v.page},{days,cursor,at:now()});
  });
 }
 if(available())scope.addEventListener(EVENT,onMessage);
 function destroy(){invalidate();dead=true;scope.removeEventListener?.(EVENT,onMessage);}
 return Object.freeze({available,bind,readCandidatePage,assertBoundToken,assertBoundGrant,suspend,invalidate,destroy});
}

// Canary-only lifecycle. No timers for polling, no auto-authorization.
export function createAppleForegroundQaSync({scope=globalThis,transport,getIdentity,getToken,canRun,onPersisted=()=>{},onResult=()=>{},onError=()=>{},now=()=>Date.now(),persistentApproval=false}={}){
 const active=()=>transport?.connected360AppleCandidateAvailable?.()===true&&canRun();
 let dead=false,ready=false;
 const approvalBinding=persistentApproval?createAppleForegroundApprovalBinding({scope}):null;
 const native=createAppleForegroundQaChannel({scope,getIdentity,getToken,canRun:()=>!dead&&active(),now,approvalBinding,onState:state=>{
  ready=state==='ready';
  if(ready)void trigger({force:true}).catch(onError);
  else {scheduler.invalidate();coordinator.invalidate();}
 }});
 const available=()=>!dead&&active()&&native.available();
 const coordinator=createAppleExerciseCandidateSync({transport,native,getIdentity,getToken,canRun:()=>available()&&ready,now,
  validateToken:token=>native.assertBoundToken(token),validateStatus:status=>native.assertBoundGrant(status)});
 const scheduler=createWearableForegroundSync({canRun:available,now,run:async({signal})=>{
  // Persisted local intent is not authorization. Validate the current
  // server session and grant before even attempting native restoration.
  let status=null,verifiedSession=null;
  if(approvalBinding){
   const expected=getIdentity();
   const sameOwner=()=>{const current=getIdentity();return expected?.role==='client'&&current?.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;};
   const token=await getToken();
   verifiedSession=sessionDiscriminator(scope,token);
   if(!verifiedSession||!sameOwner()){native.invalidate();return {skipped:'session-changed'};}
   if(signal.aborted||!available())return {skipped:'invalidated'};
   status=verifyAppleExerciseStatus(await transport.connected360AppleCandidateStatus(token,{signal}));
   if(signal.aborted||!available()||!sameOwner())return {skipped:'invalidated'};
   if(!status.authorized){coordinator.invalidate();ready=false;return {skipped:status.reason};}
  }
  const local=await native.bind({signal,status,verifiedSession});
  if(signal.aborted)return {skipped:'invalidated'};
  ready=local;
  if(!local)return {skipped:'local-approval-required'};
  // Coalesce confirmed writes across the bounded sweep. A later page can
  // fail after an earlier page committed; still notify the same live owner.
  let persisted=null;
  const owner={...getIdentity()};
  const sameLiveOwner=()=>{const current=getIdentity();return current?.role==='client'&&owner?.role==='client'&&current.ownerId===owner.ownerId&&current.clientId===owner.clientId;};
  try{
   const result=await runConnected360ForegroundPages({signal,canRun:()=>available()&&ready,
    runPage:()=>coordinator.runPage({signal}),onPage:page=>{if(page?.ok===true&&(page.inserted||page.updated))persisted=page;},now});
   if(!signal.aborted&&available()&&ready&&sameLiveOwner())onResult(result,{persisted:Boolean(persisted)});
   return result;
  }finally{
   if(persisted&&!signal.aborted&&available()&&ready&&sameLiveOwner())onPersisted(persisted);
  }
 }});
 function trigger(options){return scheduler.trigger(options);}
 function suspend(){scheduler.invalidate();coordinator.suspend();native.suspend();ready=false;}
 function invalidate(){scheduler.invalidate();coordinator.invalidate();ready=false;}
 function destroy(){if(dead)return;invalidate();dead=true;coordinator.destroy();native.destroy();}
 return Object.freeze({available,trigger,suspend,invalidate,destroy});
}
