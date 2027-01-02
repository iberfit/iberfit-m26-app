import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {SCHEMA,compareCommitments,compareFiles,validateCommitment} from '../scripts/ops/m44_vault_ciphertext_commitment.mjs';
const fixture=()=>({schema:SCHEMA,rows:2,sha256:'a'.repeat(64)});
test('exact parity does not authorize Vault decryption or platform recovery',()=>{
 assert.deepEqual(compareCommitments(fixture(),fixture()),{vaultCiphertextRowParity:true,vaultKeyRecoveryVerified:false,hostedAuthVerified:false,platformRecoveryVerified:false});
 assert.throws(()=>compareCommitments(fixture(),{...fixture(),sha256:'b'.repeat(64)}),/MISMATCH/);
 assert.throws(()=>compareCommitments(fixture(),{...fixture(),rows:1}),/MISMATCH/);
});
test('strict validation rejects malformed or extra private material',()=>{
 for(const v of [{...fixture(),rows:-1},{...fixture(),sha256:'short'},{...fixture(),secret:'never'},{...fixture(),schema:'other'},null])assert.throws(()=>validateCommitment(v),/INVALID/);
});
test('private independent descriptors and redacted CLI fail closed',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'m44-vault-'));
 try{
  const a=path.join(dir,'a'),b=path.join(dir,'b'),link=path.join(dir,'link');
  const save=(file,v)=>fs.writeFileSync(file,JSON.stringify(v),{mode:0o600});
  save(a,fixture());save(b,fixture());assert.ok(compareFiles(a,b).vaultCiphertextRowParity);
  assert.throws(()=>compareFiles(a,a),/INDEPENDENT_FILES_REQUIRED/);
  fs.symlinkSync(a,link);assert.throws(()=>compareFiles(a,link));fs.unlinkSync(link);
  fs.linkSync(a,link);assert.throws(()=>compareFiles(a,b),/FILE_INVALID/);fs.unlinkSync(link);
  fs.chmodSync(b,0o644);assert.throws(()=>compareFiles(a,b),/FILE_INVALID/);fs.chmodSync(b,0o600);
  save(b,{...fixture(),sha256:'b'.repeat(64)});
  const r=spawnSync(process.execPath,['scripts/ops/m44_vault_ciphertext_commitment.mjs',a,b],{encoding:'utf8'});
  assert.equal(r.status,1);assert.equal(r.stderr.trim(),'IBERFIT_M44_VAULT_CIPHERTEXT_MISMATCH');assert.equal(r.stdout,'');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('SQL and workflow preserve encrypted-only exact snapshot and fail before success',()=>{
 const sql=fs.readFileSync('scripts/ops/m44_vault_ciphertext_commitment.sql','utf8');
 assert.match(sql,/FROM vault\.secrets AS v/);assert.doesNotMatch(sql,/vault\.decrypted_secrets/);
 assert.match(sql,/ORDER BY row_hash COLLATE "C"/);
 const w=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 assert.match(w,/auth-vault-source\.json vault-ciphertext-source\.json vault-root-key\.json/);
 assert.ok(w.indexOf('"$WORK/isolated/vault-ciphertext-restored.json"')<w.indexOf('IBERFIT_PROD_LOCAL_DB_AND_STORAGE_RESTORE_SUCCESS'));
 const s=fs.readFileSync('scripts/ops/m44_synthetic_mvcc_auth_restore.sh','utf8');
 assert.match(s,/VAULT_SAME_COUNT_SUBSTITUTION_REJECTED/);
});
