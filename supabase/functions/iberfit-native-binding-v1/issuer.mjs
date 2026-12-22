// Server-side candidate, not deployed. The caller must authorize the current
// access token through the canonical SQL gateway; no identity from request body.
import {bindingDeployment,QA_PROJECT_REF} from './scope-rpc.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const LAB=new Set(['00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000027']);
const HEX=/^[0-9a-f]{64}$/u;
const validId=v=>typeof v==='string'&&UUID.test(v)&&!LAB.has(v);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(i=>Object.hasOwn(x,i));
const fail=()=>{throw Error('CL360_NATIVE_BINDING_DENIED');};
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const ONLINE_TTL=60000, OFFLINE_TTL=6*60*60*1000;
export function createNativeBindingIssuer({authorize,signingKey,clock=()=>Date.now(),cryptoImpl=globalThis.crypto,enabled=false,offlineEnabled=false,projectRef=QA_PROJECT_REF}={}){
 const {projectRef:REF,production}=bindingDeployment(projectRef);
 if(enabled!==true||typeof authorize!=='function'||!signingKey||signingKey.type!=='private'||signingKey.algorithm?.name!=='ECDSA'||signingKey.algorithm?.namedCurve!=='P-256'||!signingKey.usages.includes('sign'))fail();
 return async function issue({token,request,signal}={}){
  if(signal?.aborted||typeof token!=='string'||token.length<1||token.length>8192)fail();
  const offline=exact(request,['operation','challenge','clientId','workoutId'])&&request.operation==='offline-capture';
  if(offline?(production||offlineEnabled!==true):!exact(request,['challenge','clientId']))fail();
  // Snapshot before the first await. Neither the caller nor the authority
  // callback can change which challenge/client/workout is signed afterwards.
  const {challenge,clientId,workoutId}=request;
  if(typeof challenge!=='string'||!HEX.test(challenge)||!validId(clientId)||(offline&&!validId(workoutId)))fail();
  const a=await authorize({token,request:{clientId,challenge},signal});
  if(signal?.aborted||!exact(a,['schema','projectRef','ownerId','clientId','sessionId','challenge'])||a.schema!=='iberfit.native-binding-authority.v1'||a.projectRef!==REF||a.clientId!==clientId||a.challenge!==challenge||![a.ownerId,a.clientId,a.sessionId].every(validId))fail();
  // The local native verifier independently requires a current online proof,
  // same session, trusted native gesture and a single-use challenge. A signed
  // offline envelope is capture-only, never a bearer token or history grant.
  const ttl=offline?OFFLINE_TTL:ONLINE_TTL;
  const now=clock();if(!Number.isSafeInteger(now)||now<0||now>8640000000000000-ttl)fail();
  const fields=offline?['IBERFIT_OFFLINE_CAPTURE_V1',REF,a.ownerId,clientId,a.sessionId,workoutId,challenge,now,now+ttl]:['IBERFIT_NATIVE_BINDING_V1',REF,a.ownerId,clientId,a.sessionId,challenge,now,now+ttl];
  const message=fields.join('|');
  const signature=hex(await cryptoImpl.subtle.sign({name:'ECDSA',hash:'SHA-256'},signingKey,new TextEncoder().encode(message)));
  if(signal?.aborted||signature.length!==128)fail();
  return Object.freeze({message,signature});
 };
}
