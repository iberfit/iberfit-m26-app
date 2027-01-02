import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {KEYS,SCHEMA as CENSUS_SCHEMA} from '../scripts/ops/m44_auth_vault_cardinality_contract.mjs';
import {SCHEMA,TABLES,validateCommitment,compareCommitments,compareFiles} from '../scripts/ops/m44_auth_storage_row_commitment.mjs';

const census=()=>({schema:CENSUS_SCHEMA,captured_at:'2026-11-15T03:31:27.123456Z',counts:Object.fromEntries(KEYS.map(k=>[k,1]))});
const commitment=()=>({schema:SCHEMA,tables:Object.fromEntries(TABLES.map(k=>[k,{rows:1,sha256:'a'.repeat(64)}]))});

test('Every audited Auth and Storage relation is covered and tied to census, never full-platform proof',()=>{
 assert.equal(TABLES.length,12);
 assert.deepEqual([...TABLES],KEYS.filter(k=>k!=='vault_secrets'));
 assert.deepEqual(compareCommitments(commitment(),commitment(),census(),census()),
 {selectedAuthStorageRowParity:true,hostedAuthRecoveryVerified:false,storageServiceRecoveryVerified:false,platformRecoveryVerified:false});
 for(const k of TABLES){
  const mutated=commitment();
  mutated.tables[k].sha256='b'.repeat(64);
  assert.throws(()=>compareCommitments(commitment(),mutated,census(),census()),/MISMATCH/);
  mutated.tables[k].rows=2;
  assert.throws(()=>validateCommitment(mutated,census()),/CENSUS_MISMATCH/);
 }
});
test('Incomplete, invented, malformed, negative, and unexpected private material are rejected',()=>{
 for(const change of [
  x=>delete x.tables.auth_sessions,
  x=>x.tables.vault_secrets={rows:1,sha256:'a'.repeat(64)},
  x=>x.tables.auth_users.rows=-1,
  x=>x.tables.auth_users.rows='1',
  x=>x.tables.auth_users.sha256='x',
  x=>x.tables.auth_users.secret='private-fixture',
  x=>x.extra='private-fixture',
  x=>x.schema='other'
 ]){
  const x=commitment();change(x);
  assert.throws(()=>validateCommitment(x,census()),/INVALID/);
 }
 assert.throws(()=>validateCommitment(commitment(),null),/CENSUS_INVALID/);
});
test('Private independent regular descriptors reject aliases, hardlinks, permissive files and CLI leakage',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'m44-rows-'));
 try{
  const files=['source','restore','source-counts','restore-counts'].map(f=>path.join(dir,f));
  const write=(f,v)=>fs.writeFileSync(f,JSON.stringify(v),{mode:0o600});
  files.forEach((f,i)=>write(f,i<2?commitment():census()));
  assert.ok(compareFiles(...files).selectedAuthStorageRowParity);
  assert.throws(()=>compareFiles(files[0],files[0],files[2],files[3]),/INDEPENDENT/);
  const alias=path.join(dir,'alias');
  fs.symlinkSync(files[0],alias);assert.throws(()=>compareFiles(alias,...files.slice(1)));fs.unlinkSync(alias);
  fs.linkSync(files[0],alias);assert.throws(()=>compareFiles(...files),/FILE_INVALID/);fs.unlinkSync(alias);
  fs.chmodSync(files[2],0o644);assert.throws(()=>compareFiles(...files),/FILE_INVALID/);fs.chmodSync(files[2],0o600);
  const bad=commitment();bad.tables.auth_users.sha256='b'.repeat(64);write(files[1],bad);
  const result=spawnSync(process.execPath,['scripts/ops/m44_auth_storage_row_commitment.mjs',...files],{encoding:'utf8'});
  assert.equal(result.status,1);assert.equal(result.stderr.trim(),'IBERFIT_M44_AUTH_STORAGE_ROWS_MISMATCH');assert.equal(result.stdout,'');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('SQL uses explicit read-only normalized aggregate digests, includes empty tables, and restores before session purge',()=>{
 const sql=fs.readFileSync('scripts/ops/m44_auth_storage_row_commitment.sql','utf8');
 for(const key of TABLES){
  const rel=key.replace('_','.');
  assert.ok(sql.includes("SELECT '"+key+"' AS category"));
  assert.ok(sql.includes('FROM '+rel+' AS t'));
 }
 assert.equal((sql.match(/COALESCE\(string_agg\(row_hash, '' ORDER BY row_hash COLLATE "C"\), ''\)/g)||[]).length,TABLES.length);
 assert.doesNotMatch(sql,/vault\.decrypted_secrets|\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE)\b/i);
 const source=fs.readFileSync('scripts/ops/m44_consistent_source_dump.sh','utf8');
 assert.ok(source.indexOf('\\i /m44-rows.sql')<source.indexOf('pg_dump -Fc --snapshot='));
 const workflow=fs.readFileSync('.github/workflows/m44-encrypted-disaster-recovery.yml','utf8');
 assert.ok(workflow.includes('auth-storage-rows-source.json'));
 assert.ok(workflow.indexOf('"$WORK/isolated/auth-storage-rows-restored.json"')<workflow.indexOf('IBERFIT_PROD_LOCAL_DB_AND_STORAGE_RESTORE_SUCCESS'));
 assert.ok(workflow.indexOf('"$WORK/isolated/auth-storage-rows-restored.json"')<workflow.indexOf('bash scripts/ops/m44_disaster_reauth_isolated_drill.sh'));
 assert.match(workflow,/M44_SELECTED_ROWS_VERIFIED: \$\{\{ steps\.restore\.outputs\.selected_rows_verified \}\}/);
 const synthetic=fs.readFileSync('scripts/ops/m44_synthetic_mvcc_auth_restore.sh','utf8');
 assert.match(synthetic,/for relation in auth\.users storage\.buckets/);
 assert.match(synthetic,/AUTH_STORAGE_SAME_COUNT_SUBSTITUTIONS_REJECTED/);
});
