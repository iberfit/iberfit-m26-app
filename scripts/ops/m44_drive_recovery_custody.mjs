// One custody path for the existing M44 backup. No Supabase calls or plaintext.
import {createHash} from 'node:crypto';
import {readFile,stat,mkdtemp,rm,open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {acquireDriveAccessToken,MAX_ARCHIVE_BYTES} from './m44_offsite_recovery_proof.mjs';
import {requirePrivateDriveFolder} from './m44_drive_recovery_routing.mjs';
const API='https://www.googleapis.com/drive/v3/files';
const OWNER='iberfit.cl@gmail.com',NAME='01 - Copia general cifrada IBERFIT';
const ANCESTRY=[NAME,'09 - Copias de seguridad','IBERFIT'];
// v1 (including historical metadata) is preserved, never silently upgraded.
const POLICY='iberfit-m44-custody-v2';
const PENDING='iberfit-m44-custody-pending-v2';
const fields='id,name,mimeType,shared,trashed,driveId,parents,permissions(type,role,emailAddress),size,sha256Checksum,appProperties,version';
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const revision=x=>typeof x==='string'&&/^(?:0|[1-9][0-9]*)$/.test(x);
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=c=>{throw Error('M44_CUSTODY_'+c);};
const isPrivate=x=>x?.shared===false&&x.trashed===false&&x.driveId==null&&Array.isArray(x.permissions)&&x.permissions.length===1&&x.permissions[0].type==='user'&&x.permissions[0].role==='owner'&&x.permissions[0].emailAddress===OWNER;
const inFolder=(x,id)=>isPrivate(x)&&safeId(x.id)&&x.mimeType==='application/zip'&&Array.isArray(x.parents)&&x.parents.length===1&&x.parents[0]===id;
const stampedBytes=(x,id)=>inFolder(x,id)&&x.appProperties?.verified==='yes'&&hex64(x.appProperties?.sha256)&&x.sha256Checksum===x.appProperties.sha256&&Number.isSafeInteger(Number(x.size))&&Number(x.size)>0&&Number(x.size)<=MAX_ARCHIVE_BYTES&&/^[0-9]+$/.test(x.appProperties.runId||'')&&/^[a-f0-9]{40}$/.test(x.appProperties.sourceSha||'')&&Number.isFinite(Date.parse(x.appProperties.backupUtc||''));
const managed=(x,id)=>stampedBytes(x,id)&&x.appProperties.policy===POLICY&&x.appProperties.restoreCertified==='yes';
const pending=(x,id)=>stampedBytes(x,id)&&x.appProperties.policy===PENDING&&x.appProperties.restoreCertified==='no';

// Drive quota fields are decimal byte strings. Usage is total account usage,
// not just Drive usage; an omitted/unlimited limit is not proof of capacity.
export function requireDriveCapacity(about,bytes){
 if(about?.user?.emailAddress!==OWNER)fail('DRIVE_ACCOUNT');
 if(!Number.isSafeInteger(bytes)||bytes<0)fail('QUOTA_INPUT');
 const q=about.storageQuota,decimal=x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,29})$/.test(x);
 if(!decimal(q?.limit)||!decimal(q?.usage))fail('QUOTA_UNVERIFIED');
 if(BigInt(q.limit)-BigInt(q.usage)<BigInt(bytes))fail('QUOTA_INSUFFICIENT');
}
export function retentionPlan(files,{folderId,currentId,currentDigest,nowMs=Date.now()}={}){
 if(!safeId(folderId)||!safeId(currentId)||!hex64(currentDigest)||!Array.isArray(files)||!Number.isFinite(nowMs))fail('PLAN_INPUT');
 if(new Set(files.map(f=>f.id)).size!==files.length)fail('DUPLICATE_ID');
 const current=files.find(f=>f.id===currentId);
 if(!managed(current,folderId)||current.appProperties.sha256!==currentDigest||Date.parse(current.appProperties.backupUtc)>nowMs+60000||nowMs-Date.parse(current.appProperties.backupUtc)>2*3600000)fail('CURRENT_NOT_VERIFIED');
 const managedFiles=files.filter(f=>managed(f,folderId));
 if(managedFiles.some(f=>Date.parse(f.appProperties.backupUtc)>nowMs+60000))fail('FUTURE_BACKUP_PRESENT');
 const candidates=managedFiles.sort((a,b)=>Date.parse(b.appProperties.backupUtc)-Date.parse(a.appProperties.backupUtc)||a.id.localeCompare(b.id));
 // A concurrent newer backup is a stop condition, not a candidate for pruning.
 if(candidates.some(x=>Date.parse(x.appProperties.backupUtc)>Date.parse(current.appProperties.backupUtc)))fail('NEWER_BACKUP_PRESENT');
 const distinct=[current],seen=new Set([currentDigest]);
 for(const x of candidates)if(!seen.has(x.appProperties.sha256)){seen.add(x.appProperties.sha256);distinct.push(x);}
 const keep=distinct.slice(0,2);
 const month=current.appProperties.backupUtc.slice(0,7);
 const monthly=distinct.slice(2).find(x=>x.appProperties.backupUtc.slice(0,7)!==month);
 if(monthly)keep.push(monthly);
 const keepIds=new Set(keep.map(x=>x.id));
 const remove=candidates.filter(x=>!keepIds.has(x.id));
 // If only one distinct recovery point exists, remove only its exact duplicates.
 if(keep.length===1&&remove.some(x=>x.appProperties.sha256!==currentDigest))fail('LAST_DISTINCT_COPY');
 return Object.freeze({keep,trash:remove,unmanaged:files.filter(x=>!candidates.includes(x))});
}
export async function reconcileDriveCustody({zip,expectedHash,runId,sourceSha,backupUtc,folderId,token,fetchImpl=fetch,nowMs=Date.now(),restoreCertified=false,allowRotation=false}={}){
 if(typeof restoreCertified!=='boolean'||typeof allowRotation!=='boolean')fail('CERTIFICATION_STATUS');
 if(allowRotation&&!restoreCertified)fail('ROTATION_REQUIRES_CERTIFICATION');
 if(!Buffer.isBuffer(zip)||zip.length<=0||zip.length>MAX_ARCHIVE_BYTES||!hex64(expectedHash)||sha(zip)!==expectedHash||!safeId(folderId)||!/^[0-9]+$/.test(String(runId))||!/^[a-f0-9]{40}$/.test(sourceSha||'')||typeof token!=='string'||!token||!Number.isFinite(Date.parse(backupUtc||''))||Date.parse(backupUtc)>nowMs+60000||nowMs-Date.parse(backupUtc)>2*3600000)fail('SOURCE_INVALID');
 async function request(url,options={}){
  let r;
  try{r=await fetchImpl(url,{...options,redirect:'error',headers:{Authorization:'Bearer '+token,...options.headers},signal:AbortSignal.timeout(180000)});}catch{fail('NETWORK');}
  if(!r?.ok)fail('HTTP_'+(r?.status||'UNKNOWN'));
  return r;
 }
 async function json(url,options){try{return await (await request(url,options)).json();}catch(e){if(String(e?.message).startsWith('M44_CUSTODY_'))throw e;fail('JSON');}}
 async function get(id){return json(API+'/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(fields));}
 async function capacity(bytes){
  const about=await json('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)');
  requireDriveCapacity(about,bytes);
 }
 async function checkTree(){
  const root=await get('root');
  if(!isPrivate(root)||!safeId(root.id)||root.mimeType!=='application/vnd.google-apps.folder')fail('ROOT');
  let id=folderId;const seen=new Set();
  for(const name of ANCESTRY){
   if(id===root.id||seen.has(id))fail('ANCESTRY');
   seen.add(id);const f=await get(id);
   if(!isPrivate(f)||f.id!==id||f.name!==name||f.mimeType!=='application/vnd.google-apps.folder'||f.parents?.length!==1||!safeId(f.parents[0]))fail('FOLDER');
   if(id===folderId)requirePrivateDriveFolder({id:f.id,title:f.name,mime_type:f.mimeType,file_or_folder:'folder',shared:f.shared,source_visibility_status:'permission_metadata_available',permissions:f.permissions},{expectedName:NAME});
   id=f.parents[0];
  }
  if(id!==root.id)fail('ANCESTRY');
 }
 async function inventory(){
  const result=[];let page;const seen=new Set(),ids=new Set();
  do{
   const q=new URLSearchParams({q:"'"+folderId+"' in parents and trashed = false",corpora:'user',spaces:'drive',fields:'incompleteSearch,nextPageToken,files('+fields+')',pageSize:'100'});
   if(page)q.set('pageToken',page);
   const data=await json(API+'?'+q.toString());
   // Drive may return a partial search or change between pages. Never rotate
   // on an incomplete or ambiguous view of the sole custody folder.
   if(data?.incompleteSearch!==false)fail('INVENTORY_INCOMPLETE');
   if(!Array.isArray(data.files))fail('INVENTORY');
   for(const f of data.files){
    if(!safeId(f?.id)||!revision(f.version)||f.trashed!==false)fail('INVENTORY_METADATA');
    if(ids.has(f.id))fail('DUPLICATE_ID');
    ids.add(f.id);result.push(f);
   }
   page=data.nextPageToken;
   if(page!==undefined&&(typeof page!=='string'||!page||seen.has(page)||seen.size>=20))fail('PAGINATION');
   if(page)seen.add(page);
  }while(page);
  return result;
 }
 function sameRevision(x,y){
  return x?.id===y?.id&&revision(x?.version)&&x.version===y?.version;
 }
 function assertStableFile(expected,actual,digest){
  if(!inFolder(expected,folderId)||!inFolder(actual,folderId)||!sameRevision(expected,actual)||
     expected.sha256Checksum!==digest||actual.sha256Checksum!==digest||
     !Number.isSafeInteger(Number(expected.size))||Number(expected.size)<=0||
     Number(expected.size)!==Number(actual.size)||Number(actual.size)>MAX_ARCHIVE_BYTES)fail('FILE_REVISION_DRIFT');
 }
 async function stableInventory(expected){
  const observed=await inventory();
  const byId=new Map(observed.map(f=>[f.id,f]));
  if(expected.length!==observed.length||expected.some(f=>!sameRevision(f,byId.get(f.id))))fail('INVENTORY_DRIFT');
  return observed;
 }
 async function bytes(x,digest){
  if(!inFolder(x,folderId)||Number(x.size)>MAX_ARCHIVE_BYTES||!hex64(digest))fail('FILE_PRIVACY');
  const r=await request(API+'/'+encodeURIComponent(x.id)+'?alt=media');
  const h=createHash('sha256');let n=0;
  if(!r.body)fail('NO_BODY');
  for await(const c of r.body){n+=c.byteLength;if(n>Number(x.size)||n>MAX_ARCHIVE_BYTES)fail('SIZE');h.update(c);}
  if(n!==Number(x.size)||h.digest('hex')!==digest)fail('DIGEST');
 }
 async function stableBytes(expected,digest){
  const before=await get(expected.id);
  assertStableFile(expected,before,digest);
  await bytes(before,digest);
  assertStableFile(before,await get(before.id),digest);
 }
 await capacity(0);
 await checkTree();
 let all=await inventory();
 const expectedName='iberfit-prod-ciphertext-'+runId+'.zip';
 // Bind identity to the exact run name and provenance. Never claim or mutate
 // a different-run file solely because its bytes happen to match.
 const exactBytes=x=>inFolder(x,folderId)&&x.sha256Checksum===expectedHash&&Number(x.size)===zip.length;
 const sameRun=all.filter(x=>x.name===expectedName);
 if(sameRun.length>1||sameRun.some(x=>!exactBytes(x)))fail('NAME_CONFLICT');
 let file=sameRun[0];
 const props={policy:restoreCertified?POLICY:PENDING,verified:'yes',sha256:expectedHash,runId:String(runId),sourceSha,backupUtc,restoreCertified:restoreCertified?'yes':'no'};
 const sameIdentity=x=>['sha256','runId','sourceSha','backupUtc'].every(k=>x.appProperties?.[k]===props[k]);
 const existingKnown=x=>managed(x,folderId)||pending(x,folderId);
 if(file&&Object.keys(file.appProperties||{}).length&&(!existingKnown(file)||!sameIdentity(file)))fail('EXISTING_PROVENANCE_CONFLICT');
 if(!file){
  await capacity(zip.length);
  const r=await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',{
   method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'application/zip','X-Upload-Content-Length':String(zip.length)},
   body:JSON.stringify({name:expectedName,mimeType:'application/zip',parents:[folderId]})
  });
  const location=r.headers.get('location');
  let url;try{url=new URL(location);}catch{fail('UPLOAD_LOCATION');}
  if(url.protocol!=='https:'||url.hostname!=='www.googleapis.com'||url.pathname!=='/upload/drive/v3/files'||url.username||url.password||url.port)fail('UPLOAD_LOCATION');
  await capacity(zip.length);
  await checkTree();
  const created=await json(url.href,{method:'PUT',headers:{'Content-Type':'application/zip','Content-Length':String(zip.length)},body:zip});
  if(!safeId(created.id))fail('UPLOAD_ID');
  file=await get(created.id);
 }
 if(file.name!==expectedName||!exactBytes(file))fail('FILE_IDENTITY');
 await stableBytes(file,expectedHash);
 await checkTree();
 // Leave an existing certified copy untouched, even if a retry lacks proof.
 // A verified pending entry may be promoted only for the same exact source.
 const alreadyCertified=managed(file,folderId);
 const alreadyPending=pending(file,folderId);
 const unchanged=alreadyCertified||(alreadyPending&&!restoreCertified);
 if(!unchanged){
  assertStableFile(file,await get(file.id),expectedHash);
  await json(API+'/'+encodeURIComponent(file.id)+'?fields=id',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({appProperties:props})});
 }
 const stamped=await get(file.id);
 if(!(alreadyCertified||restoreCertified?managed(stamped,folderId):pending(stamped,folderId))||
    stamped.id!==file.id||!revision(stamped.version)||Number(stamped.size)!==zip.length||!sameIdentity(stamped)||
    (!unchanged&&Object.entries(props).some(([k,v])=>stamped.appProperties[k]!==v)))fail('STAMP_NOT_VERIFIED');
 if(unchanged)assertStableFile(file,stamped,expectedHash);
 all=await inventory();
 if(all.filter(x=>x.name===expectedName).length!==1)fail('NAME_CONFLICT');
 assertStableFile(stamped,all.find(x=>x.id===stamped.id),expectedHash);
 if(!allowRotation){
  await stableBytes(stamped,expectedHash);
  await checkTree();
  await stableInventory(all);
  return Object.freeze({uploaded:true,readbackVerified:true,activeManaged:all.filter(x=>managed(x,folderId)).length,activePending:all.filter(x=>pending(x,folderId)).length,backendRestoreCertified:managed(stamped,folderId),trashed:0,unmanaged:all.filter(x=>!managed(x,folderId)&&!pending(x,folderId)).length,platformRecoveryVerified:false});
 }
 const plan=retentionPlan(all,{folderId,currentId:file.id,currentDigest:expectedHash,nowMs});
 // Re-read and hash every survivor with a stable revision before rotation.
 // Check the full inventory before EACH trash and after all writes; a race
 // across Drive requests cannot be made atomic, so stop on observed drift.
 for(const x of plan.keep)await stableBytes(x,x.appProperties.sha256);
 let expected=all;
 for(const x of plan.trash){
  await checkTree();
  await stableInventory(expected);
  const live=await get(x.id);
  if(!managed(live,folderId)||!sameRevision(x,live)||live.appProperties.sha256!==x.appProperties.sha256)fail('ROTATION_DRIFT');
  // Trash is recoverable; never call permanent delete or emptyTrash.
  await json(API+'/'+encodeURIComponent(x.id)+'?fields=id,trashed',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
  const removed=await get(x.id);
  if(removed?.id!==x.id||removed.trashed!==true)fail('TRASH_NOT_VERIFIED');
  expected=expected.filter(f=>f.id!==x.id);
 }
 await checkTree();
 const after=await stableInventory(expected);
 for(const x of plan.keep)assertStableFile(x,after.find(y=>y.id===x.id),x.appProperties.sha256);
 if(!after.some(x=>x.id===file.id&&managed(x,folderId))||plan.keep.some(x=>!after.some(y=>y.id===x.id&&managed(y,folderId)))||plan.trash.some(x=>after.some(y=>y.id===x.id)))fail('FINAL_INVENTORY');
 return Object.freeze({uploaded:true,readbackVerified:true,activeManaged:after.filter(x=>managed(x,folderId)).length,activePending:after.filter(x=>pending(x,folderId)).length,backendRestoreCertified:true,trashed:plan.trash.length,unmanaged:after.filter(x=>!managed(x,folderId)&&!pending(x,folderId)).length,platformRecoveryVerified:false});
}
async function main(){
 const e=process.env;
 if(e.GITHUB_ACTIONS!=='true'||e.GITHUB_REPOSITORY!=='iberfit/iberfit-m26-app'||e.GITHUB_REF!=='refs/heads/canary/rc74-4'||!['push','workflow_dispatch'].includes(e.GITHUB_EVENT_NAME)||!['true','false'].includes(e.M44_RESTORE_CERTIFIED)||!['true','false'].includes(e.M44_ALLOW_ROTATION)||!e.GH_TOKEN||!hex64(e.M44_ARTIFACT_DIGEST)||!/^[0-9]+$/.test(e.M44_ARTIFACT_ID||''))fail('PROTECTED_CONTEXT');
 const api='https://api.github.com/repos/iberfit/iberfit-m26-app/actions/artifacts/'+e.M44_ARTIFACT_ID;
 const metaRes=await fetch(api,{redirect:'error',headers:{Authorization:'Bearer '+e.GH_TOKEN,Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(30000)});
 if(!metaRes.ok)fail('ARTIFACT_METADATA');
 const a=await metaRes.json();
 if(a.id!==Number(e.M44_ARTIFACT_ID)||a.name!=='iberfit-prod-ciphertext-'+e.GITHUB_RUN_ID||a.expired!==false||a.digest!=='sha256:'+e.M44_ARTIFACT_DIGEST||a.workflow_run?.id!==Number(e.GITHUB_RUN_ID)||a.workflow_run?.head_sha!==e.GITHUB_SHA||a.workflow_run?.head_branch!=='canary/rc74-4'||a.workflow_run?.repository_id!==1306074388||a.size_in_bytes>MAX_ARCHIVE_BYTES)fail('ARTIFACT_IDENTITY');
 const tmp=await mkdtemp(join(tmpdir(),'m44-custody-'));
 try{
  const archive=join(tmp,'archive.zip'),cipher=join(tmp,'cipher.ibf');
  // ubuntu-latest: fixed system binaries, never resolve tools via an inherited PATH.
  const fd=await open(archive,'wx',0o600);
  try{execFileSync('/usr/bin/gh',['api','repos/iberfit/iberfit-m26-app/actions/artifacts/'+e.M44_ARTIFACT_ID+'/zip'],{stdio:['ignore',fd.fd,'ignore']});}finally{await fd.close();}
  if((await stat(archive)).size!==a.size_in_bytes)fail('ARTIFACT_SIZE');
  execFileSync('/usr/bin/python3',['-I','scripts/ops/m44_offsite_archive_guard.py','unwrap',archive,e.M44_ARTIFACT_DIGEST,cipher],{stdio:'ignore'});
  const token=await acquireDriveAccessToken({clientId:e.IBERFIT_M44_DRIVE_CLIENT_ID,clientSecret:e.IBERFIT_M44_DRIVE_CLIENT_SECRET,refreshToken:e.IBERFIT_M44_DRIVE_REFRESH_TOKEN});
  const result=await reconcileDriveCustody({zip:await readFile(archive),expectedHash:e.M44_ARTIFACT_DIGEST,runId:e.GITHUB_RUN_ID,sourceSha:e.GITHUB_SHA,backupUtc:a.created_at,folderId:e.IBERFIT_M44_DRIVE_FOLDER_ID,token,restoreCertified:e.M44_RESTORE_CERTIFIED==='true',allowRotation:e.M44_ALLOW_ROTATION==='true'});
  console.log('M44_PRIVATE_CUSTODY_VERIFIED:active='+result.activeManaged+':pending='+result.activePending+':backendRestoreCertified='+result.backendRestoreCertified+':trashed='+result.trashed+':unmanaged='+result.unmanaged);
 }finally{await rm(tmp,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(/^M44_CUSTODY_[A-Z0-9_]+$/.test(e?.message||'')?e.message:'M44_CUSTODY_FAILED');process.exitCode=1;});
