// CP24: metadata-only observation, never a restore certificate or release gate.
// OAuth refresh is the only non-GET operation; no Drive content or mutation.
import {pathToFileURL} from 'node:url';
import {acquireDriveAccessToken,MAX_ARCHIVE_BYTES,MAX_BACKUP_AGE_MS} from './m44_offsite_recovery_proof.mjs';
import {requireDriveCapacity} from './m44_drive_recovery_custody.mjs';
import {findPrivateCustodyPath} from './m44_local_append_only_custody.mjs';

const CONFIRM='VERIFY_PRIVATE_DRIVE_HEALTH_ONLY';
const API='https://www.googleapis.com/drive/v3';
const POLICY='iberfit-m44-custody-v2',PENDING='iberfit-m44-custody-pending-v2',PROBE='iberfit-m44-synthetic-probe-v1';
const FIELDS='id,name,mimeType,shared,trashed,driveId,parents,permissions(type,role,emailAddress),size,sha256Checksum,appProperties,version';
const fail=code=>{throw Error('M44_HEALTH_'+code);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(x);
const decimal=x=>typeof x==='string'&&/^(?:0|[1-9][0-9]{0,29})$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const utc=x=>{
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x))return Number.NaN;
 const ms=Date.parse(x);
 return Number.isFinite(ms)&&new Date(ms).toISOString()===(x.includes('.')?x:x.replace(/Z$/,'.000Z'))?ms:Number.NaN;
};
export function requireHealthContext(e){
 if(e.GITHUB_ACTIONS!=='true'||e.RUNNER_OS!=='Linux'||e.GITHUB_REPOSITORY!=='iberfit/iberfit-m26-app'||
  e.GITHUB_REPOSITORY_ID!=='1306074388'||e.GITHUB_REF!=='refs/heads/canary/rc74-4'||e.GITHUB_REF_PROTECTED!=='true'||
  e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.M44_HEALTH_CONFIRMATION!==CONFIRM||
  e.GITHUB_WORKFLOW_REF!=='iberfit/iberfit-m26-app/.github/workflows/m44-encrypted-disaster-recovery.yml@refs/heads/canary/rc74-4'||
  !/^[a-f0-9]{40}$/.test(e.GITHUB_SHA||'')||e.GITHUB_WORKFLOW_SHA!==e.GITHUB_SHA)fail('CONTEXT');
 for(const name of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN',
  'IBERFIT_PROD_STORAGE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_DB_URL','DATABASE_URL','GH_TOKEN','GITHUB_TOKEN'])
  if(e[name])fail('EXCESS_CREDENTIAL');
 if(!e.IBERFIT_M44_DRIVE_CLIENT_ID||!e.IBERFIT_M44_DRIVE_CLIENT_SECRET||!e.IBERFIT_M44_DRIVE_REFRESH_TOKEN||!id(e.IBERFIT_M44_DRIVE_FOLDER_ID))fail('CONFIGURATION');
}
function privateChild(f,folder){
 return id(f?.id)&&decimal(f.version)&&typeof f.name==='string'&&f.shared===false&&f.trashed===false&&f.driveId==null&&
  Array.isArray(f.parents)&&f.parents.length===1&&f.parents[0]===folder&&Array.isArray(f.permissions)&&f.permissions.length===1&&
  f.permissions[0].type==='user'&&f.permissions[0].role==='owner'&&f.permissions[0].emailAddress==='iberfit.cl@gmail.com';
}
function classify(files,folder,nowMs){
 let pending=0,probes=0,unmanaged=0;const certified=[],runs=new Set(),names=new Set();
 for(const f of files){
  if(!privateChild(f,folder))fail('CHILD_PRIVACY_OR_METADATA');
  const p=f.appProperties||{};
  const known=p.policy===POLICY||p.policy===PENDING;
  const archiveName=/^iberfit-prod-ciphertext-/.test(f.name);
  if(!known){
   if(archiveName)fail('UNCLASSIFIED_RECOVERY_ARCHIVE');
   if(p.policy===PROBE)probes++;else unmanaged++;
   continue;
  }
  const timestamp=utc(p.backupUtc);
  if(f.mimeType!=='application/zip'||p.verified!=='yes'||!hash(p.sha256)||p.sha256!==f.sha256Checksum||
   !decimal(f.size)||BigInt(f.size)<=0n||BigInt(f.size)>BigInt(MAX_ARCHIVE_BYTES)||
   !decimal(p.runId)||p.runId==='0'||f.name!=='iberfit-prod-ciphertext-'+p.runId+'.zip'||
   !/^[a-f0-9]{40}$/.test(p.sourceSha||'')||!Number.isFinite(timestamp)||timestamp>nowMs||
   p.restoreCertified!==(p.policy===POLICY?'yes':'no'))fail('RECOVERY_METADATA_INVALID');
  if(runs.has(p.runId)||names.has(f.name))fail('RECOVERY_IDENTITY_AMBIGUOUS');
  runs.add(p.runId);names.add(f.name);
  if(p.policy===POLICY)certified.push({timestamp,digest:p.sha256});else pending++;
 }
 const newest=certified.length?Math.max(...certified.map(x=>x.timestamp)):null;
 const age=newest===null?null:Math.floor((nowMs-newest)/1000);
 const fresh=age!==null&&nowMs-newest<=MAX_BACKUP_AGE_MS;
 return {certifiedMetadataCount:certified.length,pendingMetadataCount:pending,syntheticProbeCount:probes,unmanagedCount:unmanaged,
  distinctCertifiedMetadataDigests:new Set(certified.map(x=>x.digest)).size,latestCertifiedMetadataAgeSeconds:age,
  freshnessStatus:fresh?'FRESH':certified.length?'STALE':pending?'PENDING_ONLY':'MISSING'};
}
export async function observeDriveCustodyHealth({token,expectedFolderId,fetchImpl=fetch,nowMs=Date.now()}={}){
 if(typeof token!=='string'||!token||!id(expectedFolderId)||!Number.isSafeInteger(nowMs)||nowMs<=0)fail('INPUT');
 // Restrict all delegated calls to metadata GETs on the exact Drive origin.
 const readonly=async(raw,options={})=>{
  const u=new URL(raw);
  if(u.origin!=='https://www.googleapis.com'||u.username||u.password||u.hash||
   !/^\/drive\/v3\/(?:about|files(?:\/[A-Za-z0-9_-]+)?)$/.test(u.pathname)||
   (options.method&&options.method!=='GET')||options.body!=null||u.searchParams.has('alt'))fail('NON_METADATA_REQUEST');
  return fetchImpl(u.href,{...options,method:'GET',redirect:'error',signal:AbortSignal.timeout(20000)});
 };
 async function get(url){
  let r;try{r=await readonly(url,{headers:{Authorization:'Bearer '+token,Accept:'application/json'}});}catch{fail('REMOTE_UNREACHABLE');}
  if(!r?.ok)fail('REMOTE_HTTP');
  try{return await r.json();}catch{fail('REMOTE_JSON');}
 }
 async function inventory(){
  let page;const result=[],pages=new Set(),ids=new Set();
  do{
   const q=new URLSearchParams({q:"'"+expectedFolderId+"' in parents and trashed = false",corpora:'user',spaces:'drive',
    fields:'incompleteSearch,nextPageToken,files('+FIELDS+')',pageSize:'100'});
   if(page)q.set('pageToken',page);
   const r=await get(API+'/files?'+q);
   if(r?.incompleteSearch!==false||!Array.isArray(r.files)||r.files.length>100)fail('INVENTORY_INCOMPLETE');
   for(const f of r.files){
    if(!id(f?.id)||ids.has(f.id))fail('INVENTORY_IDENTITY');
    ids.add(f.id);result.push(f);
   }
   page=r.nextPageToken;
   if(page!==undefined&&(typeof page!=='string'||!page||page.length>4096||pages.has(page)||pages.size>=19))fail('PAGINATION');
   if(page)pages.add(page);
  }while(page);
  return result.sort((a,b)=>a.id.localeCompare(b.id));
 }
 // Canonicalize only observed fields, with stable object key order.
 const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort((a,b)=>a.localeCompare(b,'en')||(a<b?-1:a>b?1:0)).map(k=>[k,canonical(x[k])])):x;
 const snapshot=rows=>JSON.stringify(canonical(rows));
 async function path(){
  const p=await findPrivateCustodyPath({token,fetchImpl:readonly});
  if(p.folderId!==expectedFolderId)fail('FOLDER_MISMATCH');
  return p.path;
 }
 const before=await path(),first=await inventory();
 const result=classify(first,expectedFolderId,nowMs);
 const second=await inventory(),after=await path();
 if(JSON.stringify(before)!==JSON.stringify(after)||snapshot(first)!==snapshot(second))fail('INVENTORY_DRIFT');
 const about=await get(API+'/about?fields=user(emailAddress),storageQuota(limit,usage)');
 let capacityStatus='SUFFICIENT';
 try{requireDriveCapacity(about,MAX_ARCHIVE_BYTES);}
 catch(e){
  if(e?.message==='M44_CUSTODY_QUOTA_INSUFFICIENT')capacityStatus='INSUFFICIENT';
  else if(e?.message==='M44_CUSTODY_QUOTA_UNVERIFIED')capacityStatus='UNKNOWN';
  else fail('CAPACITY_ACCOUNT');
 }
 return Object.freeze({schema:'m44-drive-health-v1',metadataOnly:true,inventoryStable:true,privatePathVerified:true,
  reserveBytes:MAX_ARCHIVE_BYTES,capacityStatus,...result,
  healthStatus:capacityStatus==='SUFFICIENT'&&result.freshnessStatus==='FRESH'?'OK':'ALERT',
  archiveBytesVerified:false,restoreVerified:false,platformRecoveryVerified:false,releaseAuthorized:false,rotationEnabled:false});
}
async function main(){
 const e=process.env;requireHealthContext(e);
 const token=await acquireDriveAccessToken({clientId:e.IBERFIT_M44_DRIVE_CLIENT_ID,clientSecret:e.IBERFIT_M44_DRIVE_CLIENT_SECRET,refreshToken:e.IBERFIT_M44_DRIVE_REFRESH_TOKEN});
 const report=await observeDriveCustodyHealth({token,expectedFolderId:e.IBERFIT_M44_DRIVE_FOLDER_ID});
 console.log('M44_DRIVE_HEALTH '+JSON.stringify(report));
 if(report.healthStatus!=='OK')fail('ALERT');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
 const code=/^(?:M44_HEALTH|CP21|M44_OFFSITE_PROOF)_[A-Z0-9_]+$/.test(e?.message||'')?e.message:'M44_HEALTH_FAILED';
 console.error('::error::'+code);process.exitCode=1;
});
