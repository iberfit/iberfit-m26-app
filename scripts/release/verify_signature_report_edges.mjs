// Exact SIGNATURE report-only preactivation. No SQL, Auth, or generic backend allowance.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {gitBlob} from '../ops/gx350_edge_scope.mjs';
import {ultimatePackages} from '../ops/ultimate360-report-scope.mjs';
import {verifyUltimateScope} from './verify_ultimate360_report_scope.mjs';
import {BRAND2027_CANDIDATE,BRAND2027_PREVIOUS,brand2027Packages} from '../ops/brand2027-report-scope.mjs';
export const CANDIDATE='3b0c627376261e5d72dc81008d8ed244763093ae',PREVIOUS='6f85d1f5a936d73104d594fbae207106d58a8001',REHEARSAL='d4b3f3726c8e9c4036a31fa8eece188c42381f82';
export const PROD='pjhmrhejsoofmouedavw',QA='gjztkdwfmunnzhtvxrsu';
export const REHEARSAL_RUN=47453403063;
export const BRAND2027_REHEARSAL=Object.freeze({
 sha:'8bb4d9771da3523328c227d0f5e53667d755185e',run:47481450197,branch:'ops/brand2027-report-edge-recovery-20261205',
 name:'IBERFIT 2027 isolated report Edge rollback',artifactId:15916253144,
 artifactDigest:'sha256:eb42af08c4da079d492eba41c2fd8cd45350b63026b87c42bc8e56137d9b175c',
 artifactName:'brand2027-report-edge-recovery-47481450197',
});
const BRAND2027_ANDROID_VERSION_PATH='native/android-host/phone-app/build.gradle.kts';
const BRAND2027_OPS=new Set([BRAND2027_ANDROID_VERSION_PATH,"scripts/remote-gates/m43-qa-retained-history-v6.json","scripts/remote-gates/m43-qa-fixture-safety.mjs","tests/m26_universal_m43_qa_retention_v6.test.mjs","tests/m26_m43_qa_retention_u92_v2.test.mjs","tests/m26_universal_m43_qa_retention_v3.test.mjs",".github/workflows/qa-real-write-cert.yml","scripts/ci/canary_policy_gate.mjs","tests/m26_android_production_release_monotonic.test.mjs","tests/m26_rc59_2_historical_device_acquisition.test.mjs","scripts/release/verify_signature_report_edges.mjs","scripts/release/verify_backend_preactivated.mjs","scripts/ops/signature-report-prod-activation.mjs","tests/signature_report_release.test.mjs","scripts/ops/brand2027-report-scope.mjs","scripts/ops/brand2027-report-edge-recovery.json","docs/product/IBERFIT_ISOTIPO_OFICIAL_2027_TRANSICION.md"]);
const BRAND2027_REHEARSED_BLOBS=Object.freeze({"scripts/ops/brand2027-report-scope.mjs":"cd2b0f4c9da478f97f09629c0b3b812fc1ba7f82","scripts/ops/brand2027-report-edge-recovery.json":"befc1f8bf21e4f6cda8cb398caff27ba7a20ff9e"});
const SHA=/^[a-f0-9]{40}$/u,DIGEST=/^[a-f0-9]{64}$/u;
const OPS=new Set([".github/workflows/signature-report-edge-recovery.yml","scripts/ops/signature-report-edge-recovery.json","scripts/ops/signature-report-edge-recovery.mjs","scripts/ops/signature-report-edge-live/iberfit-evolution-report-emission-v1/report-trend-contract.js","scripts/release/verify_frontend_only_promotion.mjs","scripts/release/verify_backend_preactivated.mjs",".github/workflows/production-promote.yml",".github/workflows/m44-encrypted-disaster-recovery.yml",".github/workflows/qa-real-write-cert.yml",".github/workflows/daily-use-visual-evidence.yml",".github/workflows/connected360-android-native-qa.yml",".github/workflows/m44-wip-report-quality.yml","scripts/release/verify_signature_report_edges.mjs","scripts/ops/signature-report-prod-activation.mjs",".github/workflows/signature-report-prod-activation.yml","tests/signature_report_release.test.mjs",".github/workflows/authenticated-client-interaction.yml",".github/workflows/admin-interaction-matrix.yml","src/m26/app/application.js","src/m26/production-state.js","src/m26/domain/qa-coach-archive-compact.js","tests/m26_qa_coach_archive_compact.test.mjs","qa/coach-webauthn-recurring/coach-webauthn-recurring.spec.mjs","public/m26/sw.js","tests/m26_p0_free_qa_body_envelope_compact.test.mjs","scripts/verify_production_surface.mjs","tests/m26_production_surface_verifier.test.mjs"]);
export const EDGE_PATHS=Object.freeze(["supabase/functions/iberfit-evolution-report-emission-v1/norte-signature.js","supabase/functions/iberfit-evolution-report-emission-v1/pdf-renderer.js","supabase/functions/iberfit-iri-report-emission-v1/index.ts","supabase/functions/iberfit-iri-report-emission-v1/layout-budget.js","supabase/functions/iberfit-iri-report-emission-v1/lossless-png.js","supabase/functions/iberfit-iri-report-emission-v1/norte-signature.js","supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-client-area-ratings.js","supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-report-measurements.js"]);
const SLUGS=Object.freeze(['iberfit-iri-report-emission-v1','iberfit-evolution-report-emission-v1']);
const fail=c=>{throw Error('SIGNATURE_REPORT_RELEASE_'+c)};
const git=args=>execFileSync('/usr/bin/git',args,{stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024});
const lines=bytes=>bytes.toString('utf8').trim().split(/\r?\n/u).filter(Boolean);
const diff=(a,b)=>lines(git(['diff','--name-only','--no-renames',a,b]));
export function validateSignatureMarker(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.brand2027ReportEdgeActivation!==undefined&&(m.brand2027ReportEdgeActivation!==true||m.signatureReportEdgeActivation!==true))fail('MARKER');
 if(m?.signatureReportEdgeActivation!==true)return false;
 if(m.schema!=='iberfit.production.release.v1'||m.promote!==true||m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl'||m.sourceBranch!=='canary/rc74-4'||m.frontendOnly!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||m.sourceSha!==sourceSha||!SHA.test(sourceSha||'')||sourceSha===PREVIOUS||m.expectedPreviousLiveSha!==PREVIOUS||expectedPreviousLiveSha!==PREVIOUS||m.gx350BackendActivation===true||m.postGx350StableFrontend===true||m.postGx350Continuation===true)fail('MARKER');
 return true;
}
export function verifyExactPaths(backend,operational){
 if(!Array.isArray(backend)||backend.length!==EDGE_PATHS.length||new Set(backend).size!==backend.length||backend.some(p=>!EDGE_PATHS.includes(p)))fail('BACKEND_SCOPE');
 if(!Array.isArray(operational)||operational.some(p=>!OPS.has(p)))fail('SOURCE_DRIFT');
 return true;
}
// A single native version increment is permitted; no other Gradle byte may change.
export function verifyBrand2027AndroidVersion(original,current){
 if(typeof original!=='string'||typeof current!=='string'||original.split('versionCode = 265905').length!==2||original.split('versionName = "26.59.5-phone"').length!==2)fail('BRAND2027_ANDROID_BASE');
 const expected=original.replace('versionCode = 265905','versionCode = 265906').replace('versionName = "26.59.5-phone"','versionName = "26.59.6-phone"');
 if(current!==expected)fail('BRAND2027_ANDROID_VERSION_DRIFT');
 return true;
}
export function verifyBrand2027ExactPaths(backend,operational){
 if(!Array.isArray(backend)||backend.length!==EDGE_PATHS.length||new Set(backend).size!==backend.length||backend.some(p=>!EDGE_PATHS.includes(p)))fail('BACKEND_SCOPE');
 if(!Array.isArray(operational)||operational.some(p=>!BRAND2027_OPS.has(p)))fail('BRAND2027_SOURCE_DRIFT');
 return true;
}
export function assertBrand2027Rehearsal(run,jobs,artifacts){
 const e=BRAND2027_REHEARSAL;
 if(run?.id!==e.run||run.head_sha!==e.sha||run.head_branch!==e.branch||run.name!==e.name||run.event!=='push'||run.status!=='completed'||run.conclusion!=='success')fail('BRAND2027_REHEARSAL');
 if(!Array.isArray(jobs?.jobs)||!jobs.jobs.some(x=>x.name==='static'&&x.conclusion==='success')||!jobs.jobs.some(x=>x.name==='isolated-qa'&&x.conclusion==='success'&&x.steps?.some(s=>s.name==='Rehearse exact old and new packages in disposable QA aliases'&&s.conclusion==='success')&&x.steps?.some(s=>s.name==='Clean only verified run-specific aliases'&&s.conclusion==='success')))fail('BRAND2027_REHEARSAL_JOBS');
 if(!Array.isArray(artifacts?.artifacts)||!artifacts.artifacts.some(x=>x.id===e.artifactId&&x.name===e.artifactName&&x.digest===e.artifactDigest&&x.expired===false))fail('BRAND2027_REHEARSAL_ARTIFACT');
 return true;
}
// First successfully published 2027 report Edge+Pages source, independently
// observed in production and attested by promotion run 47568087351.
// Continuation never authorizes report deployment or any backend mutation.
export const BRAND2027_LIVE_BASE='37de4412974c4b47c1c111ffa6a39c199a9464b4';
const PROTECTED_PREFIXES=['supabase/','backend/','scripts/auth/','security/'];
export function validateBrand2027Continuation(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.brand2027ReportContinuation===undefined)return false;
 if(m.brand2027ReportContinuation!==true||m.schema!=='iberfit.production.release.v1'||m.promote!==true||
 m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl'||m.sourceBranch!=='canary/rc74-4'||
 m.frontendOnly!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||
 !SHA.test(sourceSha||'')||!SHA.test(expectedPreviousLiveSha||'')||m.sourceSha!==sourceSha||
 m.expectedPreviousLiveSha!==expectedPreviousLiveSha||sourceSha===expectedPreviousLiveSha||
 ['signatureReportEdgeActivation','brand2027ReportEdgeActivation','gx350BackendActivation','postGx350StableFrontend','postGx350Continuation'].some(k=>m[k]!==undefined&&m[k]!==false))fail('BRAND2027_CONTINUATION_MARKER');
 return true;
}
export function verifyBrand2027ContinuationProtectedDelta(paths){
 if(!Array.isArray(paths)||paths.some(p=>typeof p!=='string'||PROTECTED_PREFIXES.some(prefix=>p.startsWith(prefix))))fail('BRAND2027_CONTINUATION_BACKEND_DRIFT');
 return true;
}
export function verifySignatureReportScope({sourceSha,expectedPreviousLiveSha}={}){
 const m=JSON.parse(readFileSync('.iberfit/production-release.json','utf8'));
 const ultimate=verifyUltimateScope(m,{sourceSha,expectedPreviousLiveSha});
 if(ultimate)return ultimate;
 if(validateBrand2027Continuation(m,{sourceSha,expectedPreviousLiveSha})){
  // The exact live predecessor and candidate must descend from the certified
  // 2027 backend baseline. No net protected-file changes in either tree.
  git(['merge-base','--is-ancestor',BRAND2027_LIVE_BASE,expectedPreviousLiveSha]);
  git(['merge-base','--is-ancestor',expectedPreviousLiveSha,sourceSha]);
  verifyBrand2027ContinuationProtectedDelta(diff(BRAND2027_LIVE_BASE,expectedPreviousLiveSha));
  verifyBrand2027ContinuationProtectedDelta(diff(BRAND2027_LIVE_BASE,sourceSha));
  // Attest the already live report packages via verifySignatureReportLive.
  // Empty path exemption and separate marker: no report activation run.
  brand2027Packages();
  return Object.freeze({paths:Object.freeze([]),sourceSha,brand2027:true,continuation:true,backendMutationsAuthorized:false});
 }
 if(!validateSignatureMarker(m,{sourceSha,expectedPreviousLiveSha}))return null;
 if(m.brand2027ReportEdgeActivation===true){
  if(PREVIOUS!==BRAND2027_PREVIOUS)fail('BRAND2027_PREVIOUS');
  git(['merge-base','--is-ancestor',PREVIOUS,BRAND2027_CANDIDATE]);
  git(['merge-base','--is-ancestor',BRAND2027_CANDIDATE,sourceSha]);
  const backend=diff(PREVIOUS,sourceSha).filter(p=>/^(supabase\/|backend\/|scripts\/auth\/|security\/)/u.test(p));
  const operational=diff(BRAND2027_CANDIDATE,sourceSha);
  verifyBrand2027ExactPaths(backend,operational);
  if(operational.includes(BRAND2027_ANDROID_VERSION_PATH))verifyBrand2027AndroidVersion(git(['show',BRAND2027_CANDIDATE+':'+BRAND2027_ANDROID_VERSION_PATH]).toString('utf8'),git(['show',sourceSha+':'+BRAND2027_ANDROID_VERSION_PATH]).toString('utf8'));
  for(const p of backend)if(git(['rev-parse',sourceSha+':'+p]).toString().trim()!==git(['rev-parse',BRAND2027_CANDIDATE+':'+p]).toString().trim())fail('BRAND2027_EDGE_BLOB_DRIFT');
  for(const [p,h] of Object.entries(BRAND2027_REHEARSED_BLOBS))if(git(['rev-parse',sourceSha+':'+p]).toString().trim()!==h)fail('BRAND2027_REHEARSED_SOURCE_DRIFT');
  brand2027Packages();
  return Object.freeze({paths:EDGE_PATHS,sourceSha,brand2027:true,backendMutationsAuthorized:false});
 }
 git(['merge-base','--is-ancestor',PREVIOUS,CANDIDATE]);
 git(['merge-base','--is-ancestor',CANDIDATE,sourceSha]);
 git(['merge-base','--is-ancestor',REHEARSAL,sourceSha]);
 const backend=diff(PREVIOUS,sourceSha).filter(p=>/^(supabase\/|backend\/|scripts\/auth\/|security\/)/u.test(p));
 verifyExactPaths(backend,diff(CANDIDATE,sourceSha));
 for(const p of backend)if(git(['rev-parse',sourceSha+':'+p]).toString().trim()!==git(['rev-parse',CANDIDATE+':'+p]).toString().trim())fail('EDGE_BLOB_DRIFT');
 return Object.freeze({paths:EDGE_PATHS,sourceSha,backendMutationsAuthorized:false});
}
export function reportPackages({brand2027=false,ultimate360=false}={}){
 if(typeof ultimate360!=='boolean'||ultimate360&&brand2027)fail('ULTIMATE_MODE');
 if(ultimate360)return ultimatePackages();
 if(brand2027===true)return brand2027Packages();
 if(brand2027!==false)fail('BRAND2027_MODE');
 const m=JSON.parse(git(['show',REHEARSAL+':scripts/ops/signature-report-edge-recovery.json']).toString('utf8'));
 if(m.schema!=='iberfit.signature.edge-recovery.v1'||m.candidate!==CANDIDATE||m.productionProject!==PROD||m.qaProject!==QA||m.productionWritesAuthorized!==false||m.functions.length!==2)fail('RECOVERY_MANIFEST');
 return m.functions.map((f,i)=>{
  if(f.slug!==SLUGS[i]||f.verifyJwt!==(i===1)||f.version!==(i===0?6:4)||!DIGEST.test(f.digest))fail('RECOVERY_SCOPE');
  const prefix='supabase/functions/'+f.slug+'/';
  const paths=lines(git(['ls-tree','-r','--name-only',CANDIDATE,'--',prefix])).map(p=>p.slice(prefix.length));
  const packageFiles=(kind,names)=>names.map(name=>{
   if(!/^[a-zA-Z0-9._/-]+$/u.test(name)||name.startsWith('/')||name.split('/').includes('..'))fail('FILE_PATH');
   let bytes=kind==='prior'&&name===f.liveOverride?git(['show',REHEARSAL+':scripts/ops/signature-report-edge-live/'+f.slug+'/'+name]):git(['show',(kind==='prior'?m.baseline:CANDIDATE)+':'+prefix+name]);
   if(kind==='candidate'&&i===1&&name==='report-trend-contract.js'){
    if(bytes.toString('utf8')!=="// Repository adapter. The deployment stage materializes the canonical source here.\nexport * from '../../../src/m26/workflows/report-trend-contract.js';\n")fail('ADAPTER_DRIFT');
    bytes=git(['show',CANDIDATE+':src/m26/workflows/report-trend-contract.js']);
   }
   if(!bytes.length||bytes.length>2*1024*1024)fail('FILE_SIZE');
   return {name,bytes,blob:gitBlob(bytes)};
  });
  return {...f,prior:packageFiles('prior',f.oldFiles),candidate:packageFiles('candidate',paths)};
 });
}
export function listRows(raw){
 const rows=Array.isArray(raw)?raw:raw?.functions;
 if(!Array.isArray(rows)||new Set(rows.map(x=>x.slug)).size!==rows.length)fail('LIVE_LIST');
 return rows;
}
function metadata(raw,f){
 const x=listRows(raw).find(x=>x.slug===f.slug);
 const entry=String(x?.entrypoint_path||'').replace(/^file:\/\//u,'');
 if(!x||x.status!=='ACTIVE'||x.verify_jwt!==f.verifyJwt||typeof x.id!=='string'||!Number.isSafeInteger(x.version)||x.version<f.version||!DIGEST.test(x.ezbr_sha256||'')||!entry.startsWith('/')||!entry.endsWith('/index.ts')||entry.includes('/../')||entry.includes('/./'))fail('LIVE_METADATA_'+f.slug);
 const root=entry.slice(0,-'index.ts'.length);
 const map=String(x.import_map_path||'').replace(/^file:\/\//u,'');
 if(f.verifyJwt?(x.import_map!==true||map!==root+'deno.json'):(x.import_map===true||Boolean(map)))fail('LIVE_IMPORT_MAP_'+f.slug);
 return Object.freeze({slug:x.slug,id:x.id,version:x.version,digest:x.ezbr_sha256,jwt:x.verify_jwt,entry,map});
}
export function matchesPackage(files,expected,entry,slug){
 if(!Array.isArray(files)||files.length!==expected.length||!expected.length)return false;
 const root=entry.slice(0,-'index.ts'.length),parts=root.split('/').filter(Boolean);
 const prefixes=['',slug+'/','supabase/functions/'+slug+'/',root,'file://'+root,...parts.map((_,i)=>parts.slice(i).join('/')+'/')];
 for(const pre of new Set(prefixes)){
  const names=new Set();let match=true;
  for(const f of files){
   if(typeof f.name!=='string'||!f.name.startsWith(pre)){match=false;break}
   const name=f.name.slice(pre.length),e=expected.find(x=>x.name===name);
   if(!e||names.has(name)||gitBlob(f.bytes)!==e.blob){match=false;break}
   names.add(name);
  }
  if(match&&names.size===expected.length)return true;
 }
 return false;
}
export async function management(project,path,token,body){
 if(![PROD,QA].includes(project)||typeof token!=='string'||token.length<16||!(path==='/functions'||path==='/database/query/read-only'||/^\/functions\/iberfit-(iri|evolution)-report-emission-v1\/body$/u.test(path)))fail('MANAGEMENT_SCOPE');
 if(body!==undefined&&path!=='/database/query/read-only')fail('MANAGEMENT_WRITE');
 const res=await fetch('https://api.supabase.com/v1/projects/'+project+path,{method:body===undefined?'GET':'POST',redirect:'error',headers:{Authorization:'Bearer '+token,Accept:path.endsWith('/body')?'multipart/form-data':'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)});
 if(!res.ok){await res.body?.cancel();fail('MANAGEMENT_HTTP_'+res.status)}
 if(!path.endsWith('/body'))return res.json();
 if(!/^multipart\/form-data\s*;/iu.test(res.headers.get('content-type')||''))fail('BODY_TYPE');
 const form=await res.formData(),files=[];let meta=0;
 for(const [,v] of form){
  if(typeof v==='string'){if(++meta>1)fail('BODY_METADATA');const obj=JSON.parse(v);if(!obj||typeof obj!=='object'||Array.isArray(obj))fail('BODY_METADATA')}
  else{if(typeof v.name!=='string'||v.size>2*1024*1024||files.length>=40)fail('BODY_SIZE');files.push({name:v.name,bytes:Buffer.from(await v.arrayBuffer())})}
 }
 return files;
}
export async function reconcileReport(f,raw,token){
 const before=metadata(raw,f);
 const files=await management(PROD,'/functions/'+f.slug+'/body',token);
 const after=metadata(await management(PROD,'/functions',token),f);
 if(JSON.stringify(before)!==JSON.stringify(after))fail('CONCURRENT_EDGE_CHANGE');
 if(matchesPackage(files,f.candidate,before.entry,f.slug)&&before.version>f.version)return {...after,state:'candidate',files:files.length};
 if(matchesPackage(files,f.prior,before.entry,f.slug)&&before.version===f.version&&before.digest===f.digest)return {...after,state:'prior',files:files.length};
 fail('UNKNOWN_LIVE_PACKAGE_'+f.slug);
}
export function verifyInvite(raw){
 const invite=listRows(raw).find(x=>x.slug==='iberfit-admin-client-invite-v1');
 if(!invite||invite.status!=='ACTIVE'||invite.verify_jwt!==false||invite.version!==12||invite.ezbr_sha256!=='3a39e29e5e484fc72a3331b68062a7864412f19aa527e0b063ba3fb151691520')fail('INVITE_DRIFT');
 return true;
}
const proofs=new WeakSet();
export async function verifySignatureReportLive(raw,token,{brand2027=false,ultimate360=false}={}){
 verifyInvite(raw);const packages=reportPackages({brand2027,ultimate360}),snapshots=[];
 for(const f of packages){const p=await reconcileReport(f,raw,token);if(p.state!=='candidate')fail('NOT_ACTIVATED_'+f.slug);snapshots.push(Object.freeze(p))}
 const proof=Object.freeze({snapshots:Object.freeze(snapshots),brand2027,ultimate360});
 proofs.add(proof);assertSignatureReportLiveProof(await management(PROD,'/functions',token),proof);
 return proof;
}
export function assertSignatureReportLiveProof(raw,proof){
 if(!proofs.has(proof)||proof.snapshots.length!==2)fail('LIVE_PROOF_REQUIRED');
 verifyInvite(raw);
 for(const f of reportPackages({brand2027:proof.brand2027,ultimate360:proof.ultimate360})){
  const p=proof.snapshots.find(x=>x.slug===f.slug);if(!p||p.state!=='candidate'||p.files!==f.candidate.length)fail('LIVE_PROOF_SHAPE');
  const {state,files,...meta}=p;
  if(JSON.stringify(metadata(raw,f))!==JSON.stringify(meta))fail('LIVE_PROOF_DRIFT');
 }
 return true;
}

export async function verifyUltimateQaPackages(token){
 const rows=await management(QA,'/functions',token),packages=ultimatePackages();
 for(const f of packages){
  const before=metadata(rows,f),files=await management(QA,'/functions/'+f.slug+'/body',token);
  const after=metadata(await management(QA,'/functions',token),f);
  if(JSON.stringify(before)!==JSON.stringify(after)||!matchesPackage(files,f.candidate,before.entry,f.slug))fail('ULTIMATE_QA_PACKAGE_DRIFT_'+f.slug);
 }
 return true;
}
