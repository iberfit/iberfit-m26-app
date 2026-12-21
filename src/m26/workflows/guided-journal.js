/** Encrypted command metadata only. No sporting result, prescription or token.
 * Store must provide durable owner-isolated CAS; no fallback or eviction. */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const HASH=/^[a-f0-9]{64}$/u;
const MAX_BYTES=524288,MAX_OPS=1024;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export const fail=code=>{throw Error('WEAR_GUIDED_'+code)};
export const uid=v=>{if(typeof v!=='string'||!UUID.test(v))fail('IDENTITY_INVALID');return v};
export const rev=(v,min=0)=>Number.isSafeInteger(v)&&v>=min;
export function scopeOf(a){
  if(!a)fail('AUTHORITY_REQUIRED');
  return Object.freeze(Object.fromEntries(['accountId','clientId','occurrenceId','sessionId','executionId'].map(k=>[k,uid(a[k])])));
}
export const sameScope=(a,b)=>!!a&&!!b&&Object.keys(scopeOf(a)).every(k=>a[k]===b[k]);
export const hashValid=v=>typeof v==='string'&&HASH.test(v);
const coordText=v=>typeof v==='string'&&v.length>0&&v.length<=160&&!/[\u0000-\u001f\u007f]/u.test(v);
export const coordinateOf=c=>{
  if(!c||!coordText(c.blockId)||!coordText(c.exerciseId)||!Number.isInteger(c.setNumber)||c.setNumber<1||c.setNumber>100)fail('COORDINATE_INVALID');
  return {blockId:c.blockId,exerciseId:c.exerciseId,setNumber:c.setNumber};
};
export const canonicalIntent=v=>{
  if(!v||!['RECORD','SKIP'].includes(v.action)||!hashValid(v.intentHash)||!rev(v.occurrenceRevision)||!rev(v.executionRevision,1))fail('INTENT_INVALID');
  return {operationId:uid(v.operationId),intentHash:v.intentHash,action:v.action,coordinate:coordinateOf(v.coordinate),occurrenceRevision:v.occurrenceRevision,executionRevision:v.executionRevision};
};
const stable=v=>JSON.stringify(v);
const hex=v=>Array.from(new Uint8Array(v),b=>b.toString(16).padStart(2,'0')).join('');
export async function sha256(v,cryptoImpl=globalThis.crypto){return hex(await cryptoImpl.subtle.digest('SHA-256',enc.encode(stable(v))))}
const to64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)};
const from64=s=>{if(typeof s!=='string'||s.length>MAX_BYTES*2||!/^[A-Za-z0-9+/]*={0,2}$/u.test(s))fail('CIPHERTEXT_INVALID');return Uint8Array.from(atob(s),c=>c.charCodeAt(0))};
const terminal=s=>s==='APPLIED'||s==='REJECTED';
const states=new Set(['RESERVED','STAGED_LOCAL','COMMITTING','APPLIED','REJECTED']);
function proofOf(p,intent){
  if(!p||!['APPLIED','REJECTED'].includes(p.outcome)||p.operationId!==intent.operationId||p.intentHash!==intent.intentHash||
    p.action!==intent.action||stable(coordinateOf(p.coordinate))!==stable(intent.coordinate)||
    p.baseOccurrenceRevision!==intent.occurrenceRevision||p.baseExecutionRevision!==intent.executionRevision||
    !rev(p.occurrenceRevision,intent.occurrenceRevision)||!rev(p.executionRevision,intent.executionRevision)||
    !hashValid(p.receiptHash)||typeof p.canonicalOperationId!=='string')fail('PROOF_INVALID');
  uid(p.canonicalOperationId);
  // Canonical command ID must be exactly the reserved Wear operation ID.
  if(p.canonicalOperationId!==intent.operationId)fail('PROOF_OPERATION_MISMATCH');
  if(p.outcome==='APPLIED'&&(p.executionRevision<=intent.executionRevision||p.resolution!==(intent.action==='RECORD'?'RECORDED':'SKIPPED')))fail('PROOF_EFFECT_MISSING');
  if(p.outcome==='REJECTED'&&p.resolution!==null)fail('PROOF_REJECTION_INVALID');
  return {outcome:p.outcome,receiptHash:p.receiptHash,canonicalOperationId:p.canonicalOperationId,occurrenceRevision:p.occurrenceRevision,executionRevision:p.executionRevision,resolution:p.resolution};
}
export function createGuidedJournal({scope,store,keyProvider,enrollment,cryptoImpl=globalThis.crypto,maxOperations=MAX_OPS}={}){
  scope=scopeOf(scope);
  if(store?.capability!=='persistent-owner-isolated-atomic'||!['get','putIfAbsent','replaceIfEqual'].every(k=>typeof store[k]==='function')||
    typeof keyProvider!=='function'||typeof enrollment?.claimFirst!=='function'||!cryptoImpl?.subtle||!cryptoImpl?.getRandomValues||!Number.isInteger(maxOperations)||maxOperations<1||maxOperations>MAX_OPS)fail('DEPENDENCIES');
  const aad=enc.encode('IBERFIT|WEAR|GUIDED|JOURNAL|V1|'+stable(scope));
  const location=cryptoImpl.subtle.digest('SHA-256',aad).then(d=>'m26:wear-guided:v1:'+hex(d));
  const key=async()=>{const k=await keyProvider();if(k?.algorithm?.name!=='AES-GCM'||k?.algorithm?.length!==256||k.extractable!==false||!k.usages.includes('encrypt')||!k.usages.includes('decrypt'))fail('KEY_UNAVAILABLE');return k};
  async function read(){
    const etag=await store.get(await location);
    if(etag==null)fail('JOURNAL_NOT_ENROLLED_OR_LOST');
    if(typeof etag!=='string'||etag.length>MAX_BYTES*2)fail('CIPHERTEXT_INVALID');
    let wrapper,plain,data;
    try{wrapper=JSON.parse(etag);const iv=from64(wrapper.iv),cipher=from64(wrapper.data);if(wrapper.v!==1||iv.length!==12||cipher.length<16)fail('CIPHERTEXT_INVALID');
      plain=await cryptoImpl.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad},await key(),cipher);
      if(plain.byteLength>MAX_BYTES)fail('JOURNAL_TOO_LARGE');data=JSON.parse(dec.decode(plain));
    }catch{fail('JOURNAL_AUTHENTICATION_FAILED')}
    if(data?.v!==1||!sameScope(data.scope,scope)||!Array.isArray(data.entries)||data.entries.length>MAX_OPS)fail('JOURNAL_INVALID');
    const seen=new Set();let pending=0;
    for(const e of data.entries){const intent=canonicalIntent(e.intent);
      if(stable(intent)!==stable(e.intent)||seen.has(intent.operationId)||!states.has(e.state))fail('JOURNAL_INVALID');
      seen.add(intent.operationId);
      if(terminal(e.state)){
        if(e.proof?.outcome!==e.state||!hashValid(e.proof.receiptHash)||e.proof.canonicalOperationId!==intent.operationId||!rev(e.proof.occurrenceRevision,intent.occurrenceRevision)||!rev(e.proof.executionRevision,intent.executionRevision)||
          (e.state==='APPLIED'?(e.proof.executionRevision<=intent.executionRevision||e.proof.resolution!==(intent.action==='RECORD'?'RECORDED':'SKIPPED')):e.proof.resolution!==null))fail('JOURNAL_INVALID');
      }else{if(e.proof!==null)fail('JOURNAL_INVALID');pending++;}
    }
    if(pending>1)fail('JOURNAL_INVALID');
    return {etag,entries:data.entries};
  }
  async function write(current,entries){
    const plain=enc.encode(stable({v:1,scope,entries}));if(plain.length>MAX_BYTES)fail('JOURNAL_TOO_LARGE');
    const iv=cryptoImpl.getRandomValues(new Uint8Array(12)),data=await cryptoImpl.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},await key(),plain);
    const next=stable({v:1,iv:to64(iv),data:to64(new Uint8Array(data))}),name=await location;
    const won=current.etag===null?await store.putIfAbsent(name,next):await store.replaceIfEqual(name,current.etag,next);
    if(won!==true)fail('JOURNAL_CAS_CONFLICT');
    const confirmed=await read();if(confirmed.etag!==next||stable(confirmed.entries)!==stable(entries))fail('JOURNAL_READBACK_FAILED');
  }
  // Only the trusted native host may call this on a genuinely new execution.
  // claimFirst is independently durable, atomic, and never reset upon file loss.
  // A crash after claim but before ciphertext is deliberately blocked for recovery.
  async function initialize(){
    if(await store.get(await location)!=null){await read();return false;}
    if(await enrollment.claimFirst(scope)!==true)fail('JOURNAL_ENROLLMENT_DENIED');
    await write({etag:null,entries:[]},[]);return true;
  }
  async function reserve(v){
    const intent=canonicalIntent(v),current=await read(),old=current.entries.find(e=>e.intent.operationId===intent.operationId);
    if(old){if(stable(old.intent)!==stable(intent))fail('OPERATION_CONFLICT');return {fresh:false,state:old.state};}
    if(current.entries.some(e=>!terminal(e.state)))fail('UNRESOLVED_OPERATION');
    if(current.entries.length>=maxOperations)fail('JOURNAL_CAPACITY');
    await write(current,[...current.entries,{intent,state:'RESERVED',proof:null}]);return {fresh:true,state:'RESERVED'};
  }
  async function transition(operationId,from,to){
    uid(operationId);if(![['RESERVED','STAGED_LOCAL'],['STAGED_LOCAL','COMMITTING']].some(p=>p[0]===from&&p[1]===to))fail('TRANSITION_INVALID');
    const current=await read(),e=current.entries.find(e=>e.intent.operationId===operationId);
    if(!e||e.state!==from)return false;
    await write(current,current.entries.map(x=>x===e?{...e,state:to}:x));return true;
  }
  async function seal(operationId,proof){
    uid(operationId);const current=await read(),e=current.entries.find(e=>e.intent.operationId===operationId);
    if(!e||!sameScope(proof?.scope,scope))fail('PROOF_SCOPE_MISMATCH');
    const p=proofOf(proof,e.intent);
    if(terminal(e.state)){if(stable(p)!==stable(e.proof))fail('TERMINAL_CONFLICT');return e;}
    await write(current,current.entries.map(x=>x===e?{...e,state:p.outcome,proof:p}:x));
    return {...e,state:p.outcome,proof:p};
  }
  return Object.freeze({scope,initialize,reserve,transition,seal,
    inspect:async operationId=>{uid(operationId);return (await read()).entries.find(e=>e.intent.operationId===operationId)??null;},
    pending:async()=> (await read()).entries.find(e=>!terminal(e.state))??null});
}
