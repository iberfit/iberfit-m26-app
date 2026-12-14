// Isolated ULTIMATE 360 report rollback drill. Never deploy to PROD or canonical QA slugs.
import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {ultimatePackages,validateUltimateManifest} from './ultimate360-report-scope.mjs';
import {reconcileReport,matchesPackage} from '../release/verify_signature_report_edges.mjs';
const m=JSON.parse(readFileSync(new URL('./ultimate360-report-edge-recovery.json',import.meta.url),'utf8'));
const QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw',REPO='iberfit/iberfit-m26-app',BRANCH='refs/heads/ops/ultimate360-report-edge-recovery-20261214';
const token=process.env.SUPABASE_ACCESS_TOKEN,run=process.env.GITHUB_RUN_ID,attempt=process.env.GITHUB_RUN_ATTEMPT;
const fail=code=>{throw Error('SIGNATURE_EDGE_'+code)};
const digest=/^[a-f0-9]{64}$/u;
validateUltimateManifest(m);
const packages=ultimatePackages(m);
function sources(f,kind){
 const exact=packages.find(x=>x.slug===f.slug);
 if(!exact||!['prod','candidate'].includes(kind))fail('PACKAGE_SCOPE');
 return (kind==='prod'?exact.prior:exact.candidate).map(x=>({p:x.name,bytes:x.bytes}));
}
if(process.argv[2]==='--static'){
 for(const f of m.functions)for(const kind of ['prod','candidate'])console.log(JSON.stringify({slug:f.slug,kind,files:sources(f,kind).length}));
 console.log('SIGNATURE_EDGE_STATIC_OK');process.exit(0);
}
if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!==BRANCH||!/^[0-9]{1,20}$/u.test(run||'')||!/^[0-9]{1,4}$/u.test(attempt||'')||!token||token.length<20)fail('PROTECTED_CONTEXT');
const aliases=m.functions.map((_,i)=>'ultimate360-drill-'+run+'-'+attempt+'-'+(i+1));
async function request(project,path,method='GET',body){
 if(![QA,PROD].includes(project)||project===PROD&&method!=='GET')fail('PROD_WRITE_FORBIDDEN');
 if(method==='DELETE'&&(project!==QA||!aliases.some(a=>path==='/functions/'+a)))fail('DELETE_SCOPE');
 const res=await fetch('https://api.supabase.com/v1/projects/'+project+path,{method,redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 if(!res.ok){await res.body?.cancel();fail('MANAGEMENT_HTTP_'+res.status)}
 if(method==='DELETE'){await res.body?.cancel();return null}
 return await res.json();
}
async function list(project){
 const r=await request(project,'/functions'),rows=Array.isArray(r)?r:r?.functions;
 if(!Array.isArray(rows)||new Set(rows.map(x=>x.slug)).size!==rows.length)fail('INVENTORY');
 return rows;
}
function identity(rows){return JSON.stringify(rows.filter(x=>!aliases.includes(x.slug)).map(x=>[x.slug,x.id,x.version,x.verify_jwt,x.ezbr_sha256,x.status]).sort((a,b)=>a[0].localeCompare(b[0])))}
async function verifyProd(){
 const rows=await list(PROD);
 for(const f of m.functions){const x=rows.find(x=>x.slug===f.slug);if(!x||x.status!=='ACTIVE'||x.version!==f.version||x.verify_jwt!==f.verifyJwt||x.ezbr_sha256!==f.digest)fail('LIVE_BASELINE_DRIFT')}
 for(const f of packages){const state=await reconcileReport(f,rows,token);if(state.state!=='prior')fail('LIVE_SOURCE_DRIFT')}
 return identity(rows);
}
async function assertQA(){
 const p=await request(QA,'');
 if(p.status!=='ACTIVE_HEALTHY'||(p.id??p.ref)!==QA)fail('QA_PROJECT');
 const r=await request(QA,'/database/query/read-only','POST',{query:"SELECT (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') AS environment,(SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='real_data_allowed') AS real_data_allowed,(SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='production_blocked') AS production_blocked"});
 const rows=Array.isArray(r)?r:r?.result,x=rows?.[0];
 if(rows?.length!==1||x?.environment!=='QA'||x.real_data_allowed!=='false'||x.production_blocked!=='true')fail('QA_SETTINGS');
}
async function cleanup(){
 await assertQA();
 for(const a of aliases)if((await list(QA)).some(x=>x.slug===a))await request(QA,'/functions/'+a,'DELETE');
 if((await list(QA)).some(x=>aliases.includes(x.slug)))fail('CLEANUP');
 console.log('SIGNATURE_EDGE_TEMPORARY_ALIASES_REMOVED');
}
async function deploy(f,kind,alias){
 if(!aliases.includes(alias))fail('ALIAS_SCOPE');
 const dir=mkdtempSync(join(tmpdir(),'signature-edge-'));
 try{
  const target=join(dir,'supabase','functions',alias);mkdirSync(target,{recursive:true});
  writeFileSync(join(dir,'supabase','config.toml'),'project_id = "signature-drill"\n[functions.'+alias+']\nverify_jwt = '+f.verifyJwt+'\n',{flag:'wx'});
  for(const {p,bytes} of sources(f,kind)){const file=join(target,p);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,bytes,{flag:'wx'})}
  try{execFileSync(join(dirname(process.execPath),'npx'),['--yes','supabase@2.117.0','functions','deploy',alias,'--workdir',dir,'--project-ref',QA,'--use-api','--yes',...(f.verifyJwt?[]:['--no-verify-jwt'])],{stdio:'pipe',timeout:180000,maxBuffer:1024*1024})}catch{fail('DEPLOY_'+kind)}
 }finally{rmSync(dir,{recursive:true,force:true})}
 const meta=(await list(QA)).find(x=>x.slug===alias);
 if(!meta||meta.status!=='ACTIVE'||meta.verify_jwt!==f.verifyJwt||!digest.test(meta.ezbr_sha256)||!Number.isSafeInteger(meta.version))fail('DEPLOY_METADATA');
 const expected=packages.find(x=>x.slug===f.slug)?.[kind==='prod'?'prior':'candidate'];
 const entry=String(meta.entrypoint_path||'').replace(/^file:\/\//u,'');
 if(!expected||!entry.endsWith('/index.ts')||!entry.startsWith('/'))fail('ALIAS_ENTRY');
 const map=String(meta.import_map_path||'').replace(/^file:\/\//u,'');
 if(f.verifyJwt?(meta.import_map!==true||map!==entry.slice(0,-'index.ts'.length)+'deno.json'):(meta.import_map===true||Boolean(map)))fail('ALIAS_IMPORT_MAP');
 const body=await fetch('https://api.supabase.com/v1/projects/'+QA+'/functions/'+alias+'/body',{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'multipart/form-data'},signal:AbortSignal.timeout(30000)});
 if(!body.ok||!/^multipart\/form-data\s*;/iu.test(body.headers.get('content-type')||'')){await body.body?.cancel();fail('ALIAS_BODY')}
 const form=await body.formData(),files=[];let metadata=0;
 for(const [,v] of form){
  if(typeof v==='string'){if(++metadata>1)fail('ALIAS_BODY_METADATA');const data=JSON.parse(v);if(!data||typeof data!=='object'||Array.isArray(data))fail('ALIAS_BODY_METADATA')}
  else{if(typeof v.name!=='string'||v.size>2*1024*1024||files.length>=40)fail('ALIAS_BODY_SIZE');files.push({name:v.name,bytes:Buffer.from(await v.arrayBuffer())})}
 }
 if(!matchesPackage(files,expected,entry,alias))fail('ALIAS_SOURCE_DRIFT');
 const after=(await list(QA)).find(x=>x.slug===alias);
 if(!after||after.id!==meta.id||after.version!==meta.version||after.ezbr_sha256!==meta.ezbr_sha256||after.verify_jwt!==meta.verify_jwt)fail('ALIAS_CONCURRENT_CHANGE');
 return {digest:meta.ezbr_sha256,version:meta.version};
}
async function probe(f,a){
 const origin='https://m26-canary.iberfit.cl',foreign='https://untrusted.invalid';
 const cases=f.verifyJwt?[['POST',origin,null,401],['POST',origin,'Bearer synthetic-invalid',401]]:[['POST',origin,null,401],['POST',foreign,null,403],['GET',origin,null,405],['OPTIONS',origin,null,204],['POST',origin,'Bearer synthetic-invalid',401]];
 for(const [method,o,auth,status] of cases){
  const response=await fetch('https://'+QA+'.supabase.co/functions/v1/'+a,{method,redirect:'error',headers:{Origin:o,'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},...(method==='POST'?{body:JSON.stringify(f.verifyJwt?{action:'latest',reportId:'00000000-0000-4000-8000-000000000001'}:{action:'health'})}:{}),signal:AbortSignal.timeout(30000)});
  await response.body?.cancel();
  if(response.status!==status)fail('PROBE_'+method+'_'+response.status);
  if(!f.verifyJwt&&response.headers.get('access-control-allow-origin')!==(o===foreign?null:origin))fail('CORS');
 }
 return cases.length;
}
async function main(){
 await assertQA();const prodBefore=await verifyProd(),before=await list(QA),qaBefore=identity(before);
 if(before.some(x=>aliases.includes(x.slug))||!process.env.GITHUB_OUTPUT)fail('ALIAS_COLLISION');
 appendFileSync(process.env.GITHUB_OUTPUT,'cleanup_safe=true\n');
 let deployments=0,checks=0;const evidence=[];
 try{
  for(const [i,f] of m.functions.entries()){
   const a=aliases[i],first=await deploy(f,'prod',a);deployments++;checks+=await probe(f,a);
   const second=await deploy(f,'candidate',a);deployments++;checks+=await probe(f,a);
   if(second.digest===first.digest||second.version<=first.version)fail('CANDIDATE_NOT_DISTINCT');
   const restored=await deploy(f,'prod',a);deployments++;checks+=await probe(f,a);
   if(restored.digest!==first.digest||restored.version<=second.version)fail('ROLLBACK_DIGEST');
   evidence.push({slug:f.slug,oldAliasDigest:first.digest,candidateAliasDigest:second.digest,restoredAliasDigest:restored.digest,rollbackEqual:true});
   console.log('SIGNATURE_EDGE_ROLLBACK_OK:'+f.slug);
  }
 }finally{await cleanup()}
 if(identity(await list(QA))!==qaBefore||await verifyProd()!==prodBefore)fail('CANONICAL_DRIFT');
 mkdirSync('recovery',{recursive:true});
 writeFileSync('recovery/ultimate360-report-edge-rehearsal.json',JSON.stringify({schema:'iberfit.ultimate360.edge.rehearsal.v1',candidate:m.candidate,deployments,checks,evidence,temporaryAliasesOnly:true,allDeployedFileBytesVerified:true,canonicalUnchanged:true,productionWrites:0,authenticatedBusinessE2E:false,productionAuthorized:false},null,2)+'\n');
 console.log('SIGNATURE_EDGE_HOSTED_REHEARSAL_GREEN');
}
try{if(process.argv[2]==='--cleanup')await cleanup();else if(process.argv.length===2)await main();else fail('ARGUMENTS')}catch(e){console.error(String(e?.message||'').startsWith('SIGNATURE_EDGE_')?e.message:'SIGNATURE_EDGE_UNEXPECTED');process.exitCode=1}
