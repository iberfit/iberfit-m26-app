import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {stageObservedSources} from '../scripts/ops/m44_edge_recovery_staging.mjs';
import {loadObservation} from '../scripts/ops/m44_edge_live_source_observation.mjs';
const manifest=loadObservation();
const sha=b=>createHash('sha256').update(b).digest('hex');
test('materializes all exact observed sources and separately labels the unobserved repository config',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'m44-stage-test-'));
 try{
  const dest=path.join(temp,'staged');
  const report=stageObservedSources({destination:dest});
  assert.equal(report.sourceDirectoriesMaterialized,16);assert.equal(report.observedFilesRechecked,39);
  assert.equal(report.exactReportedSourceSets,15);assert.equal(report.candidateConfigSets,1);assert.equal(report.nonDeployableEvidenceSets,4);
  for(const k of ['declaredImportMapsComplete','bundleRebuildVerified','runtimeRecoveryVerified','platformRecoveryVerified','deployAuthorized'])assert.equal(report[k],false);
  for(const f of manifest.functions){
   const dir=path.join(dest,f.policy==='recovery_evidence_only'?'recovery-evidence-only':'non-deployable-evidence',f.slug);
   const m=JSON.parse(fs.readFileSync(path.join(dir,'m44-recovery-evidence.json'),'utf8'));
   assert.equal(m.deployAuthorized,false);
   for(const observed of f.files){
    assert.equal(sha(fs.readFileSync(path.join(dir,observed.bundle_path))),observed.sha256);
    assert.ok(m.sourceFiles.some(x=>x.bundlePath===observed.bundle_path&&x.status==='OBSERVED_EXACT'));
   }
   if(f.missing_reported_files.length)assert.ok(m.sourceFiles.some(x=>x.bundlePath==='deno.json'&&x.status==='REPOSITORY_CANDIDATE_NOT_OBSERVED'));
  }
  assert.throws(()=>stageObservedSources({destination:dest}),/DESTINATION/);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
test('source drift and fallback configuration drift never create recovery output',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'m44-stage-negative-'));
 try{
  for(const f of manifest.functions)for(const e of f.files){
   const to=path.join(temp,e.repository_path);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(e.repository_path,to);
  }
  const fallback=path.join(temp,'supabase/functions/iberfit-exercise-media-auto-factory-v1/deno.json');
  fs.writeFileSync(fallback,'{"imports":{"bad":"https://example.invalid/"}}');
  const dest=path.join(temp,'staged');
  assert.throws(()=>stageObservedSources({root:temp,manifest,destination:dest}),/SOURCE_DRIFT/);assert.equal(fs.existsSync(dest),false);
  fs.copyFileSync('supabase/functions/iberfit-exercise-media-auto-factory-v1/deno.json',fallback);
  fs.appendFileSync(path.join(temp,manifest.functions[0].files[0].repository_path),'\n// drift');
  assert.throws(()=>stageObservedSources({root:temp,manifest,destination:dest}),/FILE_DRIFT/);assert.equal(fs.existsSync(dest),false);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
