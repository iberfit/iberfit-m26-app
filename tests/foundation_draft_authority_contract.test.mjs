import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildDraftFixture,buildRestoredDraftRehearsal,fixDraftSource,readDraftBundle,validateDraftBaseline} from '../scripts/ops/foundation_draft_authority_contract.mjs';
import {readDependencyAuthorityBundle} from '../scripts/ops/foundation_identity_dependency_authority_contract.mjs';
const read=f=>readFileSync(new URL('../scripts/ops/'+f,import.meta.url),'utf8');
const b=readDraftBundle(),dep=readDependencyAuthorityBundle().baseline;
const setup=read('foundation_draft_fixture_setup.sql'),before=read('foundation_draft_fixture_before.sql'),after=read('foundation_draft_fixture_after.sql');
const hash=s=>createHash('sha256').update(s).digest('hex');
test('all six real exact definitions bind CP17 and preserve ACL, owner, invoker and volatility',()=>{
 for(const rows of Object.values(b.environments))for(const r of rows){
  const corrected=fixDraftSource(r);
  assert.equal(hash(r.definition),r.sha);assert.equal(hash(corrected.definition),corrected.sha);
  assert.notEqual(corrected.sha,r.sha);
  for(const k of ['name','args','owner','definer','volatility','config','acl'])assert.deepEqual(corrected[k],r[k]);
  assert.match(corrected.definition,/\) IS DISTINCT FROM TRUE then/);
  assert.match(corrected.definition,/perform public\.iberfit_require_privileged_assurance_v65d\(\)/);
  assert.doesNotMatch(corrected.definition,/if not \(\s*(?:p|v)_client_id/);
  if(r.name.includes('upsert')){
   assert.match(corrected.definition,/jsonb_typeof\(p_payload\) IS DISTINCT FROM 'object'/);
   assert.match(corrected.definition,/jsonb_typeof\(v_draft\) IS DISTINCT FROM 'object'/);
   assert.match(corrected.definition,/public\.m26_json_safe_v43\(v_draft\) IS DISTINCT FROM TRUE/);
  }else assert.match(corrected.definition,/p_scope IS DISTINCT FROM 'session-builder'/);
 }
});
test('exact-source guard rejects source, metadata, ACL and policy drift',()=>{
 for(const mutation of [
  x=>{x.environments.production[0].definition+=' ';},
  x=>{x.environments.qa[0].acl.pop();},
  x=>{x.environments.production[1].definer=true;},
  x=>{x.table.policies[0].roles=['anon'];},
 ]){const x=structuredClone(b);mutation(x);assert.throws(()=>validateDraftBaseline(x,dep),/FOUNDATION_DRAFT_/);}
});
test('fixture demonstrates original defect with RLS, then proves exact guarded DML with rollback',()=>{
 const sql=buildDraftFixture(b,setup,before,after);
 assert.match(sql,/^\\set ON_ERROR_STOP on\n/);
 assert.match(sql,/current_database\(\) IS DISTINCT FROM 'iberfit_foundation_draft_rehearsal'/);
 assert.match(sql,/current_setting\('iberfit.foundation_fixture',true\) IS DISTINCT FROM 'true'/);
 assert.equal((sql.match(/FOUNDATION_DRAFT_LEGACY_RLS_NOT_DENIED/g)||[]).length,2);
 assert.equal((sql.match(/FOUNDATION_DRAFT_TARGET_DIVERGED/g)||[]).length,2);
 assert.equal((sql.match(/FOUNDATION_DRAFT_ROLLBACK_DIVERGED/g)||[]).length,2);
 assert.doesNotMatch(sql,/^\s*COMMIT;/im);
 assert.ok(sql.endsWith('RESET ROLE;\nROLLBACK;\n'));
 for(const name of ['m26_draft_get_v431','m26_draft_upsert_v431','m26_draft_delete_v431'])assert.ok(after.includes(name));
 assert.match(after,/FOUNDATION_DRAFT_UNEXPECTED_ROWS/);
 assert.match(after,/IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED/);
 assert.match(after,/M26_RC431_CLIENT_SCOPE_FORBIDDEN/);
});
test('existing four observed RLS policy scopes and table structure are preserved, no production DDL path',()=>{
 assert.equal(b.table.policies.length,4);assert.equal(b.table.columns.length,9);
 for(const p of b.table.policies)assert.ok(setup.includes(p.policyname));
 assert.match(setup,/ENABLE ROW LEVEL SECURITY/);
 const runner=readFileSync(new URL('../scripts/ops/m44_synthetic_acl_container_runner.sh',import.meta.url),'utf8');
 assert.match(runner,/--network none/);assert.match(runner,/--generate-isolated-fixture > "\$scratch\/draft-rehearsal.sql"/);
 assert.match(runner,/FOUNDATION_DRAFT_FIXTURE_ROLLBACK_VERIFIED/);
 assert.doesNotMatch(runner,/IBERFIT_PROD_DATABASE_URL/);
});

test('full restored catalog candidate requires local socket, exact source and table parity and rolls back',()=>{
 const sql=buildRestoredDraftRehearsal(b);
 assert.match(sql,/current_database\(\) IS DISTINCT FROM 'iberfit_foundation_full_rehearsal'/);
 assert.match(sql,/pg_catalog.inet_server_addr\(\) IS NOT NULL/);
 assert.match(sql,/iberfit.foundation_isolated_restore/);
 assert.equal((sql.match(/FOUNDATION_DRAFT_TABLE_METADATA_DRIFT/g)||[]).length,3);
 assert.equal((sql.match(/^DO \$source\$/gm)||[]).length,3);
 assert.match(sql,/FOUNDATION_DRAFT_RESTORED_ROLLBACK_DIVERGED/);
 assert.doesNotMatch(sql,/^\s*(COMMIT|GRANT|REVOKE|NOTIFY)\b/im);
 assert.ok(sql.indexOf('FOUNDATION_DRAFT_FULL_RESTORED_CATALOG_ROLLBACK_PASS')>sql.lastIndexOf('ROLLBACK;'));
});
