// Isolated SIGNATURE report Edge rollback drill. Never deploy to PROD or canonical QA slugs.
import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
const m=JSON.parse(readFileSync(new URL('./signature-report-edge-recovery.json',import.meta.url),'utf8'));
const QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw',REPO='iberfit/iberfit-m26-app',BRANCH='refs/heads/ops/signature-report-edge-recovery-20261204';
const token=process.env.SUPABASE_ACCESS_TOKEN,run=process.env.GITHUB_RUN_ID,attempt=process.env.GITHUB_RUN_ATTEMPT;
const fail=code=>{throw Error('SIGNATURE_EDGE_'+code)};
const sha=/^[a-f0-9]{40}$/u,digest=/^[a-f0-9]{64}$/u;
function validate(){
 if(m.schema!=='iberfit.signature.edge-recovery.v1'||m.candidate!=='3b0c627376261e5d72dc81008d8ed244763093ae'||m.baseline!=='9076875af47d78284273e495dbd7fb227dbb5865'||m.qaProject!==QA||m.productionProject!==PROD||m.productionWritesAuthorized!==false||m.functions.length!==2)fail('MANIFEST');
 const expected=['iberfit-iri-report-emission-v1','iberfit-evolution-report-emission-v1'];
 for(const [i,f] of m.functions.entries()){
  if(f.slug!==expected[i]||f.verifyJwt!==(i===1)||f.version!==(i===0?6:4)||!digest.test(f.digest)||!Array.isArray(f.oldFiles)||f.oldFiles.length!==(i===0?11:6)||new Set(f.oldFiles).size!==f.oldFiles.length)fail('FUNCTION_SCOPE');
  for(const p of f.oldFiles)if(!/^[a-zA-Z0-9._/-]+$/u.test(p)||p.startsWith('/')||p.split('/').includes('..'))fail('PATH');
 }
 if(m.functions[0].liveOverride!==undefined||m.functions[1].liveOverride!=='report-trend-contract.js')fail('OVERRIDE');
}
validate();
const git=(args)=>execFileSync('/usr/bin/git',args,{stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024});
function sources(f,kind){
 const prefix='supabase/functions/'+f.slug+'/';
 const paths=kind==='prod'?f.oldFiles:git(['ls-tree','-r','--name-only',m.candidate,'--',prefix]).toString().trim().split(/\r?\n/u).map(p=>p.slice(prefix.length));
 if(!paths.includes('index.ts')||paths.length<1||paths.length>40||new Set(paths).size!==paths.length)fail('SOURCE_INVENTORY');
 return paths.map(p=>{
  if(!/^[a-zA-Z0-9._/-]+$/u.test(p)||p.startsWith('/')||p.split('/').includes('..'))fail('SOURCE_PATH');
  let bytes=kind==='prod'&&p===f.liveOverride?readFileSync(new URL('./signature-report-edge-live/'+f.slug+'/'+p,import.meta.url)):git(['show',(kind==='prod'?m.baseline:m.candidate)+':'+prefix+p]);
  if(kind==='candidate'&&f.slug==='iberfit-evolution-report-emission-v1'&&p==='report-trend-contract.js'){
   const adapter="// Repository adapter. The deployment stage materializes the canonical source here.\nexport * from '../../../src/m26/workflows/report-trend-contract.js';\n";
   if(bytes.toString('utf8')!==adapter)fail('EVOLUTION_ADAPTER_DRIFT');
   bytes=git(['show',m.candidate+':src/m26/workflows/report-trend-contract.js']);
  }
  if(!bytes.length)fail('EMPTY_SOURCE');
  return {p,bytes};
 });
}
if(process.argv[2]==='--static'){
 for(const f of m.functions)for(const kind of ['prod','candidate'])console.log(JSON.stringify({slug:f.slug,kind,files:sources(f,kind).length}));
 console.log('SIGNATURE_EDGE_STATIC_OK');process.exit(0);
}
if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!==BRANCH||!/^[0-9]{1,20}$/u.test(run||'')||!/^[0-9]{1,4}$/u.test(attempt||'')||!token||token.length<20)fail('PROTECTED_CONTEXT');
const aliases=m.functions.map((_,i)=>'signature-drill-'+run+'-'+attempt+'-'+(i+1));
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
 writeFileSync('recovery/signature-report-edge-rehearsal.json',JSON.stringify({schema:'iberfit.signature.edge.rehearsal.v1',candidate:m.candidate,deployments,checks,evidence,temporaryAliasesOnly:true,canonicalUnchanged:true,productionWrites:0,authenticatedBusinessE2E:false,productionAuthorized:false},null,2)+'\n');
 console.log('SIGNATURE_EDGE_HOSTED_REHEARSAL_GREEN');
}
try{if(process.argv[2]==='--cleanup')await cleanup();else if(process.argv.length===2)await main();else fail('ARGUMENTS')}catch(e){console.error(String(e?.message||'').startsWith('SIGNATURE_EDGE_')?e.message:'SIGNATURE_EDGE_UNEXPECTED');process.exitCode=1}
