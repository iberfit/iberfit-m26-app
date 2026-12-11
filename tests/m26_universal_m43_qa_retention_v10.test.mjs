import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const previous=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v9.json'));
const current=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v10.json'));
test('V10 preserves V9 and adds only nine exact-run verified terminal fingerprints',()=>{
 const before=new Set(previous.sha256EntityScopeRevisionAndTitle),after=current.sha256EntityScopeRevisionAndTitle;
 assert.equal(before.size,1115);assert.equal(after.length,1124);assert.equal(new Set(after).size,1124);
 assert.ok([...before].every(x=>after.includes(x)));assert.deepEqual(after,[...after].sort());
 assert.deepEqual(after.filter(x=>!before.has(x)),current.verifiedRuns.flatMap(r=>r.digests).sort());
 assert.deepEqual(current.verifiedRuns.map(r=>[r.runId,r.attempt,r.digests.length]),[['48566436476',1,3],['48570838720',1,3],['48571089252',1,3]]);
 assert.ok(!after.includes('d2fd97bdd029a0d7b1787c1dae846a8d7f1ef2d81c6602cab172149b5c55a486'));
 assert.equal(current.parentBlobSha,'c433ef29ff6c24d5ffc6e619a84180566171d093');assert.equal(current.parentLedger,'m43-qa-retained-history-v9.json');
 assert.equal(current.qaOnly,true);assert.equal(current.mode,'logical_retention_only_no_database_mutation');
});
test('V10 leaves unknown and active fixtures counted, preserves cap and both CI triggers',()=>{
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const snapshot={data:{m26Entities:Array.from({length:150},()=>({entityType:'session',status:'en_curso',body:{title:'IBERFIT QA M43 · multideporte'}}))}};
 const budget=assessM43SyntheticFixtureBudget(snapshot);assert.equal(budget.count,150);assert.equal(budget.retained,0);assert.equal(budget.exhausted,true);
 const yaml=read('.github/workflows/qa-real-write-cert.yml');for(const path of ['scripts/remote-gates/m43-qa-retained-history-v10.json','tests/m26_universal_m43_qa_retention_v10.test.mjs'])assert.equal(yaml.split("'"+path+"'").length-1,2);
});
