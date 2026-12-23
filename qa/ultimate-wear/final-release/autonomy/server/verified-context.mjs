import {Buffer} from 'node:buffer';
// Candidate server transport auth for QA only. A user bearer is verified by
// the actual Auth server; JWT fields are never accepted just by decoding.
// No service key, no client-supplied role/session override, no token logged or
// given to the watch. Requires a dedicated trusted backend connection.
export const QA_PROJECT_REF='gjztkdwfmunnzhtvxrsu';
export const PRODUCTION_PROJECT_REF='pjhmrhejsoofmouedavw';
export function captureEnvironment(projectRef=QA_PROJECT_REF){
 if(projectRef!==QA_PROJECT_REF&&projectRef!==PRODUCTION_PROJECT_REF)deny();
 return Object.freeze({projectRef,origin:projectRef===QA_PROJECT_REF?'https://m26-canary.iberfit.cl':'https://app.iberfit.cl',authIssuer:'https://'+projectRef+'.supabase.co/auth/v1'});
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const deny=()=>{throw Error('CAPTURE_AUTH_DENIED')};
function claims(token){
 if(typeof token!=='string'||token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))deny();
 try{const payload=token.split('.')[1];const raw=Buffer.from(payload,'base64url');if(raw.toString('base64url')!==payload)deny();return JSON.parse(raw.toString('utf8'))}catch{deny()}
}
function publicKey(key,projectRef){
 if(typeof key!=='string'||key.length>8192)deny();
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return;
 const c=claims(key);if(c?.role!=='anon'||c?.ref!==projectRef)deny();
}
export function createVerifiedContext({apiKey,fetchImpl=globalThis.fetch,clock=()=>Date.now(),timeoutMs=5000,projectRef=QA_PROJECT_REF}={}){
 const {authIssuer:ISS}=captureEnvironment(projectRef);
 publicKey(apiKey,projectRef);
 if(typeof fetchImpl!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000)deny();
 return async (db,context)=>{
   if(!context||typeof context!=='object'||typeof context.token!=='string')deny();
   const token=context.token,c=claims(token),now=Math.floor(clock()/1000);
   if(!c||c.iss!==ISS||c.aud!=='authenticated'||c.role!=='authenticated'||!uuid.test(c.sub??'')||!uuid.test(c.session_id??'')||
   c.is_anonymous===true||!Number.isSafeInteger(c.exp)||c.exp<=now||!Number.isSafeInteger(c.iat)||c.iat>now+60||c.iat>=c.exp||
   !['aal1','aal2'].includes(c.aal))deny();
   let u;const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
     const response=await fetchImpl(ISS+'/user',{method:'GET',headers:{apikey:apiKey,authorization:'Bearer '+token,accept:'application/json'},redirect:'error',cache:'no-store',signal:controller.signal});
     if(!response.ok||controller.signal.aborted||!response.body?.getReader)deny();
     const reader=response.body.getReader();let n=0;const parts=[];
     try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>65536){await reader.cancel();deny()}parts.push(Buffer.from(value))}}finally{reader.releaseLock()}
     u=JSON.parse(Buffer.concat(parts).toString('utf8'));
     if(controller.signal.aborted)deny();
   }catch{deny()}finally{clearTimeout(timer)}
   if(!u||u.id!==c.sub||u.role!=='authenticated'||u.is_anonymous===true||c.exp<=Math.floor(clock()/1000))deny();
   // Transaction-local, minimal verified fields only. Original SQL additionally
   // locks live auth.sessions, user profile, access, consent, registration.
   const clean={sub:c.sub,session_id:c.session_id,iss:ISS,aud:'authenticated',role:'authenticated',exp:c.exp,iat:c.iat,aal:c.aal,is_anonymous:false};
   await db.query("SELECT pg_catalog.set_config('request.jwt.claims',$1,true),pg_catalog.set_config('request.jwt.claim.sub',$2,true),pg_catalog.set_config('request.jwt.claim.role','authenticated',true)",[JSON.stringify(clean),c.sub]);
 };
}
