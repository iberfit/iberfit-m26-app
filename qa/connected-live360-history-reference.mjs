// LOCAL21: executable transactional reference, NOT a Supabase endpoint.
// Node SQLite is used only in QA. Actor must be supplied by a trusted auth
// adapter; never accept it from HTTP body. No production credentials or network.
import {createHash} from 'node:crypto';
import {FREE_ACTIVITY_SPORTS} from '../src/m26/activities/free-activity.js';
import {FREE_ACTIVITY_SYNC_PURPOSE} from '../src/m26/activities/free-activity-history-sync.js';
import {FREE_ACTIVITY_COACH_PURPOSE,freeActivityCoachHistoryRequest} from '../src/m26/activities/free-activity-coach-history.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(v);
const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/u.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=code=>{throw Error('M26_FREE_HISTORY_REFERENCE_'+code);};
const int=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
const decimal=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b&&Math.abs(v-Math.round(v*100)/100)<1e-8;
const sourceKeys=['apple_health','ble_direct','wear_os_health_services'];
export function canonicalOwnerSummary(s,clientId,activityId){
  if(!exact(s,['schema','activityId','clientId','origin','sport','startedAt','endedAt','activeMs','distanceMeters','gpsPartial','heartRate','strength'])||s.schema!=='iberfit.free-activity.owner-summary.v1'||!uuid(clientId)||!uuid(activityId)||s.clientId!==clientId||s.activityId!==activityId||s.origin!=='self-recorded'||!FREE_ACTIVITY_SPORTS.includes(s.sport)||!int(s.startedAt,0,8640000000000000)||!int(s.endedAt,s.startedAt,8640000000000000)||!int(s.activeMs,0,86400000)||!(s.distanceMeters===null||decimal(s.distanceMeters,0,3100000))||typeof s.gpsPartial!=='boolean'||(!['running','walking','cycling'].includes(s.sport)&&(s.distanceMeters!==null||s.gpsPartial)))fail('SUMMARY');
  let heartRate=null,strength=null;
  if(s.heartRate!==null){const h=s.heartRate;if(!exact(h,['sampleCount','meanBpm','minBpm','maxBpm','sourceCounts'])||!int(h.sampleCount,1,200000)||!int(h.minBpm,25,240)||!int(h.maxBpm,h.minBpm,240)||!decimal(h.meanBpm,h.minBpm,h.maxBpm)||!h.sourceCounts||typeof h.sourceCounts!=='object'||Array.isArray(h.sourceCounts))fail('SUMMARY');
    const entries=Object.entries(h.sourceCounts);if(entries.some(([k,n])=>!sourceKeys.includes(k)||!int(n,1,h.sampleCount))||entries.reduce((sum,[,n])=>sum+n,0)!==h.sampleCount)fail('SUMMARY');
    heartRate={sampleCount:h.sampleCount,meanBpm:h.meanBpm,minBpm:h.minBpm,maxBpm:h.maxBpm,sourceCounts:Object.fromEntries(sourceKeys.filter(k=>Object.hasOwn(h.sourceCounts,k)).map(k=>[k,h.sourceCounts[k]]))};}
  if(s.sport==='strength'){const x=s.strength;if(!exact(x,['exerciseCount','setCount','repetitions','loadedSetCount','recordedVolumeKg'])||!int(x.setCount,0,500)||!int(x.exerciseCount,x.setCount?1:0,x.setCount)||!int(x.repetitions,x.setCount,x.setCount*200)||!int(x.loadedSetCount,0,x.setCount)||!(x.loadedSetCount?decimal(x.recordedVolumeKg,0,x.loadedSetCount*200000):x.recordedVolumeKg===null))fail('SUMMARY');
    strength={exerciseCount:x.exerciseCount,setCount:x.setCount,repetitions:x.repetitions,loadedSetCount:x.loadedSetCount,recordedVolumeKg:x.recordedVolumeKg};}
  else if(s.strength!==null)fail('SUMMARY');
  return {schema:s.schema,activityId,clientId,origin:s.origin,sport:s.sport,startedAt:s.startedAt,endedAt:s.endedAt,activeMs:s.activeMs,distanceMeters:s.distanceMeters,gpsPartial:s.gpsPartial,heartRate,strength};
}
export function ownerSummaryDigest(summary,projectRef,ownerId){return createHash('sha256').update(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',projectRef,ownerId,summary])).digest('hex');}
// Synthetic auth/consent tables are deliberately separate from production models.
// The actual PostgreSQL adapter must use canonical owner and assignment relations,
// current assurance, row locks/revocation and RLS/ACL, not these test fixtures.
export function initReferenceSchema(db){db.exec(`
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS ref_client(client_id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN(0,1)),UNIQUE(client_id,owner_id));
 CREATE TABLE IF NOT EXISTS ref_upload_grant(client_id TEXT NOT NULL,owner_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),allowed INTEGER NOT NULL CHECK(allowed IN(0,1)),PRIMARY KEY(client_id,owner_id),FOREIGN KEY(client_id,owner_id) REFERENCES ref_client(client_id,owner_id));
 CREATE TABLE IF NOT EXISTS ref_assignment(assignment_id TEXT PRIMARY KEY,client_id TEXT NOT NULL,owner_id TEXT NOT NULL,coach_id TEXT NOT NULL,active INTEGER NOT NULL CHECK(active IN(0,1)),UNIQUE(assignment_id,client_id,owner_id,coach_id),FOREIGN KEY(client_id,owner_id) REFERENCES ref_client(client_id,owner_id));
 CREATE TABLE IF NOT EXISTS ref_coach_grant(assignment_id TEXT PRIMARY KEY,client_id TEXT NOT NULL,owner_id TEXT NOT NULL,coach_id TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),allowed INTEGER NOT NULL CHECK(allowed IN(0,1)),FOREIGN KEY(assignment_id,client_id,owner_id,coach_id) REFERENCES ref_assignment(assignment_id,client_id,owner_id,coach_id));
 CREATE TABLE IF NOT EXISTS ref_history(project_ref TEXT NOT NULL,owner_id TEXT NOT NULL,client_id TEXT NOT NULL,activity_id TEXT NOT NULL,digest TEXT NOT NULL CHECK(length(digest)=64),sport TEXT NOT NULL,ended_at INTEGER NOT NULL,active_ms INTEGER NOT NULL CHECK(active_ms BETWEEN 0 AND 86400000),distance_m REAL,gps_partial INTEGER NOT NULL CHECK(gps_partial IN(0,1)),summary_json TEXT NOT NULL CHECK(length(summary_json)<=4096),PRIMARY KEY(project_ref,owner_id,client_id,activity_id),FOREIGN KEY(client_id,owner_id) REFERENCES ref_client(client_id,owner_id));
 CREATE INDEX IF NOT EXISTS ref_history_cursor ON ref_history(project_ref,owner_id,client_id,ended_at DESC,activity_id ASC);
 `);}
export function createHistoryReference({db,projectRef,clock=Date.now}={}){
  if(!db||!/^[a-z0-9]{20}$/u.test(projectRef||''))fail('CONFIG');
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
  const ownerGrant=db.prepare('SELECT g.revision FROM ref_client c JOIN ref_upload_grant g USING(client_id,owner_id) WHERE c.client_id=? AND c.owner_id=? AND c.active=1 AND g.allowed=1');
  const coachGrant=db.prepare('SELECT a.owner_id,g.revision FROM ref_assignment a JOIN ref_client c USING(client_id,owner_id) JOIN ref_coach_grant g USING(assignment_id,client_id,owner_id,coach_id) WHERE a.assignment_id=? AND a.client_id=? AND a.coach_id=? AND a.active=1 AND c.active=1 AND g.allowed=1');
  const lookup=db.prepare('SELECT digest FROM ref_history WHERE project_ref=? AND owner_id=? AND client_id=? AND activity_id=?');
  const insert=db.prepare('INSERT INTO ref_history VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const page=db.prepare('SELECT activity_id,sport,ended_at,active_ms,distance_m,gps_partial FROM ref_history WHERE project_ref=? AND owner_id=? AND client_id=? AND (? IS NULL OR ended_at<? OR (ended_at=? AND activity_id>?)) ORDER BY ended_at DESC,activity_id ASC LIMIT ?');
  function actorGuard(actor,role){if(actor?.verified!==true||actor.role!==role||!uuid(actor.userId)||actor.projectRef!==projectRef)fail('FORBIDDEN');}
  function ownerRequest(kind,actor,r){actorGuard(actor,'client');if(!exact(r,['clientId','consentRevision','items'])||!uuid(r.clientId)||!int(r.consentRevision,1,2147483647)||!Array.isArray(r.items)||!int(r.items.length,1,10))fail('REQUEST');
    const seen=new Set();return r.items.map(x=>{if(!exact(x,kind==='inspect'?['activityId','digest']:['activityId','digest','summary'])||!uuid(x.activityId)||!digest(x.digest)||seen.has(x.activityId))fail('REQUEST');seen.add(x.activityId);if(kind==='inspect')return x;
      const summary=canonicalOwnerSummary(x.summary,r.clientId,x.activityId);if(ownerSummaryDigest(summary,projectRef,actor.userId)!==x.digest)fail('DIGEST');return {...x,summary};});}
  function run(kind,actor,r){const items=ownerRequest(kind,actor,r);return tx(()=>{
    if(ownerGrant.get(r.clientId,actor.userId)?.revision!==r.consentRevision)fail('FORBIDDEN');
    const results=items.map(x=>{const prev=lookup.get(projectRef,actor.userId,r.clientId,x.activityId);const status=prev?prev.digest===x.digest?'present':'conflict':'missing';return {...x,status};});
    if(kind==='commit'&&results.some(x=>x.status==='conflict'))fail('CONFLICT');
    const receipt=results.map(x=>{let status=x.status;if(kind==='commit'&&status==='missing'){const s=x.summary;insert.run(projectRef,actor.userId,r.clientId,x.activityId,x.digest,s.sport,s.endedAt,s.activeMs,s.distanceMeters,Number(s.gpsPartial),JSON.stringify(s));status='stored';}return {activityId:x.activityId,digest:x.digest,status};});
    return {schema:`iberfit.free-activity.${kind}-receipt.v1`,ownerId:actor.userId,clientId:r.clientId,consentRevision:r.consentRevision,items:receipt};});}
  const overviewQuery=db.prepare('SELECT sport,count(*) AS count,sum(active_ms) AS activeMs FROM ref_history WHERE project_ref=? AND owner_id=? AND client_id=? AND ended_at>=? AND ended_at<? GROUP BY sport ORDER BY sport');
  function readCoach(actor,r,includeOverview=false){actorGuard(actor,'coach');if(!exact(r,['clientId','assignmentId','purpose','consentRevision','cursor','limit'])||r.purpose!==FREE_ACTIVITY_COACH_PURPOSE)fail('REQUEST');const req=freeActivityCoachHistoryRequest(r);return tx(()=>{
    const g=coachGrant.get(req.assignmentId,req.clientId,actor.userId);if(g?.revision!==req.consentRevision)fail('FORBIDDEN');const t=req.cursor?.endedAt??null;
    const list=page.all(projectRef,g.owner_id,req.clientId,t,t,t,req.cursor?.activityId??'',req.limit+1);const rows=list.slice(0,req.limit).map(x=>({activityId:x.activity_id,origin:'self-recorded',sport:x.sport,endedAt:x.ended_at,activeMs:x.active_ms,distanceMeters:x.distance_m,gpsPartial:Boolean(x.gps_partial)}));const last=rows.at(-1);
    let overview=null;if(includeOverview&&req.cursor===null){const toMs=clock(),fromMs=toMs-28*86400000;if(!int(fromMs,0,8640000000000000)||!int(toMs,0,8640000000000000))fail('REQUEST');overview={fromMs,toMs,sports:overviewQuery.all(projectRef,g.owner_id,req.clientId,fromMs,toMs)};}
    return {schema:`iberfit.free-activity.coach-summary-page.${includeOverview?'v2':'v1'}`,coachId:actor.userId,clientId:req.clientId,assignmentId:req.assignmentId,purpose:req.purpose,consentRevision:req.consentRevision,rows,nextCursor:list.length>req.limit?{endedAt:last.endedAt,activityId:last.activityId}:null,...(includeOverview?{overview}:{})};});}
  // QA-only independent grants. Owner identity comes exclusively from the
  // verified actor. Revision CAS prevents a stale settings page re-enabling
  // a permission after it was revoked elsewhere.
  const uploadState=db.prepare('SELECT g.revision,g.allowed FROM ref_client c JOIN ref_upload_grant g USING(client_id,owner_id) WHERE c.client_id=? AND c.owner_id=? AND c.active=1');
  const shareState=db.prepare('SELECT g.revision,g.allowed,a.owner_id,a.coach_id FROM ref_assignment a JOIN ref_client c USING(client_id,owner_id) JOIN ref_coach_grant g USING(assignment_id,client_id,owner_id,coach_id) WHERE a.assignment_id=? AND a.client_id=? AND a.active=1 AND c.active=1');
  const setUpload=db.prepare('UPDATE ref_upload_grant SET allowed=?,revision=revision+1 WHERE client_id=? AND owner_id=? AND revision=?');
  const setShare=db.prepare('UPDATE ref_coach_grant SET allowed=?,revision=revision+1 WHERE assignment_id=? AND client_id=? AND owner_id=? AND revision=?');
  function grantState(actor,r,write=false){
    const share=r?.purpose===FREE_ACTIVITY_COACH_PURPOSE;
    if(![FREE_ACTIVITY_SYNC_PURPOSE,FREE_ACTIVITY_COACH_PURPOSE].includes(r?.purpose)||!exact(r,['clientId','purpose',...(share?['assignmentId']:[]),...(write?['expectedRevision','allowed']:[])])||!uuid(r.clientId)||(share&&!uuid(r.assignmentId))||(write&&(!int(r.expectedRevision,1,2147483647)||typeof r.allowed!=='boolean')))fail('REQUEST');
    if(write||!share)actorGuard(actor,'client');else actorGuard(actor,actor?.role==='client'?'client':'coach');
    return tx(()=>{
      const row=share?shareState.get(r.assignmentId,r.clientId):uploadState.get(r.clientId,actor.userId);
      if(!row||(share&&(actor.role==='client'?row.owner_id:row.coach_id)!==actor.userId))fail('FORBIDDEN');
      let revision=row.revision,allowed=Boolean(row.allowed);
      if(write){if(revision!==r.expectedRevision)fail('STALE_GRANT');if(allowed!==r.allowed){if(revision===2147483647)fail('STALE_GRANT');const result=share?setShare.run(Number(r.allowed),r.assignmentId,r.clientId,actor.userId,revision):setUpload.run(Number(r.allowed),r.clientId,actor.userId,revision);if(result.changes!==1)fail('STALE_GRANT');revision++;allowed=r.allowed;}}
      return {purpose:r.purpose,clientId:r.clientId,...(share?{assignmentId:r.assignmentId,coachId:row.coach_id}:{ownerId:actor.userId}),allowed,revision};
    });
  }
  return Object.freeze({inspect:(actor,r)=>run('inspect',actor,r),commit:(actor,r)=>run('commit',actor,r),readCoach,readCoachOverview:(actor,r)=>readCoach(actor,r,true),grant:(actor,r)=>grantState(actor,r),setGrant:(actor,r)=>grantState(actor,r,true)});
}
