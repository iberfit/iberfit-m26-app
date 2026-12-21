// QA candidate. The SQL RPC jointly authenticates identity and active scope;
// only returned receipt fields are signed. No full prescription leaves SQL.
const REF='gjztkdwfmunnzhtvxrsu';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const HEX=/^[a-f0-9]{64}$/u;
const LAB=new Set(['00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000027']);
const real=v=>typeof v==='string'&&ID.test(v)&&!LAB.has(v);
const id=v=>typeof v==='string'&&ID.test(v);
const hex=v=>typeof v==='string'&&HEX.test(v);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const deny=()=>{throw Error('CL360_GUIDED_DENIED');};
const keys=['operation','accountId','clientId','authSession','occurrenceId','sessionId','executionId','channel','peerHash','bindingId','nonce'];
const ids=['accountId','clientId','authSession','occurrenceId','sessionId','executionId'];
export function createGuidedIssuer({enabled=false,qaClientId,authorizeScope,signingKey,clock=()=>Date.now(),cryptoImpl=globalThis.crypto}={}){
 if(enabled!==true||!real(qaClientId)||typeof authorizeScope!=='function'||signingKey?.type!=='private'||
    signingKey.algorithm?.name!=='ECDSA'||signingKey.algorithm?.namedCurve!=='P-256'||!signingKey.usages.includes('sign'))deny();
 return async ({token,request,signal}={})=>{
   if(signal?.aborted||typeof token!=='string'||!token.length||token.length>8192||!exact(request,keys))deny();
   const r=Object.freeze({...request});
   if(r.operation!=='guided-authority'||r.clientId!==qaClientId||![r.accountId,r.clientId,r.authSession].every(real)||
      ![r.occurrenceId,r.sessionId,r.executionId,r.channel,r.bindingId].every(id)||!hex(r.peerHash)||!hex(r.nonce))deny();
   const scope=Object.freeze(Object.fromEntries(ids.map(k=>[k,r[k]])));
   const a=await authorizeScope({token,request:{...scope,challenge:r.nonce},signal});
   if(signal?.aborted||!exact(a,['schema','projectRef',...ids,'challenge'])||
      a.schema!=='iberfit.wear-guided-authority.v1'||a.projectRef!==REF||a.challenge!==r.nonce||
      !ids.every(k=>a[k]===scope[k]))deny();
   const now=clock(),ttl=60000;
   if(!Number.isSafeInteger(now)||now<0||now>8640000000000000-ttl)deny();
   const message=['IBERFIT_GUIDED_AUTHORITY_V1',REF,...ids.map(k=>a[k]),r.channel,r.peerHash,r.bindingId,r.nonce,now,now+ttl].join('|');
   const signed=await cryptoImpl.subtle.sign({name:'ECDSA',hash:'SHA-256'},signingKey,new TextEncoder().encode(message));
   const signature=Array.from(new Uint8Array(signed),v=>v.toString(16).padStart(2,'0')).join('');
   if(signal?.aborted||signature.length!==128)deny();
   return Object.freeze({message,signature});
 };
}
