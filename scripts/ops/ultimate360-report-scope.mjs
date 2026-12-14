// Exact ULTIMATE 360 packages; immutable Git objects, no live writes.
import {execFileSync} from 'node:child_process';
import {gitBlob} from './gx350_edge_scope.mjs';
export const CANDIDATE='d036acd4b56f521ca83fa7e13d55c2167886e4fd',PREVIOUS='a922b7dbcc0701d01f095715d927f494b7dc3952';
const QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw';
const git=args=>execFileSync('/usr/bin/git',args,{stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024});
// Git object identity, not a cryptographic authentication or signing primitive.
export const ULTIMATE_REHEARSAL_SHA='8d94d01784a9de3f906b97628206fa6016a29203';
const manifestPath='scripts/ops/ultimate360-report-edge-recovery.json';
const manifestBlob='3cdfcfd0c18d11e6f270bb1a371a4646109eda9d';
const rehearsalScopeBlob='b645e294b6675e91e2e11f0064900ef3b6870f73';
function loadRehearsedManifest(){
 const bytes=git(['show',ULTIMATE_REHEARSAL_SHA+':'+manifestPath]);
 if(gitBlob(bytes)!==manifestBlob||gitBlob(git(['show',ULTIMATE_REHEARSAL_SHA+':scripts/ops/ultimate360-report-scope.mjs']))!==rehearsalScopeBlob)fail('REHEARSED_SOURCE_DRIFT');
 return JSON.parse(bytes.toString('utf8'));
}
const fail=c=>{throw Error('SIGNATURE_EDGE_ULTIMATE_SCOPE_'+c)};
const locked=[["iberfit-iri-report-emission-v1",8,false,"e0006a4f14e6bd14a3610fdcb64391c08216f63f1882316402c9fd5d7dcd59ff",15],["iberfit-evolution-report-emission-v1",6,true,"4fba702c966300218a4d5f26c53213db4921f2ae08976532ef70f8c454fb866f",7]];
const expectedChanges=[{"index.ts":"0b8a2bae90e9da1da6f12832fd1e2a3e138466dc","vendor/workflows/iri-first-session.js":"14f50a41154800f3b0ffefc06c316e9c7b77feed","vendor/workflows/iri-report-measurements.js":"53e934e594e390e84e420c4faec2290c066ef22e"},{"pdf-renderer.js":"6866ab36674f834ee0675a466483603d937c3d45","report-trend-contract.js":"3cbc78e50464b7ffcffa84e158ccf82665069c90"}];
export function validateUltimateManifest(m){
 if(m?.schema!=='iberfit.ultimate360.edge-recovery.v1'||m.candidate!==CANDIDATE||m.previousLiveSha!==PREVIOUS||m.productionProject!==PROD||m.qaProject!==QA||m.productionWritesAuthorized!==false||!Array.isArray(m.functions)||m.functions.length!==2)fail('MANIFEST');
 for(const [i,f] of m.functions.entries()){
  const [slug,version,jwt,digest,count]=locked[i];
  if(f.slug!==slug||f.version!==version||f.verifyJwt!==jwt||f.digest!==digest||Object.keys(f.priorBlobs||{}).length!==count||Object.keys(f.candidateBlobs||{}).length!==count)fail('FUNCTION');
  for(const [p,h] of Object.entries(f.priorBlobs)){
   if(!/^[a-zA-Z0-9._/-]+$/u.test(p)||p.startsWith('/')||p.split('/').some(v=>!v||v==='..'||v==='.')||!/^[a-f0-9]{40}$/u.test(h)||f.candidateBlobs[p]!==(expectedChanges[i][p]??h))fail('BLOB_SCOPE');
  }
  if(Object.keys(expectedChanges[i]).some(p=>!Object.hasOwn(f.priorBlobs,p)))fail('CHANGE_INVENTORY');
 }
 return true;
}
export function ultimatePackages(){
 const m=loadRehearsedManifest();
 validateUltimateManifest(m);
 git(['merge-base','--is-ancestor',PREVIOUS,CANDIDATE]);
 return m.functions.map(f=>{
  const prefix='supabase/functions/'+f.slug+'/';
  const files=(ref,hashes)=>{
   const names=git(['ls-tree','-r','--name-only',ref,'--',prefix]).toString().trim().split(/\r?\n/u).map(p=>p.slice(prefix.length)).sort((a,b)=>a.localeCompare(b,'en'));
   if(JSON.stringify(names)!==JSON.stringify(Object.keys(hashes).sort((a,b)=>a.localeCompare(b,'en'))))fail('SOURCE_INVENTORY');
   return names.map(name=>{
    let bytes=git(['show',ref+':'+prefix+name]);
    if(f.verifyJwt&&name==='report-trend-contract.js'){
     if(bytes.toString('utf8')!=="// Repository adapter. The deployment stage materializes the canonical source here.\nexport * from '../../../src/m26/workflows/report-trend-contract.js';\n")fail('ADAPTER_DRIFT');
     bytes=git(['show',ref+':src/m26/workflows/report-trend-contract.js']);
    }
    const objectId=gitBlob(bytes);
    if(!bytes.length||bytes.length>2*1024*1024||objectId!==hashes[name])fail('SOURCE_BLOB_'+name);
    return {name,bytes,blob:objectId};
   });
  };
  return {...f,prior:files(PREVIOUS,f.priorBlobs),candidate:files(CANDIDATE,f.candidateBlobs)};
 });
}
