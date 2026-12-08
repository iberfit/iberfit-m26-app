import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=n=>JSON.parse(readFileSync(new URL('../scripts/remote-gates/m43-qa-retained-history-'+n+'.json',import.meta.url),'utf8'));
test('v7 preserves 1039 prior fingerprints and adds 25 independently verified terminal QA sessions',()=>{
 const a=read('v6'),b=read('v7'),before=new Set(a.sha256EntityScopeRevisionAndTitle),after=b.sha256EntityScopeRevisionAndTitle;
 assert.equal(b.schema,'iberfit.qa.m43.retained-historical-v7');
 assert.equal(b.sourceProject,'gjztkdwfmunnzhtvxrsu');assert.equal(b.qaOnly,true);
 assert.equal(b.parentLedger,'m43-qa-retained-history-v6.json');assert.equal(b.parentBlobSha,'b805566fe06f0a29f1a14398a9c6776d4ff32a90');
 assert.equal(b.frozenBeforeUtc,'2026-12-07T19:00:00Z');
 assert.equal(b.mode,'logical_retention_only_no_database_mutation');assert.equal(b.newlyVerifiedCompleteSessions,25);
 assert.equal(before.size,1039);assert.equal(after.length,1064);assert.equal(new Set(after).size,1064);
 assert.equal(after.filter(d=>!before.has(d)).length,25);
 assert.deepEqual(b.verifiedFixtureCounts,[25]);assert.deepEqual(after,[...after].sort());
 assert.ok([...before].every(x=>after.includes(x)));assert.ok(after.every(x=>/^[a-f0-9]{64}$/.test(x)));
 assert.match(b.selection,/canonical same-owner completion event/);assert.match(b.selection,/no appointment, active execution lock or foreign-client domain event/);
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const unknown=Array.from({length:150},()=>({entityType:'session',status:'en_curso',body:{title:'IBERFIT QA M43 · multideporte'}}));
 assert.equal(assessM43SyntheticFixtureBudget({data:{m26Entities:unknown}}).exhausted,true);
});
test('v7 changes trigger actual QA certification on PR and Canary push',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/qa-real-write-cert.yml',import.meta.url),'utf8');
 assert.equal(workflow.split("'scripts/remote-gates/m43-qa-retained-history-v7.json'").length-1,2);
 assert.equal(workflow.split("'tests/m26_universal_m43_qa_retention_v7.test.mjs'").length-1,2);
});
