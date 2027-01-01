import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {CATEGORIES,ACCESS_CATEGORIES,ACCESS_SCHEMA} from '../scripts/ops/m44_platform_recovery_compare.mjs';
import {KEYS,SCHEMA} from '../scripts/ops/m44_auth_vault_cardinality_contract.mjs';

const SCRIPT='scripts/ops/m44_consistent_source_dump.sh';
const WORKFLOW='.github/workflows/m44-encrypted-disaster-recovery.yml';
const SNAP='00000003-0000001B-1';
const MOCK_DOCKER=String.raw`#!/usr/bin/env bash
set -euo pipefail
source=0
for part in "$@"; do
 if [[ "$part" == "-i" ]]; then source=1; fi
done
if [[ "$source" == 1 ]]; then
 cp "$MOCK_CENSUS_JSON" "$MOCK_M44_WORK/auth-vault-source.json"
 cp "$MOCK_VAULT_JSON" "$MOCK_M44_WORK/vault-ciphertext-source.json"
 cp "$MOCK_ROWS_JSON" "$MOCK_M44_WORK/auth-storage-rows-source.json"
 cp "$MOCK_CATALOG_JSON" "$MOCK_M44_WORK/platform-catalog-source.json"
 cp "$MOCK_ACL_JSON" "$MOCK_M44_WORK/access-acl-source.json"
 cp "$MOCK_STORAGE_JSON" "$MOCK_M44_WORK/storage-inventory.json"
 printf ready > "$MOCK_M44_WORK/source-snapshot.ready"
 printf '%s\n' "$MOCK_SNAPSHOT" > "$MOCK_M44_WORK/source-snapshot.id"
 while IFS= read -r line; do
  if [[ "$line" == '\q' ]]; then exit 0; fi
 done
 exit 80
fi
if [[ "$MOCK_FAIL_DUMP" == "true" ]]; then exit 81; fi
[[ "$*" == *"pg_dump -Fc --snapshot="* ]] || exit 82
[[ "$*" == *"$MOCK_SNAPSHOT"* ]] || exit 83
printf 'PGDMP synthetic readonly source snapshot\n' > "$MOCK_M44_WORK/database.pgcustom"
`;
function withMock(config,check){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'iberfit-m44-mvcc-'));
 const work=path.join(root,'plain'),bin=path.join(root,'bin');
 fs.mkdirSync(work);fs.mkdirSync(bin);
 try{
  const fixture={schema:SCHEMA,captured_at:'2026-11-15T03:31:27.123456Z',
   counts:Object.fromEntries(KEYS.map(key=>[key,0]))};
  config?.mutate?.(fixture);
  const census=path.join(root,'source-fixture.json');
  fs.writeFileSync(census,JSON.stringify(fixture),{mode:0o600});
  const vault=path.join(root,'vault.json');
  fs.writeFileSync(vault,JSON.stringify({schema:'iberfit.m44.vault-ciphertext-commitment.v1',rows:0,sha256:config?.badVault?'bad':'a'.repeat(64)}),{mode:0o600});
  const rows=path.join(root,'rows.json');
  fs.writeFileSync(rows,JSON.stringify({schema:'iberfit.m44.auth-storage-row-commitment.v1',tables:
    Object.fromEntries(KEYS.filter(k=>k!=='vault_secrets').map(k=>[k,{rows:config?.badRows&&k==='auth_users'?1:0,sha256:'a'.repeat(64)}]))}),{mode:0o600});
  const catalog=path.join(root,'catalog.json'),storage=path.join(root,'storage.json');
  const catalogData={schema:'iberfit.m44.platform.catalog.v1',...Object.fromEntries(CATEGORIES.map(k=>[k,'a'.repeat(64)]))};
  if(config?.badCatalog)catalogData.policies='bad';
  fs.writeFileSync(catalog,JSON.stringify(catalogData),{mode:0o600});
  fs.writeFileSync(storage,JSON.stringify(config?.badStorage?[{id:'invalid'}]:[]),{mode:0o600});
  if(config?.existingCatalog)fs.writeFileSync(path.join(work,'platform-catalog-source.json'),'stale');
  const acl=path.join(root,'acl.json');
  fs.writeFileSync(acl,JSON.stringify({schema:ACCESS_SCHEMA,...Object.fromEntries(ACCESS_CATEGORIES.map(k=>[k,config?.badAcl?'bad':'a'.repeat(64)]))}),{mode:0o600});
  if(config?.existingAcl)fs.writeFileSync(path.join(work,'access-acl-source.json'),'stale');
  const docker=path.join(bin,'docker');
  fs.writeFileSync(docker,MOCK_DOCKER,{mode:0o700});
  const env={...process.env,PATH:bin+':'+process.env.PATH,
   IBERFIT_PROD_DATABASE_URL:'postgresql://fake:do-not-print@local.test/postgres',
   MOCK_M44_WORK:work,MOCK_ACL_JSON:acl,MOCK_CATALOG_JSON:catalog,MOCK_STORAGE_JSON:storage,MOCK_CENSUS_JSON:census,MOCK_VAULT_JSON:vault,MOCK_ROWS_JSON:rows,
   MOCK_SNAPSHOT:config?.snapshot??SNAP,
   MOCK_FAIL_DUMP:config?.dumpFailure?'true':'false'};
  const r=spawnSync('bash',[SCRIPT,work],{env,encoding:'utf8',timeout:15000});
  if(r.error)throw r.error;
  check(r,work);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('M44 private source census shares the SAME exported MVCC snapshot as custom dump',()=>{
 const s=fs.readFileSync(SCRIPT,'utf8'),w=fs.readFileSync(WORKFLOW,'utf8');
 assert.match(s,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
 assert.match(s,/SELECT pg_export_snapshot\(\)/);
 assert.ok(s.includes(String.raw`\i /m44-census.sql`));
 assert.match(s,/pg_dump -Fc --snapshot=/);
 assert.match(s,/M44_SOURCE/);
 assert.match(w,/bash scripts\/ops\/m44_consistent_source_dump\.sh/);
 assert.match(w,/auth-vault-source\.json/);
 assert.match(w,/m44_auth_vault_cardinality_contract\.mjs/);
 assert.ok(w.indexOf('m44_auth_vault_cardinality_contract.mjs')<
  w.indexOf('IBERFIT_PROD_LOCAL_DB_AND_STORAGE_RESTORE_SUCCESS'));
 assert.match(w,/if: github.event_name != 'pull_request'/);
 assert.doesNotMatch(w,/--single-transaction[\s\S]*service_role_secret/);
});
test('Synthetic Docker contract exports source census and dump without any sensitive logs',()=>{
 withMock({},(r,work)=>{
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/SAME_MVCC_SOURCE_CENSUS_AND_PGCUSTOM_READY/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(work,'auth-vault-source.json'),'utf8')).counts,
   Object.fromEntries(KEYS.map(key=>[key,0])));
  assert.match(fs.readFileSync(path.join(work,'database.pgcustom'),'utf8'),/PGDMP/);
  assert.equal(fs.existsSync(path.join(work,'source-snapshot.id')),false);
  assert.doesNotMatch(r.stdout+r.stderr,/do-not-print|auth_users|2026-11-15|source-fixture/);
 });
});
test('Malformed census, invalid exported snapshot and dump failure all fail closed',()=>{
 for(const variant of [
  {mutate:x=>{x.counts.auth_sessions=-1;},code:'SOURCE_AUTH_VAULT_CENSUS_INVALID'},
  {badVault:true,code:'SOURCE_VAULT_CIPHERTEXT_INVALID'},
  {badRows:true,code:'SOURCE_AUTH_STORAGE_ROWS_INVALID'},
  {badCatalog:true,code:'SOURCE_CATALOG_OR_STORAGE_INVALID'},
  {badAcl:true,code:'SOURCE_CATALOG_OR_STORAGE_INVALID'},
  {existingAcl:true,code:'SNAPSHOT_SOURCE_NOT_CLEAN'},
  {badStorage:true,code:'SOURCE_CATALOG_OR_STORAGE_INVALID'},
  {existingCatalog:true,code:'SNAPSHOT_SOURCE_NOT_CLEAN'},
  {snapshot:'snapshot-invalid',code:'EXPORTED_SNAPSHOT_ID_INVALID'},
  {dumpFailure:true,code:'MATCHING_SNAPSHOT_DUMP_FAILED'},
 ]){
  withMock(variant,(r,work)=>{
   assert.notEqual(r.status,0);
   assert.match(r.stderr,new RegExp(variant.code));
   assert.equal(fs.existsSync(path.join(work,'source-snapshot.id')),false);
   assert.doesNotMatch(r.stdout+r.stderr,/do-not-print|auth_sessions|source-fixture/);
  });
 }
});

test('M44 runs the real exported snapshot and restored 13-table census in isolated PG17 CI',()=>{
 const w=fs.readFileSync(WORKFLOW,'utf8');
 const script=fs.readFileSync('scripts/ops/m44_synthetic_mvcc_auth_restore.sh','utf8');
 assert.match(w,/Real PostgreSQL 17 exported MVCC snapshot and 13-category Auth Vault parity/);
 assert.match(w,/bash scripts\/ops\/m44_synthetic_mvcc_auth_restore\.sh/);
 assert.match(script,/iberfit_m44_snapshot_synthetic_source/);
 assert.match(script,/iberfit_m44_snapshot_synthetic_restored/);
 assert.match(script,/m44_consistent_source_dump\.sh/);
 assert.match(script,/pg_restore --exit-on-error/);
 assert.match(script,/m44_auth_vault_cardinality_contract\.mjs/);
 assert.match(script,/CREATE TABLE auth\.sessions/);
 assert.match(script,/CREATE TABLE vault\.secrets/);
 assert.match(script,/CREATE TABLE storage\.objects/);
 assert.doesNotMatch(script,/https:\/\/[a-z0-9]+\.supabase\.co|pjhmrhejsoofmouedavw|gjztkdwfmunnzhtvxrsu/);
});

test('storage and catalog capture precede the ready marker in the same source transaction',()=>{
 const s=fs.readFileSync(SCRIPT,'utf8'), w=fs.readFileSync(WORKFLOW,'utf8');
 const order=['BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',String.raw`\i /m44-storage.sql`,String.raw`\i /m44-catalog.sql`,String.raw`\i /m44-acl.sql`,String.raw`\o /work/source-snapshot.ready`,'pg_dump -Fc --snapshot='];
 for(let i=1;i<order.length;i++)assert.ok(s.indexOf(order[i])>s.indexOf(order[i-1]));
 assert.match(s,/validatePlatformCatalog\(JSON.parse/);
 assert.match(s,/validateStorageMetadataSnapshot\(JSON.parse/);
 const production=w.split('  production-backup:')[1];
 assert.doesNotMatch(production,/> \/work\/storage-inventory\.json|> \/work\/platform-catalog-source\.json/);
 assert.match(production,/> \/work\/storage-post-inventory\.json/);
});
