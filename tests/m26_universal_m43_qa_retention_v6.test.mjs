import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=n=>JSON.parse(readFileSync(new URL('../scripts/remote-gates/m43-qa-retained-history-'+n+'.json',import.meta.url),'utf8'));
test('v6 preserves 936 prior fingerprints and adds only 103 verified terminal QA histories',()=>{
 const a=read('v5'),b=read('v6'),before=new Set(a.sha256EntityScopeRevisionAndTitle),after=b.sha256EntityScopeRevisionAndTitle;
 assert.equal(b.schema,'iberfit.qa.m43.retained-historical-v6');
 assert.equal(b.sourceProject,'gjztkdwfmunnzhtvxrsu');assert.equal(b.qaOnly,true);
 assert.equal(b.parentLedger,'m43-qa-retained-history-v5.json');assert.equal(b.parentBlobSha,'81055dab80df8e1652b85460058b0af22ffdd43b');
 assert.equal(b.frozenBeforeUtc,'2026-12-05T19:20:00Z');
 assert.equal(b.mode,'logical_retention_only_no_database_mutation');assert.equal(b.newlyVerifiedCompleteSessions,103);
 assert.equal(before.size,936);assert.equal(after.length,1039);assert.equal(new Set(after).size,1039);
 assert.deepEqual(b.verifiedFixtureCounts,[30,73]);assert.deepEqual(after,[...after].sort());
 assert.ok([...before].every(x=>after.includes(x)));assert.ok(after.every(x=>/^[a-f0-9]{64}$/.test(x)));
 assert.match(b.selection,/canonical same-owner completion event/);assert.match(b.selection,/no appointment, active execution lock or foreign-client domain event/);
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const unknown=Array.from({length:150},()=>({entityType:'session',status:'en_curso',body:{title:'IBERFIT QA M43 · multideporte'}}));
 assert.equal(assessM43SyntheticFixtureBudget({data:{m26Entities:unknown}}).exhausted,true);
});
test('v6 changes trigger the actual QA writer on PR and Canary push',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/qa-real-write-cert.yml',import.meta.url),'utf8');
 assert.equal(workflow.split("'scripts/remote-gates/m43-qa-retained-history-v6.json'").length-1,2);
 assert.equal(workflow.split("'tests/m26_universal_m43_qa_retention_v6.test.mjs'").length-1,2);
});
