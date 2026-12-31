import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {readIdentityBundle,validateIdentityBaseline,compareIdentityAuthority,buildIdentityRehearsal} from '../scripts/ops/foundation_identity_authority_contract.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const {baseline,sql,migration}=readIdentityBundle();
const fixture=JSON.parse(read('scripts/ops/foundation_identity_policy_fixture.json'));
const setup=read('scripts/ops/foundation_identity_fixture_setup.sql'),before=read('scripts/ops/foundation_identity_fixture_before.sql'),after=read('scripts/ops/foundation_identity_fixture_after.sql');
const generated=()=>buildIdentityRehearsal(baseline,sql,migration,fixture,setup,before,after);
const sha=s=>createHash('sha256').update(s).digest('hex');
test('exact live evidence: nine routines, three known production-only differences, no ACL expansion',()=>{
  assert.equal(validateIdentityBaseline(baseline,sql,migration),baseline);
  const p=compareIdentityAuthority(baseline,'production',baseline.production),q=compareIdentityAuthority(baseline,'qa',baseline.qa);
  assert.equal(p.ok,true);assert.equal(p.targetReconciled,false);assert.equal(p.actualRoleIsolationVerified,false);
  assert.deepEqual(p.targetDifferences,['private.iberfit_client_id()','private.is_assigned_coach(target_client uuid)','public.iberfit_canary_enabled_v26(p_client_id uuid)']);
  assert.equal(q.ok,true);assert.equal(q.targetReconciled,true);
  for(const p of baseline.production.routines){
    const q=baseline.qa.routines.find(x=>x.schema===p.schema&&x.name===p.name);
    assert.deepEqual(p.grants,q.grants);assert.deepEqual(p.acl,q.acl);
  }
});
test('unexpected definition, anonymous access, role/owner, search_path or missing signature never passes',()=>{
  for(const change of [
    r=>{r.sha='a'.repeat(64);},r=>{r.grants.anon=true;},r=>{r.owner='other';},r=>{r.configuration=[];},r=>{r.acl.push('=X/postgres');}
  ]){
    const s=structuredClone(baseline.production);change(s.routines[0]);assert.equal(compareIdentityAuthority(baseline,'production',s).ok,false);
  }
  const s=structuredClone(baseline.production);s.routines.pop();assert.throws(()=>compareIdentityAuthority(baseline,'production',s),/FOUNDATION_IDENTITY_SCOPE/);
  const d=structuredClone(baseline.production);d.routines[1]=d.routines[0];assert.throws(()=>compareIdentityAuthority(baseline,'production',d),/FOUNDATION_IDENTITY_ROUTINE/);
});
test('canonical source hash, migration binding and unexpected reconciliation drift fail closed',()=>{
  assert.throws(()=>validateIdentityBaseline(baseline,sql+'-- altered',migration),/FOUNDATION_IDENTITY_BASELINE/);
  assert.throws(()=>validateIdentityBaseline(baseline,sql,migration+'-- altered'),/FOUNDATION_IDENTITY_BASELINE/);
  const b=structuredClone(baseline);b.sources[0].qa+=' ';assert.throws(()=>validateIdentityBaseline(b,sql,migration),/FOUNDATION_IDENTITY_SOURCE_HASH/);
  const m=structuredClone(baseline);m.sources[0].qa=m.sources[0].production;m.qa.routines[0].sha=m.production.routines[0].sha;
  assert.throws(()=>validateIdentityBaseline(m,sql,migration),/FOUNDATION_IDENTITY_UNEXPECTED_DIFF/);
});
test('possible all-target state is recognized but requires explicit baseline reconciliation',()=>{
  const r=compareIdentityAuthority(baseline,'production',baseline.qa);
  assert.equal(r.ok,false);assert.equal(r.targetReconciled,true);assert.equal(r.changes.length,3);
  const m=structuredClone(baseline.production);m.routines[0]=baseline.qa.routines[0];
  const mixed=compareIdentityAuthority(baseline,'production',m);assert.equal(mixed.ok,false);assert.equal(mixed.targetReconciled,false);
});
test('exact source transport preserves historical CRLF and rehearses known target and rollback',()=>{
  const out=generated(),hexes=[...out.matchAll(/pg_catalog\.decode\('([a-f0-9]+)','hex'\)/gu)].map(m=>Buffer.from(m[1],'hex').toString('utf8'));
  const p=baseline.sources.map(s=>s.production),q=baseline.sources.filter(s=>s.schema==='private'&&s.production!==s.qa).map(s=>s.qa);
  assert.equal(hexes.length,14);
  assert.ok(p.every(s=>hexes.includes(s)));assert.ok(q.every(s=>hexes.includes(s)));
  assert.ok(hexes.some(s=>s.includes('\r\n')));
  assert.ok(out.includes(migration));
  assert.match(out,/FOUNDATION_IDENTITY_PROD_BASELINE_DIVERGED/u);
  assert.match(out,/FOUNDATION_IDENTITY_QA_TARGET_DIVERGED/u);
  assert.match(out,/FOUNDATION_IDENTITY_ROLLBACK_DIVERGED/u);
});
test('selected real policy fixture covers eight relations, exact PROD snapshot names and no blanket expansion',()=>{
  assert.equal(fixture.policies.length,22);
  assert.equal(fixture.tables.length,8);
  const live=JSON.parse(read('scripts/ops/foundation_data_access_production.json')).inventory;
  for(const p of fixture.policies)assert.ok(live.policies.some(x=>x.schema===p.schemaname&&x.relation===p.tablename&&x.name===p.policyname));
  const out=generated();
  assert.equal((out.match(/CREATE POLICY /gu)||[]).length,22);
  assert.match(out,/CREATE POLICY storage_iberfit_documents_client_published_read ON storage.objects/u);
  assert.match(out,/CREATE POLICY command_events_v26_select ON public.command_events_v26/u);
  assert.equal((out.match(/FOUNDATION_IDENTITY_POLICY_DRIFT:%/gu)||[]).length,3);
  const drift=structuredClone(fixture);drift.policies[0].qual='true';
  assert.throws(()=>buildIdentityRehearsal(baseline,sql,migration,drift,setup,before,after),/FOUNDATION_IDENTITY_POLICY_DIGEST/);
  const malformed=structuredClone(fixture);malformed.policies[0].qual='true; DROP TABLE clients';
  assert.throws(()=>buildIdentityRehearsal(baseline,sql,migration,malformed,setup,before,after),/FOUNDATION_IDENTITY_POLICY_EXPRESSION/);
});
test('actual source and scoped fixture assert stale claims, publication, private notes, DML, service actor and revoked access',()=>{
  const out=generated();
  for(const code of ['LEGACY_CLIENT_SCENARIO_NOT_REPRODUCED','LEGACY_CANARY_SCENARIO_NOT_REPRODUCED','LEGACY_COACH_SCENARIO_NOT_REPRODUCED','CLIENT_MATRIX_FAILED','COACH_MATRIX_FAILED','ADMIN_MATRIX_FAILED','REASSIGNMENT_ALLOWED','REVOKED_ASSIGNMENT','DELETED_PROFILE','ANON_RPC_ALLOWED','SERVICE_NO_ACTOR','SERVICE_SCOPED_ACTOR'])assert.ok(out.includes('FOUNDATION_IDENTITY_'+code),code);
  assert.match(out,/current_database\(\)<>'iberfit_foundation_identity_rehearsal'/u);
  assert.match(out,/current_setting\('iberfit.foundation_fixture',true\)/u);
  assert.match(out,/ROLLBACK;\s*$/u);
});
test('synthetic workflow reuses isolated PG17 with fresh database, no credentials or network; live workflow protected',()=>{
 const wf=read('.github/workflows/m44-role-acl-synthetic-drill.yml');
 assert.match(wf,/--network none/u);assert.match(wf,/-T template0 -O postgres iberfit_foundation_identity_rehearsal/u);
 assert.match(wf,/FOUNDATION_IDENTITY_EXACT_SOURCE_POLICY_MATRIX_PASS/u);
 assert.match(wf,/FOUNDATION_IDENTITY_FIXTURE_ROLLBACK_VERIFIED/u);
 assert.doesNotMatch(wf,/secrets\./u);
 const live=read('.github/workflows/foundation-live-authority-readonly.yml');
 assert.match(live,/github\.ref_protected/u);assert.match(live,/foundation_identity_authority_contract.test.mjs/u);
});
