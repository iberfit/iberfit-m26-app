// Explicit protected workflow_dispatch, direct to private Drive. No GitHub
// artifact, no rotation, no release authorization, no plaintext/service key.
import {createHash} from 'node:crypto';
import {readFile,mkdir,rm,lstat,realpath} from 'node:fs/promises';
import {join,isAbsolute,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {acquireDriveAccessToken,MAX_ARCHIVE_BYTES} from './m44_offsite_recovery_proof.mjs';
import {reconcileDriveCustody} from './m44_drive_recovery_custody.mjs';
const fail=c=>{throw Error('M44_PRIVATE_ONLY_'+c);};
export function requirePrivateOnlyContext(e){
 if(e.GITHUB_ACTIONS!=='true'||e.RUNNER_OS!=='Linux'||e.GITHUB_REPOSITORY!=='iberfit/iberfit-m26-app'||
    e.GITHUB_REF!=='refs/heads/canary/rc74-4'||e.GITHUB_REF_PROTECTED!=='true'||e.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    e.M44_PRIVATE_ONLY!=='true'||e.M44_ISOLATED_RESTORE_VERIFIED!=='true'||!/^\d+$/.test(e.GITHUB_RUN_ID||'')||
    !/^[a-f0-9]{40}$/.test(e.GITHUB_SHA||'')||!isAbsolute(e.RUNNER_TEMP||''))fail('CONTEXT');
 for(const key of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','IBERFIT_PROD_STORAGE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_DB_URL','DATABASE_URL','GH_TOKEN','GITHUB_TOKEN'])
  if(e[key])fail('EXCESS_CREDENTIAL');
 return join(e.RUNNER_TEMP,'iberfit-recovery','cipher','iberfit-prod-recovery.ibf');
}
async function main(){
 const e=process.env,source=requirePrivateOnlyContext(e);
 const info=await lstat(source);
 if(!info.isFile()||info.isSymbolicLink()||info.size<53||info.size>MAX_ARCHIVE_BYTES-1024||await realpath(source)!==source)fail('SOURCE');
 const work=join(e.RUNNER_TEMP,'iberfit-recovery');
 if(await realpath(work)!==work)fail('WORKSPACE');
 const root=join(work,'private-custody');
 await mkdir(root,{mode:0o700});
 try{
  const archive=join(root,'archive.zip'),reopened=join(root,'cipher.ibf');
  execFileSync('/usr/bin/python3',['-I',resolve('scripts/ops/m44_private_ciphertext_bundle.py'),'--runner'],{cwd:work,stdio:'ignore'});
  const zip=await readFile(archive),expectedHash=createHash('sha256').update(zip).digest('hex');
  execFileSync('/usr/bin/python3',['-I','scripts/ops/m44_offsite_archive_guard.py','unwrap',archive,expectedHash,reopened],{stdio:'ignore'});
  const token=await acquireDriveAccessToken({clientId:e.IBERFIT_M44_DRIVE_CLIENT_ID,clientSecret:e.IBERFIT_M44_DRIVE_CLIENT_SECRET,refreshToken:e.IBERFIT_M44_DRIVE_REFRESH_TOKEN});
  const r=await reconcileDriveCustody({zip,expectedHash,runId:e.GITHUB_RUN_ID,sourceSha:e.GITHUB_SHA,backupUtc:info.mtime.toISOString(),folderId:e.IBERFIT_M44_DRIVE_FOLDER_ID,token,restoreCertified:false});
  if(!r.readbackVerified||r.trashed!==0)fail('PROOF');
  console.log('M44_PRIVATE_ONLY_CIPHERTEXT_READBACK_VERIFIED:ROTATION_DISABLED:RELEASE_NOT_AUTHORIZED');
 }finally{await rm(root,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
 console.error(/^M44_(?:PRIVATE_ONLY|CUSTODY|OFFSITE_PROOF)_[A-Z0-9_]+$/.test(e?.message||'')?e.message:'M44_PRIVATE_ONLY_FAILED');
 process.exitCode=1;
});
