import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const previous=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v10.json'));
const current=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v11.json'));
test('V11 preserves V10 and adds only nine exact-run verified terminal fingerprints',()=>{
 const before=new Set(previous.sha256EntityScopeRevisionAndTitle),after=current.sha256EntityScopeRevisionAndTitle;
 assert.equal(before.size,1124);assert.equal(after.length,1133);assert.equal(new Set(after).size,1133);
 assert.ok([...before].every(x=>after.includes(x)));assert.deepEqual(after,[...after].sort());
 assert.deepEqual(after.filter(x=>!before.has(x)),current.verifiedRuns.flatMap(r=>r.digests).sort());
 assert.deepEqual(current.verifiedRuns.map(r=>[r.runId,r.attempt,r.digests.length]),[['42746421977',1,3],['43027526067',1,3],['48774887537',1,3]]);
 assert.ok(!after.includes('d2fd97bdd029a0d7b1787c1dae846a8d7f1ef2d81c6602cab172149b5c55a486'));
 assert.equal(current.parentBlobSha,'b79e8d42d140da909f130f9d0e124b5c1a48e526');assert.equal(current.parentLedger,'m43-qa-retained-history-v10.json');
 assert.equal(current.qaOnly,true);assert.equal(current.mode,'logical_retention_only_no_database_mutation');
});
test('V11 leaves unknown and active fixtures counted, preserves cap and both CI triggers',()=>{
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const snapshot={data:{m26Entities:Array.from({length:150},()=>({entityType:'session',status:'en_curso',body:{title:'IBERFIT QA M43 · multideporte'}}))}};
 const budget=assessM43SyntheticFixtureBudget(snapshot);assert.equal(budget.count,150);assert.equal(budget.retained,0);assert.equal(budget.exhausted,true);
 const yaml=read('.github/workflows/qa-real-write-cert.yml');for(const path of ['scripts/remote-gates/m43-qa-retained-history-v11.json','tests/m26_universal_m43_qa_retention_v11.test.mjs'])assert.equal(yaml.split("'"+path+"'").length-1,2);
});

test('V11 historic evidence is explicit and never substitutes current QA aggregate',()=>{
 assert.deepEqual(current.verifiedRuns.map(r=>r.evidence),['historical_six_actual_jobs','historical_six_actual_jobs','current_explicit_aggregate']);
 for(const run of current.verifiedRuns.slice(0,2)){assert.equal(run.workflowBlobSha,'3cd604adab43ea8f4dc59934d56bffdfab515b81');assert.ok(run.writerJob&&run.browserJob);assert.equal(run.aggregateJob,undefined);}
 assert.equal(current.verifiedRuns[2].aggregateJob,149955423037);
});
