// Windows operator path: local DPAPI credential via stdin; synthetic Drive
// readback and optional transfer of an ALREADY PUBLISHED encrypted artifact.
// Never dispatch, change GitHub refs/settings, decrypt PROD, rotate or trash.
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,openSync,closeSync,statSync,mkdtempSync,rmSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {acquireDriveAccessToken,MAX_ARCHIVE_BYTES} from './m44_offsite_recovery_proof.mjs';
import {reconcileDriveCustody,requireDriveCapacity} from './m44_drive_recovery_custody.mjs';

const REPO='iberfit/iberfit-m26-app',REPO_ID=1306074388;
const OWNER='iberfit.cl@gmail.com',BRANCH='canary/rc74-4';
const SOURCE='e58ac5f460edfcb0256afbc73489c8f9e04b1d95';
const WORKFLOW='m44-encrypted-disaster-recovery.yml',WORKFLOW_BLOB='5fd203f4b7ba9f348049974a4ab0f6ae613e8dc0';
const JOB='m44-prod-db-storage-encrypted-backup-and-restore';
const RESTORE='Reopen ciphertext and verify restored Storage bytes in isolated workspace';
const PUBLISH='Publish verified encrypted archive for immediate private-drive transfer';
const NAMES=['01 - Copia general cifrada IBERFIT','09 - Copias de seguridad','IBERFIT'];
const API='https://www.googleapis.com/drive/v3/files',MIME='application/vnd.google-apps.folder';
const FIELDS='id,name,mimeType,shared,trashed,driveId,parents,permissions(type,role,emailAddress),size,sha256Checksum,appProperties,version,headRevisionId';
const PROBE_POLICY='iberfit-m44-synthetic-probe-v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const num=x=>Number.isSafeInteger(x)&&x>0;
const sha=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const error=x=>{throw Error('CP21_'+x);};
const recent=(x,now)=>Number.isFinite(Date.parse(x||''))&&Date.parse(x)<=now+60000&&now-Date.parse(x)<=7200000;
const privateOwned=x=>x?.shared===false&&x.trashed===false&&x.driveId==null&&x.permissions?.length===1&&x.permissions[0].type==='user'&&x.permissions[0].role==='owner'&&x.permissions[0].emailAddress===OWNER;

function drive(token,fetchImpl){
 async function request(url,opts={}){
  let r;
  try{r=await fetchImpl(url,{...opts,redirect:'error',headers:{Authorization:'Bearer '+token,...opts.headers},signal:AbortSignal.timeout(180000)});}
  catch{error('DRIVE_NETWORK');}
  if(!r?.ok)error('DRIVE_HTTP_'+(Number.isInteger(r?.status)?r.status:'UNKNOWN'));
  return r;
 }
 async function json(url,opts){try{return await(await request(url,opts)).json();}catch(e){if(/^CP21_/.test(e?.message||''))throw e;error('DRIVE_JSON');}}
 const get=x=>json(API+'/'+encodeURIComponent(x)+'?fields='+encodeURIComponent(FIELDS));
 return {request,json,get};
}
export async function findPrivateCustodyPath({token,fetchImpl=fetch}){
 const d=drive(token,fetchImpl);
 const about=await d.json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
 if(about?.user?.emailAddress!==OWNER)error('DRIVE_ACCOUNT');
 const query=new URLSearchParams({q:"name = '"+NAMES[0]+"' and mimeType = '"+MIME+"' and trashed = false",corpora:'user',spaces:'drive',fields:'incompleteSearch,nextPageToken,files('+FIELDS+')',pageSize:'100'});
 const candidates=await d.json(API+'?'+query);
 if(candidates.incompleteSearch!==false||candidates.nextPageToken||candidates.files?.length!==1)error('DRIVE_FOLDER_AMBIGUOUS');
 const root=await d.get('root');
 if(!id(root.id)||!privateOwned(root)||root.mimeType!==MIME)error('DRIVE_ROOT');
 const folderId=candidates.files[0].id;
 let current=folderId;
 const seen=new Set();
 for(const name of NAMES){
  if(!id(current)||seen.has(current)||current===root.id)error('DRIVE_ANCESTRY');
  seen.add(current);
  const f=await d.get(current);
  if(f.id!==current||f.name!==name||!privateOwned(f)||f.mimeType!==MIME||f.parents?.length!==1)error('DRIVE_FOLDER_PRIVATE');
  current=f.parents[0];
 }
 if(current!==root.id)error('DRIVE_ANCESTRY');
 return {folderId,path:[...seen,root.id]};
}
export async function findPrivateCustodyFolder(options){
 return (await findPrivateCustodyPath(options)).folderId;
}
export async function verifySyntheticDriveCustody({token,expectedFolderId,fetchImpl=fetch}){
 const custody=await findPrivateCustodyPath({token,fetchImpl});
 const {folderId}=custody;
 async function requireSamePath(reason){
  const current=await findPrivateCustodyPath({token,fetchImpl});
  if(current.path.length!==custody.path.length||current.path.some((v,i)=>v!==custody.path[i]))error(reason);
 }
 if(expectedFolderId!==undefined&&folderId!==expectedFolderId)error('DRIVE_FOLDER_SECRET_MISMATCH');
 const d=drive(token,fetchImpl);
 const key=randomBytes(32),iv=randomBytes(12),plain=randomBytes(128);
 try{
  const g=createCipheriv('aes-256-gcm',key,iv);
  const encrypted=Buffer.concat([g.update(plain),g.final()]);
  const payload=Buffer.concat([iv,g.getAuthTag(),encrypted]);
  requireDriveCapacity(await d.json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)'),payload.length);
  const hash=sha(payload);
  const name='IBERFIT-SYNTHETIC-CUSTODY-PROBE-'+randomUUID()+'.bin';
  const props={policy:PROBE_POLICY,synthetic:'yes',sha256:hash};
  const r=await d.request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',{
   method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(payload.length)},
   body:JSON.stringify({name,mimeType:'application/octet-stream',parents:[folderId],appProperties:props})
  });
  let location;try{location=new URL(r.headers.get('location'));}catch{error('PROBE_UPLOAD_LOCATION');}
  if(location.protocol!=='https:'||location.hostname!=='www.googleapis.com'||location.pathname!=='/upload/drive/v3/files'||location.username||location.password||location.port)error('PROBE_UPLOAD_LOCATION');
  requireDriveCapacity(await d.json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)'),payload.length);
  await requireSamePath('PROBE_FOLDER_BEFORE_UPLOAD_DRIFT');
  const created=await d.json(location.href,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Content-Length':String(payload.length)},body:payload});
  if(!id(created.id))error('PROBE_ID');
  let headRevision,lastVersion;
  function check(f){
   if(f.id!==created.id||f.name!==name||!privateOwned(f)||f.parents?.length!==1||f.parents[0]!==folderId||f.mimeType!=='application/octet-stream'||
      Number(f.size)!==payload.length||f.sha256Checksum!==hash||typeof f.version!=='string'||!/^[0-9]+$/.test(f.version)||
      Object.entries(props).some(([k,v])=>f.appProperties?.[k]!==v))error('PROBE_METADATA');
   if(typeof f.headRevisionId!=='string'||!f.headRevisionId||f.headRevisionId.length>512||/[\x00-\x1f\x7f]/.test(f.headRevisionId))error('PROBE_REVISION_UNAVAILABLE');
   if(headRevision===undefined)headRevision=f.headRevisionId;
   else if(headRevision!==f.headRevisionId)error('PROBE_CONTENT_REVISION_DRIFT');
   if(lastVersion!==undefined&&BigInt(f.version)<BigInt(lastVersion))error('PROBE_VERSION_REGRESSION');
   lastVersion=f.version;
  }
  async function readback(){
   await requireSamePath('PROBE_FOLDER_BEFORE_READBACK_DRIFT');
   const before=await d.get(created.id);check(before);
   const response=await d.request(API+'/'+encodeURIComponent(created.id)+'?alt=media');
   const blocks=[];let count=0;
   if(!response.body)error('PROBE_READBACK');
   for await(const c of response.body){count+=c.byteLength;if(count>payload.length)error('PROBE_SIZE');blocks.push(Buffer.from(c));}
   const received=Buffer.concat(blocks);
   if(count!==payload.length||sha(received)!==hash||!received.equals(payload))error('PROBE_DIGEST');
   const after=await d.get(created.id);check(after);
   await requireSamePath('PROBE_FOLDER_AFTER_READBACK_DRIFT');
   return {received,version:after.version,stable:before.version===after.version};
  }
  function decrypt(bytes,k){
   const g=createDecipheriv('aes-256-gcm',k,bytes.subarray(0,12));
   g.setAuthTag(bytes.subarray(12,28));
   return Buffer.concat([g.update(bytes.subarray(28)),g.final()]);
  }
  function mustReject(bytes,k,reason){
   let accepted=false;
   try{const out=decrypt(bytes,k);out.fill(0);accepted=true;}catch{}
   if(accepted)error(reason);
  }
  // Drive version reflects even invisible server changes. Never treat a bump
  // as proof of benign metadata: require two consecutive stable reads of the
  // same binary revision and version. Retry only reads, never upload again.
  // Privacy, ancestry, SHA, revision and monotonicity failures are immediate.
  let previous,first,second;
  for(let attempt=0;attempt<5;attempt++){
   const current=await readback();
   if(current.stable&&previous?.stable&&current.version===previous.version){
    first=previous;second=current;break;
   }
   previous=current.stable?current:undefined;
   if(attempt<4)await new Promise(resolve=>setTimeout(resolve,200));
  }
  if(!first||!second)error('PROBE_VERSION_UNSTABLE');
  if(!second.received.equals(first.received))error('PROBE_REPLAY_DIGEST_DRIFT');
  const roundtrip=decrypt(first.received,key);
  try{if(!roundtrip.equals(plain))error('PROBE_DECRYPT');}finally{roundtrip.fill(0);}
  const wrong=Buffer.from(key);wrong[0]^=1;
  try{mustReject(first.received,wrong,'PROBE_WRONG_KEY_ACCEPTED');}finally{wrong.fill(0);}
  const tampered=Buffer.from(first.received);tampered[tampered.length-1]^=1;
  mustReject(tampered,key,'PROBE_TAMPER_ACCEPTED');
  return {folderId,syntheticReadbackVerified:true,syntheticDecryptionVerified:true,wrongKeyRejected:true,tamperingRejected:true,stableReplayVerified:true};
 }finally{key.fill(0);plain.fill(0);}
}
export function requireExistingArtifact(run,a,jobs,now=Date.now()){
 if(!num(run?.id)||run.repository?.id!==REPO_ID||run.head_repository?.id!==REPO_ID||run.repository?.full_name!==REPO||
    run.path!=='.github/workflows/'+WORKFLOW||run.head_branch!==BRANCH||run.head_sha!==SOURCE||
    !['push','workflow_dispatch'].includes(run.event)||run.status!=='completed'||!num(run.run_attempt))error('RUN_IDENTITY');
 if(!num(a?.id)||a.name!=='iberfit-prod-ciphertext-'+run.id||a.expired!==false||
    !num(a.size_in_bytes)||a.size_in_bytes>MAX_ARCHIVE_BYTES||!digest(a.digest?.slice(7))||!a.digest.startsWith('sha256:')||
    a.workflow_run?.id!==run.id||a.workflow_run?.repository_id!==REPO_ID||a.workflow_run?.head_repository_id!==REPO_ID||
    a.workflow_run?.head_branch!==BRANCH||a.workflow_run?.head_sha!==SOURCE||!recent(a.created_at,now))error('ARTIFACT_IDENTITY');
 const matching=jobs.filter(j=>j.name===JOB&&j.run_id===run.id&&j.run_attempt===run.run_attempt&&j.head_sha===SOURCE&&j.status==='completed');
 if(matching.length!==1)error('JOB_IDENTITY');
 const job=matching[0];
 for(const name of [RESTORE,PUBLISH]){
  const steps=job.steps?.filter(s=>s.name===name);
  if(steps?.length!==1||steps[0].status!=='completed'||steps[0].conclusion!=='success')error('REQUIRED_STEP');
 }
 const publish=job.steps.find(s=>s.name===PUBLISH);
 if(!Number.isFinite(Date.parse(publish.started_at||''))||!Number.isFinite(Date.parse(publish.completed_at||''))||
    Date.parse(a.created_at)<Date.parse(publish.started_at)-60000||Date.parse(a.created_at)>Date.parse(publish.completed_at)+60000)error('ARTIFACT_ATTEMPT_TIME');
 return {expectedHash:a.digest.slice(7),runId:String(run.id),sourceSha:SOURCE,backupUtc:a.created_at};
}
function binaries(gh,py){
 if(!isAbsolute(gh||'')||!isAbsolute(py||''))error('LOCAL_BINARIES');
 const run=(bin,args,opts={})=>{try{return execFileSync(bin,args,{windowsHide:true,timeout:120000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','ignore'],...opts});}catch{error('LOCAL_TOOL_FAILED');}};
 const api=path=>{try{return JSON.parse(run(gh,['api','--method','GET',path],{encoding:'utf8'}));}catch{error('GITHUB_READ_FAILED');}};
 return {api,run};
}
async function main(){
 const args=process.argv.slice(2);
 const syntheticOnly=args.length===1&&args[0]==='--synthetic-only';
 if(!syntheticOnly&&args.length!==2)error('LOCAL_ARGUMENTS');
 const cred=JSON.parse(readFileSync(0,'utf8').trim());
 if(cred.account!==OWNER||!cred.client_id||!cred.client_secret||!cred.refresh_token)error('LOCAL_CREDENTIAL');
 const token=await acquireDriveAccessToken({clientId:cred.client_id,clientSecret:cred.client_secret,refreshToken:cred.refresh_token});
 const probe=await verifySyntheticDriveCustody({token});
 console.log('CP21_REAL_DRIVE_SYNTHETIC_UPLOAD_READBACK_DECRYPT_VERIFIED');
 console.log('CP21_SYNTHETIC_WRONG_KEY_TAMPER_AND_STABLE_REPLAY_VERIFIED');
 if(syntheticOnly){
  console.log('CP21_SYNTHETIC_ONLY_COMPLETE: NO_REAL_BACKUP_EXPORTED; ROTATION_DISABLED');
  return;
 }
 const [gh,py]=args;
 const {api,run:exec}=binaries(gh,py);
 const repo=api('repos/'+REPO);
 if(repo.id!==REPO_ID||repo.full_name!==REPO)error('REPOSITORY_IDENTITY');
 console.log('GITHUB_REPOSITORY_VISIBILITY: '+(repo.private===true?'PRIVATE':repo.private===false?'PUBLIC':'UNKNOWN'));
 const workflow=api('repos/'+REPO+'/contents/.github/workflows/'+WORKFLOW+'?ref='+SOURCE);
 if(workflow.sha!==WORKFLOW_BLOB)error('WORKFLOW_BLOB_DRIFT');
 const list=api('repos/'+REPO+'/actions/workflows/'+WORKFLOW+'/runs?branch=canary%2Frc74-4&status=completed&per_page=30');
 if(!Array.isArray(list.workflow_runs))error('RUN_LIST');
 const runs=list.workflow_runs.filter(r=>r.head_sha===SOURCE&&recent(r.updated_at,Date.now()));
 let chosen;
 for(const r of runs){
  const found=api('repos/'+REPO+'/actions/runs/'+r.id+'/artifacts?per_page=100');
  if(!Array.isArray(found.artifacts)||found.total_count!==found.artifacts.length)error('ARTIFACT_LIST');
  const a=found.artifacts.filter(v=>v.name==='iberfit-prod-ciphertext-'+r.id&&v.expired===false&&recent(v.created_at,Date.now()));
  if(a.length>1)error('ARTIFACT_AMBIGUOUS');
  if(a.length===1){chosen={r,a:a[0]};break;}
 }
 if(!chosen){
  console.log('CP21_NO_FRESH_EXISTING_CIPHERTEXT: NO_NEW_BACKUP_DISPATCHED');
  console.log('PRODUCTION: UNCHANGED; ROTATION: DISABLED; PRIVATE_SYNTHETIC_PROOF: VERIFIED');
  return;
 }
 const {r,a}=chosen;
 const jobData=api('repos/'+REPO+'/actions/runs/'+r.id+'/attempts/'+r.run_attempt+'/jobs?per_page=100');
 if(!Array.isArray(jobData.jobs)||jobData.total_count!==jobData.jobs.length)error('JOB_LIST');
 const meta=api('repos/'+REPO+'/actions/artifacts/'+a.id);
 const proof=requireExistingArtifact(r,meta,jobData.jobs);
 if(meta.digest!==a.digest||meta.size_in_bytes!==a.size_in_bytes)error('ARTIFACT_DRIFT');
 const tmp=mkdtempSync(join(tmpdir(),'iberfit-m44-ciphertext-'));
 try{
  const zip=join(tmp,'archive.zip'),cipher=join(tmp,'cipher.ibf');
  const fd=openSync(zip,'wx',0o600);
  try{exec(gh,['api','--method','GET','repos/'+REPO+'/actions/artifacts/'+a.id+'/zip'],{stdio:['ignore',fd,'ignore']});}finally{closeSync(fd);}
  if(statSync(zip).size!==meta.size_in_bytes)error('ZIP_SIZE');
  exec(py,['-3','-I',fileURLToPath(new URL('./m44_offsite_archive_guard.py',import.meta.url)),'unwrap',zip,proof.expectedHash,cipher]);
  const result=await reconcileDriveCustody({zip:readFileSync(zip),...proof,folderId:probe.folderId,token,restoreCertified:false});
  if(!result.readbackVerified||result.trashed!==0)error('APPEND_ONLY_PROOF');
  console.log('CP21_EXISTING_REAL_CIPHERTEXT_PRIVATE_READBACK_VERIFIED');
  console.log('RECOVERY_RUN: '+proof.runId+'; SHA256: '+proof.expectedHash);
  console.log('PRODUCTION: UNCHANGED; ROTATION: DISABLED; FULL_PLATFORM_RECOVERY: NOT_CERTIFIED');
 }finally{rmSync(tmp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
 const m=e?.message||'';
 console.error(/^(?:CP21|M44_CUSTODY|M44_OFFSITE_PROOF)_[A-Z0-9_]+$/.test(m)?m:'CP21_LOCAL_CUSTODY_FAILED');
 process.exitCode=1;
});
