// ULTIMATE 360 independent exact report-only scope. No generic backend exception.
import {execFileSync} from 'node:child_process';
import {verifyAccountReleaseScope} from './verify_account_lifecycle_scope.mjs';
import {ultimatePackages,CANDIDATE,PREVIOUS,ULTIMATE_REHEARSAL_SHA} from '../ops/ultimate360-report-scope.mjs';
export {PREVIOUS as ULTIMATE_PREVIOUS};
export const ULTIMATE_REHEARSAL=Object.freeze({
 sha:ULTIMATE_REHEARSAL_SHA,run:49309638780,branch:'ops/ultimate360-report-edge-recovery-20261214',
 name:'IBERFIT ULTIMATE 360 isolated report Edge rollback',artifactId:16764129341,
 artifactDigest:'sha256:a8fcb91041c8192935c2b5dec98435481dfdcab73fca321bf41f4d34d72e98c4',
 artifactName:'ultimate360-report-edge-recovery-49309638780'
});
export const ULTIMATE_EDGE_PATHS=Object.freeze([
 'supabase/functions/iberfit-iri-report-emission-v1/index.ts',
 'supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-first-session.js',
 'supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-report-measurements.js',
 'supabase/functions/iberfit-evolution-report-emission-v1/pdf-renderer.js'
]);
const CONTRACT='src/m26/workflows/report-trend-contract.js';
const OPS=new Set(["scripts/release/verify_signature_report_edges.mjs","scripts/ops/signature-report-prod-activation.mjs","scripts/release/verify_backend_preactivated.mjs","tests/signature_report_release.test.mjs",".github/workflows/m44-encrypted-disaster-recovery.yml",".github/workflows/connected360-android-native-qa.yml","scripts/release/verify_ultimate360_report_scope.mjs","scripts/ops/ultimate360-report-scope.mjs",".github/workflows/qa-real-write-cert.yml",".github/workflows/daily-use-visual-evidence.yml",".github/workflows/authenticated-client-interaction.yml",".github/workflows/admin-interaction-matrix.yml"]);
const fail=c=>{throw Error('SIGNATURE_REPORT_RELEASE_ULTIMATE_'+c)};
const git=args=>execFileSync('/usr/bin/git',args,{stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024});
const diff=(a,b)=>git(['diff','--name-only','--no-renames',a,b]).toString().trim().split(/\r?\n/u).filter(Boolean);
export function validateUltimateMarker(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.ultimate360ReportEdgeActivation===undefined)return false;
 if(m.ultimate360ReportEdgeActivation!==true||m.signatureReportEdgeActivation!==true||m.schema!=='iberfit.production.release.v1'||m.promote!==true||m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl'||m.sourceBranch!=='canary/rc74-4'||m.frontendOnly!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||m.sourceSha!==sourceSha||!/^[a-f0-9]{40}$/u.test(sourceSha||'')||sourceSha===PREVIOUS||m.expectedPreviousLiveSha!==PREVIOUS||expectedPreviousLiveSha!==PREVIOUS||['brand2027ReportEdgeActivation','brand2027ReportContinuation','gx350BackendActivation','postGx350StableFrontend','postGx350Continuation','ultimate360ReportContinuation'].some(k=>m[k]!==undefined&&m[k]!==false))fail('MARKER');
 return true;
}
export function verifyUltimatePaths(backend,operational){
 if(!Array.isArray(backend)||backend.length!==ULTIMATE_EDGE_PATHS.length||new Set(backend).size!==backend.length||backend.some(p=>!ULTIMATE_EDGE_PATHS.includes(p)))fail('BACKEND_SCOPE');
 if(!Array.isArray(operational)||operational.some(p=>!OPS.has(p)))fail('SOURCE_DRIFT');
 return true;
}
// Exact published ULTIMATE source, attested by production promotion run 49341313621.
// A Pages continuation may read the already activated report packages, never deploy them.
export const ULTIMATE_LIVE_BASE='e68cde8d629111b28e17d236ed2442854cdadbda';
const SHA=/^[a-f0-9]{40}$/u;
const CONTINUATION_CONFLICTS=Object.freeze(['signatureReportEdgeActivation','ultimate360ReportEdgeActivation','brand2027ReportEdgeActivation','brand2027ReportContinuation','gx350BackendActivation','postGx350StableFrontend','postGx350Continuation']);
export function validateUltimateContinuation(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.ultimate360ReportContinuation===undefined)return false;
 if(m.ultimate360ReportContinuation!==true||m.schema!=='iberfit.production.release.v1'||m.promote!==true||
  m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl'||m.sourceBranch!=='canary/rc74-4'||
  m.frontendOnly!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||
  !SHA.test(sourceSha||'')||!SHA.test(expectedPreviousLiveSha||'')||sourceSha===expectedPreviousLiveSha||
  sourceSha!==m.sourceSha||expectedPreviousLiveSha!==m.expectedPreviousLiveSha||
  CONTINUATION_CONFLICTS.some(k=>m[k]!==undefined&&m[k]!==false))fail('CONTINUATION_MARKER');
 return true;
}
export function verifyUltimateContinuationProtectedDelta(paths){
 if(!Array.isArray(paths)||paths.some(p=>typeof p!=='string'||!p||p===CONTRACT||
  /^(?:supabase|backend|scripts\/auth|security)(?:\/|$)/u.test(p)))fail('CONTINUATION_BACKEND_DRIFT');
 return true;
}
// CPI74: one reviewed Pages-only continuation, not a new backend lane.
export const CL360_DORMANT_PREVIOUS='70754f59c19ce273a42e3255ee55991411a09915';
export const CL360_DORMANT_REVIEWED='146fabae6a55b27f0f8b8aed906080b9cdde57d7';
export const CL360_DORMANT_BLOBS=Object.freeze({
 'supabase/config.toml':'d74439e3c1df0d70d1f446ed0363fdcbee3fd0ee',
 'supabase/functions/iberfit-native-binding-v1/authorized-rpc.mjs':'6f4d2c2e4417bea6e7b7c0473b1a36301514ed2a',
 'supabase/functions/iberfit-native-binding-v1/handler.mjs':'d923453047a554ae7ee0801a644c935f3ca5aff5',
 'supabase/functions/iberfit-native-binding-v1/index.ts':'9fa989d5fdd77e0308660bcb0878b258140b10c0',
 'supabase/functions/iberfit-native-binding-v1/issuer.mjs':'15c5e76abe38fb2215422e5d60dbd1c003fc6ccb',
});
const CL360_DORMANT_OPERATIONAL=new Set([
 'scripts/release/verify_ultimate360_report_scope.mjs',
 'tests/signature_report_release.test.mjs',
]);
export function verifyCl360DormantSource({sourceSha,expectedPreviousLiveSha,paths,operational,blobAtSource}={}){
 if(!SHA.test(sourceSha||'')||sourceSha===expectedPreviousLiveSha||
  expectedPreviousLiveSha!==CL360_DORMANT_PREVIOUS||
  !Array.isArray(paths)||new Set(paths).size!==paths.length||
  !Array.isArray(operational)||new Set(operational).size!==operational.length||
  operational.some(p=>!CL360_DORMANT_OPERATIONAL.has(p))||typeof blobAtSource!=='function')fail('CL360_DORMANT_SCOPE');
 const allowed=Object.keys(CL360_DORMANT_BLOBS);
 if(allowed.some(p=>!paths.includes(p)||blobAtSource(sourceSha,p)!==CL360_DORMANT_BLOBS[p]))fail('CL360_DORMANT_BLOB_DRIFT');
 // Every other protected path (including the report contract) is still denied.
 verifyUltimateContinuationProtectedDelta(paths.filter(p=>!Object.hasOwn(CL360_DORMANT_BLOBS,p)));
 return Object.freeze(allowed);
}

// Wear production preparation: exact inert source only; no Edge deployment.
export const WEAR_DORMANT_PREVIOUS='2f5152855bd4ffc98173535ebb24b09308d175cc';
export const WEAR_DORMANT_REVIEWED='40c4ca25efc894f78d09fb5fdeb5ba2fc2ffc843';
// Exact reviewed frontend performance patch; backend pins and live predecessor remain unchanged.
export const WEAR_COACH_PERFORMANCE_BLOBS=Object.freeze({
  "src/m26/modules/domain-selectors.js": "fe42863f5dc23a01d6ee0f56ef5950c34abc03ae",
  "src/m26/rc39/view-model.js": "93889ec30ef60f5373952cf7291aa4fd6bf10d9f",
  "tests/coach_route_history_cost.test.mjs": "f7b15ac94df176967fcdd6b80ed2dcb2aaecda67"
});
export function verifyWearReviewedContinuation(paths,blobAtSource){
 if(!Array.isArray(paths)||new Set(paths).size!==paths.length||typeof blobAtSource!=='function')fail('WEAR_DORMANT_SOURCE_DRIFT');
 const required=Object.keys(WEAR_COACH_PERFORMANCE_BLOBS);
 if(paths.some(p=>!CL360_DORMANT_OPERATIONAL.has(p)&&!Object.hasOwn(WEAR_COACH_PERFORMANCE_BLOBS,p)))fail('WEAR_DORMANT_SOURCE_DRIFT');
 if(required.some(p=>!paths.includes(p)||blobAtSource(p)!==WEAR_COACH_PERFORMANCE_BLOBS[p]))fail('WEAR_COACH_PERFORMANCE_BLOB_DRIFT');
 return true;
}
export const WEAR_DORMANT_BLOBS=Object.freeze({
 ...CL360_DORMANT_BLOBS,
 'supabase/functions/iberfit-native-binding-v1/authorized-rpc.mjs':'6881881d58330005e512e93722126e58a92e6619',
 'supabase/functions/iberfit-native-binding-v1/handler.mjs':'9dd8b61b30df116ff33bf64a67f8a55e24b92432',
 'supabase/functions/iberfit-native-binding-v1/index.ts':'eaef9f6ee53a8211b03536ca4c8fe5e7a24e0415',
 'supabase/functions/iberfit-native-binding-v1/issuer.mjs':'3845310cf9eea1ac88fadfa4f5afa951bd7d0154',
 'supabase/functions/iberfit-native-binding-v1/scope-rpc.mjs':'274cc6b864d519be90499932c033982c643cc04e',
});
export function verifyWearDormantDelta(paths,pins,blobAtSource){
 if(!Array.isArray(paths)||new Set(paths).size!==paths.length||typeof blobAtSource!=='function')fail('WEAR_DORMANT_SCOPE');
 const allowed=Object.keys(pins);
 if(allowed.some(p=>!paths.includes(p)||blobAtSource(p)!==pins[p]))fail('WEAR_DORMANT_BLOB_DRIFT');
 verifyUltimateContinuationProtectedDelta(paths.filter(p=>!Object.hasOwn(pins,p)));
 return Object.freeze(allowed);
}
export function verifyUltimateScope(m,ctx){
 const account=verifyAccountReleaseScope(m,ctx);
 if(account){ultimatePackages();return account;}
 if(m?.wear360DormantSource!==undefined&&(m.wear360DormantSource!==true||m.ultimate360ReportContinuation!==true||m.cl360QaDormantSource!==undefined||ctx?.expectedPreviousLiveSha!==WEAR_DORMANT_PREVIOUS))fail('WEAR_DORMANT_MARKER');
 if(m?.cl360QaDormantSource!==undefined&&(m.cl360QaDormantSource!==true||m.ultimate360ReportContinuation!==true||
  ctx?.expectedPreviousLiveSha!==CL360_DORMANT_PREVIOUS))fail('CL360_DORMANT_MARKER');
 if(validateUltimateContinuation(m,ctx)){
  const {sourceSha,expectedPreviousLiveSha}=ctx;
  git(['merge-base','--is-ancestor',CANDIDATE,ULTIMATE_LIVE_BASE]);
  git(['merge-base','--is-ancestor',ULTIMATE_REHEARSAL_SHA,ULTIMATE_LIVE_BASE]);
  git(['merge-base','--is-ancestor',ULTIMATE_LIVE_BASE,expectedPreviousLiveSha]);
  git(['merge-base','--is-ancestor',expectedPreviousLiveSha,sourceSha]);
  if(m.wear360DormantSource===true){
   verifyWearDormantDelta(diff(ULTIMATE_LIVE_BASE,expectedPreviousLiveSha),CL360_DORMANT_BLOBS,p=>git(['rev-parse',expectedPreviousLiveSha+':'+p]).toString().trim());
  }else verifyUltimateContinuationProtectedDelta(diff(ULTIMATE_LIVE_BASE,expectedPreviousLiveSha));
  const paths=diff(ULTIMATE_LIVE_BASE,sourceSha);
  let dormantPaths=Object.freeze([]);
  if(m.wear360DormantSource===true){
   git(['merge-base','--is-ancestor',WEAR_DORMANT_REVIEWED,sourceSha]);
   const operational=diff(WEAR_DORMANT_REVIEWED,sourceSha);
   verifyWearReviewedContinuation(operational,p=>git(['rev-parse',sourceSha+':'+p]).toString().trim());
   dormantPaths=verifyWearDormantDelta(paths,WEAR_DORMANT_BLOBS,p=>git(['rev-parse',sourceSha+':'+p]).toString().trim());
  }else if(m.cl360QaDormantSource===true){
   git(['merge-base','--is-ancestor',CL360_DORMANT_REVIEWED,sourceSha]);
   dormantPaths=verifyCl360DormantSource({sourceSha,expectedPreviousLiveSha,paths,
    operational:diff(CL360_DORMANT_REVIEWED,sourceSha),
    blobAtSource:(sha,path)=>git(['rev-parse',sha+':'+path]).toString().trim()});
  }else verifyUltimateContinuationProtectedDelta(paths);
  // The canonical report contract is materialized into the live Edge bundle.
  // Check its blob and the original report-package sources against the rehearsed candidate.
  for(const path of [...ULTIMATE_EDGE_PATHS,CONTRACT])
   if(git(['rev-parse',ULTIMATE_LIVE_BASE+':'+path]).toString().trim()!==git(['rev-parse',CANDIDATE+':'+path]).toString().trim())fail('CONTINUATION_BASE_BLOB_DRIFT');
  ultimatePackages();
  // Live report readback remains mandatory. Only the explicitly reviewed,
  // non-served QA source blobs may be excluded from the generic Pages scope.
  return Object.freeze({paths:dormantPaths,sourceSha,ultimate360:true,continuation:true,backendMutationsAuthorized:false});
 }
 if(!validateUltimateMarker(m,ctx))return null;
 const {sourceSha}=ctx;
 git(['merge-base','--is-ancestor',PREVIOUS,CANDIDATE]);
 git(['merge-base','--is-ancestor',CANDIDATE,sourceSha]);
 const backend=diff(PREVIOUS,sourceSha).filter(p=>/^(supabase\/|backend\/|scripts\/auth\/|security\/)/u.test(p));
 verifyUltimatePaths(backend,diff(CANDIDATE,sourceSha));
 for(const path of [...ULTIMATE_EDGE_PATHS,CONTRACT])if(git(['rev-parse',sourceSha+':'+path]).toString().trim()!==git(['rev-parse',CANDIDATE+':'+path]).toString().trim())fail('BLOB_DRIFT');
 // The isolated drill is retained in its immutable Git ancestry, not duplicated in the product tree.
 git(['merge-base','--is-ancestor',ULTIMATE_REHEARSAL_SHA,sourceSha]);
 ultimatePackages();
 return Object.freeze({paths:ULTIMATE_EDGE_PATHS,sourceSha,ultimate360:true,backendMutationsAuthorized:false});
}
export function assertUltimateRehearsal(run,jobs,artifacts){
 const e=ULTIMATE_REHEARSAL;
 if(run?.id!==e.run||run.head_sha!==e.sha||run.head_branch!==e.branch||run.name!==e.name||run.event!=='push'||run.status!=='completed'||run.conclusion!=='success')fail('REHEARSAL');
 if(!Array.isArray(jobs?.jobs)||!jobs.jobs.some(x=>x.name==='static'&&x.conclusion==='success')||!jobs.jobs.some(x=>x.name==='isolated-qa'&&x.conclusion==='success'&&x.steps?.some(s=>s.name==='Rehearse exact old and new packages in disposable QA aliases'&&s.conclusion==='success')&&x.steps?.some(s=>s.name==='Clean only verified run-specific aliases'&&s.conclusion==='success')))fail('REHEARSAL_JOBS');
 if(!Array.isArray(artifacts?.artifacts)||!artifacts.artifacts.some(x=>x.id===e.artifactId&&x.name===e.artifactName&&x.digest===e.artifactDigest&&x.expired===false))fail('REHEARSAL_ARTIFACT');
 return true;
}
