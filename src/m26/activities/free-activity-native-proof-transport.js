import {nativeProofEnvironment} from './native-proof-environment.js';
const HEX=/^[a-f0-9]{64}$/u;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const fail=()=>{throw Error('M26_NATIVE_PROOF_UNAVAILABLE');};
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const validId=v=>typeof v==='string'&&UUID.test(v);
// This is a user-scoped transport, never an automatic native bridge discovery.
// Token stays in HTTPS to the exact QA endpoint and is never given to Android.
export function createNativeProofTransport({runtime,enabled=false,publishableKey,getSession,fetchImpl=globalThis.fetch,captureEnabled=false}={}){
 const environment=nativeProofEnvironment(runtime);
 if(enabled!==true||!environment||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||typeof getSession!=='function'||typeof fetchImpl!=='function')fail();
 const {projectRef:REF,production}=environment,URL=`https://${REF}.supabase.co/functions/v1/iberfit-native-binding-v1`;
 if(production&&captureEnabled)fail();
 return async function issueProof(request,{signal}={}){
  const offline=captureEnabled===true&&exact(request,['operation','clientId','challenge','workoutId'])&&request.operation==='offline-capture';
  if(signal?.aborted||(!offline&&!exact(request,['clientId','challenge'])))fail();
  // Snapshot the request before any asynchronous work: caller mutation must
  // never change the account or challenge associated with this exchange.
  const {clientId,challenge,workoutId}=request;
  if(!validId(clientId)||typeof challenge!=='string'||!HEX.test(challenge)||(offline&&!validId(workoutId)))fail();
  const session=getSession();if(!session||typeof session.accessToken!=='string'||session.accessToken.length>8192||!JWT.test(session.accessToken)||session.clientId!==clientId||session.role!=='client'||!validId(session.actorId)||!session.lease||typeof session.lease!=='object')fail();
  const token=session.accessToken,lease=session.lease,owner=session.actorId;
  const check=()=>{const s=getSession();if(signal?.aborted||!s||s.lease!==lease||s.actorId!==owner||s.clientId!==clientId||s.role!=='client'||s.accessToken!==token)fail();};
  check();
  const response=await fetchImpl(URL,{method:'POST',headers:{apikey:publishableKey,authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(offline?{operation:'offline-capture',clientId,challenge,workoutId}:{clientId,challenge}),redirect:'error',credentials:'omit',cache:'no-store',signal});
  check();if(!response.ok)fail();const proof=await response.json();check();
  if(!exact(proof,['message','signature'])||typeof proof.message!=='string'||proof.message.length>512||typeof proof.signature!=='string'||!/^[a-f0-9]{128}$/u.test(proof.signature))fail();
  // Only correlation here; signature and expiry remain native authority.
  const fields=proof.message.split('|');
  if(fields[1]!==REF||fields[2]!==owner||fields[3]!==clientId||!validId(fields[4]))fail();
  if(offline?(fields.length!==9||fields[0]!=='IBERFIT_OFFLINE_CAPTURE_V1'||fields[5]!==workoutId||fields[6]!==challenge):(fields.length!==8||fields[0]!=='IBERFIT_NATIVE_BINDING_V1'||fields[5]!==challenge))fail();
  return Object.freeze({message:proof.message,signature:proof.signature});
 };
}
