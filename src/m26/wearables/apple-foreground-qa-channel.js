import {normalizeAppleQaCandidatePage} from './apple-qa-native-channel.js';
import {createAppleExerciseCandidateSync} from './v53-apple-authorization-contract.js';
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
export function createAppleForegroundQaChannel({scope=globalThis,getIdentity,getToken,canRun,onState=()=>{},now=()=>Date.now()}={}){
 const sender=scope.webkit?.messageHandlers?.[HANDLER];
 let dead=false,binding=null,identity=null,approved=false,pending=null,epoch=0;
 const available=()=>!dead&&isAppleForegroundQaAvailable(scope)&&scope.webkit.messageHandlers[HANDLER]===sender;
 const actor=()=>{const a=getIdentity();if(a?.role!=='client'||!UUID.test(a.ownerId||'')||!UUID.test(a.clientId||''))throw Error('M26_V61_CLIENT_REQUIRED');return {ownerId:a.ownerId,clientId:a.clientId};};
 const same=(a,b)=>a?.ownerId===b?.ownerId&&a?.clientId===b?.clientId;
 const random=()=>{const id=scope.crypto.randomUUID();if(!UUID.test(id))throw Error('M26_V61_RANDOM_REQUIRED');return id;};
 function check(expected,lease,signal){
  if(!available()||!canRun()||signal?.aborted||epoch!==lease||!same(expected,actor()))throw Error('M26_V61_SCOPE_CHANGED');
 }
 function suspend(){epoch++;const p=pending;pending=null;p?.finish(Error('M26_V61_SCOPE_CHANGED'));}
 function invalidate(){
  const previous=binding;suspend();binding=null;identity=null;approved=false;
  if(scope[BINDING]===previous)delete scope[BINDING];
  if(previous&&available())try{sender.postMessage({schema:PREFIX+'request.v1',action:'health.invalidate',requestId:random(),binding:previous});}catch{}
 }
 function onMessage(event){
  const v=event?.detail;
  if(!binding||v?.binding!==binding||!available()||!canRun())return;
  try{if(!same(identity,actor())){invalidate();return;}}catch{invalidate();return;}
  if(shape(v,['schema','binding','state'])&&v.schema===PREFIX+'state.v1'&&['ready','withdrawn'].includes(v.state)){
   if(v.state==='withdrawn'){invalidate();onState('withdrawn');return;}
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
 async function bind({signal}={}){
  const expected=actor(),lease=epoch;check(expected,lease,signal);
  const token=await getToken();check(expected,lease,signal);
  if(typeof token!=='string'||token.length<10)throw Error('M26_V61_SESSION_REQUIRED');
  if(binding&&!same(identity,expected))invalidate();
  if(!binding){binding=random();identity=expected;scope[BINDING]=binding;}
  approved=await request('health.bind',{},signal,v=>{
   if(!shape(v,['schema','requestId','binding','approved'])||v.schema!==PREFIX+'bound.v1'||typeof v.approved!=='boolean')throw Error('M26_V61_BIND_INVALID');
   return v.approved;
  });
  return approved;
 }
 async function readCandidatePage({days,cursor=null,signal}={}){
  if(!approved||!binding||![7,30].includes(days)||(cursor!==null&&!UUID.test(cursor)))throw Error('M26_V61_LOCAL_APPROVAL_REQUIRED');
  const expected=actor(),lease=epoch;
  if(!same(identity,expected)){invalidate();throw Error('M26_V61_SCOPE_CHANGED');}
  const token=await getToken();check(expected,lease,signal);
  if(typeof token!=='string'||token.length<10)throw Error('M26_V61_SESSION_REQUIRED');
  return request('health.readPage',{days,cursor},signal,(v,id)=>{
   if(!shape(v,['schema','requestId','binding','page'])||v.schema!==PREFIX+'page.v1')throw Error('M26_V61_PAGE_INVALID');
   return normalizeAppleQaCandidatePage({schema:'iberfit.connected360.apple.qa.candidate.v1',requestId:id,page:v.page},{days,cursor,at:now()});
  });
 }
 if(available())scope.addEventListener(EVENT,onMessage);
 function destroy(){invalidate();dead=true;scope.removeEventListener?.(EVENT,onMessage);}
 return Object.freeze({available,bind,readCandidatePage,suspend,invalidate,destroy});
}

// Canary-only lifecycle. No timers for polling, no auto-authorization.
export function createAppleForegroundQaSync({scope=globalThis,transport,getIdentity,getToken,canRun,onPersisted=()=>{},onResult=()=>{},onError=()=>{},now=()=>Date.now()}={}){
 const active=()=>transport?.connected360AppleCandidateAvailable?.()===true&&canRun();
 let dead=false,ready=false;
 const native=createAppleForegroundQaChannel({scope,getIdentity,getToken,canRun:()=>!dead&&active(),now,onState:state=>{
  ready=state==='ready';
  if(ready)void trigger({force:true}).catch(onError);
  else {scheduler.invalidate();coordinator.invalidate();}
 }});
 const available=()=>!dead&&active()&&native.available();
 const coordinator=createAppleExerciseCandidateSync({transport,native,getIdentity,getToken,canRun:()=>available()&&ready,now});
 const scheduler=createWearableForegroundSync({canRun:available,now,run:async({signal})=>{
  const local=await native.bind({signal});
  if(signal.aborted)return {skipped:'invalidated'};
  ready=local;
  if(!local)return {skipped:'local-approval-required'};
  const result=await runConnected360ForegroundPages({signal,canRun:()=>available()&&ready,
    runPage:()=>coordinator.runPage({signal}),onPage:page=>{if(page?.ok===true&&(page.inserted||page.updated))onPersisted(page);},now});
  if(!signal.aborted&&available()&&ready)onResult(result);
  return result;
 }});
 function trigger(options){return scheduler.trigger(options);}
 function suspend(){scheduler.invalidate();coordinator.suspend();native.suspend();ready=false;}
 function invalidate(){scheduler.invalidate();coordinator.invalidate();ready=false;}
 function destroy(){if(dead)return;invalidate();dead=true;coordinator.destroy();native.destroy();}
 return Object.freeze({available,trigger,suspend,invalidate,destroy});
}
