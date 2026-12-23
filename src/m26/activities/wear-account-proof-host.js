import {createPhoneCaptureTransport,wearCaptureEnvironment,WEAR_CAPTURE_QA_REF} from './wear-capture-broker-client.js';
// Foreground origin-bound account-proof issuer. Native selects the peer and verifies the
// signature, scope and deadline. This host never sends a bearer or starts capture.
const SCHEMA='iberfit.wear.account-proof.host.v1';
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
export function createWearAccountProofHost({scope,doc,currentScope,subscribeScope,issueProof,bind,apiKey,getToken,fetchImpl,projectRef=WEAR_CAPTURE_QA_REF,monotonic=()=>globalThis.performance.now()}){
 let environment;try{environment=wearCaptureEnvironment(projectRef)}catch{return null}
 const {channel:CHANNEL,gesture:GESTURE,origin,production}=environment;
 // Production cannot be discovered from a peer or from a QA port. The trusted
 // application mount must choose the project and the origin must match.
 if(production&&scope?.location?.origin!==origin)return null;
 const port=scope[CHANNEL];
 if(typeof port?.postMessage!=='function'||port.onmessage!=null)return null;
 let closed=false,armed=false,run=null,version=0,unsubscribe=()=>{},boundAt=null;
 const visible=()=>!closed&&scope[CHANNEL]===port&&doc.visibilityState==='visible'&&Boolean(currentScope());
 const send=(action,extra={})=>port.postMessage(JSON.stringify({schema:SCHEMA,action,...extra}));
 const invalidate=()=>{version++;armed=false;boundAt=null;run?.abort();run=null;try{send('retire')}catch{}};
 const gesture=async()=>{
  if(!visible()||run)return;
  const v=++version,owner=currentScope();armed=false;
  try{await bind();if(v!==version||!visible()||currentScope()!==owner)return;boundAt=monotonic();armed=true;send('ready')}
  catch{if(v===version)invalidate()}
 };
 const listener=async e=>{
  if(!armed||!visible()||run||typeof e?.data!=='string'||e.data.length>12000)return;
  let m;try{m=JSON.parse(e.data)}catch{return}
  const owner=currentScope();
  if(m?.schema===SCHEMA&&m.action==='broker'){
   if(!exact(m,['schema','action','id','authority','operation','payload'])||typeof m.id!=='string'||!/^[0-9a-f-]{36}$/.test(m.id))return;
   const a=m.authority;
   if(!exact(a,['peer','channel','device','side','account','client','session','registered'])||a.account!==owner.actorId||a.client!==owner.clientId||a.side!=='WATCH'||
    !['enroll-challenge','enroll-finish','reserve','cancel-unstarted','recover-bound','complete'].includes(m.operation)||typeof a.registered!=='boolean'||(!['enroll-challenge','enroll-finish'].includes(m.operation)&&a.registered!==true)||typeof getToken!=='function'||typeof apiKey!=='string'){send('broker-error',{id:m.id});return}
   const authority=Object.freeze({...a}),v=version;
   let transport;
   const live=()=>armed&&visible()&&v===version&&currentScope()===owner;
   try{
    transport=createPhoneCaptureTransport({enabled:true,apiKey,origin:scope.location?.origin,projectRef,
      getSession:()=>live()?{role:'client',project:projectRef,account:owner.actorId,client:owner.clientId,session:authority.session,token:getToken()}:null,
      getPeerAuthority:()=>live()?authority:null,fetchImpl});
    const ctrl={abort:()=>transport.retire()};run=ctrl;
    const result=await transport.exchange(a.peer,a.channel,m.operation,m.payload);
    if(run===ctrl&&live())send('broker-result',{id:m.id,result});
   }catch{if(live())send('broker-error',{id:m.id})}
   finally{transport?.retire();if(run&&v===version)run=null}
   return;
  }
  if(e.data.length>512||!exact(m,['schema','action','id','clientId','challenge'])||m.schema!==SCHEMA||m.action!=='issue'||
   typeof m.id!=='string'||!/^[0-9a-f-]{36}$/.test(m.id)||m.clientId!==owner.clientId||
   typeof m.challenge!=='string'||!/^[a-f0-9]{64}$/.test(m.challenge))return;
  const ctrl=new AbortController(),v=version;run=ctrl;
  const timer=setTimeout(()=>ctrl.abort(),9000);
  try{
   // Renew the phone lease only on real watch traffic, not background polling.
   const now=monotonic();if(!Number.isFinite(now)||!Number.isFinite(boundAt)||now<boundAt)throw Error('WEAR_PROOF_CLOCK');
   if(now-boundAt>=25000){await bind();if(run!==ctrl||ctrl.signal.aborted||v!==version||!armed||!visible()||currentScope()!==owner)throw Error('WEAR_PROOF_RETIRED');boundAt=monotonic();}
   const proof=await issueProof({clientId:m.clientId,challenge:m.challenge},{signal:ctrl.signal});
   if(run!==ctrl||ctrl.signal.aborted||v!==version||!armed||!visible()||currentScope()!==owner)return;
   send('result',{id:m.id,message:proof.message,signature:proof.signature});
  }catch{if(v===version)invalidate()}
  finally{clearTimeout(timer);if(run===ctrl)run=null}
 };
 const visibility=()=>{if(!visible())invalidate()};
 try{
  port.onmessage=listener;
  scope.addEventListener(GESTURE,gesture);scope.addEventListener('pagehide',invalidate);
  doc.addEventListener('visibilitychange',visibility);unsubscribe=subscribeScope(visibility);
  if(typeof unsubscribe!=='function')throw Error('WEAR_SCOPE_INVALID');
 }catch{destroy();return null}
 function destroy(){if(closed)return;invalidate();closed=true;scope.removeEventListener(GESTURE,gesture);
  scope.removeEventListener('pagehide',invalidate);doc.removeEventListener('visibilitychange',visibility);
  if(typeof unsubscribe==='function')unsubscribe();if(port.onmessage===listener)port.onmessage=null}
 return Object.freeze({invalidate,destroy});
}
