import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export const BRAND2027_CANDIDATE='3993bbe407c35d242da3014e4ed365b0a7d83069';
export const BRAND2027_PREVIOUS='6f85d1f5a936d73104d594fbae207106d58a8001';
export const BRAND2027_PRIOR_BLOB='12323f333b81399e6508c0deb05624c1228da261';
export const BRAND2027_NEW_BLOB='85c3bb241164af6cb9dbe6fb9a46ed3ec7f4ff38';
export const BRAND2027_ARCHIVE='docs/product/brand/2027/archive/norte-signature-previous.mjs';
export const QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw';
const sha=/^[0-9a-f]{40}$/u,digest=/^[0-9a-f]{64}$/u;
const git=args=>execFileSync('/usr/bin/git',args,{stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024});
const fail=c=>{throw Error('BRAND2027_SCOPE_'+c)};
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const known=[['iberfit-iri-report-emission-v1',7,false,'33cefe8bd606f5942608a24c6463517b785b4bb82e2a9b9aec2893d88c639608',15],['iberfit-evolution-report-emission-v1',5,true,'dca3a87f6aeeb668080e41cd1bca0d7bdd3bab4f02ce0fbe3a05af9a49650b70',7]];
export function validateBrand2027Manifest(m){
 if(m?.schema!=='iberfit.brand2027.edge-recovery.v1'||m.candidate!==BRAND2027_CANDIDATE||m.previousLiveSha!==BRAND2027_PREVIOUS||m.productionProject!==PROD||m.qaProject!==QA||m.productionWritesAuthorized!==false||m.priorBrandModule!==BRAND2027_ARCHIVE||m.priorBrandBlob!==BRAND2027_PRIOR_BLOB||m.candidateBrandBlob!==BRAND2027_NEW_BLOB||!Array.isArray(m.functions)||m.functions.length!==2)fail('MANIFEST');
 for(const [i,f] of m.functions.entries()){
  const [slug,version,jwt,hash,count]=known[i];
  if(f.slug!==slug||f.version!==version||f.verifyJwt!==jwt||f.digest!==hash||!digest.test(f.digest)||!f.priorBlobs||Object.keys(f.priorBlobs).length!==count||f.priorBlobs['norte-signature.js']!==BRAND2027_PRIOR_BLOB||!f.priorBlobs['index.ts'])fail('FUNCTION_SCOPE');
  for(const [p,h] of Object.entries(f.priorBlobs))if(!/^[a-zA-Z0-9._/-]+$/u.test(p)||p.startsWith('/')||p.split('/').some(v=>!v||v==='..'||v==='.')||!sha.test(h))fail('FILE_PATH');
 }
 return true;
}
export function brand2027Packages(m=JSON.parse(readFileSync(new URL('./brand2027-report-edge-recovery.json',import.meta.url),'utf8'))){
 validateBrand2027Manifest(m);
 return m.functions.map(f=>{
  const prefix='supabase/functions/'+f.slug+'/';
  const names=git(['ls-tree','-r','--name-only',m.candidate,'--',prefix]).toString().trim().split(/\r?\n/u).map(p=>p.slice(prefix.length)).sort();
  if(JSON.stringify(names)!==JSON.stringify(Object.keys(f.priorBlobs).sort()))fail('SOURCE_INVENTORY');
  const pair=names.map(name=>{
   let bytes=git(['show',m.candidate+':'+prefix+name]);
   if(f.verifyJwt&&name==='report-trend-contract.js'){
    if(bytes.toString('utf8')!=="// Repository adapter. The deployment stage materializes the canonical source here.\nexport * from '../../../src/m26/workflows/report-trend-contract.js';\n")fail('ADAPTER_DRIFT');
    bytes=git(['show',m.candidate+':src/m26/workflows/report-trend-contract.js']);
   }
   const prior=name==='norte-signature.js'?git(['show',m.candidate+':'+m.priorBrandModule]):bytes;
   if(!bytes.length||bytes.length>2*1024*1024||!prior.length||blob(prior)!==f.priorBlobs[name]||blob(bytes)!==(name==='norte-signature.js'?m.candidateBrandBlob:f.priorBlobs[name]))fail('SOURCE_BLOB_'+name);
   return {prior:{name,bytes:prior,blob:blob(prior)},candidate:{name,bytes,blob:blob(bytes)}};
  });
  return {...f,prior:pair.map(x=>x.prior),candidate:pair.map(x=>x.candidate)};
 });
}
