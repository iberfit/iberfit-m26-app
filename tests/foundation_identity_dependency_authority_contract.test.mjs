import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {readDependencyAuthorityBundle,compareDependencyAuthority,validateDependencyAuthorityBaseline} from '../scripts/ops/foundation_identity_dependency_authority_contract.mjs';
const read=f=>fs.readFileSync(new URL('../scripts/ops/'+f,import.meta.url),'utf8');
const {baseline,sql}=readDependencyAuthorityBundle();
const prior=JSON.parse(read('foundation_identity_runtime_observation.json'));
const probe=read('foundation_identity_dependency_qa_probe.sql');
const priorProbe=read('foundation_identity_qa_readonly_probe.sql'),priorSql=read('foundation_identity_dependency_inventory.sql');
const validate=b=>validateDependencyAuthorityBaseline(b,sql,probe,prior,priorProbe,priorSql);
test('actual downstream inventory binds prior exact source/role observations, full ACL and owner',()=>{
 assert.equal(baseline.environments.production.routines.length,63);
 assert.equal(baseline.environments.qa.routines.length,102);
 const p=compareDependencyAuthority(baseline.environments.production,baseline.environments.production);
 assert.equal(p.ok,true);assert.equal(p.anonymousExecutable,0);assert.equal(p.authenticatedDefinerCount,17);
 const delta=compareDependencyAuthority(baseline.environments.production,baseline.environments.qa);
 assert.equal(delta.changes.filter(c=>c.kind==='changed').length,21);
 assert.equal(delta.changes.filter(c=>c.kind==='added').length,39);
 assert.ok(delta.changes.filter(c=>c.kind==='changed').every(c=>c.fields.length===1&&c.fields[0]==='sha'));
 assert.equal(delta.policyEdgesMatch,true);assert.equal(delta.completeCallGraph,false);
});
test('downstream drift detects owner, ACL, grants, source, volatility, policy, roots and added/removed signatures',()=>{
 const base=baseline.environments.production;
 for(const mutate of [
  x=>{x.routines[0].owner='other';}, x=>{x.routines[0].acl_sha='a'.repeat(64);},
  x=>{x.routines[0].anon=true;}, x=>{x.routines[0].sha='a'.repeat(64);},
  x=>{x.routines[0].volatility='v';}, x=>{x.policy_digest='a'.repeat(64);},
  x=>{x.roots=2;}, x=>{x.routines.pop();},
  x=>{x.routines.push({...x.routines[0],name:'extra_fixture'});},
 ]){const x=structuredClone(base);mutate(x);assert.equal(compareDependencyAuthority(base,x).ok,false);}
});
test('malformed live inventory and tampered source/probe evidence rejected',()=>{
 for(const mutate of [x=>{x.routines.push(x.routines[0]);},x=>{x.routines[0].acl_sha='bad';},x=>{x.routines[0].anon='false';}]){
  const x=structuredClone(baseline.environments.production);mutate(x);
  assert.throws(()=>compareDependencyAuthority(baseline.environments.production,x),/FOUNDATION_DEPENDENCY_AUTHORITY_/);
 }
 for(const mutate of [x=>{x.environments.production.routines[0].sha='a'.repeat(64);},x=>{x.qa_probe.writes_verified=true;},x=>{x.qa_probe.blocked_cross_drafts=1;}]){
  const x=structuredClone(baseline);mutate(x);assert.throws(()=>validate(x),/FOUNDATION_DEPENDENCY_AUTHORITY_/);
 }
 assert.throws(()=>validateDependencyAuthorityBaseline(baseline,sql+'\n',probe,prior,priorProbe,priorSql),/FOUNDATION_DEPENDENCY_AUTHORITY_BASELINE/);
});
test('QA probe evidence explicitly distinguishes missing positive data and no real session or writes',()=>{
 const q=baseline.qa_probe;
 assert.equal(q.client_cases,2);assert.equal(q.blocked_cross_drafts,2);
 assert.equal(q.positive_drafts,0);assert.equal(q.coach_telemetry_positive,false);
 assert.equal(q.privileged_assurance_denied,true);assert.equal(q.no_actor_denied,true);
 assert.equal(q.http_sessions_verified,false);assert.equal(q.writes_verified,false);
 assert.match(probe,/BEGIN TRANSACTION READ ONLY/);
 assert.match(probe,/ROLLBACK;/);
 assert.doesNotMatch(probe,/m26_draft_(?:upsert|delete)_v431/);
});
