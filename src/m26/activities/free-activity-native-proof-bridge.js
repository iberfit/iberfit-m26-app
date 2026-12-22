import {nativeProofEnvironment} from './native-proof-environment.js';
// Explicit QA proof ingress and optional read-only history. Never auto-discover a port.
const fail=()=>Error('M26_NATIVE_PROOF_BRIDGE_UNAVAILABLE');
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
export function createNativeProofBridge({enabled=false,runtime,port,timeoutMs=3000,cryptoImpl=globalThis.crypto,historyEnabled=false,captureEnabled=false,isVisible,subscribeVisibility,monotonic=()=>globalThis.performance.now()}={}){
 const environment=nativeProofEnvironment(runtime);
 if(enabled!==true||!environment||typeof port?.postMessage!=='function'||typeof cryptoImpl?.getRandomValues!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>10000)throw fail();
 const {schema:SCHEMA,production}=environment;
 if(production&&captureEnabled)throw fail();
 if(typeof historyEnabled!=='boolean'||typeof captureEnabled!=='boolean'||historyEnabled&&captureEnabled||(historyEnabled||captureEnabled)&&(typeof isVisible!=='function'||typeof subscribeVisibility!=='function'||typeof monotonic!=='function'))throw fail();
 let pending=null,closed=false,phase='idle',bound=false,generation=0;
 const visible=()=>{try{return isVisible()===true;}catch{return false;}};
 const now=()=>{try{return monotonic();}catch{return NaN;}};
 const id=()=>Array.from(cryptoImpl.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 const send=(action,fields={},requestId=id())=>port.postMessage(JSON.stringify({schema:SCHEMA,id:requestId,action,...fields}));
 const cancel=()=>{const old=pending;pending=null;phase='idle';bound=false;generation++;if(old){clearTimeout(old.timer);old.reject(fail());}};
 const retire=()=>{cancel();try{send('retire');}catch{}};
 const listener=e=>{
  const p=pending;if(!p||typeof e?.data!=='string'||e.data.length>(p.action==='history'?50000:1024))return;
  let m;try{m=JSON.parse(e.data);}catch{return;}
  if(m?.schema!==SCHEMA||m.id!==p.id)return;
  if(p.action==='challenge'&&exact(m,['schema','id','challenge'])&&typeof m.challenge==='string'&&/^[a-f0-9]{64}$/u.test(m.challenge)){
   pending=null;clearTimeout(p.timer);phase='challenged';p.resolve(m.challenge);
  }else if(p.action==='accept'&&exact(m,['schema','id','bound'])&&m.bound===true){
   pending=null;clearTimeout(p.timer);phase='idle';bound=true;p.resolve({bound:true});
  }else if(p.action==='capture-challenge'&&exact(m,['schema','id','challenge','workoutId'])&&/^[a-f0-9]{64}$/u.test(m.challenge||'')&&typeof m.challenge==='string'&&typeof m.workoutId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(m.workoutId)&&visible()){
   pending=null;clearTimeout(p.timer);phase='capture-challenged';p.resolve({challenge:m.challenge,workoutId:m.workoutId});
  }else if(p.action==='capture-accept'&&exact(m,['schema','id','submitted'])&&m.submitted===true&&visible()){
   pending=null;clearTimeout(p.timer);phase='idle';p.resolve({submitted:true});
  }else if(p.action==='history'&&exact(m,['schema','id','page','remainingMs'])&&typeof m.page==='string'&&m.page.length<=24000&&Number.isSafeInteger(m.remainingMs)&&m.remainingMs>0&&m.remainingMs<=60000&&visible()){
   const deadline=p.started+m.remainingMs,received=now(),version=generation;
   if(!Number.isFinite(deadline)||!Number.isFinite(received)||received<p.started||received>=deadline){retire();return;}
   pending=null;clearTimeout(p.timer);
   let invalid=false,last=received;
   const isCurrent=()=>{const t=now();if(closed||!bound||generation!==version||port.onmessage!==listener||!visible()||!Number.isFinite(t)||t<last||t>=deadline)invalid=true;last=t;return !invalid;};
   p.resolve(Object.freeze({text:m.page,isCurrent}));
  }else retire();
 };
 if(port.onmessage!=null)throw fail();
 port.onmessage=listener;
 let unsubscribe=()=>{};
 if(historyEnabled||captureEnabled){try{unsubscribe=subscribeVisibility(()=>{if(!visible())retire();});if(typeof unsubscribe!=='function')throw fail();}catch(e){if(port.onmessage===listener)port.onmessage=null;retire();throw e;}}
 const request=(action,fields)=>{
  if(closed||pending||port.onmessage!==listener)throw fail();
  return new Promise((resolve,reject)=>{const requestId=id();const timer=setTimeout(retire,timeoutMs);pending={id:requestId,action,resolve,reject,timer,started:now()};try{send(action,fields,requestId);}catch{retire();}});
 };
 async function acquirePage({after=null,limit=10}={}, {signal}={}){
  if(!historyEnabled||!bound||!visible()||phase!=='idle'||pending||signal?.aborted||!Number.isInteger(limit)||limit<1||limit>10||!(after===null||typeof after==='string'&&/^athletic-catalog-v1-[a-f0-9]{64}-[a-f0-9]{64}$/u.test(after)))throw fail();
  const abort=()=>retire();signal?.addEventListener('abort',abort,{once:true});
  try{generation++;const lease=await request('history',{after,limit});if(signal?.aborted||!lease.isCurrent()){retire();throw fail();}return lease;}
  finally{signal?.removeEventListener('abort',abort);}
 }
 return Object.freeze({captureChallenge(){if(!captureEnabled||!bound||!visible()||phase!=='idle'||pending)throw fail();return request('capture-challenge',{});},captureAccept(proof){if(!captureEnabled||!bound||!visible()||phase!=='capture-challenged'||!exact(proof,['message','signature'])||typeof proof.message!=='string'||proof.message.length>512||typeof proof.signature!=='string'||!/^[a-f0-9]{128}$/u.test(proof.signature))throw fail();return request('capture-accept',proof);},challenge(){if(phase!=='idle'||pending)throw fail();bound=false;generation++;return request('challenge',{});},accept(proof){if(phase!=='challenged'||!exact(proof,['message','signature'])||typeof proof.message!=='string'||proof.message.length>512||typeof proof.signature!=='string'||!/^[a-f0-9]{128}$/u.test(proof.signature))throw fail();return request('accept',proof);},acquirePage,retire,destroy(){if(closed)return;closed=true;retire();try{unsubscribe();}finally{if(port.onmessage===listener)port.onmessage=null;}}});
}
