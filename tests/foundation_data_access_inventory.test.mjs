import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateInventory,validateBaseline,assessAccess,compareAccess,buildLegacyDdlPlan,expectedLegacyDdlRemoval,verifyLegacyDdlRemoval} from '../scripts/ops/foundation_data_access_inventory.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('scripts/ops/foundation_data_access_inventory.sql');
const raw=Object.fromEntries(['production','qa'].map(env=>[env,JSON.parse(read('scripts/ops/foundation_data_access_'+env+'.json'))]));
const prod=raw.production.inventory,qa=raw.qa.inventory,copy=()=>structuredClone(prod);
const row=s=>s.relations.find(r=>r.schema==='public'&&r.direct_ddl.anon.direct===224);
const findPolicy=s=>s.policies.find(p=>p.command==='r'&&!p.using_unconditional&&p.authenticated&&p.permissive);
const codes=s=>assessAccess(s).critical.map(x=>x.code);
test('independent real observations bind exact SQL and fail on environment swap',()=>{
  for(const [env,baseline] of Object.entries(raw)){
    const inv=validateBaseline(baseline,sql,env),r=compareAccess(inv,inv);
    assert.equal(r.ok,true);
    assert.equal(r.structuralPass,true);
    assert.equal(r.leastPrivilegeComplete,false);
    assert.equal(r.runtimeAuthorizationVerified,false);
    assert.equal(r.legacyDdl.length,103);
    assert.equal(inv.buckets.filter(b=>b.public).length,1);
  }
  assert.equal(compareAccess(prod,qa).ok,false);
  assert.throws(()=>validateBaseline(raw.qa,sql,'production'),/DATA_ACCESS_BASELINE/);
  assert.throws(()=>validateBaseline(raw.production,sql+'-- modified','production'),/DATA_ACCESS_BASELINE/);
});
test('all relation, policy, role and bucket identity changes are detected even at equal counts',()=>{
  const s=copy(),r=row(s);
  r.table_acl_sha256='b'.repeat(64);
  s.policies[0].policy_sha256='a'.repeat(64);
  s.roles[0].schemas.public.usage=!s.roles[0].schemas.public.usage;
  s.buckets[0].file_size_limit-=1;
  const diff=compareAccess(prod,s);
  assert.equal(diff.ok,false);
  assert.deepEqual(new Set(diff.changes.map(x=>x.category)),new Set(['relations','policies','roles','buckets']));
});
test('order-independent inventory and property comparison',()=>{
  const s=copy();
  for(const category of ['roles','relations','policies','buckets'])s[category].reverse();
  s.relations=s.relations.map(r=>Object.fromEntries(Object.entries(r).reverse()));
  assert.equal(compareAccess(prod,s).ok,true);
});
test('RLS missing even on public table without grants and column-only exposed non-RLS table',()=>{
  let s=copy(),r=s.relations.find(r=>r.schema==='public');r.rls=false;
  assert.ok(codes(s).includes('RLS_DISABLED'));
  s=copy();r=s.relations.find(r=>r.schema==='auth'&&!r.rls);
  r.any_column_grants.anon=1;
  assert.ok(codes(s).includes('RLS_DISABLED'));
});
test('unsafe view/foreign/materialized exposure and TRUNCATE detected independently of baseline',()=>{
  for(const kind of ['v','m','f']){
    const s=copy();
    const v={...structuredClone(row(s)),name:'synthetic_view',kind,rls:false,forced:false,invoker:false,view_sha256:kind==='f'?null:'c'.repeat(64)};
    s.relations.push(v);s.counts.relations++;
    assert.ok(codes(s).includes(kind==='v'?'OWNER_VIEW':'UNREVIEWED_NON_RLS_RELATION'));
  }
  const s=copy();row(s).table_grants.anon|=16;
  assert.ok(codes(s).includes('TRUNCATE'));
});
test('broad policies, anonymous access to reviewed exception and mutable authorization hint are flagged',()=>{
  let s=copy();findPolicy(s).using_unconditional=true;
  assert.ok(codes(s).includes('UNREVIEWED_UNCONDITIONAL_POLICY'));
  s=copy();s.policies.find(p=>p.name==='feature_flags_read').anon=true;
  assert.ok(codes(s).includes('UNREVIEWED_UNCONDITIONAL_POLICY'));
  s=copy();findPolicy(s).legacy_auth_hint=true;
  assert.ok(codes(s).includes('LEGACY_AUTH_HINT'));
  s=copy();const p=findPolicy(s);p.permissive=false;p.using_unconditional=true;
  assert.equal(codes(s).includes('UNREVIEWED_UNCONDITIONAL_POLICY'),false);
});
test('privileged application roles and privately scoped storage cannot silently weaken',()=>{
  const s=copy();s.roles.find(r=>r.name==='authenticated').bypass_rls=true;
  s.roles.find(r=>r.name==='anon').schemas.public.create=true;
  const b=s.buckets.find(b=>b.name==='iberfit-iri-photogrammetry');b.public=true;b.file_size_limit=null;
  assert.ok(codes(s).includes('ROLE_ESCALATION'));
  assert.ok(codes(s).includes('UNREVIEWED_PUBLIC_BUCKET'));
  assert.ok(codes(s).includes('UNBOUNDED_UPLOAD'));
});
test('strict malformed, partial, duplicate, missing role and orphan policy rejection',()=>{
  let s=copy();s.relations.pop();assert.throws(()=>validateInventory(s),/DATA_ACCESS_INCOMPLETE/);
  s=copy();s.relations[1]=s.relations[0];assert.throws(()=>validateInventory(s),/DATA_ACCESS_DUPLICATE/);
  s=copy();s.roles.pop();s.counts.roles--;assert.throws(()=>validateInventory(s),/DATA_ACCESS_MISSING_ROLES/);
  s=copy();s.policies[0].relation='unknown';assert.throws(()=>validateInventory(s),/DATA_ACCESS_ORPHAN_POLICY/);
  s=copy();row(s).table_grants.anon='255';assert.throws(()=>validateInventory(s),/DATA_ACCESS_GRANTS/);
  s=copy();row(s).table_grants.anon|=1;row(s).any_column_grants.anon&=~1;assert.throws(()=>validateInventory(s),/DATA_ACCESS_COLUMN_GRANT_INCONSISTENT/);
  s=copy();row(s).body='unexpected';assert.throws(()=>validateInventory(s),/DATA_ACCESS_ROW_SCHEMA/);
});
test('rehearsal plan exact, identical scopes across environments, includes PG17 MAINTAIN',()=>{
  const p=buildLegacyDdlPlan(prod),q=buildLegacyDdlPlan(qa);
  assert.deepEqual(p,q);
  assert.equal(new Set(p.map(x=>x.table)).size,52);
  assert.equal(p.length,103);
  assert.equal(p.flatMap(x=>x.privileges).length,309);
  assert.ok(p.every(x=>x.schema==='public'&&x.privileges.join(',')==='REFERENCES,TRIGGER,MAINTAIN'));
});
test('unsupported inherited/grant-option/column privilege cases cannot generate a revoke plan',()=>{
  let s=copy();row(s).direct_ddl.anon.unsafe_grant=true;
  assert.throws(()=>buildLegacyDdlPlan(s),/DATA_ACCESS_REHEARSAL_UNSUPPORTED_GRANT/);
  s=copy();row(s).direct_ddl.anon.direct=96;
  assert.throws(()=>buildLegacyDdlPlan(s),/DATA_ACCESS_REHEARSAL_UNSUPPORTED_GRANT/);
  s=copy();row(s).direct_ddl.anon.column_references=true;
  assert.throws(()=>buildLegacyDdlPlan(s),/DATA_ACCESS_REHEARSAL_UNSUPPORTED_GRANT/);
});
test('selective outcome requires all retained ACLs and policies to match, and fails for partial revocation',()=>{
  const expected=expectedLegacyDdlRemoval(prod),result=verifyLegacyDdlRemoval(prod,expected);
  assert.equal(result.ok,true);
  assert.equal(result.leastPrivilegeComplete,true);
  assert.equal(result.runtimeAuthorizationVerified,false);
  assert.equal(verifyLegacyDdlRemoval(prod,prod).ok,false);
  const r=expected.relations.find(r=>r.schema==='public');
  r.retained_acl_sha256='f'.repeat(64);
  assert.equal(verifyLegacyDdlRemoval(prod,expected).ok,false);
});
test('selective outcome rejects accidental DML loss, role changes, policy changes and extra ACL additions',()=>{
  for(const change of [
    s=>{const r=s.relations.find(r=>r.schema==='public'&&r.table_grants.authenticated&1);r.table_grants.authenticated&=~1;r.any_column_grants.authenticated&=~1;},
    s=>{s.roles[0].schemas.public.usage=false;},
    s=>{s.policies[0].policy_sha256='c'.repeat(64);},
    s=>{s.relations[0].table_acl_sha256='d'.repeat(64);},
  ]){
    const s=expectedLegacyDdlRemoval(prod);change(s);assert.equal(verifyLegacyDdlRemoval(prod,s).ok,false);
  }
});
test('collector only reads metadata, retains precise ACL commitment and compares effective role and column grants',()=>{
  assert.match(sql,/pg_catalog\.has_any_column_privilege/u);
  assert.match(sql,/pg_catalog\.aclexplode/u);
  assert.match(sql,/retained_acl_sha256/u);
  assert.match(sql,/pg_catalog\.pg_get_expr/u);
  assert.match(sql,/FROM storage\.buckets/u);
  assert.doesNotMatch(sql,/\b(?:INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|ALTER TABLE|GRANT\s+\w+\s+ON|REVOKE\s+\w+\s+ON)\b/iu);
});
test('PG17 fixture guard, RESTRICT revocation, existing FK/trigger, cross-tenant checks and isolated CI replay',()=>{
  const fixture=read('scripts/ops/foundation_legacy_ddl_rehearsal.sql'),wf=read('.github/workflows/m44-role-acl-synthetic-drill.yml')+'\n'+read('scripts/ops/m44_synthetic_acl_container_runner.sh');
  assert.match(fixture,/current_database\(\)<>'iberfit_foundation_acl_rehearsal'/u);
  assert.match(fixture,/current_setting\('iberfit.foundation_fixture',true\)/u);
  assert.match(fixture,/REVOKE REFERENCES,TRIGGER,MAINTAIN .* RESTRICT;/u);
  assert.match(fixture,/EXCEPTION WHEN insufficient_privilege THEN NULL/u);
  assert.match(fixture,/EXCEPTION WHEN foreign_key_violation THEN NULL/u);
  assert.match(fixture,/FOUNDATION_FIXTURE_EXISTING_TRIGGER_FAILED/u);
  assert.match(fixture,/FOUNDATION_FIXTURE_OTHER_TENANT_CHANGED/u);
  assert.match(fixture,/ROLLBACK;\s*$/u);
  assert.match(wf,/--network none/u);
  assert.match(wf,/\[\[ -z "\$\(docker port/u);
  assert.match(wf,/FOUNDATION_ACL_DML_RLS_EXISTING_TRIGGER_FK_SYNTHETIC_PASS/u);
  assert.doesNotMatch(wf,/secrets\./u);
});

test('authority differences retain code-unit order for mixed-case identifiers',()=>{
  const s=copy();
  for(const name of ['zz_fixture','AA_fixture','_fixture','aa_fixture']){
    const r={...structuredClone(row(s)),name};
    s.relations.push(r);s.counts.relations++;
  }
  assert.deepEqual(compareAccess(prod,s).changes.map(x=>x.id),[
    'public.AA_fixture','public._fixture','public.aa_fixture','public.zz_fixture',
  ]);
});
