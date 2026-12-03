// Exact one-release Pages-only scope. Candidate SQL/Edge source stays dormant.
// Existing backend must remain byte-identified and unchanged; no deploy authority.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {loadInventory,verifyInventory} from '../ops/verify_post_gx350_cutover_inventory.mjs';
export const PREVIOUS_LIVE='81b0003c940c2c84d9ef00c3e9d19c7099a99799';
export const REVIEWED_CANARY='5cea5dd9d9af859e97fea67c545c16823ecbcbd8';
// First successful Pages-only release after the independently certified GX350
// cutover. The protected production promotion of this exact source is the
// anchor; a continuation can never introduce a new backend tree.
export const CERTIFIED_CONTINUATION_BASE='07ff7d1577ea1361be2ffc59024357bec74c92d8';
const CONTINUATION_PROTECTED_PATHS=Object.freeze(['supabase','backend','scripts/auth','security']);
const ALLOWED=new Set(["scripts/release/verify_frontend_only_promotion.mjs","scripts/release/verify_backend_preactivated.mjs","scripts/release/verify_post_gx350_stable_scope.mjs","tests/post_gx350_stable_scope.test.mjs"]);
const fail=code=>{throw Error('POST_GX350_STABLE_'+code);};
const SHA=/^[a-f0-9]{40}$/u;
const git=args=>execFileSync('/usr/bin/git',args,{encoding:'utf8',timeout:15000,maxBuffer:2*1024*1024}).trim();
const split=s=>s.split(/\r?\n/u).filter(Boolean);
export const LIVE_EDGES=Object.freeze([
 Object.freeze({slug:'iberfit-admin-client-invite-v1',version:12,verify_jwt:false,ezbr_sha256:'3a39e29e5e484fc72a3331b68062a7864412f19aa527e0b063ba3fb151691520'}),
 Object.freeze({slug:'iberfit-evolution-report-emission-v1',version:4,verify_jwt:true,ezbr_sha256:'ef726f9e7158ee7ca00043fbea4a189eb2c147d268c2f8d9dcaa0018ba068b07'}),
 Object.freeze({slug:'iberfit-iri-report-emission-v1',version:6,verify_jwt:false,ezbr_sha256:'5d7e58f7f0138daa060d6d51be583f4316f1243cacc20446af938ade9aa8db50'})
]);
export function verifyStableMarker(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.postGx350StableFrontend!==true)return false;
 if(!SHA.test(sourceSha||'')||sourceSha!==m.sourceSha||m.expectedPreviousLiveSha!==PREVIOUS_LIVE||expectedPreviousLiveSha!==PREVIOUS_LIVE||m.sourceBranch!=='canary/rc74-4'||m.frontendOnly!==true||m.promote!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||m.gx350BackendActivation===true||m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl')fail('MARKER');
 return true;
}
export function verifyStableDelta(paths){
 if(!Array.isArray(paths)||paths.length!==ALLOWED.size||new Set(paths).size!==ALLOWED.size||paths.some(p=>!ALLOWED.has(p)))fail('RELEASE_SOURCE_DRIFT');
 return true;
}
export function verifyStableEdgeMetadata(raw){
 const edges=Array.isArray(raw)?raw:raw?.functions;
 if(!Array.isArray(edges))fail('EDGE_RESPONSE');
 for(const expected of LIVE_EDGES){
  const matches=edges.filter(x=>x.slug===expected.slug);
  if(matches.length!==1||matches[0].status!=='ACTIVE'||Object.keys(expected).some(k=>matches[0][k]!==expected[k]))fail('EDGE_DRIFT:'+expected.slug);
 }
 return Object.freeze({functions:LIVE_EDGES.length,backendWrites:0});
}
export function verifyContinuationMarker(m,{sourceSha,expectedPreviousLiveSha}={}){
 if(m?.postGx350Continuation!==true)return false;
 if(m.schema!=='iberfit.production.release.v1'||!SHA.test(sourceSha||'')||!SHA.test(expectedPreviousLiveSha||'')||
  sourceSha===expectedPreviousLiveSha||sourceSha!==m.sourceSha||expectedPreviousLiveSha!==m.expectedPreviousLiveSha||
  m.postGx350StableFrontend===true||m.gx350BackendActivation===true||m.sourceBranch!=='canary/rc74-4'||
  m.frontendOnly!==true||m.promote!==true||m.datedTrainingMode!=='active'||m.backendActivationProof!=='verified-dated-sql-edge'||
  m.target!=='iberfit-m26-production'||m.domain!=='app.iberfit.cl')fail('CONTINUATION_MARKER');
 return true;
}
export function verifyContinuationProtectedDelta(paths){
 if(!Array.isArray(paths)||paths.length!==0)fail('CONTINUATION_BACKEND_DRIFT');
 return true;
}
export function verifyPostGx350StableScope({sourceSha,expectedPreviousLiveSha}={}){
 // Called only from protected release CLIs. Unit tests do not fake Git objects.
 const m=JSON.parse(readFileSync('.iberfit/production-release.json','utf8'));
 if(verifyContinuationMarker(m,{sourceSha,expectedPreviousLiveSha})){
  // Both the actual live predecessor and candidate must descend from the
  // same certified backend baseline, with no net change in protected paths.
  // The caller still validates the live version.json and all frontend diffs.
  git(['merge-base','--is-ancestor',CERTIFIED_CONTINUATION_BASE,expectedPreviousLiveSha]);
  git(['merge-base','--is-ancestor',expectedPreviousLiveSha,sourceSha]);
  const protectedDelta=revision=>split(git(['diff','--name-only','--no-renames',CERTIFIED_CONTINUATION_BASE,revision,'--',...CONTINUATION_PROTECTED_PATHS]));
  verifyContinuationProtectedDelta(protectedDelta(expectedPreviousLiveSha));
  verifyContinuationProtectedDelta(protectedDelta(sourceSha));
  // Empty scope: never exempt a changed file from frontend-only validation.
  return Object.freeze({paths:Object.freeze([]),sourceSha,backendMutationsAuthorized:false,continuation:true});
 }
 if(!verifyStableMarker(m,{sourceSha,expectedPreviousLiveSha}))return null;
 git(['merge-base','--is-ancestor',REVIEWED_CANARY,sourceSha]);
 verifyStableDelta(split(git(['diff','--name-only',REVIEWED_CANARY,sourceSha])));
 const inventory=loadInventory();verifyInventory(inventory);
 const delta=split(git(['diff','--name-only',PREVIOUS_LIVE,sourceSha])).filter(p=>p.startsWith('supabase/'));
 if(delta.length!==68||inventory.delta.some(x=>!delta.includes(x.path)||git(['rev-parse',sourceSha+':'+x.path])!==x.after))fail('DORMANT_SOURCE_DRIFT');
 return Object.freeze({paths:Object.freeze(delta),sourceSha,backendMutationsAuthorized:false});
}
