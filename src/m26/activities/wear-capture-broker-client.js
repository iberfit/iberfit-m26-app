// Existing authenticated phone WebView owns the bearer. Native radio relay
// never sees it. Use only a fixed deployment endpoint; no URL from peer, no retries
// that change the sporting nonce, no second sign-in or token store.
export const WEAR_CAPTURE_QA_REF='gjztkdwfmunnzhtvxrsu';
export const WEAR_CAPTURE_PRODUCTION_REF='pjhmrhejsoofmouedavw';
export function wearCaptureEnvironment(projectRef=WEAR_CAPTURE_QA_REF){
 if(projectRef!==WEAR_CAPTURE_QA_REF&&projectRef!==WEAR_CAPTURE_PRODUCTION_REF)deny();
 const production=projectRef===WEAR_CAPTURE_PRODUCTION_REF;
 return Object.freeze({projectRef,production,origin:production?'https://app.iberfit.cl':'https://m26-canary.iberfit.cl',
  url:'https://'+projectRef+'.supabase.co/functions/v1/iberfit-capture-broker-v1',
  channel:production?'IBERFIT_WEAR_ACCOUNT_PROOF':'IBERFIT_WEAR_ACCOUNT_PROOF_QA',
  gesture:production?'m26:wear-proof-gesture':'m26:wear-proof-qa-gesture'});
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const hex=/^[a-f0-9]{64}$/u;
const exact=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(i=>Object.hasOwn(x,i));
const deny=()=>{throw Error('CAPTURE_PHONE_TRANSPORT_DENIED')};
const identityFields=['project','account','client','session','device','side'];
const reqFields=[...identityFields,'activity','sport','nonce'];
const validScope=(r,REF)=>r?.project===REF&&[r.account,r.client,r.session].every(x=>typeof x==='string'&&uuid.test(x))&&typeof r.device==='string'&&hex.test(r.device)&&['WATCH','PHONE'].includes(r.side);
function scope(operation,payload){
 if(['reserve','cancel-unstarted'].includes(operation)){
   if(!exact(payload.request,reqFields))deny();return payload.request;
 }
 if(['complete','recover-bound'].includes(operation)){
   const f=payload.grant?.message?.split('|');
   if(!Array.isArray(f)||f.length!==13||f[0]!=='IBERFIT_EXCLUSIVE_CAPTURE_V1')deny();
   return Object.fromEntries(identityFields.map((k,i)=>[k,f[i+1]]));
 }
 if(['enroll-challenge','enroll-finish'].includes(operation)){
   if(!exact(payload.scope,identityFields))deny();return payload.scope;
 }
 deny();
}
const equal=(a,b,ks)=>ks.every(k=>a?.[k]===b?.[k]);
export function createPhoneCaptureTransport({enabled=false,apiKey,origin,getSession,getPeerAuthority,fetchImpl=globalThis.fetch,timeoutMs=14000,projectRef=WEAR_CAPTURE_QA_REF}={}){
 const {projectRef:REF,origin:ORIGIN,url:URL,production}=wearCaptureEnvironment(projectRef);
 if(enabled!==true||origin!==ORIGIN||production&&!/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(apiKey||'')||typeof apiKey!=='string'||apiKey.length>8192||!apiKey||typeof getSession!=='function'||typeof getPeerAuthority!=='function'||typeof fetchImpl!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>15000)deny();
 let retired=false,busy=false,generation=0,cancel=null;
 const retire=()=>{retired=true;generation++;cancel?.()};
 function active(peer,channel,op,r){
   if(retired)deny();const a=getPeerAuthority(),s=getSession();
   // Actual native owner supplies chosen peer + channel and registered key.
   // Enrollment may use locally approved candidate pin, not peer-provided.
   if(!a||a.peer!==peer||a.channel!==channel||a.device!==r.device||a.side!==r.side||a.side!=='WATCH'||a.account!==r.account||a.client!==r.client||
    !s||s.role!=='client'||s.project!==REF||s.account!==r.account||s.client!==r.client||s.session!==a.session||typeof s.token!=='string'||s.token.length>8192||!s.token)deny();
   if(['reserve','enroll-challenge','enroll-finish'].includes(op)&&r.session!==s.session)deny();
   return Object.freeze({session:s.session,token:s.token,peer,channel,device:r.device,account:r.account,client:r.client,generation});
 }
 async function exchange(peer,channel,operation,payload){
   if(busy||retired||typeof peer!=='string'||peer.length>128||!uuid.test(channel||'')||typeof operation!=='string'||!payload||typeof payload!=='object')deny();
   const snapshot=JSON.stringify(payload);if(new TextEncoder().encode(snapshot).length>7500)deny();const p=JSON.parse(snapshot);
   const r=scope(operation,p);if(!validScope(r,REF))deny();const before=active(peer,channel,operation,r);
   const still=()=>{const n=active(peer,channel,operation,r);if(!equal(n,before,['session','peer','channel','device','account','client','generation']))deny()};
   busy=true;
   const ctrl=new AbortController();cancel=()=>ctrl.abort();let timer;
   const deadline=new Promise((_,reject)=>{ctrl.signal.addEventListener('abort',()=>reject(Error('CAPTURE_TIMEOUT')),{once:true});timer=setTimeout(cancel,timeoutMs)});
   const work=(async()=>{
     still();
     const response=await fetchImpl(URL,{method:'POST',headers:{apikey:apiKey,authorization:'Bearer '+before.token,'content-type':'application/json'},body:JSON.stringify({operation,payload:p}),redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:ctrl.signal});
     if(!response.ok||ctrl.signal.aborted||!response.body?.getReader)deny();
     const reader=response.body.getReader(),parts=[];let size=0;const stop=()=>{void reader.cancel().catch(()=>{})};ctrl.signal.addEventListener('abort',stop,{once:true});
     try{while(true){const {done,value}=await reader.read();if(ctrl.signal.aborted)deny();if(done)break;size+=value.byteLength;if(size>4096)deny();parts.push(value)}}
     finally{ctrl.signal.removeEventListener('abort',stop);stop()}
     const raw=new Uint8Array(size);let offset=0;for(const part of parts){raw.set(part,offset);offset+=part.byteLength}
     const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));still();if(ctrl.signal.aborted)deny();
     if(operation==='enroll-challenge'){
       if(!exact(value,['message','nonce','expires'])||typeof value.nonce!=='string'||!hex.test(value.nonce)||!Number.isSafeInteger(value.expires)||value.message!==['IBERFIT_CAPTURE_DEVICE_ENROLL_V1',...identityFields.map(k=>r[k]),value.nonce,value.expires].join('|'))deny();
     }else if(!exact(value,['message','signature'])||typeof value.message!=='string'||value.message.length>768||!/^[!-~]+$/.test(value.message)||typeof value.signature!=='string'||!/^[A-Za-z0-9_-]{11,100}$/.test(value.signature))deny();
     // Only signed evidence returned (or exact enrollment challenge). Watch
     // verifies pinned signature and semantic scope before applying anything.
     return Object.freeze(value);
   })();
   void work.then(()=>{busy=false},()=>{busy=false}).catch(()=>{});
   try{return await Promise.race([work,deadline])}finally{clearTimeout(timer);cancel=null;ctrl.abort()}
 }
 return Object.freeze({exchange,retire});
}
