import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {specializedChecksForFiles,requiredChecksForFiles,evaluateRequiredChecks} from '../scripts/ci/canary_policy_gate.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('EX77 requires independent preparation and recovery gates for their exact declared paths',()=>{
 for(const [path,checks] of [
 ['.github/workflows/product-excellence-preparation-isolated.yml',['isolated-pg17-preparation-ddl-reader']],
 ['.github/workflows/product-excellence-recovery-isolated.yml',['native-indexeddb','isolated-postgres-wrappers']],
 ['qa/ex77/private-reader-probe.sql',['isolated-pg17-preparation-ddl-reader']]
 ]){
  for(const check of checks){
   assert.ok(specializedChecksForFiles([path]).includes(check));
   assert.ok(requiredChecksForFiles([path]).includes(check));
   assert.equal(evaluateRequiredChecks([check],[{id:1,name:check,status:'completed',conclusion:'skipped'}]).state,'pending');
  }
 }
});
test('EX77 isolated SQL gate preserves rollback, legacy reader and no direct remote connections',()=>{
 const runner=read('qa/ex77/verify_preparation_isolated.mjs'),workflow=read('.github/workflows/product-excellence-preparation-isolated.yml');
 assert.match(runner,/--network','none'/);assert.match(runner,/HostConfig\.NetworkMode/);assert.match(runner,/run\(\['port',name\]\)/);
 assert.match(runner,/reader\.requiredRevocation/);assert.match(runner,/reader\.rollback/);assert.match(runner,/definitionMatches\(legacy,readerSource\)/);
 assert.match(runner,/probe\.passed!==probe\.cases/);
 assert.doesNotMatch(runner,/process\.env|DATABASE_URL|supabase\.co/);
 assert.match(workflow,/contents: read/);assert.match(workflow,/set -euo pipefail/);assert.doesNotMatch(workflow,/secrets\.|continue-on-error|pull_request_target/);
});
