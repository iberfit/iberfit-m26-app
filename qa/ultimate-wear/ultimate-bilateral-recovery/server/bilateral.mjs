import {Buffer} from 'node:buffer';
// CP26 bilateral recovery server candidate, derived from CP25. No endpoint, key, or alternate history table.
// The original canonical importer and authenticated DB role are mandatory.
import {createHash, createPublicKey, verify} from 'node:crypto';
const fail=(code)=>{throw new Error(code)};
const check=(condition,code='CAPTURE_INVALID')=>{if(!condition)fail(code)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const scopeUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
const MAX=21600000, DATE_MAX=8640000000000000;
const speeds=Object.freeze({WALKING:4,RUNNING:12,CYCLING:35});
const isSport=s=>Object.hasOwn(speeds,s);
export const digest=s=>createHash('sha256').update(s,'ascii').digest('hex');
function b64(s,max,min=1){
  check(typeof s==='string'&&s.length<=Math.ceil(max*4/3)&&/^[A-Za-z0-9_-]+$/.test(s));
  const b=Buffer.from(s,'base64url');check(b.length>=min&&b.length<=max&&b.toString('base64url')===s);return b;
}
function int(s,max){
  check(typeof s==='string'&&/^[1-9][0-9]{0,18}$/.test(s));
  const n=BigInt(s);check(n<=BigInt(max));return n;
}
export function parseGrant(message){
  check(typeof message==='string'&&message.length<=768&&/^[!-~]+$/.test(message));
  const f=message.split('|');check(f.length===13&&f[0]==='IBERFIT_EXCLUSIVE_CAPTURE_V1');
  const [,project,account,client,session,device,side,activity,sport,nonce,fence,issued,expires]=f;
  check(/^[a-z0-9]{20}$/.test(project)&&[account,client].every(s=>scopeUuid.test(s))&&[session,activity].every(s=>uuid.test(s))&&hex.test(device)&&hex.test(nonce)&&['PHONE','WATCH'].includes(side)&&isSport(sport));
  int(fence,9223372036854775807n);
  const i=Number(int(issued,DATE_MAX-MAX)),e=Number(int(expires,DATE_MAX));
  check(e>i&&e-i<=MAX);
  return Object.freeze({project,account,client,session,device,side,activity,sport,nonce,fence,issued:i,expires:e});
}
// Canonical DER id-ecPublicKey + named-curve prime256v1 + uncompressed point.
// Node and Deno both validate the point through createPublicKey; no dependence
// on optional runtime KeyObject.asymmetricKeyDetails metadata.
const P256_SPKI_PREFIX=Buffer.from('3059301306072a8648ce3d020106082a8648ce3d03010703420004','hex');
export function isP256Spki(spki){
 return Buffer.isBuffer(spki)&&spki.length===91&&spki.subarray(0,P256_SPKI_PREFIX.length).equals(P256_SPKI_PREFIX);
}
function pinned(spki,pin){
  check(isP256Spki(spki)&&hex.test(pin)&&createHash('sha256').update(spki).digest('hex')===pin,'CAPTURE_KEY');
  const k=createPublicKey({key:spki,format:'der',type:'spki'});
  check(k.export({format:'der',type:'spki'}).equals(spki),'CAPTURE_KEY');
  return k;
}
function signed(key,value,expected){
  check(value&&value.message===expected&&typeof expected==='string'&&expected.length<=4096&&/^[!-~]+$/.test(expected),'CAPTURE_SIGNATURE');
  check(verify('sha256',Buffer.from(expected,'ascii'),key,b64(value.signature,72,8)),'CAPTURE_SIGNATURE');
}
// This is a bounds/format decoder for the original IBA3 journal, not a
// second exercise engine. No GPS/time/HR-derived calculation is introduced.
// Decode the original IBA3 journal shape without recalculating metrics.
// Kind FINISHED is the CP25 completed path; other kinds are never completed.
export function decodeJournal(wire,c,kind='FINISHED'){
  check(['FINISHED','NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END'].includes(kind));
  const b=b64(wire,768);let p=0;
  const read=(n)=>{check(p+n<=b.length);const a=b.subarray(p,p+n);p+=n;return a};
  const i32=()=>read(4).readInt32BE(), i64=(missing=false)=>{const n=read(8).readBigInt64BE();check(n>=(missing?-1n:0n)&&n<=BigInt(DATE_MAX));return Number(n)};
  const bool=()=>{const n=read(1)[0];check(n<=1);return Boolean(n)};
  const str=()=>{const a=read(read(2).readUInt16BE());check(a.length>0&&a.every(x=>x>=33&&x<=126));return a.toString('ascii')};
  check(i32()===0x49424133);const current=bool();
  if(kind==='NO_CHECKPOINT'){check(!current&&i32()===0&&p===b.length);return null}
  check(current===(kind==='INTERRUPTED_CHECKPOINT'));
  if(!current)check(i32()===1);
  const id=str(),sport=str(),state=str(),startedEpochMs=i64(),activeMs=i64(),meters=read(8).readDoubleBE(),fixes=i32(),screenOffFixes=i32(),partial=bool();
  const count=i32(),sum=i64(),min=i32(),max=i32(),bleCount=i32(),wearCount=i32(),end=i64(true);
  if(current)check(i32()===0);
  check(p===b.length&&id===c.activity&&sport===c.sport);
  check(current?['RUNNING','PAUSED','INTERRUPTED'].includes(state)&&end===-1:state==='FINISHED');
  check(state!=='INTERRUPTED'||partial);
  check(startedEpochMs>0&&activeMs<=MAX);
  if(kind==='FINISHED')check(end>=startedEpochMs&&end-startedEpochMs>=activeMs);
  else check(end===-1);
  check(Number.isFinite(meters)&&meters>=0&&meters<=speeds[sport]*(activeMs/1000+30)&&fixes>=0&&fixes<=100000&&screenOffFixes>=0&&screenOffFixes<=fixes&&(meters===0||fixes>=2));
  check(count>=0&&count<=21601&&bleCount>=0&&bleCount<=count&&wearCount>=0&&wearCount<=count-bleCount);
  if(c.side==='WATCH')check(bleCount===0&&wearCount===count);
  else check(c.side==='PHONE');
  check(count===0?sum===0&&min===0&&max===0:min>=25&&max>=min&&max<=240&&sum>=min*count&&sum<=max*count&&(count===1?min===max&&sum===min:sum>=min*(count-1)+max&&sum<=max*(count-1)+min));
  return Object.freeze({id,sport,state,startedEpochMs,activeMs,meters,fixes,screenOffFixes,partial,pulse:Object.freeze({count,sum,min,max,bleCount,wearCount}),endedEpochMs:end===-1?null:end});
}
export const decodeRecord=(wire,c)=>decodeJournal(wire,c,'FINISHED');
const proofOf=(p)=>Object.freeze({grant:digest(p.grant.message),record:digest(p.record),terminal:digest(p.terminal.message)});
const equalProof=(a,b)=>a&&a.grant===b.grant&&a.record===b.record&&a.terminal===b.terminal;
const expectedReceipt=p=>'IBERFIT_CANONICAL_IMPORT_V1|'+[p.grant,p.record,p.terminal,'COMMITTED_CLOSED'].join('|');
// Adapter obligations (see INTEGRATION.md): acquire a fresh connection; no
// transaction pooling across calls; authorize+lock under that same transaction;
// original history adapter must read persisted wire and proof, never echo input.
export function completionImporter({pool,issuerSpki,issuerPin,receiptSpki,receiptPin,authorize,canonical,signReceipt}){
  const issuer=pinned(issuerSpki,issuerPin),receiptKey=pinned(receiptSpki,receiptPin);
  check(issuerPin!==receiptPin,'CAPTURE_KEY_SEPARATION');
  return async function complete(input,authContext){
    // Own an immutable primitive snapshot across awaits; caller cannot change proof.
    check(input&&input.grant&&input.terminal&&typeof input.record==='string');
    const p=Object.freeze({grant:Object.freeze({message:input.grant.message,signature:input.grant.signature}),record:input.record,terminal:Object.freeze({message:input.terminal.message,signature:input.terminal.signature})});
    const c=parseGrant(p.grant.message);signed(issuer,p.grant,p.grant.message);
    const record=decodeRecord(p.record,c);
    const terminal='IBERFIT_'+c.side+'_TERMINAL_V1|'+digest(p.grant.message)+'|'+digest(p.record)+'|STOPPED_RETIRED_FINISHED';
    check(p.terminal.message===terminal);
    const proof=proofOf(p),expected=expectedReceipt(proof),args=[c.project,c.activity,c.device,c.nonce,p.grant.message,proof.record,p.terminal.message];
    const db=await pool.connect();let committed=false,discard=false;
    try{
      await db.query('BEGIN');
      // Authorize only from authenticated server context; this call must lock
      // current consent, registration and client access until commit.
      const identity=await authorize(db,authContext,c);
      check(identity&&identity.project===c.project&&identity.account===c.account&&identity.client===c.client&&identity.device===c.device&&identity.side===c.side,'CAPTURE_AUTH');
      check(identity.pin!==issuerPin&&identity.pin!==receiptPin,'CAPTURE_KEY_SEPARATION');
      signed(pinned(identity.spki,identity.pin),p.terminal,terminal);
      // Clock plausibility belongs to backend policy; authorize must supply
      // trusted current DB time, not a device clock. Offline delay is allowed.
      check(Number.isSafeInteger(identity.now)&&identity.now>0&&record.endedEpochMs<=identity.now+300000,'CAPTURE_TIME');
      const lock=await db.query('SELECT iberfit_capture_authority.lock_finished($1,$2,$3,$4,$5,$6,$7) AS receipt',args);
      check(lock.rows.length===1&&(lock.rows[0].receipt===null||lock.rows[0].receipt===expected),'CAPTURE_CONFLICT');
      const closed=lock.rows[0].receipt!==null;
      let saved=await canonical.readLocked(db,c);
      // A prior row with different or missing provenance is not ours.
      if(!closed&&saved===null){
        await canonical.insertOriginal(db,c,record,p.record,proof);
        saved=await canonical.readLocked(db,c);
      }
      check(saved&&saved.project===c.project&&saved.account===c.account&&saved.client===c.client&&saved.activity===c.activity&&saved.side===c.side&&saved.fence===c.fence&&saved.wire===p.record&&equalProof(saved.proof,proof),'CAPTURE_CANONICAL_CONFLICT');
      if(!closed){
        const close=await db.query('SELECT iberfit_capture_authority.close_finished($1,$2,$3,$4,$5,$6,$7) AS receipt',args);
        check(close.rows.length===1&&close.rows[0].receipt===expected,'CAPTURE_CLOSE_UNCONFIRMED');
      }
      await db.query('COMMIT');committed=true;
    }catch(error){
      // COMMIT may be ambiguous; do not sign. Exact retry reconciles.
      discard=true;try{await db.query('ROLLBACK')}catch{}throw error;
    }finally{db.release(discard)}
    check(committed,'CAPTURE_UNCONFIRMED');
    const receipt=await signReceipt(expected);
    signed(receiptKey,receipt,expected);
    return Object.freeze({message:receipt.message,signature:receipt.signature});
  }
}

// Exact signed reserve request. It is never supplied by a peer as authority.
// The existing registered device signs this domain with an enrolled key.
export function reserveMessage(request,duration){
  const {project,account,client,session,device,side,activity,sport,nonce}=request;
  check(Number.isSafeInteger(duration)&&duration>=1&&duration<=MAX);
  check([project,account,client,session,device,side,activity,sport,nonce].every(x=>typeof x==='string'));
  // Reuse the exact claims parser, without assigning a real fence or time.
  const c=parseGrant(['IBERFIT_EXCLUSIVE_CAPTURE_V1',project,account,client,session,device,side,activity,sport,nonce,'1','1',String(1+duration)].join('|'));
  return ['IBERFIT_CAPTURE_RESERVE_REQUEST_V1',c.project,c.account,c.client,c.session,c.device,c.side,c.activity,c.sport,c.nonce,duration].join('|');
}
export function reservationIssuer({pool,issuerSpki,issuerPin,authorizeReserve,signGrant,canonical}){
  const issuer=pinned(issuerSpki,issuerPin);
  return async function reserve(input,authContext){
    check(input&&input.request&&input.proof);
    const fields=['project','account','client','session','device','side','activity','sport','nonce'];
    const r=Object.freeze(Object.fromEntries(fields.map(k=>[k,input.request[k]])));
    const duration=input.duration,proof=Object.freeze({message:input.proof.message,signature:input.proof.signature});
    const expected=reserveMessage(r,duration);
    // Explicitly reject a valid signature over a previous request.
    check(proof.message===expected);
    const db=await pool.connect();let discard=false;let message;
    try{
      await db.query('BEGIN');
      const identity=await authorizeReserve(db,authContext,r);
      check(identity&&['project','account','client','session','device','side'].every(k=>identity[k]===r[k])&&identity.pin!==issuerPin,'CAPTURE_AUTH');
      signed(pinned(identity.spki,identity.pin),proof,expected);
      // CP21 reserve obtains the same identity/reservation locks. Canonical
      // read must follow that lock and reject active/finished existing ID,
      // including legacy sources. Any conflict rolls back the new reservation.
      const q=await db.query('SELECT iberfit_capture_authority.reserve($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS grant',
        [...fields.map(k=>r[k]),duration]);
      check(q.rows.length===1&&typeof q.rows[0].grant==='string','CAPTURE_RESERVE_UNCONFIRMED');
      message=q.rows[0].grant;const c=parseGrant(message);
      check(fields.every(k=>c[k]===r[k])&&c.expires-c.issued===duration,'CAPTURE_RESERVE_CONFLICT');
      check(Number.isSafeInteger(identity.now)&&identity.now>0&&c.expires>identity.now&&c.issued<=identity.now+300000,'CAPTURE_TIME');
      check(await canonical.readLocked(db,c)===null,'CAPTURE_CANONICAL_CONFLICT');
      check(await canonical.noUnresolvedLegacyCapture(db,c)===true,'CAPTURE_LEGACY_BUSY');
      await db.query('COMMIT');
    }catch(error){discard=true;try{await db.query('ROLLBACK')}catch{}throw error}
    finally{db.release(discard)}
    const envelope=await signGrant(message);
    signed(issuer,envelope,message);
    return Object.freeze({message:envelope.message,signature:envelope.signature});
  }
}

const requestFields=['project','account','client','session','device','side','activity','sport','nonce'];
export function requestMessage(r){
  // reserveMessage validates identical fields; cancellation deliberately does
  // not change the CP21 nonce identity or include a mutable expiry/duration.
  reserveMessage(r,1);
  return ['IBERFIT_CAPTURE_REQUEST_V1',...requestFields.map(k=>r[k])].join('|');
}
export function cancelTerminal(r){return 'IBERFIT_'+r.side+'_UNSTARTED_V1|'+digest(requestMessage(r))+'|CANCEL_LATCHED_NO_BIND'}
export function recoveryTerminal(grant,journal,kind){
  const c=parseGrant(grant);
  return 'IBERFIT_'+c.side+'_BOUND_RECOVERY_V1|'+digest(grant)+'|'+digest(journal)+'|'+kind+'|IDLE_FENCE_RETIRED';
}
export function recoveryImporter({pool,issuerSpki,issuerPin,receiptSpki,receiptPin,authorizeRecovery,canonical,signReceipt}){
  const issuer=pinned(issuerSpki,issuerPin),receiptKey=pinned(receiptSpki,receiptPin);
  check(issuerPin!==receiptPin,'CAPTURE_KEY_SEPARATION');
  // Auth uses a fresh session, but must verify original scope/device/session
  // provenance in registry/reservation; never substitute original session.
  async function execute(c,terminal,expected,authContext,action){
    const db=await pool.connect();let discard=false;
    try{
      await db.query('BEGIN');
      const identity=await authorizeRecovery(db,authContext,c);
      check(identity&&['project','account','client','device','side'].every(k=>identity[k]===c[k])&&identity.pin!==issuerPin&&identity.pin!==receiptPin,'CAPTURE_AUTH');
      signed(pinned(identity.spki,identity.pin),terminal,terminal.message);
      check(Number.isSafeInteger(identity.now)&&identity.now>0,'CAPTURE_TIME');
      await action(db,identity.now);
      await db.query('COMMIT');
    }catch(e){discard=true;try{await db.query('ROLLBACK')}catch{}throw e}
    finally{db.release(discard)}
    const receipt=await signReceipt(expected);
    signed(receiptKey,receipt,expected);
    return Object.freeze({message:receipt.message,signature:receipt.signature});
  }
  return Object.freeze({
    async cancelUnstarted(input,authContext){
      check(input&&input.request&&input.signed);
      const r=Object.freeze(Object.fromEntries(requestFields.map(k=>[k,input.request[k]])));
      const terminal=Object.freeze({message:input.signed.message,signature:input.signed.signature});
      const rd=digest(requestMessage(r));check(terminal.message===cancelTerminal(r));
      const expected='IBERFIT_CAPTURE_CANCEL_V1|'+rd+'|TOMBSTONE_COMMITTED';
      return execute(r,terminal,expected,authContext,async(db)=>{
        const q=await db.query('SELECT iberfit_capture_authority.cancel_unstarted_bilateral($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS receipt',
          [...requestFields.map(k=>r[k]),rd]);
        check(q.rows.length===1&&q.rows[0].receipt===expected,'CAPTURE_CANCEL_UNCONFIRMED');
        // The transition has taken the same reservation/nonce locks. Reject
        // canonical activity or incompatible legacy owner; failures rollback.
        check(await canonical.readLocked(db,r)===null,'CAPTURE_CANONICAL_CONFLICT');
        check(await canonical.noUnresolvedLegacyCapture(db,r)===true,'CAPTURE_LEGACY_BUSY');
      });
    },
    async recoverBound(input,authContext){
      check(input&&input.grant&&input.terminal&&typeof input.journal==='string');
      const p=Object.freeze({grant:Object.freeze({message:input.grant.message,signature:input.grant.signature}),journal:input.journal,kind:input.kind,
        terminal:Object.freeze({message:input.terminal.message,signature:input.terminal.signature})});
      const c=parseGrant(p.grant.message);signed(issuer,p.grant,p.grant.message);
      check(['NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END'].includes(p.kind));
      const record=decodeJournal(p.journal,c,p.kind);
      check(p.terminal.message===recoveryTerminal(p.grant.message,p.journal,p.kind));
      const g=digest(p.grant.message),j=digest(p.journal),t=digest(p.terminal.message);
      const expected=['IBERFIT_CAPTURE_RECOVERY_V1',g,j,t,p.kind,'ARCHIVED_CLOSED'].join('|');
      return execute(c,p.terminal,expected,authContext,async(db,now)=>{
        check(record===null||record.startedEpochMs<=now+300000,'CAPTURE_TIME');
        const q=await db.query('SELECT iberfit_capture_authority.close_bound_recovery($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS receipt',
          [c.project,c.activity,c.device,c.nonce,p.grant.message,p.grant.signature,p.journal,p.kind,p.terminal.message,p.terminal.signature]);
        check(q.rows.length===1&&q.rows[0].receipt===expected,'CAPTURE_RECOVERY_UNCONFIRMED');
        check(await canonical.readLocked(db,c)===null,'CAPTURE_CANONICAL_CONFLICT');
        // Existing recovery path only; never create a completed exercise.
        const evidence=Object.freeze({project:c.project,account:c.account,client:c.client,activity:c.activity,side:c.side,fence:c.fence,kind:p.kind,journal:p.journal,receipt:expected});
        let saved=await canonical.readRecoveryLocked(db,c);
        if(saved===null){await canonical.archiveRecovery(db,c,record,evidence);saved=await canonical.readRecoveryLocked(db,c)}
        check(saved&&Object.keys(evidence).every(k=>saved[k]===evidence[k]),'CAPTURE_RECOVERY_READBACK');
      });
    }
  });
}
