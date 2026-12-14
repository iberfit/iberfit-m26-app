// Independent report Edge activation, only after protected marker, exact QA and fresh M44.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {verifySignatureReportScope,reportPackages,management,reconcileReport,verifySignatureReportLive,verifyInvite,PROD,QA,PREVIOUS,REHEARSAL,REHEARSAL_RUN,BRAND2027_REHEARSAL,assertBrand2027Rehearsal,listRows} from '../release/verify_signature_report_edges.mjs';
import {ULTIMATE_PREVIOUS,ULTIMATE_REHEARSAL,assertUltimateRehearsal} from '../release/verify_ultimate360_report_scope.mjs';
import {verifyUltimateQaPackages} from '../release/verify_signature_report_edges.mjs';
import {verifySourceQaGates} from '../release/verify_source_qa_gates.mjs';
import {evaluateM44OffsiteRecovery} from '../data-safety/check_m44_offsite_recovery_readiness.mjs';
const REPO='iberfit/iberfit-m26-app',CANARY='canary/rc74-4';
const fail=c=>{throw Error('SIGNATURE_REPORT_ACTIVATION_'+c)};
const git=args=>execFileSync('/usr/bin/git',args,{encoding:'utf8',timeout:20000,maxBuffer:1024*1024}).trim();
const marker=JSON.parse(readFileSync('.iberfit/production-release.json','utf8'));
const ultimate=marker.ultimate360ReportEdgeActivation===true;
const previous=ultimate?ULTIMATE_PREVIOUS:PREVIOUS;
const mode={brand2027:marker.brand2027ReportEdgeActivation===true,ultimate360:ultimate};
const token=process.env.SUPABASE_ACCESS_TOKEN,ghToken=process.env.GH_ACTIONS_TOKEN;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function gh(path){
 const r=await fetch('https://api.github.com/repos/'+REPO+path,{headers:{Authorization:'Bearer '+ghToken,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!r.ok)fail('GITHUB_HTTP_'+r.status);return r.json();
}
function context(){
 const head=git(['rev-parse','HEAD']),source=git(['rev-parse','HEAD^']);
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_EVENT_NAME!=='push'||head!==process.env.GITHUB_SHA||process.env.GITHUB_REF_NAME!=='release/prod-'+source.slice(0,12)||git(['diff','--name-only',source,head])!=='.iberfit/production-release.json'||marker.sourceSha!==source||!ghToken||ghToken.length<16)fail('PROTECTED_CONTEXT');
 if(!verifySignatureReportScope({sourceSha:source,expectedPreviousLiveSha:previous}))fail('MARKER_SCOPE');
 return source;
}
async function identities(source){
 const branch=await gh('/git/ref/heads/canary/rc74-4');
 if(branch.object?.sha!==source)fail('CANARY_HEAD_DRIFT');
 for(const [host,sha,ref,env] of [['m26-canary.iberfit.cl',source,QA,'QA'],['app.iberfit.cl',previous,PROD,'PRODUCTION']]){
  const r=await fetch('https://'+host+'/m26/version.json?signature='+source,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!r.ok)fail('IDENTITY_HTTP');
  const v=await r.json();
  if(v.sourceSha!==sha||v.projectRef!==ref||v.qaOnly!==(ref===QA)||(ref===PROD&&(v.environment!==env||v.production!==true))){
   console.error('SIGNATURE_REPORT_IDENTITY_EXPECTED:'+host+':'+sha+':observed='+(/^[0-9a-f]{40}$/u.test(String(v.sourceSha||''))?v.sourceSha:'invalid'));
   fail('LIVE_IDENTITY_DRIFT_'+host);
  }
 }
}
async function rehearsal(){
 if(ultimate){
  const e=ULTIMATE_REHEARSAL;
  assertUltimateRehearsal(await gh('/actions/runs/'+e.run),await gh('/actions/runs/'+e.run+'/jobs?per_page=100'),await gh('/actions/runs/'+e.run+'/artifacts?per_page=100'));
  console.log('SIGNATURE_REPORT_ULTIMATE_REHEARSAL_VERIFIED:'+e.run);return;
 }
 if(marker.brand2027ReportEdgeActivation===true){
  const e=BRAND2027_REHEARSAL;
  const r=await gh('/actions/runs/'+e.run);
  const j=await gh('/actions/runs/'+e.run+'/jobs?per_page=100');
  const artifacts=await gh('/actions/runs/'+e.run+'/artifacts?per_page=100');
  assertBrand2027Rehearsal(r,j,artifacts);
  console.log('SIGNATURE_REPORT_BRAND2027_REHEARSAL_VERIFIED:'+e.run);
  return;
 }
 const r=await gh('/actions/runs/'+REHEARSAL_RUN);
 if(r.head_sha!==REHEARSAL||r.head_branch!=='ops/signature-report-edge-recovery-20261204'||r.name!=='SIGNATURE isolated report Edge rollback'||r.status!=='completed'||r.conclusion!=='success')fail('REHEARSAL');
 const j=await gh('/actions/runs/'+REHEARSAL_RUN+'/jobs?per_page=100');
 if(!j.jobs?.some(x=>x.name==='isolated-qa'&&x.conclusion==='success')||!j.jobs?.some(x=>x.name==='static'&&x.conclusion==='success'))fail('REHEARSAL_JOBS');
 const a=await gh('/actions/runs/'+REHEARSAL_RUN+'/artifacts?per_page=100');
 if(!a.artifacts?.some(x=>x.id===15903007291&&x.digest==='sha256:aa1ce7bb3c502ce216728ec4d71bb09551cef9383157d1b91d5a67e2415e45da'&&!x.expired))fail('REHEARSAL_ARTIFACT');
}
async function gates(source){
 const inventory=await gh('/actions/runs?head_sha='+source+'&per_page=100');
 verifySourceQaGates(inventory,source);
 for(const name of ['IBERFIT Connected 360 Android Native QA','IBERFIT QA Real Write Certification','IBERFIT Daily Use Visual Evidence','IBERFIT Authenticated Client Interaction','IBERFIT Admin Interaction Matrix','IBERFIT Final Production Frontend']){
  const rows=inventory.workflow_runs?.filter(x=>x.name===name&&x.head_sha===source&&x.head_branch===CANARY&&['push','workflow_dispatch'].includes(x.event)).sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at));
  if(!rows?.length||rows[0].status!=='completed'||rows[0].conclusion!=='success')fail('GATE_NOT_GREEN');
 }
 const backups=inventory.workflow_runs?.filter(x=>x.name==='IBERFIT M44 Encrypted Offsite Disaster Recovery'&&x.head_sha===source&&x.head_branch===CANARY&&x.status==='completed'&&x.conclusion==='success').sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at));
 if(!backups?.length)fail('BACKUP_NOT_READY');
 const r=backups[0],j=await gh('/actions/runs/'+r.id+'/jobs?per_page=100&filter=all'),a=await gh('/actions/runs/'+r.id+'/artifacts?per_page=100');
 const p=evaluateM44OffsiteRecovery(r,j,a);
 if(!p.ok||p.restoreTestVerified!==true||p.productionMigrationApproved!==true||p.platformRecoveryVerified!==false)fail('BACKUP_PROOF');
 console.log('SIGNATURE_REPORT_BACKUP_VERIFIED:'+p.runId);
}
function otherIdentity(raw,packages){
 const slugs=new Set(packages.map(f=>f.slug));
 return JSON.stringify(listRows(raw).filter(x=>!slugs.has(x.slug)).map(x=>[x.slug,x.id,x.version,x.verify_jwt,x.ezbr_sha256,x.status]).sort((a,b)=>a[0].localeCompare(b[0])));
}
async function probe(f){
 const res=await fetch('https://'+PROD+'.supabase.co/functions/v1/'+f.slug,{method:'POST',redirect:'error',headers:{Origin:'https://app.iberfit.cl','Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(30000)});
 await res.body?.cancel();if(res.status!==401)fail('ANON_DENIAL');
 if(!f.verifyJwt&&res.headers.get('access-control-allow-origin')!=='https://app.iberfit.cl')fail('CORS');
}
async function activate(source){
 if(!token||token.length<16)fail('MANAGEMENT_TOKEN');
 await rehearsal();await gates(source);await identities(source);
 if(ultimate){await verifyUltimateQaPackages(token);console.log('SIGNATURE_REPORT_ULTIMATE_QA_EXACT_PACKAGES_VERIFIED');}
 const packages=reportPackages(mode),before=await management(PROD,'/functions',token),other=otherIdentity(before,packages);
 verifyInvite(before);
 // Inspect both exact old/candidate packages before the first write.
 for(const f of packages)await reconcileReport(f,before,token);
 for(const f of packages){
  await identities(source);await gates(source);
  const rows=await management(PROD,'/functions',token);
  if(otherIdentity(rows,packages)!==other)fail('OTHER_EDGE_DRIFT');
  const state=await reconcileReport(f,rows,token);
  if(state.state==='prior'){
   const dir=mkdtempSync(join(tmpdir(),'signature-report-prod-'));
   try{
    const target=join(dir,'supabase','functions',f.slug);mkdirSync(target,{recursive:true});
    writeFileSync(join(dir,'supabase','config.toml'),'project_id = "signature-report-prod"\n[functions.'+f.slug+']\nverify_jwt = '+f.verifyJwt+'\n',{flag:'wx'});
    for(const x of f.candidate){const p=join(target,x.name);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,x.bytes,{flag:'wx'})}
    // A network failure can occur after the provider committed the deployment.
    // Reconcile exact live bytes; never retry or restore an unknown package.
    try{execFileSync(join(dirname(process.execPath),'npx'),['--yes','supabase@2.117.0','functions','deploy',f.slug,'--workdir',dir,'--project-ref',PROD,'--use-api','--yes',...(f.verifyJwt?[]:['--no-verify-jwt'])],{stdio:'pipe',timeout:180000,maxBuffer:1024*1024})}catch{}
   }finally{rmSync(dir,{recursive:true,force:true})}
  }
  const next=await reconcileReport(f,await management(PROD,'/functions',token),token);
  if(next.state!=='candidate')fail('DEPLOY_UNCONFIRMED_'+f.slug);
  await probe(f);console.log('SIGNATURE_REPORT_PROD_EDGE_VERIFIED:'+f.slug+':version='+next.version+':files='+next.files);
 }
 const final=await management(PROD,'/functions',token);
 if(otherIdentity(final,packages)!==other)fail('OTHER_EDGE_DRIFT');
 await verifySignatureReportLive(final,token,mode);
 await identities(source);
 console.log('SIGNATURE_REPORT_ACTIVATION_GREEN:edges=2:sql_writes=0:hosted_auth_writes=0');
}
async function waitPages(source){
 for(let i=0;i<100;i++){
  const a=await gh('/actions/runs?head_sha='+process.env.GITHUB_SHA+'&per_page=100');
  const r=a.workflow_runs?.filter(x=>x.name==='IBERFIT SIGNATURE Independent Report Edge Activation'&&x.head_sha===process.env.GITHUB_SHA&&x.head_branch===process.env.GITHUB_REF_NAME&&x.event==='push').sort((x,y)=>Date.parse(y.updated_at)-Date.parse(x.updated_at))[0];
  if(r?.status==='completed'){
   if(r.conclusion!=='success')fail('INDEPENDENT_RUN_'+r.conclusion);
   const j=await gh('/actions/runs/'+r.id+'/jobs?per_page=100');
   if(!j.jobs?.some(x=>x.name==='activate-report-edges'&&x.conclusion==='success'&&x.steps?.some(s=>s.name==='Activate only exact report emitters'&&s.conclusion==='success')))fail('ACTIVATION_JOB');
   await identities(source);console.log('SIGNATURE_REPORT_INDEPENDENT_ACTIVATION_OK:'+r.id);return;
  }
  await wait(15000);
 }
 fail('INDEPENDENT_RUN_TIMEOUT');
}
try{
 if(marker.signatureReportEdgeActivation!==true)console.log('SIGNATURE_REPORT_ACTIVATION_NOT_REQUESTED');
 else{const source=context();if(process.argv[2]==='--activate')await activate(source);else if(process.argv[2]==='--wait-pages')await waitPages(source);else fail('ARGUMENT')}
}catch(e){console.error(/^(SIGNATURE_|M44_)/u.test(String(e?.message||''))?e.message:'SIGNATURE_REPORT_ACTIVATION_FAILED');process.exitCode=1}
