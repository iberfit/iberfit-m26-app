import {Buffer} from 'node:buffer';
// Runtime configuration is intentionally independent of the legacy hosted
// binding keys and elevated Supabase connection. Never fall back to either.
import {createPrivateKey,createPublicKey,createHash,sign,verify,randomBytes} from 'node:crypto';
import {createCaptureBroker} from './composition.mjs';
const REF='gjztkdwfmunnzhtvxrsu';
const deny=()=>{throw Error('CAPTURE_BROKER_CONFIG')};
const check=c=>{if(!c)deny()};
function binary(value,max){
 check(typeof value==='string'&&value.length<=Math.ceil(max*4/3)&&/^[A-Za-z0-9_-]+$/.test(value));
 const b=Buffer.from(value,'base64url');check(b.length>0&&b.length<=max&&b.toString('base64url')===value);return b;
}
function signer(getEnv,prefix,domains){
 const raw=binary(getEnv(prefix+'_PKCS8'),512);
 try{
   const key=createPrivateKey({key:raw,format:'der',type:'pkcs8'});
   check(key.asymmetricKeyType==='ec'&&key.asymmetricKeyDetails?.namedCurve==='prime256v1');
   const publicKey=createPublicKey(key),spki=publicKey.export({format:'der',type:'spki'}),pin=createHash('sha256').update(spki).digest('hex');
   check(pin===getEnv(prefix+'_PIN_SHA256'));
   const test=randomBytes(32);check(verify('sha256',test,publicKey,sign('sha256',test,key)));
   return {spki,pin,async sign(message){
     check(typeof message==='string'&&message.length<=768&&/^[!-~]+$/.test(message)&&domains.some(d=>message.startsWith(d+'|')));
     return Object.freeze({message,signature:sign('sha256',Buffer.from(message,'ascii'),key).toString('base64url')});
   }};
 }finally{raw.fill(0)}
}
function dedicatedUrl(raw){
 check(typeof raw==='string'&&raw.length<=4096);const u=new URL(raw);
 check(u.protocol==='postgresql:'&&u.hostname==='db.'+REF+'.supabase.co'&&u.port==='5432'&&
   u.username==='iberfit_capture_login'&&u.password.length>=32&&u.pathname==='/postgres'&&!u.search&&!u.hash);
 // Strict direct connection only. If the environment cannot provide IPv6 or
 // trusted TLS, fail closed rather than silently using a different pooler.
 return raw;
}
export function configureCaptureBroker({getEnv,makePool,fetchImpl,clock}={}){
 const disabled=()=>createCaptureBroker();
 let pool;
 try{
  if(typeof getEnv!=='function'||getEnv('SUPABASE_URL')!=='https://'+REF+'.supabase.co')return disabled();
  const enabled=getEnv('IBERFIT_CAPTURE_BROKER_ENABLED')==='true';
  const enrollmentOnly=getEnv('IBERFIT_CAPTURE_BROKER_ENROLLMENT_ONLY')==='true';
  // Exactly one explicit mode; conflicting switches never open routes.
  if(enabled===enrollmentOnly)return disabled();
  check(typeof makePool==='function');
  const apiKey=getEnv('IBERFIT_CAPTURE_BROKER_PUBLISHABLE_KEY');check(typeof apiKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(apiKey));
  const grant=signer(getEnv,'IBERFIT_CAPTURE_GRANT',['IBERFIT_EXCLUSIVE_CAPTURE_V1']);
  const receipt=signer(getEnv,'IBERFIT_CAPTURE_RECEIPT',['IBERFIT_CAPTURE_DEVICE_REGISTERED_V1','IBERFIT_CANONICAL_IMPORT_V1','IBERFIT_CAPTURE_CANCEL_V1','IBERFIT_CAPTURE_RECOVERY_V1']);
  check(grant.pin!==receipt.pin);
  const connectionString=dedicatedUrl(getEnv('IBERFIT_CAPTURE_BROKER_DATABASE_URL'));
  pool=makePool({connectionString,ssl:{rejectUnauthorized:true},max:2,connectionTimeoutMillis:4000,idleTimeoutMillis:10000,allowExitOnIdle:true});
  return createCaptureBroker({enabled,enrollmentOnly,apiKey,pool,issuerSpki:grant.spki,issuerPin:grant.pin,receiptSpki:receipt.spki,receiptPin:receipt.pin,signGrant:grant.sign,signReceipt:receipt.sign,fetchImpl,clock});
 }catch{try{Promise.resolve(pool?.end?.()).catch(()=>{})}catch{}return disabled()}
}
