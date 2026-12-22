import {Buffer} from 'node:buffer';
// Server-side enrollment and rebind. No client-chosen account or session
// becomes authority: every transaction binds the verified Supabase bearer.
import {createHash,createPublicKey,randomBytes,verify} from 'node:crypto';
import {isP256Spki} from '../../../ultimate-bilateral-recovery/server/bilateral.mjs';
import {captureEnvironment,QA_PROJECT_REF} from '../../autonomy/server/verified-context.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
const check=(v)=>{if(!v)throw Error('CAPTURE_REGISTRY_DENIED')};
const exact=(o,ks)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
function binary(s,min,max){check(typeof s==='string'&&s.length<=Math.ceil(max*4/3)&&/^[A-Za-z0-9_-]+$/.test(s));const b=Buffer.from(s,'base64url');check(b.length>=min&&b.length<=max&&b.toString('base64url')===s);return b}
function key(spki,pin){
 const raw=binary(spki,1,512);check(isP256Spki(raw)&&hex.test(pin)&&createHash('sha256').update(raw).digest('hex')===pin);
 const k=createPublicKey({key:raw,format:'der',type:'spki'});
 check(k.export({format:'der',type:'spki'}).equals(raw));
 return k;
}
const scopeFields=['project','account','client','session','device','side'];
const validScope=(r,REF)=>exact(r,scopeFields)&&r.project===REF&&[r.account,r.client,r.session].every(x=>typeof x==='string'&&uuid.test(x))&&typeof r.device==='string'&&hex.test(r.device)&&['WATCH','PHONE'].includes(r.side);
export function enrollmentMessage(r,nonce,expires,projectRef=QA_PROJECT_REF){
 captureEnvironment(projectRef);
 check(validScope(r,projectRef)&&typeof nonce==='string'&&hex.test(nonce)&&Number.isSafeInteger(expires)&&expires>0);
 return ['IBERFIT_CAPTURE_DEVICE_ENROLL_V1',...scopeFields.map(k=>r[k]),nonce,expires].join('|');
}
const one=q=>{check(Array.isArray(q?.rows)&&q.rows.length===1);return q.rows[0]};
export function registeredMessage(r,nonce,expires,projectRef=QA_PROJECT_REF){
 return enrollmentMessage(r,nonce,expires,projectRef).replace('IBERFIT_CAPTURE_DEVICE_ENROLL_V1|','IBERFIT_CAPTURE_DEVICE_REGISTERED_V1|');
}
export function createRegistry({pool,bindVerifiedContext,receiptSpki,receiptPin,issuerPin,signReceipt,entropy=()=>randomBytes(32).toString('hex'),projectRef=QA_PROJECT_REF}={}){
 captureEnvironment(projectRef);
 check(typeof pool?.connect==='function'&&typeof bindVerifiedContext==='function'&&typeof signReceipt==='function'&&Buffer.isBuffer(receiptSpki));
 const receiptKey=key(receiptSpki.toString('base64url'),receiptPin);
 async function transaction(context,call){
   const db=await pool.connect();let discard=false;
   try{await db.query('BEGIN');await bindVerifiedContext(db,context);const value=await call(db);await db.query('COMMIT');return value}
   catch(e){discard=true;try{await db.query('ROLLBACK')}catch{}throw e}finally{db.release(discard)}
 }
 async function challenge(input,context){
   check(exact(input,['scope','spki'])&&validScope(input.scope,projectRef));const r=Object.freeze({...input.scope}),spki=input.spki;
   check(r.device!==receiptPin&&r.device!==issuerPin);key(spki,r.device);const nonce=entropy();check(typeof nonce==='string'&&hex.test(nonce));
   return transaction(context,async db=>{
     const {challenge:c}=one(await db.query('SELECT iberfit_capture_broker.enrollment_challenge($1::jsonb,$2,$3) AS challenge',[JSON.stringify(r),spki,nonce]));
     check(exact(c,['nonce','expires'])&&c.nonce===nonce&&Number.isSafeInteger(c.expires)&&c.expires>0);
     return Object.freeze({message:enrollmentMessage(r,c.nonce,c.expires,projectRef),nonce:c.nonce,expires:c.expires});
   });
 }
 async function enroll(input,context){
   check(exact(input,['scope','spki','nonce','expires','proof'])&&validScope(input.scope,projectRef)&&exact(input.proof,['message','signature']));
   const r=Object.freeze({...input.scope}),{spki,nonce,expires}=input,proof=Object.freeze({...input.proof});
   check(r.device!==receiptPin&&r.device!==issuerPin);const expected=enrollmentMessage(r,nonce,expires,projectRef),pub=key(spki,r.device);
   check(proof.message===expected&&verify('sha256',Buffer.from(expected,'ascii'),pub,binary(proof.signature,8,72)));
   await transaction(context,async db=>{
     const {enrolled:v}=one(await db.query('SELECT iberfit_capture_broker.enrollment_finish($1::jsonb,$2,$3,$4) AS enrolled',[JSON.stringify(r),spki,nonce,expires]));
     check(exact(v,['device','session','result'])&&v.device===r.device&&v.session===r.session&&v.result==='registered');
     return Object.freeze(v);
   });
   // Sign the exact result only after a successful COMMIT. An ambiguous commit
   // has no reply; an exact challenge retry is allowed while it is current.
   const expectedReceipt=registeredMessage(r,nonce,expires,projectRef),receipt=await signReceipt(expectedReceipt);
   check(exact(receipt,['message','signature'])&&receipt.message===expectedReceipt&&verify('sha256',Buffer.from(expectedReceipt,'ascii'),receiptKey,binary(receipt.signature,8,72)));
   return Object.freeze(receipt);
 }
 // Lost or replaced device can be revoked by the current account holder.
 // Does NOT close any reservation or delete records.
 async function revoke(input,context){
   check(exact(input,['client','device'])&&typeof input.client==='string'&&uuid.test(input.client)&&typeof input.device==='string'&&hex.test(input.device));
   const {client,device}=input;
   return transaction(context,async db=>{
     const {revoked}=one(await db.query('SELECT iberfit_capture_broker.revoke_device($1::uuid,$2) AS revoked',[client,device]));check(revoked===true);
     return Object.freeze({device,result:'revoked'});
   });
 }
 return Object.freeze({challenge,enroll,revoke});
}
