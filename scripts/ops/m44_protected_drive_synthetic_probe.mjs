// Dedicated protected Drive connectivity proof. NO real archive, no Supabase,
// no production credentials, no release authority, no rotation.
import {pathToFileURL} from 'node:url';
import {acquireDriveAccessToken} from './m44_offsite_recovery_proof.mjs';
import {verifySyntheticDriveCustody} from './m44_local_append_only_custody.mjs';
const fail=code=>{throw Error('M44_DRIVE_SYNTHETIC_'+code);};
export function requireSyntheticContext(e){
 if(e.GITHUB_ACTIONS!=='true'||e.RUNNER_OS!=='Linux'||e.GITHUB_REPOSITORY!=='iberfit/iberfit-m26-app'||
    e.GITHUB_REPOSITORY_ID!=='1306074388'||e.GITHUB_REF!=='refs/heads/canary/rc74-4'||
    e.GITHUB_REF_PROTECTED!=='true'||e.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    e.GITHUB_WORKFLOW_REF!=='iberfit/iberfit-m26-app/.github/workflows/m44-encrypted-disaster-recovery.yml@refs/heads/canary/rc74-4'||
    !/^[a-f0-9]{40}$/.test(e.GITHUB_SHA||'')||e.GITHUB_WORKFLOW_SHA!==e.GITHUB_SHA||
    e.M44_SYNTHETIC_CONFIRMATION!=='VERIFY_PRIVATE_DRIVE_SYNTHETIC_ONLY')fail('CONTEXT');
 for(const name of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE',
  'SUPABASE_ACCESS_TOKEN','IBERFIT_PROD_STORAGE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_DB_URL','DATABASE_URL','GH_TOKEN','GITHUB_TOKEN'])
  if(e[name])fail('EXCESS_CREDENTIAL');
 if(!e.IBERFIT_M44_DRIVE_CLIENT_ID||!e.IBERFIT_M44_DRIVE_CLIENT_SECRET||!e.IBERFIT_M44_DRIVE_REFRESH_TOKEN||
    !/^[A-Za-z0-9_-]{1,200}$/.test(e.IBERFIT_M44_DRIVE_FOLDER_ID||''))fail('CONFIGURATION');
}
async function main(){
 const e=process.env;
 requireSyntheticContext(e);
 const token=await acquireDriveAccessToken({clientId:e.IBERFIT_M44_DRIVE_CLIENT_ID,clientSecret:e.IBERFIT_M44_DRIVE_CLIENT_SECRET,refreshToken:e.IBERFIT_M44_DRIVE_REFRESH_TOKEN});
 const proof=await verifySyntheticDriveCustody({token,expectedFolderId:e.IBERFIT_M44_DRIVE_FOLDER_ID});
 if(!proof.syntheticReadbackVerified||!proof.syntheticDecryptionVerified||!proof.wrongKeyRejected||!proof.tamperingRejected||!proof.stableReplayVerified)fail('PROOF_INCOMPLETE');
 console.log('M44_PROTECTED_SYNTHETIC_DRIVE_PROOF_VERIFIED:REAL_BACKUP_NOT_RUN:ROTATION_DISABLED:RELEASE_NOT_AUTHORIZED');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
 console.error(/^(?:CP21|M44_DRIVE_SYNTHETIC|M44_CUSTODY|M44_OFFSITE_PROOF)_[A-Z0-9_]+$/.test(e?.message||'')?e.message:'M44_DRIVE_SYNTHETIC_FAILED');
 process.exitCode=1;
});
