// Only the five independently certified account migrations may cross this boundary.
// No general Supabase permission, no historical data reconciliation, no Edge change.
import {execFileSync} from 'node:child_process';
export const ACCOUNT_PREVIOUS='a4dabe580040fa5c5fe5420e72fad24fa6c7cc76';
export const ACCOUNT_V5_PREVIOUS='6c0cdeeabcf0c53321a8fe1f4cdfcbda5b4a4231';
export const ACCOUNT_CERTIFIED='4e15b9229346bcfb055aab012844d1f6c1a50fd3';
export const ACCOUNT_BLOBS=Object.freeze({
 'supabase/migrations/20261224040000_account_decommission_service_lifecycle_v1.sql':'b3148b03be001db6208e714ba8b31ba39cbd8e58',
 'supabase/migrations/20261225150000_reconcile_confirmed_account_decommission_v1.sql':'213b9a1d41db3d6ebfbfc3c2f0ed9333552c6dd8',
 'supabase/migrations/20261225190000_account_reconciliation_concurrency_guard_v2.sql':'6a325068429af1cd3c68e8b2c89388a236479515',
 'supabase/migrations/20261225235959_account_decommission_exact_capture_v3.sql':'3ffb573a4791a626447587bd79797eeec3b332d8',
 'supabase/migrations/20261226033746_account_invitation_decommission_guard_v4.sql':'c3a649ee29d5815c3cbc8becfe869f0f7c1c01b9',
});

export const ACCOUNT_V5_BLOBS=Object.freeze({
 ...ACCOUNT_BLOBS,
 'supabase/migrations/20261229223335_account_decommission_assignment_integrity_v5.sql':'e3c8682537795ce512c3344b910a34996d304093',
});

export function verifyAccountV5Delta(paths,blobAtSource){
 if(!Array.isArray(paths)||new Set(paths).size!==paths.length||
    typeof blobAtSource!=='function')fail('V5_DELTA_SHAPE');
 const protectedPaths=paths.filter(protectedPath);
 const pins=Object.keys(ACCOUNT_V5_BLOBS);
 if(protectedPaths.length!==pins.length||
    pins.some(p=>!protectedPaths.includes(p)||
    blobAtSource(p)!==ACCOUNT_V5_BLOBS[p]))
    fail('V5_BACKEND_SCOPE_DRIFT');
 return Object.freeze(pins);
}

const SHA=/^[a-f0-9]{40}$/u;
const fail=c=>{throw Error('ACCOUNT_RELEASE_'+c);};
const protectedPath=p=>/^(?:supabase|backend|scripts\/auth|security)(?:\/|$)/u.test(p)||p==='src/m26/workflows/report-trend-contract.js';
export function validateAccountMarker(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.accountLifecycleActivation===undefined&&m?.accountLifecycleContinuation===undefined)return null;
 const activation=m.accountLifecycleActivation===true,continuation=m.accountLifecycleContinuation===true;
 if(m.accountLifecycleGeneration!==undefined&&m.accountLifecycleGeneration!==5)fail('GENERATION');
 if(activation===continuation||m.accountLifecycleActivation!==undefined&&m.accountLifecycleActivation!==true||
 m.accountLifecycleContinuation!==undefined&&m.accountLifecycleContinuation!==true||
 m.schema!=='iberfit.production.release.v1'||m.promote!==true||m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl'||
 m.sourceBranch!=='canary/rc74-4'||m.frontendOnly!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||
 m.ultimate360ReportContinuation!==true||!SHA.test(sourceSha||'')||!SHA.test(expectedPreviousLiveSha||'')||
 sourceSha===expectedPreviousLiveSha||m.sourceSha!==sourceSha||m.expectedPreviousLiveSha!==expectedPreviousLiveSha||
 ['signatureReportEdgeActivation','ultimate360ReportEdgeActivation','brand2027ReportEdgeActivation','brand2027ReportContinuation','gx350BackendActivation','postGx350StableFrontend','postGx350Continuation','wear360DormantSource','cl360QaDormantSource'].some(k=>m[k]!==undefined&&m[k]!==false)||
 (activation?expectedPreviousLiveSha!==(m.accountLifecycleGeneration===5?ACCOUNT_V5_PREVIOUS:ACCOUNT_PREVIOUS):expectedPreviousLiveSha===(m.accountLifecycleGeneration===5?ACCOUNT_V5_PREVIOUS:ACCOUNT_PREVIOUS)))fail('MARKER');
 return activation?'activation':'continuation';
}
export function verifyAccountDelta(paths,blobAtSource){
 if(!Array.isArray(paths)||new Set(paths).size!==paths.length||typeof blobAtSource!=='function')fail('DELTA_SHAPE');
 const protectedPaths=paths.filter(protectedPath);
 const pins=Object.keys(ACCOUNT_BLOBS);
 if(protectedPaths.length!==pins.length||pins.some(p=>!protectedPaths.includes(p)||blobAtSource(p)!==ACCOUNT_BLOBS[p]))fail('BACKEND_SCOPE_DRIFT');
 return Object.freeze(pins);
}
const git=args=>execFileSync(process.platform==='win32'?'C:/Program Files/Git/cmd/git.exe':'/usr/bin/git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024}).trim();
export function verifyAccountReleaseScope(m,ctx,gitRun=git){
 const mode=validateAccountMarker(m,ctx);if(!mode)return null;
 const {sourceSha,expectedPreviousLiveSha}=ctx;
 gitRun(['merge-base','--is-ancestor',ACCOUNT_PREVIOUS,ACCOUNT_CERTIFIED]);
 gitRun(['merge-base','--is-ancestor',ACCOUNT_CERTIFIED,sourceSha]);
 gitRun(['merge-base','--is-ancestor',expectedPreviousLiveSha,sourceSha]);
 if(m.accountLifecycleGeneration===5){
  gitRun(['merge-base','--is-ancestor',ACCOUNT_V5_PREVIOUS,sourceSha]);
  const paths=Object.keys(ACCOUNT_V5_BLOBS);
  const incremental=paths.filter(p=>!Object.hasOwn(ACCOUNT_BLOBS,p));
  const diff=(from,to)=>gitRun(['diff','--name-only','--no-renames',from,to]).split(/\r?\n/u).filter(Boolean).filter(protectedPath);
  const verifyPins=(sha,pins)=>{
   for(const [p,blob] of Object.entries(pins)){
    if(gitRun(['rev-parse',sha+':'+p])!==blob)fail('V5_PIN_DRIFT');
   }
  };
  verifyPins(ACCOUNT_V5_PREVIOUS,ACCOUNT_BLOBS);
  verifyPins(sourceSha,ACCOUNT_V5_BLOBS);
  const changed=diff(ACCOUNT_V5_PREVIOUS,sourceSha);
  if(changed.length!==incremental.length||incremental.some(p=>!changed.includes(p)))fail('V5_INCREMENTAL_SCOPE_DRIFT');
  if(mode==='continuation'){
   gitRun(['merge-base','--is-ancestor',ACCOUNT_V5_PREVIOUS,expectedPreviousLiveSha]);
   verifyPins(expectedPreviousLiveSha,ACCOUNT_V5_BLOBS);
   if(diff(expectedPreviousLiveSha,sourceSha).length!==0)fail('V5_CONTINUATION_DRIFT');
  }
  return Object.freeze({paths:Object.freeze(paths),sourceSha,ultimate360:true,continuation:true,accountLifecycle:true,backendMutationsAuthorized:false});
 }
 const verifyDelta=verifyAccountDelta;
 const check=sha=>verifyDelta(gitRun(['diff','--name-only','--no-renames',ACCOUNT_PREVIOUS,sha]).split(/\r?\n/u).filter(Boolean),p=>gitRun(['rev-parse',sha+':'+p]));
 if(mode==='continuation'){
  gitRun(['merge-base','--is-ancestor',ACCOUNT_CERTIFIED,expectedPreviousLiveSha]);
  check(expectedPreviousLiveSha);
 }
 return Object.freeze({paths:check(sourceSha),sourceSha,ultimate360:true,continuation:true,accountLifecycle:true,backendMutationsAuthorized:false});
}
