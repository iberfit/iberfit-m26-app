import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBrand2027Continuation,verifyBrand2027ContinuationProtectedDelta,BRAND2027_LIVE_BASE,validateSignatureMarker,verifyExactPaths,verifyBrand2027ExactPaths,verifyBrand2027AndroidVersion,assertBrand2027Rehearsal,BRAND2027_REHEARSAL,matchesPackage,assertSignatureReportLiveProof,EDGE_PATHS,CANDIDATE,PREVIOUS} from '../scripts/release/verify_signature_report_edges.mjs';
import {gitBlob} from '../scripts/ops/gx350_edge_scope.mjs';
const marker={schema:'iberfit.production.release.v1',promote:true,target:'iberfit-m26-production',domain:'app.iberfit.cl',sourceBranch:'canary/rc74-4',frontendOnly:true,datedTrainingMode:'active',backendActivationProof:'verified-dated-sql-edge',sourceSha:CANDIDATE,expectedPreviousLiveSha:PREVIOUS,signatureReportEdgeActivation:true};
const ctx={sourceSha:CANDIDATE,expectedPreviousLiveSha:PREVIOUS};
test('SIGNATURE release is explicit, active-mode, exact previous identity, never GX350 or generic backend',()=>{
 assert.equal(validateSignatureMarker(marker,ctx),true);
 assert.equal(validateSignatureMarker({...marker,signatureReportEdgeActivation:false},ctx),false);
 for(const [k,v] of Object.entries({frontendOnly:false,datedTrainingMode:'closed',backendActivationProof:'fake',expectedPreviousLiveSha:CANDIDATE,sourceSha:PREVIOUS,gx350BackendActivation:true,postGx350Continuation:true,postGx350StableFrontend:true,domain:'m26-canary.iberfit.cl'}))assert.throws(()=>validateSignatureMarker({...marker,[k]:v},ctx),/SIGNATURE_REPORT_RELEASE_MARKER/u);
});
test('only the eight frozen Edge paths and reviewed ops changes are allowed',()=>{
 assert.equal(verifyExactPaths([...EDGE_PATHS],['scripts/ops/signature-report-prod-activation.mjs']),true);
 assert.throws(()=>verifyExactPaths([...EDGE_PATHS,'supabase/functions/other/index.ts'],[]),/BACKEND_SCOPE/u);
 assert.throws(()=>verifyExactPaths(EDGE_PATHS.slice(1),[]),/BACKEND_SCOPE/u);
 assert.throws(()=>verifyExactPaths([...EDGE_PATHS],['src/m26/runtime.js']),/SOURCE_DRIFT/u);
});
test('readback checks names and bytes rather than alias digest or arbitrary suffix',()=>{
 const bytes=Buffer.from('export const value=1;\n'),e=[{name:'index.ts',blob:gitBlob(bytes)}],entry='/tmp/source/slug/index.ts';
 assert.equal(matchesPackage([{name:'slug/index.ts',bytes}],e,entry,'slug'),true);
 assert.equal(matchesPackage([{name:'wrong/index.ts',bytes}],e,entry,'slug'),false);
 assert.equal(matchesPackage([{name:'index.ts',bytes:Buffer.from('different')}],e,entry,'slug'),false);
 assert.equal(matchesPackage([{name:'index.ts',bytes},{name:'extra.ts',bytes}],e,entry,'slug'),false);
 assert.throws(()=>assertSignatureReportLiveProof([],{snapshots:[]}),/LIVE_PROOF_REQUIRED/u);
});

test('reject stale predecessor b67af524a845; exact live release is 6f85d1f5a936',()=>{
 assert.equal(PREVIOUS,'6f85d1f5a936d73104d594fbae207106d58a8001');
 const stale='b67af524a84556974c3b1a251747a5b89e0da243';
 assert.throws(()=>validateSignatureMarker({...marker,expectedPreviousLiveSha:stale},{...ctx,expectedPreviousLiveSha:stale}),/SIGNATURE_REPORT_RELEASE_MARKER/u);
});


test('2027 release is explicit and permits only reviewed release wiring after the certified app candidate',()=>{
 const current={...marker,brand2027ReportEdgeActivation:true,sourceSha:'3993bbe407c35d242da3014e4ed365b0a7d83069'};
 assert.equal(validateSignatureMarker(current,{...ctx,sourceSha:current.sourceSha}),true);
 for(const wrong of [{...current,signatureReportEdgeActivation:false},{...current,brand2027ReportEdgeActivation:'true'},{...current,brand2027ReportEdgeActivation:false}])assert.throws(()=>validateSignatureMarker(wrong,{...ctx,sourceSha:current.sourceSha}),/MARKER/u);
 assert.equal(verifyBrand2027ExactPaths([...EDGE_PATHS],['scripts/ops/brand2027-report-scope.mjs','scripts/release/verify_signature_report_edges.mjs']),true);
 for(const path of ['src/m26/app/application.js','supabase/functions/other/index.ts','scripts/auth/sync-hosted-auth-emails.mjs','native/apple/project.yml'])assert.throws(()=>verifyBrand2027ExactPaths([...EDGE_PATHS],[path]),/BRAND2027_SOURCE_DRIFT/u);
 assert.throws(()=>verifyBrand2027ExactPaths([...EDGE_PATHS,'supabase/functions/other/index.ts'],[]),/BACKEND_SCOPE/u);
 assert.throws(()=>verifyBrand2027ExactPaths(EDGE_PATHS.slice(1),[]),/BACKEND_SCOPE/u);
});
test('2027 rehearsal must be the exact completed isolated run with exact artifact and cleanup',()=>{
 const e=BRAND2027_REHEARSAL;
 const run={id:e.run,head_sha:e.sha,head_branch:e.branch,name:e.name,event:'push',status:'completed',conclusion:'success'};
 const jobs={jobs:[{name:'static',conclusion:'success'},{name:'isolated-qa',conclusion:'success',steps:[{name:'Rehearse exact old and new packages in disposable QA aliases',conclusion:'success'},{name:'Clean only verified run-specific aliases',conclusion:'success'}]}]};
 const artifact={id:e.artifactId,name:e.artifactName,digest:e.artifactDigest,expired:false};
 assert.equal(assertBrand2027Rehearsal(run,jobs,{artifacts:[artifact]}),true);
 assert.throws(()=>assertBrand2027Rehearsal({...run,head_sha:CANDIDATE},jobs,{artifacts:[artifact]}),/BRAND2027_REHEARSAL/u);
 assert.throws(()=>assertBrand2027Rehearsal(run,{jobs:jobs.jobs.slice(0,1)},{artifacts:[artifact]}),/REHEARSAL_JOBS/u);
 assert.throws(()=>assertBrand2027Rehearsal(run,{jobs:[jobs.jobs[0],{...jobs.jobs[1],steps:jobs.jobs[1].steps.slice(0,1)}]},{artifacts:[artifact]}),/REHEARSAL_JOBS/u);
 assert.throws(()=>assertBrand2027Rehearsal(run,jobs,{artifacts:[{...artifact,expired:true}]}),/REHEARSAL_ARTIFACT/u);
 assert.throws(()=>assertBrand2027Rehearsal(run,jobs,{artifacts:[{...artifact,digest:'sha256:'+'0'.repeat(64)}]}),/REHEARSAL_ARTIFACT/u);
});


test('2027 Android retry permits exactly the monotonic phone version increment and no Gradle changes',()=>{
 const prior='android {\n    versionCode = 265905\n    versionName = "26.59.5-phone"\n    minSdk = 26\n}\n';
 const next=prior.replace('265905','265906').replace('26.59.5-phone','26.59.6-phone');
 assert.equal(verifyBrand2027ExactPaths([...EDGE_PATHS],['native/android-host/phone-app/build.gradle.kts']),true);
 assert.equal(verifyBrand2027AndroidVersion(prior,next),true);
 for(const wrong of [prior,next.replace('265906','265907'),next.replace('26.59.6-phone','26.59.5-phone'),next.replace('minSdk = 26','minSdk = 27'),next+'// extra\n'])assert.throws(()=>verifyBrand2027AndroidVersion(prior,wrong),/BRAND2027_ANDROID_VERSION_DRIFT/u);
 assert.throws(()=>verifyBrand2027AndroidVersion(prior.replace('265905','265904'),next),/BRAND2027_ANDROID_BASE/u);
 assert.throws(()=>verifyBrand2027ExactPaths([...EDGE_PATHS],['native/android-host/wear-app/build.gradle.kts']),/BRAND2027_SOURCE_DRIFT/u);
});

test('2027 Pages continuation is distinct from Edge activation and is fail closed on protected tree changes',()=>{
 const source='dba26142c6c12aacc4060a0045b6b7f8d20bcf75';
 const m={...marker,sourceSha:source,expectedPreviousLiveSha:BRAND2027_LIVE_BASE,signatureReportEdgeActivation:false,brand2027ReportContinuation:true};
 const context={sourceSha:source,expectedPreviousLiveSha:BRAND2027_LIVE_BASE};
 assert.equal(validateBrand2027Continuation(m,context),true);
 assert.equal(validateBrand2027Continuation({...m,brand2027ReportContinuation:undefined},context),false);
 assert.equal(validateSignatureMarker(m,context),false);
 for(const [key,value] of Object.entries({brand2027ReportContinuation:'true',frontendOnly:false,signatureReportEdgeActivation:true,brand2027ReportEdgeActivation:true,gx350BackendActivation:true,postGx350Continuation:true,postGx350StableFrontend:true,datedTrainingMode:'closed',expectedPreviousLiveSha:source,sourceSha:BRAND2027_LIVE_BASE})){
  assert.throws(()=>validateBrand2027Continuation({...m,[key]:value},context),/BRAND2027_CONTINUATION_MARKER/u);
 }
 assert.equal(verifyBrand2027ContinuationProtectedDelta([]),true);
 assert.equal(verifyBrand2027ContinuationProtectedDelta(['src/m26/wearables/controller.js']),true);
 for(const path of ['supabase/release-procedures/x.sql','supabase/functions/other/index.ts','backend/a','scripts/auth/a','security/a'])assert.throws(()=>verifyBrand2027ContinuationProtectedDelta([path]),/BRAND2027_CONTINUATION_BACKEND_DRIFT/u);
});

import {validateUltimateMarker,verifyUltimatePaths,assertUltimateRehearsal,ULTIMATE_REHEARSAL,ULTIMATE_EDGE_PATHS,ULTIMATE_PREVIOUS} from '../scripts/release/verify_ultimate360_report_scope.mjs';
test('ULTIMATE report-only scope requires exact current predecessor and explicit independent activation',()=>{
 const source='d036acd4b56f521ca83fa7e13d55c2167886e4fd',m={...marker,sourceSha:source,expectedPreviousLiveSha:ULTIMATE_PREVIOUS,ultimate360ReportEdgeActivation:true},c={sourceSha:source,expectedPreviousLiveSha:ULTIMATE_PREVIOUS};
 assert.equal(validateUltimateMarker(m,c),true);
 assert.equal(validateUltimateMarker({...m,ultimate360ReportEdgeActivation:undefined},c),false);
 for(const [k,v] of Object.entries({ultimate360ReportEdgeActivation:false,signatureReportEdgeActivation:false,frontendOnly:false,expectedPreviousLiveSha:PREVIOUS,brand2027ReportEdgeActivation:true,brand2027ReportContinuation:true,gx350BackendActivation:true,datedTrainingMode:'closed',sourceSha:PREVIOUS}))assert.throws(()=>validateUltimateMarker({...m,[k]:v},c),/ULTIMATE_MARKER/u);
 assert.equal(verifyUltimatePaths([...ULTIMATE_EDGE_PATHS],['scripts/release/verify_signature_report_edges.mjs']),true);
 for(const path of ['supabase/migrations/x.sql','src/m26/workflows/report-trend-contract.js','src/m26/app/application.js','scripts/auth/a'])assert.throws(()=>verifyUltimatePaths([...ULTIMATE_EDGE_PATHS],[path]),/ULTIMATE_SOURCE_DRIFT/u);
 assert.throws(()=>verifyUltimatePaths([...ULTIMATE_EDGE_PATHS,'supabase/functions/other/index.ts'],[]),/ULTIMATE_BACKEND_SCOPE/u);
 assert.throws(()=>verifyUltimatePaths(ULTIMATE_EDGE_PATHS.slice(1),[]),/ULTIMATE_BACKEND_SCOPE/u);
});
test('ULTIMATE recovery authority requires exact run and nonexpired byte-attested artifact',()=>{
 const e=ULTIMATE_REHEARSAL,r={id:e.run,head_sha:e.sha,head_branch:e.branch,name:e.name,event:'push',status:'completed',conclusion:'success'},j={jobs:[{name:'static',conclusion:'success'},{name:'isolated-qa',conclusion:'success',steps:[{name:'Rehearse exact old and new packages in disposable QA aliases',conclusion:'success'},{name:'Clean only verified run-specific aliases',conclusion:'success'}]}]},a={id:e.artifactId,name:e.artifactName,digest:e.artifactDigest,expired:false};
 assert.equal(assertUltimateRehearsal(r,j,{artifacts:[a]}),true);
 assert.throws(()=>assertUltimateRehearsal({...r,head_sha:CANDIDATE},j,{artifacts:[a]}),/ULTIMATE_REHEARSAL/u);
 assert.throws(()=>assertUltimateRehearsal(r,{jobs:j.jobs.slice(0,1)},{artifacts:[a]}),/ULTIMATE_REHEARSAL_JOBS/u);
 assert.throws(()=>assertUltimateRehearsal(r,j,{artifacts:[{...a,expired:true}]}),/ULTIMATE_REHEARSAL_ARTIFACT/u);
});

 
import {validateUltimateContinuation,verifyUltimateContinuationProtectedDelta,ULTIMATE_LIVE_BASE} from '../scripts/release/verify_ultimate360_report_scope.mjs';
test('ULTIMATE Pages continuation is explicit and separate from all backend activation lanes',()=>{
 const source='a29825072ee3bc3b680261f9c038e3c087f6910b';
 const c={sourceSha:source,expectedPreviousLiveSha:ULTIMATE_LIVE_BASE};
 const m={...marker,...c,signatureReportEdgeActivation:false,ultimate360ReportContinuation:true};
 assert.equal(validateUltimateContinuation(m,c),true);
 assert.equal(validateUltimateContinuation({...m,ultimate360ReportContinuation:undefined},c),false);
 assert.equal(validateUltimateMarker(m,c),false);
 assert.equal(validateSignatureMarker(m,c),false);
 for(const [k,v] of Object.entries({ultimate360ReportContinuation:false,frontendOnly:false,datedTrainingMode:'closed',
  backendActivationProof:'fake',expectedPreviousLiveSha:source,sourceSha:ULTIMATE_LIVE_BASE,promote:false,domain:'m26-canary.iberfit.cl',
  signatureReportEdgeActivation:true,ultimate360ReportEdgeActivation:true,brand2027ReportEdgeActivation:true,brand2027ReportContinuation:true,
  gx350BackendActivation:true,postGx350StableFrontend:true,postGx350Continuation:true}))
  assert.throws(()=>validateUltimateContinuation({...m,[k]:v},c),/ULTIMATE_CONTINUATION_MARKER/u);
});
test('ULTIMATE continuation rejects backend drift including the materialized canonical report contract',()=>{
 assert.equal(verifyUltimateContinuationProtectedDelta([]),true);
 assert.equal(verifyUltimateContinuationProtectedDelta(['src/m26/app/application.js','tests/signature_report_release.test.mjs']),true);
 for(const p of ['supabase/functions/other/index.ts','supabase/migrations/x.sql','backend/a','scripts/auth/a','security/a','src/m26/workflows/report-trend-contract.js','supabase',null,''])
  assert.throws(()=>verifyUltimateContinuationProtectedDelta([p]),/ULTIMATE_CONTINUATION_BACKEND_DRIFT/u);
 assert.throws(()=>verifyUltimateContinuationProtectedDelta(null),/ULTIMATE_CONTINUATION_BACKEND_DRIFT/u);
});

import {readFileSync as readReleaseRoutingFile} from 'node:fs';
import {requiredChecksForFiles as requiredReleaseChecks} from '../scripts/ci/canary_policy_gate.mjs';
test('Release verifier changes trigger exact-source mandatory certification on Canary, with PR parity',()=>{
 const paths=["scripts/release/verify_frontend_only_promotion.mjs","scripts/release/verify_backend_preactivated.mjs","scripts/release/verify_signature_report_edges.mjs","scripts/release/verify_ultimate360_report_scope.mjs"];
 const files=["coach-webauthn-recurring.yml","admin-webauthn-recurring.yml","device-experience-gate.yml","remote-gates.yml"];
 for(const name of files){
  const yaml=readReleaseRoutingFile('.github/workflows/'+name,'utf8');
  const push=yaml.split('\n  push:')[1]?.split('\n  workflow_dispatch:')[0]||'';
  const pr=yaml.split('\n  pull_request:')[1]?.split('\n  push:')[0]||'';
  assert.match(push,/canary\/rc74-4/u,name+' must target protected Canary');
  for(const path of paths){
   assert.ok(push.split('\n').includes("      - '"+path+"'"),name+' missing push trigger '+path);
   if(name!=='remote-gates.yml')
    assert.ok(pr.split('\n').includes("      - '"+path+"'"),name+' missing PR trigger '+path);
  }
 }
 for(const path of paths)assert.ok(requiredReleaseChecks([path]).includes('device-experience-gate-phase-a'),path+' must require device gate');
});

import {verifyCl360DormantSource,CL360_DORMANT_BLOBS,CL360_DORMANT_PREVIOUS,CL360_DORMANT_REVIEWED,verifyUltimateScope} from '../scripts/release/verify_ultimate360_report_scope.mjs';
test('CPI74 dormant QA scope admits only the five immutable non-served source blobs',()=>{
 const paths=Object.keys(CL360_DORMANT_BLOBS);
 const operational=['scripts/release/verify_ultimate360_report_scope.mjs','tests/signature_report_release.test.mjs'];
 const input={sourceSha:CL360_DORMANT_REVIEWED,expectedPreviousLiveSha:CL360_DORMANT_PREVIOUS,paths:[...paths,'src/m26/app/application.js'],operational,blobAtSource:(_sha,path)=>CL360_DORMANT_BLOBS[path]};
 assert.deepEqual(verifyCl360DormantSource(input),paths);
 assert.throws(()=>verifyUltimateContinuationProtectedDelta(input.paths),/ULTIMATE_CONTINUATION_BACKEND_DRIFT/u);
 for(const p of paths){
  assert.throws(()=>verifyCl360DormantSource({...input,paths:input.paths.filter(x=>x!==p)}),/CL360_DORMANT_BLOB_DRIFT/u);
  assert.throws(()=>verifyCl360DormantSource({...input,blobAtSource:(sha,path)=>path===p?'0'.repeat(40):input.blobAtSource(sha,path)}),/CL360_DORMANT_BLOB_DRIFT/u);
 }
 for(const p of ['supabase/functions/other/index.ts','supabase/migrations/x.sql','backend/a','scripts/auth/a','security/a','src/m26/workflows/report-trend-contract.js','supabase'])
  assert.throws(()=>verifyCl360DormantSource({...input,paths:[...input.paths,p]}),/ULTIMATE_CONTINUATION_BACKEND_DRIFT/u);
 for(const p of ['qa/rc64/build-current-surface.mjs','.github/workflows/production-promote.yml','src/m26/app/application.js','scripts/release/verify_frontend_only_promotion.mjs'])
  assert.throws(()=>verifyCl360DormantSource({...input,operational:[...operational,p]}),/CL360_DORMANT_SCOPE/u);
 assert.throws(()=>verifyCl360DormantSource({...input,expectedPreviousLiveSha:ULTIMATE_LIVE_BASE}),/CL360_DORMANT_SCOPE/u);
 assert.throws(()=>verifyCl360DormantSource({...input,paths:[...paths,paths[0]]}),/CL360_DORMANT_SCOPE/u);
 assert.throws(()=>verifyCl360DormantSource({...input,blobAtSource:null}),/CL360_DORMANT_SCOPE/u);
});
test('CPI74 dormant scope marker is explicit, never an independent activation lane',()=>{
 const ctx={sourceSha:CL360_DORMANT_REVIEWED,expectedPreviousLiveSha:CL360_DORMANT_PREVIOUS};
 for(const m of [{cl360QaDormantSource:true},{cl360QaDormantSource:false,ultimate360ReportContinuation:true},{cl360QaDormantSource:'true',ultimate360ReportContinuation:true}])
  assert.throws(()=>verifyUltimateScope(m,ctx),/CL360_DORMANT_MARKER/u);
 assert.throws(()=>verifyUltimateScope({cl360QaDormantSource:true,ultimate360ReportContinuation:true},{...ctx,expectedPreviousLiveSha:ULTIMATE_LIVE_BASE}),/CL360_DORMANT_MARKER/u);
});

import {verifyWearDormantDelta,WEAR_DORMANT_BLOBS,WEAR_DORMANT_PREVIOUS} from '../scripts/release/verify_ultimate360_report_scope.mjs';
test('Wear continuation pins every dormant blob and rejects unrelated backend changes',()=>{
 const paths=Object.keys(WEAR_DORMANT_BLOBS),read=p=>WEAR_DORMANT_BLOBS[p];
 assert.deepEqual(verifyWearDormantDelta(paths,WEAR_DORMANT_BLOBS,read),paths);
 for(const p of paths){assert.throws(()=>verifyWearDormantDelta(paths.filter(x=>x!==p),WEAR_DORMANT_BLOBS,read),/WEAR_DORMANT_BLOB_DRIFT/u);assert.throws(()=>verifyWearDormantDelta(paths,WEAR_DORMANT_BLOBS,x=>x===p?'0'.repeat(40):read(x)),/WEAR_DORMANT_BLOB_DRIFT/u);}
 assert.throws(()=>verifyWearDormantDelta([...paths,'supabase/functions/other/index.ts'],WEAR_DORMANT_BLOBS,read),/CONTINUATION_BACKEND_DRIFT/u);
 assert.throws(()=>verifyUltimateScope({wear360DormantSource:true},{expectedPreviousLiveSha:WEAR_DORMANT_PREVIOUS}),/WEAR_DORMANT_MARKER/u);
});

import {verifyWearReviewedContinuation,WEAR_COACH_PERFORMANCE_BLOBS} from '../scripts/release/verify_ultimate360_report_scope.mjs';
test('Wear continuation requires exact reviewed Coach performance blobs, not an arbitrary source delta',()=>{
 const paths=Object.keys(WEAR_COACH_PERFORMANCE_BLOBS);
 const read=p=>WEAR_COACH_PERFORMANCE_BLOBS[p];
 assert.equal(verifyWearReviewedContinuation([...paths,'scripts/release/verify_ultimate360_report_scope.mjs','tests/signature_report_release.test.mjs'],read),true);
 for(const p of paths){
  assert.throws(()=>verifyWearReviewedContinuation(paths.filter(x=>x!==p),read),/WEAR_COACH_PERFORMANCE_BLOB_DRIFT/u);
  assert.throws(()=>verifyWearReviewedContinuation(paths,x=>x===p?'0'.repeat(40):read(x)),/WEAR_COACH_PERFORMANCE_BLOB_DRIFT/u);
 }
 assert.throws(()=>verifyWearReviewedContinuation([...paths,'supabase/functions/unknown/index.ts'],read),/WEAR_DORMANT_SOURCE_DRIFT/u);
 assert.throws(()=>verifyWearReviewedContinuation([...paths,'src/m26/app/application.js'],read),/WEAR_DORMANT_SOURCE_DRIFT/u);
});

 test('Wear dormant pins are complete Git object IDs and match the reviewed scope RPC',()=>{
 for(const pin of Object.values(WEAR_DORMANT_BLOBS))assert.match(pin,/^[a-f0-9]{40}$/u);
 assert.equal(WEAR_DORMANT_BLOBS['supabase/functions/iberfit-native-binding-v1/scope-rpc.mjs'],'274cc6b864d519be90499932c033982c643cc04e');
 });
