import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadObservation,verifyObservedFiles,validateObservation,compareCurrentMetadata} from '../scripts/ops/m44_edge_live_source_observation.mjs';
const m=loadObservation();
test('39 exact observed PROD files are bound to repository bytes; missing import map visible',()=>{
 const r=verifyObservedFiles(m);
 assert.equal(r.functionsObserved,16);assert.equal(r.reportedFilesVerified,39);
 assert.equal(r.functionsWithReportedImportMapMissing,1);
 assert.equal(r.declaredImportMapsComplete,false);
 assert.equal(r.bundleRebuildVerified,false);assert.equal(r.runtimeRecoveryVerified,false);assert.equal(r.platformRecoveryVerified,false);
});
test('materialized deployment dependency, exact config newline and historical onboarding retain independent boundaries',()=>{
 const trend=m.functions.find(x=>x.slug==='iberfit-evolution-report-emission-v1').files.find(x=>x.bundle_path==='report-trend-contract.js');
 assert.equal(trend.repository_path,'src/m26/workflows/report-trend-contract.js');
 assert.equal(trend.kind,'materialized');
 const deno=m.functions.find(x=>x.slug==='iberfit-catalog-admin').files.find(x=>x.bundle_path==='deno.json');
 assert.equal(deno.kind,'archived_exact');
 assert.equal(m.functions.find(x=>x.slug==='iberfit-client-onboarding-v1').policy,'historical_not_deploy');
});
test('reject changed declared coverage, duplicate paths, historical reactivation, foreign project and traversal',()=>{
 for(const mutate of [x=>x.project_ref='foreign',x=>x.functions.pop(),x=>x.functions.push(x.functions[0]),x=>x.functions.find(f=>f.missing_reported_files.length).missing_reported_files=[],x=>x.functions[0].files.push(x.functions[0].files[0]),x=>x.functions.find(f=>f.slug==='iberfit-iri-report-emission-v1').files.pop(),x=>x.functions[0].files[0].repository_path='../outside',x=>x.functions.find(f=>f.policy==='historical_not_deploy').policy='recovery_evidence_only']){
  const x=structuredClone(m);mutate(x);assert.throws(()=>validateObservation(x),/M44_EDGE_LIVE_SOURCE_/);
 }
});
test('tampered bytes or symlink fail closed without exposing source',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'m44-live-source-'));
 try{
  for(const e of m.functions)for(const f of e.files){const to=path.join(temp,f.repository_path);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(f.repository_path,to);}
  assert.equal(verifyObservedFiles(m,temp).reportedFilesVerified,39);
  const f=m.functions[0].files[0].repository_path,target=path.join(temp,f);fs.appendFileSync(target,'\n// tamper');
  assert.throws(()=>verifyObservedFiles(m,temp),/FILE_DRIFT/);
  fs.unlinkSync(target);fs.symlinkSync(path.resolve(f),target);
  assert.throws(()=>verifyObservedFiles(m,temp),/FILE_UNSAFE/);
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
test('actual metadata contract rejects version, status, JWT, import-map, digest, add/remove and wrong project',()=>{
 const fixture=()=>({project_ref:m.project_ref,functions:m.functions.map(({slug,version,status,verify_jwt,import_map,ezbr_sha256})=>({slug,version,status,verify_jwt,import_map,ezbr_sha256}))});
 assert.equal(compareCurrentMetadata(m,fixture()).metadataMatches,true);
 for(const mutate of [x=>x.functions[0].version++,x=>x.functions[0].status='INACTIVE',x=>x.functions[0].verify_jwt=!x.functions[0].verify_jwt,x=>x.functions[0].import_map=!x.functions[0].import_map,x=>x.functions[0].ezbr_sha256='0'.repeat(64),x=>x.functions.pop(),x=>x.functions.push({...x.functions[0],slug:'other'})]){
  const x=fixture();mutate(x);assert.equal(compareCurrentMetadata(m,x).metadataMatches,false);
 }
 const x=fixture();x.functions.push(x.functions[0]);assert.throws(()=>compareCurrentMetadata(m,x),/LIVE_INVALID/);
 assert.throws(()=>compareCurrentMetadata(m,{...fixture(),project_ref:'foreign'}),/LIVE_PROVENANCE/);
});

test('Exact field validation cannot be confused by delimiters; SHA-256 and Git provenance both remain mandatory',()=>{
 const malformed=structuredClone(m);
 delete malformed.observation;
 delete malformed.project_ref;
 malformed['observation|project_ref']='fixture';
 assert.throws(()=>validateObservation(malformed),/MANIFEST/);
 for(const key of ['sha256','git_blob_sha1']){
  const altered=structuredClone(m);
  const original=altered.functions[0].files[0][key];
  altered.functions[0].files[0][key]=(original[0]==='a'?'b':'a')+original.slice(1);
  assert.throws(()=>verifyObservedFiles(altered),/FILE_DRIFT/);
 }
});
