// Account handoff candidate. No bridge is auto-discovered, no JWT is passed to
// native, and no server call occurs until a certified host invokes bind().
const REF='gjztkdwfmunnzhtvxrsu';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const HEX=/^[0-9a-f]{64}$/u;
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(i=>Object.hasOwn(x,i));
const validId=v=>typeof v==='string'&&UUID.test(v);
const scopeOk=s=>s?.role==='client'&&validId(s.actorId)&&validId(s.clientId)&&s.lease&&typeof s.lease==='object';
const same=(a,b)=>scopeOk(b)&&a.actorId===b.actorId&&a.clientId===b.clientId&&a.lease===b.lease;
const fail=()=>{throw Error('M26_NATIVE_BINDING_DENIED');};
export function createFreeActivityNativeBinding({runtime,enabled,bridge,issueProof,getScope,subscribeScope,timeoutMs=10000,historyEnabled=false}={}){
 if(enabled!==true||runtime?.enabled!==true||runtime?.canary!==true||runtime?.qaOnly!==true||runtime?.host!=='m26-canary.iberfit.cl'||runtime?.projectRef!==REF||!bridge||!['challenge','accept','retire'].every(k=>typeof bridge[k]==='function')||typeof issueProof!=='function'||typeof getScope!=='function'||typeof subscribeScope!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)fail();
 if(typeof historyEnabled!=='boolean'||historyEnabled&&typeof bridge.acquirePage!=='function')fail();
 let closed=false,active=null,bound=null,reading=null,lastPage=null;
 const invalidate=()=>{const old=active;active=null;bound=null;reading=null;lastPage=null;old?.abort();try{bridge.retire();}catch{}};
 // An unavailable or throwing authority is not an authenticated scope.
 const readScope=()=>{try{return getScope();}catch{return null;}};
 let unsubscribe;try{unsubscribe=subscribeScope(()=>{const scope=readScope();if((active&&!same(active.scope,scope))||(bound&&!same(bound,scope))||(reading&&!same(reading.scope,scope)))invalidate();});if(typeof unsubscribe!=='function')fail();}catch(error){closed=true;invalidate();throw error;}
 async function bindProof(){
  if(closed||active)fail();const s=readScope();if(!scopeOk(s)){invalidate();fail();}if(bound&&!same(bound,s))invalidate();const expected=Object.freeze({...s});const ctrl=new AbortController();const run={scope:expected,abort:()=>ctrl.abort()};active=run;bound=null;lastPage=null;
  const check=()=>{if(closed||active!==run||ctrl.signal.aborted||!same(expected,readScope()))fail();};
  let timer;let abortReject;const cancel=new Promise((_,reject)=>{abortReject=()=>reject(Error('M26_NATIVE_BINDING_RETIRED'));ctrl.signal.addEventListener('abort',abortReject,{once:true});timer=setTimeout(()=>ctrl.abort(),timeoutMs);});
  try{return await Promise.race([cancel,(async()=>{
   check();const challenge=await bridge.challenge();check();if(typeof challenge!=='string'||!HEX.test(challenge))fail();
   const proof=await issueProof({clientId:expected.clientId,challenge},{signal:ctrl.signal});check();
   if(!exact(proof,['message','signature'])||typeof proof.message!=='string'||proof.message.length>512||typeof proof.signature!=='string'||!/^[0-9a-f]{128}$/u.test(proof.signature))fail();
   // The native verifier checks signature and challenge. This local check
   // also prevents relaying another owner's proof into the current document.
   const f=proof.message.split('|');if(f.length!==8||f[0]!=='IBERFIT_NATIVE_BINDING_V1'||f[1]!==REF||f[2]!==expected.actorId||f[3]!==expected.clientId||!validId(f[4])||f[5]!==challenge)fail();
   const ack=await bridge.accept({message:proof.message,signature:proof.signature});check();if(!exact(ack,['bound'])||ack.bound!==true)fail();bound=expected;return true;
  })()]);}catch(e){if(active===run)invalidate();throw e;}finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',abortReject);if(active===run)active=null;}
 }
 // The same explicit bridge now satisfies the owner-history reader contract.
 // Reuse the live page proof between pages; no periodic renewal or discovery.
 async function acquirePage(request,{signal}={}){
  if(!historyEnabled||closed||active||reading||signal?.aborted)fail();
  const expected=readScope();if(!scopeOk(expected)){invalidate();fail();}
  // Do not reuse a mutable scope object supplied by the host.
  const scope=Object.freeze({...expected}),run={scope};reading=run;
  const check=()=>{if(closed||reading!==run||signal?.aborted||!same(scope,readScope()))fail();};
  const abort=()=>invalidate();signal?.addEventListener('abort',abort,{once:true});
  try{
   check();if(!bound||!same(bound,scope)||lastPage?.isCurrent()!==true){await bindProof();check();}
   const lease=await bridge.acquirePage(request,{signal});check();
   if(typeof lease?.text!=='string'||typeof lease.isCurrent!=='function'||lease.isCurrent()!==true)fail();
   let retired=false;const receipt=bound;
   const page=Object.freeze({text:lease.text,isCurrent:()=>{if(closed||bound!==receipt||lastPage!==page||!same(scope,readScope())||signal?.aborted||lease.isCurrent()!==true)retired=true;return !retired;}});
   lastPage=page;return page;
  }catch(e){if(reading===run)invalidate();throw e;}finally{signal?.removeEventListener('abort',abort);if(reading===run)reading=null;}
 }
 return Object.freeze({bind(){if(reading)fail();return bindProof();},acquirePage,invalidate,destroy(){if(closed)return;closed=true;invalidate();unsubscribe();}});
}
