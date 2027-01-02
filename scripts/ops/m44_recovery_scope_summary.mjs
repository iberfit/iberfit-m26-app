// Non-authorizing M44 coverage: data from fixed workflow outcomes, never secrets.
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

function outcome(value){
 if(value==='success')return 'VERIFIED';
 if(value==='failure')return 'FAILED';
 if(value==='cancelled')return 'CANCELLED';
 if(value==='skipped'||value==='')return 'NOT_RUN';
 return 'NOT_VERIFIED';
}
function supplemental(restore,flag){
 if(restore!=='VERIFIED')return 'NOT_VERIFIED';
 if(flag==='true')return 'VERIFIED';
 if(flag==='false')return 'FAILED';
 return 'NOT_VERIFIED';
}
export function recoveryScope(e={}){
 const restore=outcome(e.M44_RESTORE_OUTCOME);
 const artifact=outcome(e.M44_ARTIFACT_OUTCOME);
 const backend=outcome(e.M44_BACKEND_GATE_OUTCOME);
 const custody=outcome(e.M44_CUSTODY_OUTCOME);
 const configured=e.M44_CUSTODY_CONFIGURED==='true';
 const privateOnly=outcome(e.M44_PRIVATE_ONLY_CUSTODY_OUTCOME);
 const privateOnlyScope=privateOnly==='VERIFIED'&&(e.M44_PRIVATE_ONLY_MODE!=='true'||restore!=='VERIFIED'||e.M44_ARTIFACT_OUTCOME!=='skipped'||e.M44_CUSTODY_OUTCOME!=='skipped')?'NOT_VERIFIED':privateOnly;
 // These prerequisites must all be affirmative before a successful Drive
 // step can be attributed to this specific verified recovery.
 const custodyScope=custody==='VERIFIED'&&(e.M44_PRIVATE_ONLY_MODE==='true'||privateOnly==='VERIFIED'||!configured||restore!=='VERIFIED'||artifact!=='VERIFIED')?'NOT_VERIFIED':custody;
 return Object.freeze({
  schema:'m44-recovery-scope-v2',
  databaseStorageRestore:restore,
  encryptedArtifactPublished:restore==='VERIFIED'?artifact:'NOT_VERIFIED',
  backendRlsRollback:restore==='VERIFIED'?backend:'NOT_VERIFIED',
  selectedAuthStorageRowsAndVaultCiphertext:supplemental(restore,e.M44_SELECTED_ROWS_VERIFIED),
  isolatedReauthPurge:supplemental(restore,e.M44_REAUTH_VERIFIED),
  syntheticJwtReissue:supplemental(restore,e.M44_SYNTHETIC_JWT_VERIFIED),
  isolatedHostedAuthSmtp:supplemental(restore,e.M44_AUTH_SMTP_VERIFIED),
  isolatedArchivedVaultKeyDecryption:restore==='VERIFIED'&&(artifact==='VERIFIED'||privateOnlyScope==='VERIFIED')?outcome(e.M44_VAULT_KEY_OUTCOME):'NOT_VERIFIED',
  isolatedGlobalRoles:restore==='VERIFIED'?outcome(e.M44_ROLES_OUTCOME):'NOT_VERIFIED',
  independentCustodyConfigured:configured,
  independentCiphertextCustody:custodyScope,
  privateOnlyCiphertextCustody:privateOnlyScope,
  backendCertifiedCiphertextCustody:custodyScope==='VERIFIED'&&backend!=='VERIFIED'?'NOT_VERIFIED':custodyScope,
  runnerCleanup:outcome(e.M44_CLEANUP_OUTCOME),
  hostedAuthProductionRecoveryVerified:false,
  vaultDecryptionRecoveryVerified:false,
  edgeRuntimeRecoveryVerified:false,
  rtoRpoCertified:false,
  platformRecoveryVerified:false,
 });
}
export function formatRecoveryScope(s){
 return ['## M44 recovery scope (not platform certification)','',
  '| Evidence | Status |','| --- | --- |',
  ...Object.entries(s).filter(([k])=>k!=='schema').map(([k,v])=>'| '+k+' | '+String(v)+' |'),
  '', 'Isolated subproofs do not establish full hosted-platform recovery or end-to-end disaster RTO/RPO.', ''].join('\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const scope=recoveryScope(process.env);
 console.log('M44_RECOVERY_SCOPE '+JSON.stringify(scope));
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,formatRecoveryScope(scope)+'\n','utf8');
}
