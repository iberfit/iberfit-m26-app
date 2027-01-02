import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditLiveAuthority} from '../scripts/ops/foundation_live_authority_readonly.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const rpc=JSON.parse(read('scripts/ops/foundation_rpc_authority_baseline.json')).environments;
const identity=JSON.parse(read('scripts/ops/foundation_identity_authority_baseline.json'));
const dependency=JSON.parse(read('scripts/ops/foundation_identity_dependency_authority_baseline.json')).environments;
const data=Object.fromEntries(['production','qa'].map(e=>[e,JSON.parse(read('scripts/ops/foundation_data_access_'+e+'.json')).inventory]));
const args={token:'synthetic-token-not-a-secret',ref:'refs/heads/canary/rc74-4',protectedRef:'true'};
const fixture=()=>[rpc.production,data.production,identity.production,dependency.production,rpc.qa,data.qa,identity.qa,dependency.qa].map(x=>structuredClone(x));
const response=x=>new Response(JSON.stringify([{inventory:x}]),{status:201,headers:{'content-type':'application/json'}});
test('protected fixed-project read-only endpoint, eight comparisons, no sensitive output',async()=>{
  const items=fixture(),calls=[];
  const result=await auditLiveAuthority({...args,fetchImpl:async(url,options)=>{
    calls.push([url,options]);return response(items.shift());
  }});
  assert.equal(result.ok,true);assert.equal(result.runtimeAuthorizationVerified,false);
  assert.equal(calls.length,8);
  assert.ok(calls.every(([url,options])=>url.endsWith('/database/query/read-only')&&options.redirect==='error'&&options.method==='POST'&&JSON.parse(options.body).query));
  assert.deepEqual(calls.map(([url])=>url.split('/')[5]),[...Array(4).fill('pjhmrhejsoofmouedavw'),...Array(4).fill('gjztkdwfmunnzhtvxrsu')]);
  assert.equal(result.evidence.filter(x=>x.category==='data').every(x=>x.legacyDdl===103&&x.leastPrivilegeComplete===false),true);
  assert.deepEqual(result.evidence.filter(e=>e.category==='identity').map(e=>[e.targetReconciled,e.targetDifferences]),[[false,3],[true,0]]);
  assert.deepEqual(result.evidence.filter(e=>e.category==='dependency').map(e=>e.dependencyRoutineCount),[63,102]);
  assert.doesNotMatch(JSON.stringify(result),/synthetic-token|definition_sha256|policy_sha256|acl_sha/u);
});
test('branch protection and missing token fail before contacting any project',async()=>{
  for(const bad of [{ref:'refs/pull/1594/merge'},{protectedRef:'false'},{token:''}]){
    let calls=0;
    await assert.rejects(auditLiveAuthority({...args,...bad,fetchImpl:async()=>{calls++;throw Error('not allowed')}}),/FOUNDATION_LIVE_(PROTECTED_REF_REQUIRED|TOKEN_REQUIRED)/);
    assert.equal(calls,0);
  }
});
test('HTTP denial, wrong shape, oversize response and transport error fail without write fallback',async()=>{
  for(const res of [
    ()=>new Response('secret-response',{status:403}),
    ()=>new Response(JSON.stringify({inventory:rpc.production}),{status:201}),
    ()=>new Response('{}',{status:201,headers:{'content-length':'9000000'}}),
  ]){
    let calls=0;await assert.rejects(auditLiveAuthority({...args,fetchImpl:async()=>{calls++;return res()}}),/FOUNDATION_LIVE_(HTTP|RESPONSE|SIZE)/);assert.equal(calls,1);
  }
});
test('one drift blocks outcome but retains independent evidence for both environments',async()=>{
  const items=fixture();items[0].functions[0].definition_sha256='a'.repeat(64);items[5].buckets.find(x=>!x.public).public=true;
  const result=await auditLiveAuthority({...args,fetchImpl:async()=>response(items.shift())});
  assert.equal(result.ok,false);
  assert.deepEqual(result.evidence.map(e=>e.ok),[false,true,true,true,true,false,true,true]);
});
test('workflow never runs live on pull requests or exposes credential to test step',()=>{
  const w=read('.github/workflows/foundation-live-authority-readonly.yml');
  assert.match(w,/branches: \[canary\/rc74-4\]/u);
  assert.match(w,/github\.ref_protected/u);assert.match(w,/environment: m26-canary-readonly/u);
  assert.doesNotMatch(w,/pull_request/u);
  assert.equal((w.match(/secrets\.SUPABASE_ACCESS_TOKEN/gu)||[]).length,1);
  assert.match(w,/persist-credentials: false/u);
});

test('downstream authority drift blocks live gate even if roots and access inventory match',async()=>{
 const items=fixture();items[3].routines[0].acl_sha='a'.repeat(64);items[7].policy_digest='b'.repeat(64);
 const result=await auditLiveAuthority({...args,fetchImpl:async()=>response(items.shift())});
 assert.equal(result.ok,false);
 assert.deepEqual(result.evidence.map(e=>e.ok),[true,true,true,false,true,true,true,false]);
 assert.equal(result.evidence[3].changes,1);
 assert.equal(result.evidence[7].dependencyPolicyEdgesMatch,false);
});
