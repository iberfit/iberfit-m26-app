import {Buffer} from 'node:buffer';
// Final-review adapter for the existing bilateral protocol. No endpoint is
// activated. Use original native-history projection verbatim, not a new engine.
import {isDeepStrictEqual} from 'node:util';
import {digest,decodeRecord,completionImporter,reservationIssuer,recoveryImporter} from '../../../ultimate-bilateral-recovery/server/bilateral.mjs';
import {projectNativeActivityPage} from '../originals/native-history-original.mjs';
import {captureEnvironment,QA_PROJECT_REF} from './verified-context.mjs';
const require=(x,code='CAPTURE_CANONICAL_DENIED')=>{if(!x)throw Error(code)};
const one=q=>{require(Array.isArray(q?.rows)&&q.rows.length===1,'CAPTURE_DB_RESULT');return q.rows[0]};
const keys=['project','account','client','session','device','side','activity','sport','nonce'];
const scope=c=>Object.fromEntries(keys.map(k=>[k,c[k]]));
const identity=c=>({role:'client',ownerId:c.account,clientId:c.client});
export function canonicalProjection(c,record) {
  require(record.id===c.activity&&record.state==='FINISHED'&&record.sport===c.sport);
  const page={schema:'iberfit.native-activity-page.v1',projectRef:c.project,ownerId:c.account,clientId:c.client,next:null,
    entries:[{activityId:c.activity,record:{sport:record.sport.toLowerCase(),startedAt:record.startedEpochMs,
      endedAt:record.endedEpochMs,activeMs:record.activeMs,meters:record.meters,fixes:record.fixes,partial:record.partial,pulse:record.pulse}}]};
  const out=projectNativeActivityPage(JSON.stringify(page),{identity:identity(c),projectRef:c.project});
  require(out.summaries.length===1&&out.retained.length===0,'CAPTURE_NOT_PROJECTABLE');
  const summary=out.summaries[0];
  return Object.freeze({activityId:c.activity,summary,digest:digest(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',c.project,c.account,summary]))});
}
const proofFor=(c,wire)=> {
 const grant=['IBERFIT_EXCLUSIVE_CAPTURE_V1',...keys.map(k=>c[k]),c.fence,c.issued,c.expires].join('|');
 const g=digest(grant),r=digest(wire);
 return {grant:g,record:r,terminal:digest(['IBERFIT_'+c.side+'_TERMINAL_V1',g,r,'STOPPED_RETIRED_FINISHED'].join('|'))};
};
// Bind only a verified server context to the *same* connection/transaction.
// bindVerifiedContext must validate bearer cryptographically, issuer/audience,
// expiry and session; values returned by a request/peer are not trusted.
// DB rechecks actual owner, session, consent, registered key, QA + legacy gate.
export function canonicalAdapters({bindVerifiedContext,projectRef=QA_PROJECT_REF}={}) {
 captureEnvironment(projectRef);
 require(typeof bindVerifiedContext==='function','CAPTURE_AUTH_PROVIDER_MISSING');
 const authorize=async(db,authContext,c)=>{
   require(c.project===projectRef,'CAPTURE_PROJECT_MISMATCH');
   await bindVerifiedContext(db,authContext);
   const {authority:a}=one(await db.query('SELECT iberfit_capture_authority.canonical_context($1::jsonb) AS authority',[JSON.stringify(scope(c))]));
   require(a&&['project','account','client','session','device','side'].every(k=>a[k]===c[k])&&a.pin===c.device&&typeof a.spki==='string'&&/^[0-9a-f]{2,1024}$/.test(a.spki)&&a.spki.length%2===0&&Number.isSafeInteger(a.now)&&a.now>0,'CAPTURE_AUTH');
   return Object.freeze({...a,spki:Buffer.from(a.spki,'hex')});
 };
 const canonical=Object.freeze({
   async noUnresolvedLegacyCapture(db,c){
     return one(await db.query('SELECT iberfit_capture_authority.legacy_exclusive($1::jsonb) AS ok',[JSON.stringify(scope(c))])).ok===true;
   },
   async readLocked(db,c){
     const {saved}=one(await db.query('SELECT iberfit_capture_authority.canonical_read($1::jsonb) AS saved',[JSON.stringify(scope(c))]));
     if(saved===null)return null;
     // No provenance is never ours even if summary/digest happen to match.
     require(saved&&saved.wire&&c.fence&&saved.fence===c.fence,'CAPTURE_CANONICAL_CONFLICT');
     const expected=canonicalProjection(c,decodeRecord(saved.wire,c));
     require(saved.digest===expected.digest&&isDeepStrictEqual(saved.summary,expected.summary)
       &&isDeepStrictEqual(saved.proof,proofFor(c,saved.wire)),'CAPTURE_CANONICAL_READBACK');
     return Object.freeze({...saved,project:c.project,account:c.account,client:c.client,activity:c.activity,side:c.side});
   },
   async insertOriginal(db,c,record,wire,proof){
     // The original projector refuses missing-end or unknown pulse sources.
     // Keep GPS partial and null if no observed positive distance.
     const row=canonicalProjection(c,record);
     require(isDeepStrictEqual(proof,proofFor(c,wire)),'CAPTURE_CANONICAL_PROOF');
     const {ok}=one(await db.query('SELECT iberfit_capture_authority.canonical_write($1::jsonb,$2::jsonb,$3,$4::jsonb) AS ok',
       [JSON.stringify(scope(c)),JSON.stringify(row),wire,JSON.stringify(proof)]));
     require(ok===true,'CAPTURE_CANONICAL_WRITE');
   },
   async readRecoveryLocked(db,c){
     const {saved}=one(await db.query('SELECT iberfit_capture_authority.canonical_recovery_read($1::jsonb) AS saved',[JSON.stringify(scope(c))]));
     return saved;
   },
   async archiveRecovery(){throw Error('CAPTURE_RECOVERY_ARCHIVE_MISSING');} // original close_bound_recovery atomically preserves evidence
 });
 return Object.freeze({authorize,authorizeReserve:authorize,authorizeRecovery:authorize,canonical});
}
export function createCaptureAuthority({enabled=false,bindVerifiedContext,projectRef=QA_PROJECT_REF,...config}={}){
 require(enabled===true,'CAPTURE_DISABLED');
 const adapters=canonicalAdapters({bindVerifiedContext,projectRef});
 return Object.freeze({
   reserve:reservationIssuer({...config,...adapters}),
   complete:completionImporter({...config,...adapters}),
   ...recoveryImporter({...config,...adapters})
 });
}
