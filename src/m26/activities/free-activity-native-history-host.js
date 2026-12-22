import {nativeProofEnvironment} from './native-proof-environment.js';
import {createWearAccountProofHost} from './wear-account-proof-host.js';
import {createNativeProofBridge} from './free-activity-native-proof-bridge.js';
import {createNativeProofTransport} from './free-activity-native-proof-transport.js';
import {createFreeActivityNativeBinding} from './free-activity-native-binding.js';

const CAPTURE_CHANNEL='IBERFIT_CONNECTED360_NATIVE_CAPTURE_QA';
const GESTURE='m26:native-capture-qa-gesture';
// Only explicitly certified deployment metadata and a native port compose this adapter. Construction
// is local and lazy (after unlock); signing happens only on a consented read.
// Absence of a native bridge never disables the existing web history.
export function createFreeActivityNativeHistoryHost({enabled=false,captureEnabled=false,canCapture=()=>false,runtime,scope=globalThis,getScope,subscribeScope,getToken,fetchImpl=scope.fetch,cryptoImpl=scope.crypto}={}){
 const environment=nativeProofEnvironment(runtime);
 if(enabled!==true||!environment)return null;
 const {production,projectRef}=environment,CHANNEL=production?'IBERFIT_CONNECTED360_NATIVE_BINDING':'IBERFIT_CONNECTED360_NATIVE_BINDING_QA';
 let bridge,binding,capture,wearProof,used=false,disposed=false;
 try{
  const port=scope[CHANNEL],doc=scope.document;
  if(typeof port?.postMessage!=='function'||port.onmessage!=null||typeof doc?.addEventListener!=='function'||typeof doc?.removeEventListener!=='function'||typeof scope.addEventListener!=='function'||typeof scope.removeEventListener!=='function'||typeof getScope!=='function'||typeof subscribeScope!=='function'||typeof getToken!=='function')return null;
  const initial=getScope();
  if(initial?.role!=='client'||!initial.lease||typeof initial.lease!=='object')return null;
  const owner=Object.freeze({...initial});
  const currentScope=()=>{try{const actor=getScope();return actor?.role==='client'&&actor.actorId===owner.actorId&&actor.clientId===owner.clientId&&actor.lease===owner.lease?owner:null;}catch{return null;}};
  const issueProof=createNativeProofTransport({runtime,enabled:true,publishableKey:runtime.publishableKey,getSession:()=>{const actor=currentScope();return actor?{...actor,accessToken:getToken()}:null;},fetchImpl});
  let active=true;
  const visible=()=>active&&scope[CHANNEL]===port&&doc.visibilityState==='visible';
  const subscribeVisibility=fn=>{
   const hide=()=>{active=false;fn();},show=()=>{active=true;fn();};
   doc.addEventListener('visibilitychange',fn);scope.addEventListener('pagehide',hide);scope.addEventListener('pageshow',show);
   return ()=>{doc.removeEventListener('visibilitychange',fn);scope.removeEventListener('pagehide',hide);scope.removeEventListener('pageshow',show);};
  };
  bridge=createNativeProofBridge({enabled:true,runtime,port,historyEnabled:true,isVisible:visible,subscribeVisibility,cryptoImpl,monotonic:()=>scope.performance.now()});
  binding=createFreeActivityNativeBinding({runtime,enabled:true,bridge,issueProof,getScope:currentScope,subscribeScope,historyEnabled:true});
  wearProof=createWearAccountProofHost({scope,doc,currentScope,subscribeScope,issueProof,bind:()=>binding.bind(),apiKey:runtime.publishableKey,getToken,fetchImpl,projectRef});
  if(!production&&captureEnabled===true){
   // An independent channel prevents history renewals from revoking a capture.
   // The Android arm is mandatory; a synthetic DOM event is not authority.
   capture=createCaptureHost({runtime,scope,doc,currentScope,subscribeScope,getToken,fetchImpl,cryptoImpl,canCapture});
  }
  return Object.freeze({
   captureBusy:()=>capture?.busy()===true,
   async acquirePage(request,options){if(disposed||!visible())throw Error('M26_NATIVE_HISTORY_UNAVAILABLE');used=true;return binding.acquirePage(request,options);},
   invalidate(){if(!disposed){capture?.invalidate();wearProof?.invalidate();if(used){used=false;binding.invalidate();}}},
   destroy(){if(disposed)return;disposed=true;try{capture?.destroy();wearProof?.destroy();binding.destroy();}finally{bridge.destroy();}}
  });
 }catch{try{capture?.destroy();wearProof?.destroy();binding?.destroy();}finally{bridge?.destroy();}return null;}
}

// Explicit native gesture only, foreground QA. No background claim. The
// signed online proof is renewed only while the foreground admission is live.
// Every individual receipt still expires in <=60s; no background authority.
function createCaptureHost({runtime,scope,doc,currentScope,subscribeScope,getToken,fetchImpl,cryptoImpl,canCapture}){
 let bridge,binding,run=null,closed=false,busyUntil=0,renewTimer=null,unsubscribe=()=>{};
 const port=scope[CAPTURE_CHANNEL];
 if(typeof port?.postMessage!=='function'||port.onmessage!=null||typeof canCapture!=='function')return null;
 const now=()=>scope.performance.now();
 let pageActive=true;
 const visible=()=>pageActive&&scope[CAPTURE_CHANNEL]===port&&doc.visibilityState==='visible';
 const subscribeVisibility=fn=>{
  const change=()=>{if(!visible())invalidate();fn();},hide=()=>{pageActive=false;change();},show=()=>{pageActive=true;change();};
  doc.addEventListener('visibilitychange',change);scope.addEventListener('pagehide',hide);scope.addEventListener('pageshow',show);
  return ()=>{doc.removeEventListener('visibilitychange',change);scope.removeEventListener('pagehide',hide);scope.removeEventListener('pageshow',show);};
 };
 const eligible=()=>{try{return !closed&&visible()&&Boolean(currentScope())&&canCapture()===true;}catch{return false;}};
 const invalidate=()=>{clearTimeout(renewTimer);renewTimer=null;run?.abort();run=null;binding?.invalidate();};
 const scheduleRenewal=delay=>{clearTimeout(renewTimer);renewTimer=setTimeout(()=>{renewTimer=null;void renew();},delay);};
 // A failed or lost acknowledgement retires the native lineage. Reserve the
 // web lane through the latest possible proof lifetime, even if the ACK is lost.
 async function renew(){
  if(run||!eligible()){invalidate();return;}
  const actor=currentScope(),ctrl=new AbortController();run=ctrl;
  busyUntil=now()+75000; // bounded 10s bind timeout + 60s proof + margin
  try{
   await binding.bind();
   if(run!==ctrl||ctrl.signal.aborted||!eligible()||currentScope()!==actor)throw Error('M26_CAPTURE_RETIRED');
   scheduleRenewal(30000);
  }catch{if(run===ctrl)invalidate();}
  finally{if(run===ctrl)run=null;}
 }
 try{
  const issueProof=createNativeProofTransport({runtime,enabled:true,captureEnabled:true,publishableKey:runtime.publishableKey,getSession:()=>{const actor=currentScope();return actor?{...actor,accessToken:getToken()}:null;},fetchImpl});
  bridge=createNativeProofBridge({enabled:true,runtime,port,captureEnabled:true,isVisible:visible,subscribeVisibility,cryptoImpl,monotonic:now});
  binding=createFreeActivityNativeBinding({runtime,enabled:true,bridge,issueProof,getScope:currentScope,subscribeScope});
  // The actual session subscription also aborts any outstanding HTTP grant.
  unsubscribe=subscribeScope(()=>{if(!currentScope())invalidate();});
  if(typeof unsubscribe!=='function')throw Error('M26_CAPTURE_SCOPE');
  const start=async()=>{
   if(run||now()<busyUntil)return;
   if(!eligible()){invalidate();return;}
   const actor=currentScope(),ctrl=new AbortController();run=ctrl;
   const check=()=>{if(run!==ctrl||ctrl.signal.aborted||!eligible()||currentScope()!==actor)throw Error('M26_CAPTURE_RETIRED');};
   const timer=setTimeout(()=>{ctrl.abort();if(run===ctrl)invalidate();},25000);
   try{
    check();await binding.bind();check();
    const {challenge,workoutId}=await bridge.captureChallenge();check();
    const proof=await issueProof({operation:'offline-capture',clientId:actor.clientId,challenge,workoutId},{signal:ctrl.signal});check();
    // Reserve conservatively even if the submission acknowledgement is lost.
    busyUntil=now()+65000;
    const ack=await bridge.captureAccept(proof);check();
    if(ack.submitted!==true)throw Error('M26_CAPTURE_DENIED');
    // The initial handshake may have consumed part of its 60s receipt.
    scheduleRenewal(15000);
   }catch{if(run===ctrl)invalidate();}
   finally{clearTimeout(timer);if(run===ctrl)run=null;}
  };
  const gesture=()=>{void start();};scope.addEventListener(GESTURE,gesture);
  return Object.freeze({busy:()=>Boolean(run)||now()<busyUntil,invalidate,destroy(){if(closed)return;closed=true;scope.removeEventListener(GESTURE,gesture);try{unsubscribe();invalidate();binding.destroy();}finally{bridge.destroy();}}});
 }catch{try{if(typeof unsubscribe==='function')unsubscribe();binding?.destroy();}finally{bridge?.destroy();}return null;}
}
