import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recoveryScope,formatRecoveryScope} from '../scripts/ops/m44_recovery_scope_summary.mjs';
const good={
 M44_RESTORE_OUTCOME:'success',M44_ARTIFACT_OUTCOME:'success',M44_BACKEND_GATE_OUTCOME:'success',
 M44_SELECTED_ROWS_VERIFIED:'true',M44_REAUTH_VERIFIED:'true',M44_SYNTHETIC_JWT_VERIFIED:'true',M44_AUTH_SMTP_VERIFIED:'true',
 M44_VAULT_KEY_OUTCOME:'success',M44_ROLES_OUTCOME:'success',M44_CUSTODY_OUTCOME:'success',M44_CUSTODY_CONFIGURED:'true',M44_CLEANUP_OUTCOME:'success',
};
test('successful isolated and custody subproofs remain non-authorizing and never certify full platform',()=>{
 const s=recoveryScope(good);
 for(const key of ['databaseStorageRestore','encryptedArtifactPublished','backendRlsRollback','selectedAuthStorageRowsAndVaultCiphertext','isolatedReauthPurge','syntheticJwtReissue','isolatedHostedAuthSmtp','isolatedArchivedVaultKeyDecryption','isolatedGlobalRoles','independentCiphertextCustody','backendCertifiedCiphertextCustody','runnerCleanup'])assert.equal(s[key],'VERIFIED',key);
 for(const key of ['hostedAuthProductionRecoveryVerified','vaultDecryptionRecoveryVerified','edgeRuntimeRecoveryVerified','rtoRpoCertified','platformRecoveryVerified'])assert.equal(s[key],false,key);
});
test('optional failures are visible; unconfigured or skipped custody is never reported verified',()=>{
 const s=recoveryScope({...good,M44_REAUTH_VERIFIED:'false',M44_AUTH_SMTP_VERIFIED:'false',M44_ROLES_OUTCOME:'failure',M44_CUSTODY_OUTCOME:'skipped',M44_CUSTODY_CONFIGURED:''});
 assert.equal(s.isolatedReauthPurge,'FAILED');
 assert.equal(s.isolatedHostedAuthSmtp,'FAILED');
 assert.equal(s.isolatedGlobalRoles,'FAILED');
 assert.equal(s.independentCiphertextCustody,'NOT_RUN');
 assert.equal(s.independentCustodyConfigured,false);
 assert.equal(s.platformRecoveryVerified,false);
});
test('failed main restore or mandatory gate cannot elevate a stray success custody flag',()=>{
 for(const [k,v] of [['M44_RESTORE_OUTCOME','failure'],['M44_ARTIFACT_OUTCOME','skipped'],['M44_CUSTODY_CONFIGURED','false']]){
  const s=recoveryScope({...good,[k]:v});
  assert.equal(s.independentCiphertextCustody,'NOT_VERIFIED',k);
  assert.equal(s.platformRecoveryVerified,false);
 }
 const backendFailed=recoveryScope({...good,M44_BACKEND_GATE_OUTCOME:'failure'});
 assert.equal(backendFailed.independentCiphertextCustody,'VERIFIED');
 assert.equal(backendFailed.backendCertifiedCiphertextCustody,'NOT_VERIFIED');
 assert.equal(backendFailed.platformRecoveryVerified,false);
 const failed=recoveryScope({...good,M44_RESTORE_OUTCOME:'failure'});
 assert.equal(failed.isolatedHostedAuthSmtp,'NOT_VERIFIED');
 assert.equal(failed.selectedAuthStorageRowsAndVaultCiphertext,'NOT_VERIFIED');
 assert.equal(failed.backendRlsRollback,'NOT_VERIFIED');
 assert.equal(failed.isolatedArchivedVaultKeyDecryption,'NOT_VERIFIED');
 assert.equal(recoveryScope({...good,M44_ARTIFACT_OUTCOME:'skipped'}).isolatedArchivedVaultKeyDecryption,'NOT_VERIFIED');
 assert.equal(recoveryScope({...good,M44_VAULT_KEY_OUTCOME:'failure'}).isolatedArchivedVaultKeyDecryption,'FAILED');
});
test('unknown or missing evidence never creates verification and no arbitrary environment value is echoed',()=>{
 const s=recoveryScope({M44_RESTORE_OUTCOME:'success',M44_AUTH_SMTP_VERIFIED:'fixture-secret',M44_CUSTODY_OUTCOME:'fixture-secret',SECRET:'fixture-secret'});
 assert.equal(s.isolatedHostedAuthSmtp,'NOT_VERIFIED');
 assert.equal(s.selectedAuthStorageRowsAndVaultCiphertext,'NOT_VERIFIED');
 assert.equal(s.independentCiphertextCustody,'NOT_VERIFIED');
 assert.equal(s.platformRecoveryVerified,false);
 assert.doesNotMatch(JSON.stringify(s)+formatRecoveryScope(s),/fixture-secret/);
});
test('workflow report binds exact outputs and records custody and cleanup without changing production gates',()=>{
 const w=readFileSync(new URL('../.github/workflows/m44-encrypted-disaster-recovery.yml',import.meta.url),'utf8');
 const production=w.slice(w.indexOf('  production-backup:'));
 assert.match(production,/if: github\.event_name != 'pull_request' && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.confirmation == 'BACKUP_ENCRYPT_AND_VERIFY_PROD'\) && github\.ref == 'refs\/heads\/canary\/rc74-4' && \(github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'\)/);
 for(const varName of ['disaster_reauth_verified','synthetic_jwt_verified','isolated_auth_smtp_verified'])assert.match(production,new RegExp("echo '"+varName+"=true' >>"));
 assert.match(production,/M44_AUTH_SMTP_VERIFIED: \$\{\{ steps\.restore\.outputs\.isolated_auth_smtp_verified \}\}/);
 assert.match(production,/M44_CUSTODY_OUTCOME: \$\{\{ steps\.private-custody\.outcome \}\}/);
 assert.match(production,/M44_BACKEND_GATE_OUTCOME: \$\{\{ steps\.backend-gate\.outcome \}\}/);
 assert.match(production,/M44_CLEANUP_OUTCOME: \$\{\{ steps\.recovery-cleanup\.outcome \}\}/);
 assert.match(production,/Report precise recovery scope without platform certification\n\s+if: always\(\)/);
 assert.match(production,/retention-days: 1/);
 const on=w.slice(w.indexOf('\non:'),w.indexOf('\npermissions:'));
 const pr=on.slice(on.indexOf('  pull_request:'),on.indexOf('  push:'));
 const push=on.slice(on.indexOf('  push:'),on.indexOf('  workflow_dispatch:'));
 for(const path of ['scripts/ops/m44_drive_recovery_custody.mjs','scripts/ops/m44_recovery_scope_summary.mjs']){
  assert.ok(pr.includes(path));assert.ok(push.includes(path));
 }
 assert.match(w,/node --test[\s\S]*tests\/m44_recovery_scope_summary\.test\.mjs/);
});

test('private-only custody requires explicit mutually exclusive step outcomes',()=>{
 const manual={...good,M44_PRIVATE_ONLY_MODE:'true',M44_PRIVATE_ONLY_CUSTODY_OUTCOME:'success',M44_ARTIFACT_OUTCOME:'skipped',M44_CUSTODY_OUTCOME:'skipped',M44_CUSTODY_CONFIGURED:'false'};
 assert.equal(recoveryScope(manual).privateOnlyCiphertextCustody,'VERIFIED');
 for(const [k,v] of [['M44_ARTIFACT_OUTCOME',''],['M44_ARTIFACT_OUTCOME','success'],['M44_CUSTODY_OUTCOME',''],['M44_CUSTODY_OUTCOME','success'],['M44_PRIVATE_ONLY_MODE','false'],['M44_RESTORE_OUTCOME','failure']]){
  assert.equal(recoveryScope({...manual,[k]:v}).privateOnlyCiphertextCustody,'NOT_VERIFIED',k);
 }
 assert.equal(recoveryScope({...good,M44_PRIVATE_ONLY_MODE:'true'}).independentCiphertextCustody,'NOT_VERIFIED');
 assert.equal(recoveryScope({...good,M44_PRIVATE_ONLY_CUSTODY_OUTCOME:'success'}).independentCiphertextCustody,'NOT_VERIFIED');
 assert.equal(recoveryScope(manual).platformRecoveryVerified,false);
});
