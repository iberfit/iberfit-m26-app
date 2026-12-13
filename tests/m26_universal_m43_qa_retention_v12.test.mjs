import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget,retainedM43HistoricalFingerprint} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const previous=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v11.json'));
const current=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v12.json'));
test('V12 preserves all 1133 historical fingerprints and adds only 38 exact completed-run records',()=>{
 const before=new Set(previous.sha256EntityScopeRevisionAndTitle),after=current.sha256EntityScopeRevisionAndTitle;
 assert.equal(before.size,1133);assert.equal(after.length,1171);assert.equal(new Set(after).size,1171);
 assert.ok([...before].every(x=>after.includes(x)));assert.deepEqual(after,[...after].sort((a,b)=>a.localeCompare(b)));
 assert.deepEqual(after.filter(x=>!before.has(x)),current.verifiedRuns.flatMap(r=>r.digests).sort((a,b)=>a.localeCompare(b)));
 assert.deepEqual(current.verifiedRuns.map(r=>r.runId),['42675812866','42742566823','42754617456','42840256773','48779231133','48781706134','48886047599','48894261990','48897827424','48903479765','49045169615','49049383654','49052658516','49058114480']);
 const historic=current.verifiedRuns.slice(0,4),recent=current.verifiedRuns.slice(4);
 for(const r of current.verifiedRuns){assert.equal(r.attempt,1);assert.match(r.headSha,/^[a-f0-9]{40}$/u);for(const id of [r.writerJob,r.browserJob])assert.ok(Number.isSafeInteger(id)&&id>0);}
 for(const r of historic){assert.equal(r.evidence,'historical_six_actual_jobs');assert.equal(r.workflowBlobSha,'3cd604adab43ea8f4dc59934d56bffdfab515b81');assert.equal(r.digests.length,2);assert.equal(r.aggregateJob,undefined);}
 for(const r of recent){assert.equal(r.evidence,'current_explicit_aggregate');assert.equal(r.digests.length,3);assert.ok(Number.isSafeInteger(r.aggregateJob)&&r.aggregateJob>0);}
 assert.ok(!after.includes('65f85b6a0c0ce9eca556c13ca4fea5a11270e70025c24141a0d70648275dd5c2'));
 assert.equal(current.parentBlobSha,'687dc7e449d838c7b8fce80bddad3a04a76f15b0');assert.equal(current.parentLedger,'m43-qa-retained-history-v11.json');
 assert.equal(current.qaOnly,true);assert.equal(current.mode,'logical_retention_only_no_database_mutation');
});
test('V12 does not exempt unverified, active, cancelled, or malformed sessions and preserves both triggers',()=>{
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const item={entityType:'session',status:'completada',entityId:'11111111-1111-4111-8111-111111111111',clientId:'22222222-2222-4222-8222-222222222222',revision:3,body:{title:'IBERFIT QA M43 · multideporte · run-49052658516-a1',clientId:'22222222-2222-4222-8222-222222222222',revision:3}};
 for(const status of ['completada','en_curso','cancelada','disponible'])assert.equal(retainedM43HistoricalFingerprint({...item,status}),false);
 const budget=assessM43SyntheticFixtureBudget({data:{m26Entities:Array.from({length:150},()=>item)}});assert.equal(budget.count,150);assert.equal(budget.retained,0);assert.equal(budget.exhausted,true);
 assert.equal(assessM43SyntheticFixtureBudget({}).exhausted,true);
 const yaml=read('.github/workflows/qa-real-write-cert.yml');for(const path of ['scripts/remote-gates/m43-qa-retained-history-v12.json','tests/m26_universal_m43_qa_retention_v12.test.mjs'])assert.equal(yaml.split("'"+path+"'").length-1,2);
});
