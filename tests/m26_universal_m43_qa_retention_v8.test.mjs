import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {M43_SYNTHETIC_SESSION_LIMIT,assessM43SyntheticFixtureBudget} from '../scripts/remote-gates/m43-qa-fixture-safety.mjs';
const read=version=>JSON.parse(readFileSync(new URL('../scripts/remote-gates/m43-qa-retained-history-'+version+'.json',import.meta.url),'utf8'));
test('v8 retains all v7 fingerprints and adds exactly 27 verified historical completions',()=>{
 const previous=read('v7'),current=read('v8');
 const before=new Set(previous.sha256EntityScopeRevisionAndTitle),after=current.sha256EntityScopeRevisionAndTitle;
 assert.equal(before.size,1064);
 assert.equal(after.length,1091);
 assert.equal(new Set(after).size,1091);
 assert.ok([...before].every(digest=>after.includes(digest)));
 assert.equal(after.filter(digest=>!before.has(digest)).length,27);
 assert.deepEqual(after,[...after].sort());
 assert.ok(after.every(digest=>/^[a-f0-9]{64}$/u.test(digest)));
 assert.equal(current.schema,'iberfit.qa.m43.retained-historical-v8');
 assert.equal(current.sourceProject,'gjztkdwfmunnzhtvxrsu');
 assert.equal(current.qaOnly,true);
 assert.equal(current.parentLedger,'m43-qa-retained-history-v7.json');
 assert.equal(current.parentBlobSha,'d9ff64e877224b80002f4cd9259f22635c1c39ed');
 assert.equal(current.frozenBeforeUtc,'2026-12-09T22:34:00Z');
 assert.equal(current.mode,'logical_retention_only_no_database_mutation');
 assert.equal(current.newlyVerifiedCompleteSessions,27);
 assert.deepEqual(current.verifiedFixtureCounts,[27]);
 assert.match(current.selection,/canonical same-owner completion event/u);
 assert.match(current.selection,/no appointment, active execution lock or foreign-client domain event/u);
});
test('v8 does not grant new capacity to unknown or active fixtures',()=>{
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const unknown=Array.from({length:150},()=>({entityType:'session',status:'en_curso',body:{title:'IBERFIT QA M43 · multideporte'}}));
 const result=assessM43SyntheticFixtureBudget({data:{m26Entities:unknown}});
 assert.equal(result.count,150);
 assert.equal(result.retained,0);
 assert.equal(result.exhausted,true);
 assert.equal(assessM43SyntheticFixtureBudget({}).exhausted,true);
});
test('v8 changes trigger real QA on PR and Canary push',()=>{
 const yaml=readFileSync(new URL('../.github/workflows/qa-real-write-cert.yml',import.meta.url),'utf8');
 for(const path of ['scripts/remote-gates/m43-qa-retained-history-v8.json','tests/m26_universal_m43_qa_retention_v8.test.mjs']){
  assert.equal(yaml.split("'"+path+"'").length-1,2);
 }
});

test('v9 retains all 1091 prior fingerprints and excludes incomplete certification',()=>{
 const previous=read('v8'),current=read('v9'),before=new Set(previous.sha256EntityScopeRevisionAndTitle),after=current.sha256EntityScopeRevisionAndTitle;
 assert.equal(before.size,1091);assert.equal(after.length,1115);assert.equal(new Set(after).size,1115);
 assert.ok([...before].every(d=>after.includes(d)));assert.equal(after.filter(d=>!before.has(d)).length,24);
 assert.deepEqual(after,[...after].sort());assert.ok(after.every(d=>/^[a-f0-9]{64}$/u.test(d)));
 assert.equal(current.parentBlobSha,'018beb30074abb1bc037dad4c983944da6a61218');assert.equal(current.parentLedger,'m43-qa-retained-history-v8.json');
 assert.equal(current.frozenBeforeUtc,'2026-12-10T14:16:31Z');assert.equal(current.qaOnly,true);
 assert.equal(current.mode,'logical_retention_only_no_database_mutation');assert.deepEqual(current.verifiedFixtureCounts,[24]);
 assert.ok(!after.includes('d2fd97bdd029a0d7b1787c1dae846a8d7f1ef2d81c6602cab172149b5c55a486'));
 assert.equal(M43_SYNTHETIC_SESSION_LIMIT,150);
 const yaml=readFileSync(new URL('../.github/workflows/qa-real-write-cert.yml',import.meta.url),'utf8');assert.equal(yaml.split("'scripts/remote-gates/m43-qa-retained-history-v9.json'").length-1,2);
});
