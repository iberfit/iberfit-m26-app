import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseEvidence,compareSyntheticEvidence,compareArchiveEvidence,dockerArguments,archiveTarget,safeDrillStage} from '../scripts/ops/m44_vault_isolated_key_recovery.mjs';

const fixture={schema:'iberfit.m44.vault-ciphertext-commitment.v1',rows:2,sha256:'a'.repeat(64)};
const pos='M44_VAULT_ALL_ROWS_AUTHENTICATED',neg='M44_VAULT_EXPECTED_WRONG_KEY_REJECTION';
const evidence=(marker,value=fixture)=>Buffer.from(JSON.stringify(value)+'\n'+marker+'\n');

test('Correct and incorrect keys are separately proven against identical ciphertext; no platform authority',()=>{
 const result=compareSyntheticEvidence(evidence(pos),evidence(neg));
 assert.deepEqual(result,{sameCiphertext:true,correctKeyAuthenticated:true,incorrectKeyRejected:true,syntheticOnly:true,platformRecoveryVerified:false});
 for(const b of [evidence(pos),evidence(neg,{...fixture,sha256:'b'.repeat(64)}),
  evidence(neg,{...fixture,rows:0}),evidence(neg,{...fixture,rows:3}),
  evidence(neg,{...fixture,privateValue:'hidden'})]){
  assert.throws(()=>compareSyntheticEvidence(evidence(pos),b));
 }
 assert.throws(()=>compareSyntheticEvidence(evidence(pos,{...fixture,rows:1}),evidence(neg,{...fixture,rows:1})),/FIXTURE_COUNT/);
});
test('Archived key proof requires every selected restored row and exact private SHA-256; no hosted certification',()=>{
 assert.deepEqual(compareArchiveEvidence(fixture,evidence(pos)),{isolatedArchivedVaultRowsAuthenticated:true,hostedVaultRecoveryVerified:false,platformRecoveryVerified:false});
 for(const bad of [evidence(neg),evidence(pos,{...fixture,sha256:'b'.repeat(64)}),
  Buffer.from('arbitrary error'),Buffer.concat([evidence(pos),Buffer.from('secret')]),
  evidence(pos,{...fixture,rows:0}),Buffer.alloc(4097)]){
  assert.throws(()=>compareArchiveEvidence(fixture,bad));
 }
 assert.throws(()=>parseEvidence(evidence(pos,{...fixture,sha256:'invalid'}),pos));
});
test('Container command is a fixed isolated PG17 with read-only system, no key or dump argument and no published ports',()=>{
 const args=dockerArguments('m44-vault-12345678-1234-1234-1234-123456789abc','archive-correct');
 assert.ok(args.includes('--network'));assert.equal(args[args.indexOf('--network')+1],'none');
 assert.equal(args[args.indexOf('--pull')+1],'never');assert.equal(args[args.indexOf('--log-driver')+1],'none');
 assert.ok(args.includes('--read-only'));assert.ok(args.includes('--cap-drop'));assert.ok(args.includes('--tmpfs'));
 assert.ok(args.includes('supabase/postgres:17.6.1.147'));
 assert.ok(args.includes('unix:///var/run/docker.sock'));
 assert.ok(!args.includes('-p')&&!args.includes('--publish')&&!args.includes('-e')&&!args.includes('--env'));
 assert.throws(()=>dockerArguments('unrelated-container','archive-correct'),/INVOCATION_INVALID/);
 assert.throws(()=>dockerArguments('m44-vault-12345678-1234-1234-1234-123456789abc','invalid'),/INVOCATION_INVALID/);
});
test('Historical and synthetic environment cannot authorize real archived key trial; private exact path required',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'m44-target-'));
 try{
  const target=path.join(root,'iberfit-recovery','isolated');fs.mkdirSync(target,{recursive:true});
  const env={GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GITHUB_REF:'refs/heads/canary/rc74-4',
   GITHUB_EVENT_NAME:'workflow_dispatch',M44_VAULT_LOCAL_DRILL_ENABLED:'true',RUNNER_TEMP:root};
  assert.equal(archiveTarget(target,env),target);
  for(const [key,value] of [['GITHUB_ACTIONS','false'],['RUNNER_OS','Windows'],['GITHUB_REF','refs/heads/main'],
   ['GITHUB_EVENT_NAME','pull_request'],['M44_VAULT_LOCAL_DRILL_ENABLED','false']]){
   assert.throws(()=>archiveTarget(target,{...env,[key]:value}),/ARCHIVE_TARGET_DENIED/);
  }
  assert.throws(()=>archiveTarget(root,env),/ARCHIVE_TARGET_DENIED/);
  const result=spawnSync(process.execPath,['scripts/ops/m44_vault_isolated_key_recovery.mjs','archive',target],{
   env:{...process.env,GITHUB_ACTIONS:'false'},encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(result.stdout,'');assert.equal(result.stderr.trim(),'IBERFIT_M44_VAULT_KEY_DRILL_NOT_CERTIFIED');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('Real trial remains optional after published artifact; synthetic correct and wrong-key check mandatory on PR',()=>{
 const w=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 const s=fs.readFileSync('scripts/ops/m44_vault_isolated_key_recovery.sh','utf8');
 assert.match(w,/Prove synthetic Vault decryption with correct and incorrect root keys[\s\S]*m44_vault_isolated_key_recovery\.mjs synthetic/);
 assert.ok(w.indexOf('id: custody-artifact')<w.indexOf('id: isolated-vault-key'));
 assert.match(w,/id: isolated-vault-key\s+if: \$\{\{ steps\.restore\.outcome == 'success' && \(steps\.custody-artifact\.outcome == 'success' \|\| steps\.private-only-custody\.outcome == 'success'\) \}\}\s+continue-on-error: true/);
 assert.match(w,/M44_VAULT_KEY_OUTCOME: \$\{\{ steps\.isolated-vault-key\.outcome \}\}/);
 assert.match(s,/IFS= read -r key/);assert.match(s,/unset key/);assert.match(s,/listen_addresses = ''/);
 assert.match(s,/shared_preload_libraries = 'supabase_vault'/);
 assert.match(s,/pg_dump.*--table=vault\.secrets/);
 assert.doesNotMatch(s,/pg_dump[^\n]*-t secrets/);
 assert.match(s,/--schema=vault --table=secrets --dbname=postgres/);
 assert.match(s,/count\(decrypted_secret\)/);
 assert.match(s,/EXCEPTION WHEN data_exception THEN/);
 assert.match(s,/SQLERRM NOT LIKE '%invalid ciphertext'/);
 assert.doesNotMatch(s,/SELECT \* FROM vault\.decrypted_secrets/i);
});

test('Failure diagnosis admits only fixed public mode and stage names, never private diagnostics',()=>{
 assert.equal(safeDrillStage('fixture-source',51),'FIXTURE_SOURCE_INITDB');
 assert.equal(safeDrillStage('fixture-wrong',60),'FIXTURE_WRONG_NEGATIVE');
 assert.equal(safeDrillStage('archive-correct',57),'ARCHIVE_CORRECT_RESTORE');
 for(const [mode,status] of [['private path',51],['fixture-source','private error'],['fixture-source',null],['fixture-source','constructor']]){
  assert.equal(safeDrillStage(mode,status),'UNKNOWN');
 }
});

test('synthetic custody encrypts and reopens the generated key plus identical ciphertext archive',async()=>{
 const {reopenSyntheticVaultFixture}=await import('../scripts/ops/m44_vault_isolated_key_recovery.mjs');
 const key='ab'.repeat(32),dump=Buffer.from('PGDMP synthetic fixture bytes');
 const result=await reopenSyntheticVaultFixture(key,dump);
 assert.equal(result.key,key);assert.deepEqual(result.dump,dump);assert.notEqual(result.dump,dump);
 await assert.rejects(reopenSyntheticVaultFixture('bad',dump),/FIXTURE_ARCHIVE/);
 await assert.rejects(reopenSyntheticVaultFixture(key,Buffer.from('not a dump')),/FIXTURE_ARCHIVE/);
});
