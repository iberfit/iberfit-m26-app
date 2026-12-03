import test from 'node:test';
import assert from 'node:assert/strict';
import {PREVIOUS_LIVE,REVIEWED_CANARY,LIVE_EDGES,verifyStableMarker,verifyStableDelta,verifyStableEdgeMetadata} from '../scripts/release/verify_post_gx350_stable_scope.mjs';
const marker={postGx350StableFrontend:true,sourceSha:REVIEWED_CANARY,expectedPreviousLiveSha:PREVIOUS_LIVE,sourceBranch:'canary/rc74-4',frontendOnly:true,promote:true,datedTrainingMode:'active',backendActivationProof:'verified-dated-sql-edge',target:'iberfit-m26-production',domain:'app.iberfit.cl'};
const context={sourceSha:REVIEWED_CANARY,expectedPreviousLiveSha:PREVIOUS_LIVE};
test('explicit stable lane preserves dated mode without requesting backend activation',()=>{
 assert.equal(verifyStableMarker(marker,context),true);
 assert.equal(verifyStableMarker({...marker,postGx350StableFrontend:false},context),false);
 for(const changed of [{frontendOnly:false},{gx350BackendActivation:true},{datedTrainingMode:'closed'},{sourceSha:'0'.repeat(40)},{expectedPreviousLiveSha:'0'.repeat(40)},{sourceBranch:'main'}])assert.throws(()=>verifyStableMarker({...marker,...changed},context),/POST_GX350_STABLE_MARKER/);
});
test('only the exact release-control changes may follow reviewed Canary',()=>{
 const paths=["scripts/release/verify_frontend_only_promotion.mjs","scripts/release/verify_backend_preactivated.mjs","scripts/release/verify_post_gx350_stable_scope.mjs","tests/post_gx350_stable_scope.test.mjs"];
 assert.equal(verifyStableDelta(paths),true);
 for(const changed of [paths.slice(1),[...paths,'src/m26/app/application.js'],[...paths.slice(0,3),paths[0]]])assert.throws(()=>verifyStableDelta(changed),/POST_GX350_STABLE_RELEASE_SOURCE_DRIFT/);
});
test('all three existing Edge bundles remain exact, not merely active',()=>{
 const edges=LIVE_EDGES.map(x=>({...x,status:'ACTIVE'}));
 assert.equal(verifyStableEdgeMetadata(edges).functions,3);
 for(const mutation of [{version:99},{verify_jwt:true},{ezbr_sha256:'0'.repeat(64)},{status:'INACTIVE'}])assert.throws(()=>verifyStableEdgeMetadata([{...edges[0],...mutation},...edges.slice(1)]),/POST_GX350_STABLE_EDGE_DRIFT/);
 assert.throws(()=>verifyStableEdgeMetadata(edges.slice(1)),/POST_GX350_STABLE_EDGE_DRIFT/);
 assert.throws(()=>verifyStableEdgeMetadata([...edges,edges[0]]),/POST_GX350_STABLE_EDGE_DRIFT/);
});
