import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,symlinkSync,mkdirSync,renameSync,linkSync,existsSync,chmodSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {requirePrivateOnlyContext} from '../scripts/ops/m44_private_only_custody.mjs';
import {requireSyntheticContext} from '../scripts/ops/m44_protected_drive_synthetic_probe.mjs';
import {recoveryScope} from '../scripts/ops/m44_recovery_scope_summary.mjs';
const e={GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GITHUB_REPOSITORY:'iberfit/iberfit-m26-app',GITHUB_REF:'refs/heads/canary/rc74-4',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',M44_PRIVATE_ONLY:'true',M44_ISOLATED_RESTORE_VERIFIED:'true',GITHUB_RUN_ID:'123',GITHUB_SHA:'a'.repeat(40),RUNNER_TEMP:'/fixture'};
test('private-only context requires explicit protected dispatch and restored ciphertext; production secrets denied',()=>{
 assert.equal(requirePrivateOnlyContext(e),'/fixture/iberfit-recovery/cipher/iberfit-prod-recovery.ibf');
 for(const [k,v] of Object.entries({GITHUB_ACTIONS:'false',RUNNER_OS:'Windows',GITHUB_REPOSITORY:'foreign/repo',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'false',GITHUB_EVENT_NAME:'pull_request',M44_PRIVATE_ONLY:'false',M44_ISOLATED_RESTORE_VERIFIED:'false',GITHUB_RUN_ID:'abc',GITHUB_SHA:'abc',RUNNER_TEMP:'relative'}))assert.throws(()=>requirePrivateOnlyContext({...e,[k]:v}),/CONTEXT/);
 for(const k of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','GH_TOKEN','GITHUB_TOKEN'])assert.throws(()=>requirePrivateOnlyContext({...e,[k]:'synthetic'}),/EXCESS_CREDENTIAL/);
});
test('private bundle is deterministic, exact ciphertext-only, guard-compatible and never overwrites',{skip:process.platform!=='linux'},()=>{
 const root=mkdtempSync(join(tmpdir(),'m44-private-only-fixture-'));
 try{
  const src=join(root,'iberfit-prod-recovery.ibf'),a=join(root,'custody','archive.zip'),b=join(root,'b.zip'),reopen=join(root,'reopen.ibf');
  mkdirSync(join(root,'custody'),{mode:0o700});
  const bytes=Buffer.concat([Buffer.from('IBFBAK01'),Buffer.alloc(128,123)]);
  writeFileSync(src,bytes);
  const pack=()=>spawnSync('python3',['-I',resolve('scripts/ops/m44_private_ciphertext_bundle.py'),'--synthetic'],{cwd:root,encoding:'utf8'});
  assert.equal(pack().status,0);renameSync(a,b);assert.equal(pack().status,0);
  assert.deepEqual(readFileSync(a),readFileSync(b));
  const hash=createHash('sha256').update(readFileSync(a)).digest('hex');
  const x=spawnSync('python3',['-I','scripts/ops/m44_offsite_archive_guard.py','unwrap',a,hash,reopen],{encoding:'utf8'});
  assert.equal(x.status,0,x.stderr);assert.deepEqual(readFileSync(reopen),bytes);
  assert.notEqual(pack().status,0);rmSync(a);
  writeFileSync(src,Buffer.alloc(150));assert.notEqual(pack().status,0);assert.equal(existsSync(a),false);
  rmSync(src);symlinkSync(reopen,src);assert.notEqual(pack().status,0);assert.equal(existsSync(a),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('private-only workflow forbids public artifact and credentials, preserves existing release proof mode and records separate scope',()=>{
 const w=readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8'),s=readFileSync('scripts/ops/m44_private_only_custody.mjs','utf8');
 const direct=w.split('id: private-only-custody')[1].split('      - name:')[0];
 const publish=w.split('id: custody-artifact')[1].split('      - name:')[0];
 assert.match(direct,/github\.event_name == 'workflow_dispatch' && inputs\.private_only == true/);
 assert.match(direct,/github\.ref_protected/);
 assert.match(direct,/env -u IBERFIT_PROD_DATABASE_URL/);
 assert.match(publish,/!\(github\.event_name == 'workflow_dispatch' && inputs\.private_only == true\)/);
 assert.match(w,/Require completed private-only custody before continuing[\s\S]*M44_PRIVATE_ONLY_CUSTODY_NOT_VERIFIED/);
 assert.match(s,/restoreCertified:false/);assert.doesNotMatch(s,/actions\/artifacts|upload-artifact/);
 const good={M44_PRIVATE_ONLY_MODE:'true',M44_PRIVATE_ONLY_CUSTODY_OUTCOME:'success',M44_RESTORE_OUTCOME:'success',M44_ARTIFACT_OUTCOME:'skipped',M44_CUSTODY_OUTCOME:'skipped',M44_BACKEND_GATE_OUTCOME:'failure',M44_VAULT_KEY_OUTCOME:'success'};
 const r=recoveryScope(good);
 assert.equal(r.privateOnlyCiphertextCustody,'VERIFIED');
 assert.equal(r.independentCiphertextCustody,'NOT_RUN');
 assert.equal(r.isolatedArchivedVaultKeyDecryption,'VERIFIED');
 assert.equal(r.backendRlsRollback,'FAILED');assert.equal(r.platformRecoveryVerified,false);
 assert.equal(recoveryScope({...good,M44_ARTIFACT_OUTCOME:'success'}).privateOnlyCiphertextCustody,'NOT_VERIFIED');
 assert.equal(recoveryScope({...good,M44_PRIVATE_ONLY_MODE:'false'}).privateOnlyCiphertextCustody,'NOT_VERIFIED');
});

test('protected synthetic-only workflow is exact-ref, dispatch-only, credential-isolated and does not authorize backup',()=>{
 const env={...e,GITHUB_REPOSITORY_ID:'1306074388',GITHUB_WORKFLOW_REF:'iberfit/iberfit-m26-app/.github/workflows/m44-encrypted-disaster-recovery.yml@refs/heads/canary/rc74-4',GITHUB_WORKFLOW_SHA:e.GITHUB_SHA,M44_SYNTHETIC_CONFIRMATION:'VERIFY_PRIVATE_DRIVE_SYNTHETIC_ONLY',IBERFIT_M44_DRIVE_CLIENT_ID:'fixture',IBERFIT_M44_DRIVE_CLIENT_SECRET:'fixture',IBERFIT_M44_DRIVE_REFRESH_TOKEN:'fixture',IBERFIT_M44_DRIVE_FOLDER_ID:'fixture_folder'};
 assert.doesNotThrow(()=>requireSyntheticContext(env));
 for(const [k,v] of Object.entries({GITHUB_REPOSITORY_ID:'9',GITHUB_REF_PROTECTED:'false',GITHUB_REF:'refs/heads/review/test',GITHUB_EVENT_NAME:'pull_request',GITHUB_WORKFLOW_SHA:'b'.repeat(40),GITHUB_WORKFLOW_REF:'foreign/workflow',M44_SYNTHETIC_CONFIRMATION:'BACKUP_ENCRYPT_AND_VERIFY_PROD'}))assert.throws(()=>requireSyntheticContext({...env,[k]:v}),/CONTEXT/);
 for(const k of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_ACCESS_TOKEN','GH_TOKEN','GITHUB_TOKEN'])assert.throws(()=>requireSyntheticContext({...env,[k]:'fixture'}),/EXCESS_CREDENTIAL/);
 assert.throws(()=>requireSyntheticContext({...env,IBERFIT_M44_DRIVE_FOLDER_ID:''}),/CONFIGURATION/);
 const w=readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const job=w.split('  protected-drive-synthetic:')[1].split('  crypto-contract:')[0];
 assert.match(job,/inputs.confirmation == 'VERIFY_PRIVATE_DRIVE_SYNTHETIC_ONLY'/);
 assert.match(job,/github.ref_protected/);
 assert.match(job,/persist-credentials: false/);
 assert.doesNotMatch(job,/IBERFIT_PROD_|SUPABASE_ACCESS_TOKEN|upload-artifact|actions: write/);
 const prod=w.split('  production-backup:')[1];
 assert.match(prod,/inputs.confirmation == 'BACKUP_ENCRYPT_AND_VERIFY_PROD'/);
 assert.match(prod,/M44_ALLOW_ROTATION: .*IBERFIT_M44_DRIVE_ALLOW_ROTATION == 'true'.*steps.backend-gate.outcome == 'success'/);
});

test('bundle layout rejects arbitrary paths, hardlinks, symlink directories, FIFO and nonprivate workspace',{skip:process.platform!=='linux'},()=>{
 const root=mkdtempSync(join(tmpdir(),'m44-bundle-security-'));
 const outside=mkdtempSync(join(tmpdir(),'m44-bundle-outside-'));
 const src=join(root,'iberfit-prod-recovery.ibf'),custody=join(root,'custody'),archive=join(custody,'archive.zip');
 const script=resolve('scripts/ops/m44_private_ciphertext_bundle.py');
 const pack=(...args)=>spawnSync('python3',['-I',script,...args],{cwd:root,encoding:'utf8',timeout:5000});
 const reject=(...args)=>{const r=pack(...args);assert.equal(r.error,undefined);assert.equal(r.status,1,r.stderr);assert.match(r.stderr,/M44_PRIVATE_BUNDLE_REJECTED/);};
 const bytes=Buffer.concat([Buffer.from('IBFBAK01'),Buffer.alloc(128,123)]);
 try{
  mkdirSync(custody,{mode:0o700});writeFileSync(src,bytes);
  reject(src,archive);reject('../outside');assert.equal(existsSync(archive),false);
  linkSync(src,join(outside,'linked'));reject('--synthetic');assert.equal(existsSync(archive),false);rmSync(join(outside,'linked'));
  chmodSync(root,0o755);reject('--synthetic');chmodSync(root,0o700);
  chmodSync(custody,0o755);reject('--synthetic');chmodSync(custody,0o700);
  rmSync(custody,{recursive:true});symlinkSync(outside,custody);reject('--synthetic');assert.equal(existsSync(join(outside,'archive.zip')),false);
  rmSync(custody);mkdirSync(custody,{mode:0o700});
  const sentinel=join(outside,'sentinel');writeFileSync(sentinel,'untouched');symlinkSync(sentinel,archive);reject('--synthetic');assert.equal(readFileSync(sentinel,'utf8'),'untouched');rmSync(archive);
  rmSync(src);assert.equal(spawnSync('mkfifo',[src]).status,0);reject('--synthetic');assert.equal(existsSync(archive),false);rmSync(src);
  writeFileSync(src,bytes);
  mkdirSync(join(root,'cipher'),{mode:0o700});renameSync(src,join(root,'cipher','iberfit-prod-recovery.ibf'));
  mkdirSync(join(root,'private-custody'),{mode:0o700});
  assert.equal(pack('--runner').status,0);assert.equal(existsSync(join(root,'private-custody','archive.zip')),true);
  reject('--runner');
 }finally{rmSync(root,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true});}
});
test('bundle detects source mutation mid-copy and removes its incomplete archive',{skip:process.platform!=='linux'},()=>{
 const root=mkdtempSync(join(tmpdir(),'m44-bundle-drift-'));
 const src=join(root,'iberfit-prod-recovery.ibf'),custody=join(root,'custody');
 const script=resolve('scripts/ops/m44_private_ciphertext_bundle.py');
 try{
  mkdirSync(custody,{mode:0o700});
  writeFileSync(src,Buffer.concat([Buffer.from('IBFBAK01'),Buffer.alloc(2*1024*1024,123)]));
  const probe=`
import importlib.util, sys, zipfile
spec=importlib.util.spec_from_file_location("bundle",sys.argv[1])
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
original=zipfile._ZipWriteFile.write
changed=False
def mutate(self,data):
    global changed
    result=original(self,data)
    if not changed:
        changed=True
        with open(module.NAME,"ab") as source:
            source.write(b"drift")
    return result
zipfile._ZipWriteFile.write=mutate
try:
    module.pack("--synthetic")
except ValueError as exc:
    if str(exc)=="SOURCE_DRIFT" and changed:
        sys.exit(0)
sys.exit(1)
`;
  const r=spawnSync('python3',['-I','-B','-c',probe,script],{cwd:root,encoding:'utf8',timeout:5000});
  assert.equal(r.status,0,r.stderr);assert.equal(existsSync(join(custody,'archive.zip')),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});
