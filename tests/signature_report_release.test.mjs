import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSignatureMarker,verifyExactPaths,matchesPackage,assertSignatureReportLiveProof,EDGE_PATHS,CANDIDATE,PREVIOUS} from '../scripts/release/verify_signature_report_edges.mjs';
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
