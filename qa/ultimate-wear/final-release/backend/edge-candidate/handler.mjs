import {createNativeBindingIssuer} from './issuer.mjs';
import {createGuidedIssuer} from './guided-issuer.mjs';
import {createScopeAuthorityRpc} from './scope-rpc.mjs';
import {createNativeBindingAuthorityRpc} from './authorized-rpc.mjs';
const ORIGIN='https://m26-canary.iberfit.cl';
const QA_URL='https://gjztkdwfmunnzhtvxrsu.supabase.co';
const LIMIT=1024;
const QA_CLIENT=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const validQaClient=v=>typeof v==='string'&&QA_CLIENT.test(v)&&!['00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000027'].includes(v);

const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const bytes=value=>{if(typeof value!=='string'||value.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/u.test(value))throw Error('CL360_KEY_CONFIG');return Uint8Array.from(atob(value),c=>c.charCodeAt(0));};
// Private key is dedicated to this protocol. Pin must match the independently
// approved native build pin; neither is taken from a browser or request.
export async function loadNativeBindingKey({privatePkcs8,publicSpki,publicSha256,cryptoImpl=globalThis.crypto}={}){
 if(typeof publicSha256!=='string'||!/^[a-f0-9]{64}$/u.test(publicSha256))throw Error('CL360_KEY_CONFIG');
 const pub=bytes(publicSpki),priv=bytes(privatePkcs8);
 try{
  if(hex(await cryptoImpl.subtle.digest('SHA-256',pub))!==publicSha256)throw Error('CL360_KEY_PIN');
  const algorithm={name:'ECDSA',namedCurve:'P-256'};
  const [privateKey,publicKey]=await Promise.all([cryptoImpl.subtle.importKey('pkcs8',priv,algorithm,false,['sign']),cryptoImpl.subtle.importKey('spki',pub,algorithm,false,['verify'])]);
  const challenge=cryptoImpl.getRandomValues(new Uint8Array(32));
  const sig=await cryptoImpl.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,challenge);
  if(!await cryptoImpl.subtle.verify({name:'ECDSA',hash:'SHA-256'},publicKey,sig,challenge))throw Error('CL360_KEY_MISMATCH');
  return privateKey;
 }finally{priv.fill(0);}
}
function reply(status,body,origin){
 const headers={'cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin','content-type':'application/json; charset=utf-8'};
 if(origin===ORIGIN)Object.assign(headers,{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','access-control-max-age':'60'});
 return new Response(body===null?null:JSON.stringify(body),{status,headers});
}
async function boundedJson(req,signal){
 const length=req.headers.get('content-length');if(length!==null&&(!/^\d+$/u.test(length)||Number(length)>LIMIT))throw Error('BODY');
 const reader=req.body?.getReader();if(!reader)throw Error('BODY');
 const abort=()=>{reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 let n=0;const chunks=[];
 try{
  while(true){const {done,value}=await reader.read();if(signal.aborted)throw Error('ABORT');if(done)break;n+=value.byteLength;if(n>LIMIT)throw Error('BODY');chunks.push(value);}
  const all=new Uint8Array(n);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
 }finally{signal.removeEventListener('abort',abort);abort();}
}
// The gateway must independently validate the JWT. The user-scoped SQL RPC
// remains the only authority for identity and live session; CORS is not auth.
export function createNativeBindingHandler({enabled=false,offlineEnabled=false,offlineClientId,guidedEnabled=false,guidedClientId,guidedSigningKey,supabaseUrl,publishableKey,signingKey,cryptoImpl=globalThis.crypto,fetchImpl=globalThis.fetch,clock=()=>Date.now(),timeoutMs=10000}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('CL360_TIMEOUT');
 const ready=enabled===true&&supabaseUrl===QA_URL;
 const captureReady=offlineEnabled===true&&validQaClient(offlineClientId);
 const issue=ready?createNativeBindingIssuer({authorize:createNativeBindingAuthorityRpc({publishableKey,fetchImpl}),signingKey,cryptoImpl,clock,enabled:true,offlineEnabled:captureReady}):null;
 const guided=ready&&guidedEnabled===true&&validQaClient(guidedClientId)&&guidedSigningKey?createGuidedIssuer({enabled:true,qaClientId:guidedClientId,authorizeScope:createScopeAuthorityRpc({kind:'guided',publishableKey,fetchImpl}),signingKey:guidedSigningKey,cryptoImpl,clock}):null;
 let inFlight=0;
 return async function handle(req){
  const origin=req.headers.get('origin');
  if(origin!==ORIGIN)return reply(403,{code:'CL360_ORIGIN_DENIED'},origin);
  if(!issue)return reply(503,{code:'CL360_BINDING_UNAVAILABLE'},origin);
  if(req.method==='OPTIONS')return req.headers.get('access-control-request-method')==='POST'?reply(204,null,origin):reply(405,{code:'CL360_METHOD'},origin);
  if(req.method!=='POST')return reply(405,{code:'CL360_METHOD'},origin);
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415,{code:'CL360_BODY'},origin);
  const bearer=req.headers.get('authorization')??'',token=bearer.startsWith('Bearer ')?bearer.slice(7):'';
  if(token.length>8192||!JWT.test(token))return reply(401,{code:'CL360_AUTH_REQUIRED'},origin);
  if(req.headers.get('apikey')!==publishableKey)return reply(403,{code:'CL360_AUTH_REQUIRED'},origin);
  if(inFlight>=4)return reply(429,{code:'CL360_BUSY'},origin);
  inFlight++;
  const ctrl=new AbortController();const abort=()=>ctrl.abort();req.signal.addEventListener('abort',abort,{once:true});if(req.signal.aborted)abort();
  let timer;const expired=new Promise((_,reject)=>{const stop=()=>reject(Error('ABORT'));if(ctrl.signal.aborted)stop();else ctrl.signal.addEventListener('abort',stop,{once:true});timer=setTimeout(abort,timeoutMs);});
  // Keep the worker slot occupied until a cancelled upstream task really exits.
  const work=(async()=>{if(ctrl.signal.aborted)throw Error('ABORT');const request=await boundedJson(req,ctrl.signal);
   // Independent QA client gate before the upstream RPC; the SQL gateway
   // still establishes identity, active session and its own release scope.
   if(request?.operation==='offline-capture'&&(!captureReady||request.clientId!==offlineClientId))throw Error('CL360_CAPTURE_SCOPE');
   if(request?.operation==='guided-authority'){
    if(!guided||request.clientId!==guidedClientId)throw Error('CL360_GUIDED_SCOPE');
    return await guided({token,request,signal:ctrl.signal});
   }
   return await issue({token,request,signal:ctrl.signal});})();
  work.then(()=>{inFlight--;},()=>{inFlight--;});
  try{const proof=await Promise.race([work,expired]);if(ctrl.signal.aborted)throw Error('ABORT');return reply(200,proof,origin);}
  catch{return reply(ctrl.signal.aborted?503:403,{code:ctrl.signal.aborted?'CL360_BINDING_UNAVAILABLE':'CL360_BINDING_DENIED'},origin);}
  finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);abort();}
 };
}

// Real entrypoint configuration is shared with the executable Node tests.
// No default client, no secret logging, no production target. Invalid offline
// configuration leaves normal identity proof available, never capture.
/**
 * @param {{getEnv?: (name: string) => string | undefined, cryptoImpl?: Crypto, fetchImpl?: typeof fetch, clock?: () => number}} [options]
 */
export async function createConfiguredNativeBindingHandler({getEnv,cryptoImpl=globalThis.crypto,fetchImpl=globalThis.fetch,clock=()=>Date.now()}={}){
 const disabled=createNativeBindingHandler();
 try{
  if(typeof getEnv!=='function'||getEnv('IBERFIT_CL360_BINDING_ENABLED')!=='true'||getEnv('SUPABASE_URL')!==QA_URL)return disabled;
  const signingKey=await loadNativeBindingKey({privatePkcs8:getEnv('IBERFIT_CL360_BINDING_PKCS8'),publicSpki:getEnv('IBERFIT_CL360_BINDING_SPKI'),publicSha256:getEnv('IBERFIT_CL360_BINDING_PIN_SHA256'),cryptoImpl});
  const offlineClientId=getEnv('IBERFIT_CL360_OFFLINE_QA_CLIENT_ID');
  const guidedClientId=getEnv('IBERFIT_CL360_GUIDED_QA_CLIENT_ID');
  let guidedSigningKey;
  if(getEnv('IBERFIT_CL360_GUIDED_AUTHORITY_ENABLED')==='true'&&validQaClient(guidedClientId)){
   try{guidedSigningKey=await loadNativeBindingKey({privatePkcs8:getEnv('IBERFIT_CL360_GUIDED_PKCS8'),publicSpki:getEnv('IBERFIT_CL360_GUIDED_SPKI'),publicSha256:getEnv('IBERFIT_CL360_GUIDED_PIN_SHA256'),cryptoImpl});
    if(getEnv('IBERFIT_CL360_GUIDED_PIN_SHA256')===getEnv('IBERFIT_CL360_BINDING_PIN_SHA256'))guidedSigningKey=undefined;
   }catch{guidedSigningKey=undefined;}
  }
  return createNativeBindingHandler({enabled:true,guidedEnabled:!!guidedSigningKey,guidedClientId,guidedSigningKey,supabaseUrl:QA_URL,publishableKey:getEnv('IBERFIT_CL360_BINDING_PUBLISHABLE_KEY'),signingKey,cryptoImpl,fetchImpl,clock,offlineEnabled:getEnv('IBERFIT_CL360_OFFLINE_CAPTURE_ENABLED')==='true'&&validQaClient(offlineClientId),offlineClientId});
 }catch{return disabled;}
}
