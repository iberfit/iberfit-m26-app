// Exact read-only LIVE source observation. No secrets, deploy or runtime recovery assertion.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadInventory} from './m44_edge_source_recovery_contract.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const MANIFEST='scripts/ops/m44_edge_live_source_observation_v2.json';
const REF='pjhmrhejsoofmouedavw',SCHEMA='iberfit.m44.edge-live-source-observation.v2';
const fail=c=>{throw Error('M44_EDGE_LIVE_SOURCE_'+c);};
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const fields=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(key=>Object.hasOwn(x,key));
const safePath=x=>typeof x==='string'&&x.length<300&&/^[A-Za-z0-9_./-]+$/.test(x)&&x.split('/').every(p=>p&&p!=='.'&&p!=='..');
const digest=(b)=>createHash('sha256').update(b).digest('hex');
// Git's existing 40-hex object identifier is provenance metadata, NOT the
// integrity boundary. Use Git's object-format implementation only after the
// SHA-256 check succeeds; never substitute this identifier for SHA-256.
function gitBlobIdentity(bytes){
 // Use fixed system installation paths, never resolve an executable from
 // caller-controlled PATH. Git receives no surrounding process credentials.
 const windows=process.platform==='win32';
 const executable=windows?'C:\\Program Files\\Git\\cmd\\git.exe':'/usr/bin/git';
 const result=spawnSync(executable,['hash-object','--stdin'],{
  input:bytes,encoding:'utf8',timeout:5000,maxBuffer:1024,windowsHide:true,
  env:windows?{PATH:'C:\\Windows\\System32;C:\\Program Files\\Git\\cmd',
   SystemRoot:'C:\\Windows',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL'}:
   {PATH:'/usr/bin:/bin',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},
 });
 const id=result.stdout?.trim();
 if(result.error||result.status!==0||!hex(id,40))fail('GIT_BLOB_PROVENANCE');
 return id;
}
function readObservedFile(file){
 const initial=fs.lstatSync(file);
 if(!initial.isFile()||initial.isSymbolicLink()||initial.size<1||initial.size>500000||fs.realpathSync(file)!==file)fail('FILE_UNSAFE');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const opened=fs.fstatSync(fd);
  if(!opened.isFile()||opened.dev!==initial.dev||opened.ino!==initial.ino||
     opened.size!==initial.size||opened.mtimeMs!==initial.mtimeMs||opened.ctimeMs!==initial.ctimeMs)fail('FILE_UNSAFE');
  const b=fs.readFileSync(fd);
  const final=fs.fstatSync(fd);
  if(final.size!==opened.size||final.mtimeMs!==opened.mtimeMs||final.ctimeMs!==opened.ctimeMs||b.length!==opened.size)fail('FILE_UNSAFE');
  return b;
 }finally{fs.closeSync(fd);}
}
const retired=new Set(['noop','iberfit-one-time-create-juan-v1','iberfit-p0-email-delivery-probe-20260911']);
function expectedPath(slug,f){
 if(f.kind==='canonical')return 'supabase/functions/'+slug+'/'+f.bundle_path;
 if(f.kind==='historical'&&slug==='iberfit-client-onboarding-v1'&&f.bundle_path==='index.ts')return 'scripts/ops/m44_legacy_edge_source/iberfit-client-onboarding-v1-prod-20261016.ts';
 if(f.kind==='materialized'&&slug==='iberfit-evolution-report-emission-v1'&&f.bundle_path==='report-trend-contract.js')return 'src/m26/workflows/report-trend-contract.js';
 if(f.kind==='archived_exact'&&slug==='iberfit-catalog-admin'&&f.bundle_path==='deno.json')return 'scripts/ops/m44_legacy_edge_source/iberfit-catalog-admin-prod-20261231/deno.json';
 if(f.kind==='archived_exact'&&slug==='iberfit-webauthn-v1'&&f.bundle_path==='index.ts')return 'scripts/ops/m44_legacy_edge_source/iberfit-webauthn-v1-prod-20261231/index.ts';
 fail('SOURCE_KIND');
}
export function validateObservation(m,expected=loadInventory()){
 if(!fields(m,['schema','project_ref','observed_date_utc','repository_reference_sha','observation','functions'])||m.schema!==SCHEMA||m.project_ref!==REF||!hex(m.repository_reference_sha,40)||!/^\d{4}-\d{2}-\d{2}$/.test(m.observed_date_utc)||!Number.isFinite(Date.parse(m.observed_date_utc))||typeof m.observation!=='string'||!Array.isArray(m.functions)||m.functions.length!==expected.sources.length)fail('MANIFEST');
 const remaining=new Set(expected.sources.map(x=>x.slug));
 let observedFiles=0;
 for(const e of m.functions){
  if(!fields(e,['slug','version','status','verify_jwt','import_map','ezbr_sha256','policy','files','missing_reported_files'])||!remaining.delete(e.slug)||!Number.isSafeInteger(e.version)||e.version<1||e.status!=='ACTIVE'||typeof e.verify_jwt!=='boolean'||typeof e.import_map!=='boolean'||!hex(e.ezbr_sha256,64)||!Array.isArray(e.files)||!e.files.length||!Array.isArray(e.missing_reported_files))fail('FUNCTION');
  const policy=e.slug==='iberfit-client-onboarding-v1'?'historical_not_deploy':retired.has(e.slug)?'retired_not_reactivate':'recovery_evidence_only';
  if(e.policy!==policy)fail('POLICY');
  const seen=new Set();
  for(const f of e.files){
   if(!fields(f,['bundle_path','repository_path','kind','sha256','git_blob_sha1'])||!safePath(f.bundle_path)||!safePath(f.repository_path)||seen.has(f.bundle_path)||!hex(f.sha256,64)||!hex(f.git_blob_sha1,40)||f.repository_path!==expectedPath(e.slug,f))fail('FILE');
   if(e.slug==='iberfit-client-onboarding-v1'&&f.kind!=='historical')fail('HISTORICAL_BOUNDARY');
   seen.add(f.bundle_path);
  }
  if(!seen.has('index.ts'))fail('ENTRYPOINT_MISSING');
  observedFiles+=seen.size;
  const missing=e.import_map&&!seen.has('deno.json')?['deno.json']:[];
  if(JSON.stringify(missing)!==JSON.stringify(e.missing_reported_files))fail('MISSING_FILE_DECLARATION');
 }
 if(remaining.size)fail('FUNCTION_MISSING');
 // Fixed observation; changing the source-file count requires a new reviewed capture.
 if(observedFiles!==39)fail('OBSERVED_FILE_COUNT');
 return m;
}
export function verifyObservedFiles(m,root=ROOT,expected=loadInventory()){
 validateObservation(m,expected);
 const real=fs.realpathSync(root);let files=0;
 for(const e of m.functions)for(const f of e.files){
  const p=path.resolve(real,f.repository_path);
  if(!p.startsWith(real+path.sep))fail('PATH');
  const b=readObservedFile(p);
  if(digest(b)!==f.sha256)fail('FILE_DRIFT');
  if(gitBlobIdentity(b)!==f.git_blob_sha1)fail('FILE_DRIFT');
  if(/(?:eyJ[a-zA-Z0-9_-]{70,}|sb_secret_[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/.test(b.toString('utf8')))fail('SECRET_PATTERN');
  files++;
 }
 const incomplete=m.functions.filter(f=>f.missing_reported_files.length).length;
 return Object.freeze({functionsObserved:m.functions.length,reportedFilesVerified:files,functionsWithReportedImportMapMissing:incomplete,
  declaredImportMapsComplete:incomplete===0,sourceObservationVerified:true,bundleRebuildVerified:false,runtimeRecoveryVerified:false,platformRecoveryVerified:false});
}
export function compareCurrentMetadata(m,live,expected=loadInventory()){
 validateObservation(m,expected);
 if(live?.project_ref!==REF||!Array.isArray(live.functions))fail('LIVE_PROVENANCE');
 const baselines=new Map(m.functions.map(e=>[e.slug,e])),seen=new Set();let drift=0;
 for(const x of live.functions){
  if(!x||typeof x.slug!=='string'||seen.has(x.slug)||!Number.isSafeInteger(x.version)||x.version<1||typeof x.status!=='string'||typeof x.verify_jwt!=='boolean'||typeof x.import_map!=='boolean'||!hex(x.ezbr_sha256,64))fail('LIVE_INVALID');
  seen.add(x.slug);
  const b=baselines.get(x.slug);
  if(!b||['version','status','verify_jwt','import_map','ezbr_sha256'].some(k=>x[k]!==b[k]))drift++;
 }
 for(const slug of baselines.keys())if(!seen.has(slug))drift++;
 return Object.freeze({metadataMatches:drift===0,mismatchCount:drift,platformRecoveryVerified:false});
}
export function loadObservation(root=ROOT){return JSON.parse(fs.readFileSync(path.join(root,MANIFEST),'utf8'));}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const m=loadObservation();const result=verifyObservedFiles(m);console.log('M44_EDGE_SOURCE_OBSERVATION '+JSON.stringify(result));}
 catch{console.error('M44_EDGE_LIVE_SOURCE_VALIDATION_FAILED');process.exitCode=1;}
}
