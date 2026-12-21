import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget,retainedM43HistoricalFingerprint} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const before=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v12.json'));
const after=JSON.parse(read('scripts/remote-gates/m43-qa-retained-history-v13.json'));
test('V13 extends only the frozen V12 ledger with 33 verified terminal fingerprints',()=>{
 const prior=new Set(before.sha256EntityScopeRevisionAndTitle), next=after.sha256EntityScopeRevisionAndTitle;
 assert.equal(prior.size,1171);assert.equal(next.length,1204);assert.equal(new Set(next).size,1204);
 assert.ok([...prior].every(d=>next.includes(d)));assert.deepEqual(next,[...next].sort());
 assert.deepEqual(next.filter(d=>!prior.has(d)),after.verifiedRuns.flatMap(r=>r.digests).sort());
 assert.equal(after.verifiedRuns.length,11);assert.equal(new Set(after.verifiedRuns.map(r=>r.runId)).size,11);
 for(const r of after.verifiedRuns){assert.equal(r.attempt,1);assert.equal(r.evidence,'current_explicit_aggregate');assert.match(r.headSha,/^[a-f0-9]{40}$/u);assert.match(r.sourceSha,/^[a-f0-9]{40}$/u);assert.equal(r.digests.length,3);for(const id of [r.writerJob,r.browserJob,r.aggregateJob])assert.ok(Number.isSafeInteger(id)&&id>0);}
 assert.equal(after.parentBlobSha,'13527ac00abec618f717607b15d89521d4b970fe');assert.equal(after.mode,'logical_retention_only_no_database_mutation');assert.equal(after.qaOnly,true);
});
test('V13 leaves unverified and changed synthetic sessions counted, preserving fixed quota and both CI triggers',()=>{
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const c='22222222-2222-4222-8222-222222222222';
 const item={entityType:'session',entityId:'11111111-1111-4111-8111-111111111111',clientId:c,status:'completada',revision:4,body:{title:'IBERFIT QA M43 · multideporte · run-50496270673-a1',clientId:c,revision:4}};
 for(const status of ['completada','en_curso','cancelada','disponible']) assert.equal(retainedM43HistoricalFingerprint({...item,status}),false);
 assert.equal(assessM43SyntheticFixtureBudget({data:{m26Entities:Array.from({length:150},()=>item)}}).exhausted,true);
 assert.equal(assessM43SyntheticFixtureBudget({}).exhausted,true);
 const workflow=read('.github/workflows/qa-real-write-cert.yml');for(const path of ['scripts/remote-gates/m43-qa-retained-history-v13.json','tests/m26_universal_m43_qa_retention_v13.test.mjs'])assert.equal(workflow.split("'"+path+"'").length-1,2);
});
