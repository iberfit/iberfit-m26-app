// QA-only canonical evolution emitter renewal. Retain exact preexisting QA bytes.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {ultimatePackages,CANDIDATE} from './ultimate360-report-scope.mjs';
import {management,matchesPackage,listRows} from '../release/verify_signature_report_edges.mjs';
import {gitBlob} from './gx350_edge_scope.mjs';
const QA='gjztkdwfmunnzhtvxrsu',slug='iberfit-evolution-report-emission-v1';
const token=process.env.SUPABASE_ACCESS_TOKEN;
const priorVersion=31,priorDigest='5a3b2bbe5ce5203b4e6654526badd6cd17ea6a0b837e42373be1891a55ac7ae5';
const fail=c=>{throw Error('ULTIMATE_QA_EVOLUTION_'+c)};
const names=["index.ts","pdf-renderer.js","report-trend-contract.js","storage-recovery.js","artifact-authorization.js","deno.json"];
const prior=names.map(name=>{const bytes=readFileSync(new URL('./ultimate360-qa-evolution-prior/'+name,import.meta.url));return {name,bytes,blob:gitBlob(bytes)}});
const candidate=ultimatePackages().find(f=>f.slug===slug).candidate;
if(candidate.length!==7||prior.length!==6)fail('PACKAGE_SCOPE');
if(process.argv[2]==='--static'){console.log('ULTIMATE_QA_EVOLUTION_STATIC_OK');process.exit(0)}
if(process.env.GITHUB_REPOSITORY!=='iberfit/iberfit-m26-app'||process.env.GITHUB_REF!=='refs/heads/ops/ultimate360-qa-evolution-20261214'||process.env.GITHUB_EVENT_NAME!=='push'||!token||token.length<16)fail('PROTECTED_CONTEXT');
async function settings(){
 const r=await management(QA,'/database/query/read-only',token,{query:"SELECT (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') AS environment,(SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='real_data_allowed') AS real_data_allowed,(SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='production_blocked') AS production_blocked"});
 const rows=Array.isArray(r)?r:r?.result,x=rows?.[0];
 if(rows?.length!==1||x?.environment!=='QA'||x.real_data_allowed!=='false'||x.production_blocked!=='true')fail('ENVIRONMENT');
}
async function canary(){
 const r=await fetch('https://m26-canary.iberfit.cl/m26/version.json?ultimateqa='+process.env.GITHUB_RUN_ID,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!r.ok)fail('CANARY_HTTP');const v=await r.json();
 if(v.sourceSha!==CANDIDATE||v.projectRef!==QA||v.qaOnly!==true||v.production!==false)fail('CANARY_DRIFT');
}
async function inventory(){return listRows(await management(QA,'/functions',token))}
const other=rows=>JSON.stringify(rows.filter(x=>x.slug!==slug).map(x=>[x.slug,x.id,x.version,x.verify_jwt,x.ezbr_sha256,x.status]).sort((a,b)=>a[0].localeCompare(b[0])));
function metadata(rows){
 const x=rows.find(f=>f.slug===slug),entry=String(x?.entrypoint_path||'').replace(/^file:\/\//u,'');
 const map=String(x?.import_map_path||'').replace(/^file:\/\//u,'');
 if(!x||x.status!=='ACTIVE'||x.verify_jwt!==true||x.import_map!==true||!entry.startsWith('/')||!entry.endsWith('/index.ts')||map!==entry.slice(0,-'index.ts'.length)+'deno.json'||!/^[a-f0-9]{64}$/u.test(x.ezbr_sha256||'')||!Number.isSafeInteger(x.version))fail('METADATA');
 return {id:x.id,entry,version:x.version,digest:x.ezbr_sha256};
}
async function inspect(){
 const m=metadata(await inventory()),files=await management(QA,'/functions/'+slug+'/body',token),after=metadata(await inventory());
 if(JSON.stringify(m)!==JSON.stringify(after))fail('CONCURRENT_CHANGE');
 const state=matchesPackage(files,candidate,m.entry,slug)?'candidate':matchesPackage(files,prior,m.entry,slug)?'prior':'unknown';
 return {...m,state};
}
async function deploy(files){
 await settings();
 const dir=mkdtempSync(join(tmpdir(),'ultimate360-qa-evolution-'));
 try{
  const target=join(dir,'supabase','functions',slug);mkdirSync(target,{recursive:true});
  writeFileSync(join(dir,'supabase','config.toml'),'project_id = "ultimate360-qa"\n[functions.'+slug+']\nverify_jwt = true\n',{flag:'wx'});
  for(const f of files){const p=join(target,f.name);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,f.bytes,{flag:'wx'})}
  // Reconcile even if provider committed but CLI returned an error.
  try{execFileSync(join(dirname(process.execPath),'npx'),['--yes','supabase@2.117.0','functions','deploy',slug,'--workdir',dir,'--project-ref',QA,'--use-api','--yes'],{stdio:'pipe',timeout:180000,maxBuffer:1024*1024})}catch{}
 }finally{rmSync(dir,{recursive:true,force:true})}
}
async function main(){
 await settings();await canary();
 const before=await inspect(),others=other(await inventory());
 if(before.state!=='prior'||before.version!==priorVersion||before.digest!==priorDigest)fail('BASELINE_DRIFT');
 try{
  await deploy(candidate);
  const after=await inspect();
  if(after.state!=='candidate'||after.id!==before.id||after.version<=before.version)fail('CANDIDATE_NOT_VERIFIED');
  if(other(await inventory())!==others)fail('OTHER_EDGE_DRIFT');
  // Existing QA HTTP gates, using only synthetic test accounts.
  execFileSync(process.execPath,['qa/m44/qa-edge-anonymous-denial.mjs'],{stdio:'inherit',timeout:120000});
  execFileSync(process.execPath,['qa/m44/qa-authenticated-assurance-denial.mjs'],{stdio:'inherit',timeout:180000});
  await canary();const final=await inspect();
  if(JSON.stringify(final)!==JSON.stringify(after)||other(await inventory())!==others)fail('FINAL_DRIFT');
  mkdirSync('recovery',{recursive:true});
  writeFileSync('recovery/ultimate360-qa-evolution.json',JSON.stringify({schema:'iberfit.ultimate360.qa-evolution.v1',source:CANDIDATE,version:final.version,digest:final.digest,files:7,anonymousDenial:true,authenticatedDenial:true,positiveBusinessEmission:false,productionWrites:0,otherFunctionsUnchanged:true},null,2)+'\n');
  console.log('ULTIMATE_QA_EVOLUTION_GREEN:version='+final.version+':files=7');
 }catch(error){
  const current=await inspect();
  if(current.state==='candidate'&&current.id===before.id){
   await deploy(prior);const restored=await inspect();
   if(restored.state!=='prior'||restored.id!==before.id||restored.version<=current.version)fail('ROLLBACK_UNVERIFIED');
   console.log('ULTIMATE_QA_EVOLUTION_PRIOR_RESTORED');
  }else if(current.state!=='prior'||current.id!==before.id)fail('UNKNOWN_STATE_NO_WRITE');
  throw error;
 }
}
try{await main()}catch(e){console.error(String(e?.message||'').startsWith('ULTIMATE_QA_EVOLUTION_')?e.message:'ULTIMATE_QA_EVOLUTION_CERTIFICATION_FAILED');process.exitCode=1}
