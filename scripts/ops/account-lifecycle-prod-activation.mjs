// Independent, exact-marker, forward-only after use. No Auth/Edge writes.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {buildAccountActivationEvidence,buildProtectedAccountInstall,accountCatalogReadbackSql,classifyAccountCatalog} from './account-lifecycle-activation-evidence.mjs';
import {ACCOUNT_PREVIOUS,ACCOUNT_V5_PREVIOUS,validateAccountMarker,verifyAccountReleaseScope} from '../release/verify_account_lifecycle_scope.mjs';
import {verifySourceQaGates} from '../release/verify_source_qa_gates.mjs';
import {evaluateM44OffsiteRecovery} from '../data-safety/check_m44_offsite_recovery_readiness.mjs';
import {verifySignatureReportLive} from '../release/verify_signature_report_edges.mjs';
import {SQL,ACCOUNT_SQL,certifyAlreadyActiveBackend} from '../release/verify_backend_preactivated.mjs';
import {
 accountV5ReadbackSql,
 classifyAccountV5,
 buildAccountV5Install,
 buildAccountV5CombinedQa
} from './account-lifecycle-v5-activation.mjs';
import {runLiveM1PostuseGate} from '../release/m1_postuse_recovery_gate.mjs';
const REPO='iberfit/iberfit-m26-app',BRANCH='canary/rc74-4',QA='gjztkdwfmunnzhtvxrsu',PROD='pjhmrhejsoofmouedavw';
const EDGE='iberfit-admin-user-decommission-v1',EDGE_BLOB='6d23f595acd18bfbe8acf3d711159791bb508a32';
const EDGE_DIGEST='2f30798cc2b1540ff133ebc65a2feabba3340184409a4d7494afcafc0958908c';
const fail=c=>{throw Error('ACCOUNT_RELEASE_'+c);};
const git=args=>execFileSync('/usr/bin/git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:20000,maxBuffer:16*1024*1024}).trim();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const rows=r=>Array.isArray(r)?r:r?.result;
function marker(){
 const m=JSON.parse(readFileSync('.iberfit/production-release.json','utf8'));
 if(m.accountLifecycleActivation===undefined)return null;
 if(validateAccountMarker(m,{sourceSha:m.sourceSha,expectedPreviousLiveSha:m.expectedPreviousLiveSha})!=='activation')fail('ACTIVATION_MARKER');
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_REF_NAME!=='release/prod-'+m.sourceSha.slice(0,12)||
 git(['rev-parse','HEAD'])!==process.env.GITHUB_SHA||git(['rev-parse','HEAD^'])!==m.sourceSha||
 git(['diff','--name-only',m.sourceSha,'HEAD'])!=='.iberfit/production-release.json')fail('PROTECTED_CONTEXT');
 verifyAccountReleaseScope(m,{sourceSha:m.sourceSha,expectedPreviousLiveSha:m.expectedPreviousLiveSha});
 if(git(['rev-parse',m.sourceSha+':supabase/functions/'+EDGE+'/index.ts'])!==EDGE_BLOB)fail('EDGE_SOURCE_BLOB');
 return m;
}
async function json(url,token,body){
 const response=await fetch(url,{method:body===undefined?'GET':'POST',redirect:'error',cache:'no-store',
 headers:{Accept:'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(body===undefined?30000:120000)});
 if(!response.ok){await response.body?.cancel();fail('HTTP_'+response.status);}
 return response.json();
}
const gh=p=>json('https://api.github.com/repos/'+REPO+p,process.env.GH_ACTIONS_TOKEN);
function mg(ref,path,body){if(![QA,PROD].includes(ref))fail('PROJECT');return json('https://api.supabase.com/v1/projects/'+ref+path,process.env.SUPABASE_ACCESS_TOKEN,body);}
const read=(ref,query)=>mg(ref,'/database/query/read-only',{query});
const run=(ref,query)=>mg(ref,'/database/query',{query});
async function live(source,previous=ACCOUNT_PREVIOUS){
 const [ref,canary,prod]=await Promise.all([gh('/git/ref/heads/canary/rc74-4'),json('https://m26-canary.iberfit.cl/m26/version.json?account='+Date.now()),json('https://app.iberfit.cl/m26/version.json?account='+Date.now())]);
 if(ref.object?.sha!==source||canary.sourceSha!==source||canary.sourceBranch!==BRANCH||canary.projectRef!==QA||canary.environment!=='QA'||canary.qaOnly!==true||canary.production!==false)fail('CANARY_DRIFT');
 if(prod.sourceSha!==previous||prod.projectRef!==PROD||prod.environment!=='PRODUCTION'||prod.qaOnly!==false||prod.production!==true)fail('PROD_LIVE_DRIFT');
}
async function freshProof(source){
 const inventory=await gh('/actions/runs?head_sha='+source+'&per_page=100');
 verifySourceQaGates(inventory,source);
 const backup=inventory.workflow_runs?.filter(r=>r.name==='IBERFIT M44 Encrypted Offsite Disaster Recovery'&&r.head_sha===source&&r.head_branch===BRANCH&&r.status==='completed'&&r.conclusion==='success').sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at))[0];
 if(!backup)fail('FRESH_EXACT_M44_REQUIRED');
 const [jobs,artifacts]=await Promise.all([gh('/actions/runs/'+backup.id+'/jobs?per_page=100&filter=all'),gh('/actions/runs/'+backup.id+'/artifacts?per_page=100')]);
 const proof=evaluateM44OffsiteRecovery(backup,jobs,artifacts);
 if(!proof.ok||!proof.productionMigrationApproved||proof.platformRecoveryVerified!==false)fail('M44_PROOF');
 console.log('ACCOUNT_RELEASE_M44_VERIFIED:'+proof.runId);
}
async function unchangedEdge(ref){
 const raw=await mg(ref,'/functions'),list=Array.isArray(raw)?raw:raw?.functions;
 const matches=list?.filter(e=>e.slug===EDGE)||[],e=matches[0];
 if(matches.length!==1||e.status!=='ACTIVE'||e.verify_jwt!==true||e.ezbr_sha256!==EDGE_DIGEST)fail('EDGE_METADATA_DRIFT');
 const response=await fetch('https://'+ref+'.supabase.co/functions/v1/'+EDGE,{method:'POST',redirect:'error',headers:{Origin:ref===PROD?'https://app.iberfit.cl':'https://m26-canary.iberfit.cl','Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(30000)});
 await response.body?.cancel();
 if(response.status!==401)fail('EDGE_ANONYMOUS_DENIAL');
 return raw;
}
function assertCertificate(raw,expected){
 if(!rows(raw)?.some(r=>r.certification===expected))fail('CERTIFICATE_MISSING:'+expected);
}
async function accountState(ref){return classifyAccountCatalog(await read(ref,accountCatalogReadbackSql()),ref===PROD?'PRODUCTION':'QA');}
async function stableBackend(state){
 const edge=await unchangedEdge(PROD);
 const proof=await verifySignatureReportLive(edge,process.env.SUPABASE_ACCESS_TOKEN,{ultimate360:true});
 const sql=await read(PROD,state==='candidate'?ACCOUNT_SQL:SQL);
 certifyAlreadyActiveBackend(sql,edge,{signatureReportProof:proof});
 await runLiveM1PostuseGate({token:process.env.SUPABASE_ACCESS_TOKEN});
}
async function accountV5State(ref){
 return classifyAccountV5(
  await read(ref,accountV5ReadbackSql()),
  ref===PROD?'PRODUCTION':'QA'
 );
}

async function activateV5(m){
 if(!process.env.SUPABASE_ACCESS_TOKEN)fail('MANAGEMENT_TOKEN');

 await live(m.sourceSha,ACCOUNT_V5_PREVIOUS);
 await freshProof(m.sourceSha);

 const state=await accountV5State(PROD);
 await stableBackend('candidate');

 if(state==='v5'){
  console.log('ACCOUNT_V5_ALREADY_ACTIVE_VERIFIED');
  return;
 }

 if(state!=='v4')fail('V5_PRODUCTION_BASELINE');

 // QA retains its exact prior catalog. Certify both generations atomically.
 if(await accountState(QA)!=='prior')fail('V5_QA_BASELINE_NOT_EXACT');
 await unchangedEdge(QA);
 assertCertificate(await run(QA,buildAccountV5CombinedQa({projectRef:QA})),
  'ACCOUNT_QA_V4_V5_COMBINED_PASS');
 if(await accountState(QA)!=='prior')fail('V5_QA_RESTORE');

 await live(m.sourceSha,ACCOUNT_V5_PREVIOUS);
 await freshProof(m.sourceSha);

 assertCertificate(
  await run(PROD,buildAccountV5Install({
   projectRef:PROD,dryRun:true
  })),
  'ACCOUNT_V5_DRYRUN_PASS'
 );

 if(await accountV5State(PROD)!=='v4')
  fail('V5_PRODUCTION_RESTORE');

 await live(m.sourceSha,ACCOUNT_V5_PREVIOUS);
 await freshProof(m.sourceSha);

 let error;
 try{
  await run(PROD,buildAccountV5Install({
   projectRef:PROD,dryRun:false
  }));
 }catch(e){error=e;}

 // Ambiguous responses require exact readback, never blind retry.
 if(await accountV5State(PROD)!=='v5'){
  if(error)throw error;
  fail('V5_COMMIT_UNVERIFIED');
 }

 await stableBackend('candidate');
 await live(m.sourceSha,ACCOUNT_V5_PREVIOUS);

 console.log('ACCOUNT_V5_PROD_BACKEND_CERTIFIED:catalog=9:ledger=6:edge_unchanged=true:auth_writes=0:historical_reconciliation=0');
}

async function activate(m){
 if(m.accountLifecycleGeneration===5)return activateV5(m);
 if(!process.env.SUPABASE_ACCESS_TOKEN)fail('MANAGEMENT_TOKEN');
 await live(m.sourceSha);await freshProof(m.sourceSha);
 const state=await accountState(PROD);
 await stableBackend(state);
 if(state==='candidate'){console.log('ACCOUNT_RELEASE_ALREADY_ACTIVE_VERIFIED');return;}
 if(await accountState(QA)!=='prior')fail('QA_BASELINE_NOT_EXACT');
 await unchangedEdge(QA);
 assertCertificate(await run(QA,buildAccountActivationEvidence({mode:'qa-rollback',projectRef:QA})),'ACCOUNT_ACTIVATION_QA_EXACT_CATALOG_ROLLBACK_PASS');
 const pkg=execFileSync(process.execPath,['scripts/ops/account-lifecycle-qa-package.mjs','--project-ref',QA,'--invitation-guard'],{encoding:'utf8',timeout:20000,maxBuffer:1024*1024}).replace(/\r\n/gu,'\n');
 assertCertificate(await run(QA,pkg),'ACCOUNT_INVITATION_DECOMMISSION_GUARD_QA_PASS');
 if(await accountState(QA)!=='prior')fail('QA_RESTORE');
 await live(m.sourceSha);await freshProof(m.sourceSha);
 assertCertificate(await run(PROD,buildProtectedAccountInstall({projectRef:PROD,dryRun:true})),'ACCOUNT_PROD_PREUSE_ROLLBACK_PASS');
 if(await accountState(PROD)!=='prior')fail('DRYRUN_RESTORE');
 await live(m.sourceSha);await freshProof(m.sourceSha);
 let error;
 try{await run(PROD,buildProtectedAccountInstall({projectRef:PROD,dryRun:false}));}catch(e){error=e;}
 // A timeout can occur after commit. Never blindly retry or roll back used data.
 if(await accountState(PROD)!=='candidate'){if(error)throw error;fail('COMMIT_UNVERIFIED');}
 await stableBackend('candidate');await live(m.sourceSha);
 console.log('ACCOUNT_RELEASE_PROD_BACKEND_CERTIFIED:catalog=9:ledger=5:edge_unchanged=true:auth_writes=0:historical_reconciliation=0');
}
async function waitPages(m){
 for(let i=0;i<180;i++){
  const data=await gh('/actions/runs?head_sha='+process.env.GITHUB_SHA+'&per_page=100');
  const job=data.workflow_runs?.filter(r=>r.name==='IBERFIT Account Lifecycle Independent Activation'&&r.event==='push'&&r.head_sha===process.env.GITHUB_SHA&&r.head_branch===process.env.GITHUB_REF_NAME).sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at))[0];
  if(job?.status==='completed'){if(job.conclusion!=='success')fail('INDEPENDENT_RUN_'+job.conclusion);await live(m.sourceSha,m.accountLifecycleGeneration===5?ACCOUNT_V5_PREVIOUS:ACCOUNT_PREVIOUS);console.log('ACCOUNT_RELEASE_INDEPENDENT_RUN_OK:'+job.id);return;}
  await pause(15000);
 }
 fail('INDEPENDENT_RUN_TIMEOUT');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const m=marker();
  if(m){if(!process.env.GH_ACTIONS_TOKEN)fail('ACTIONS_TOKEN');if(process.argv[2]==='--activate')await activate(m);else if(process.argv[2]==='--wait-pages')await waitPages(m);else fail('MODE');}
  else console.log('ACCOUNT_RELEASE_NOT_REQUESTED');
 }catch(e){const msg=String(e?.message||'');console.error(/^(ACCOUNT_|M44_|SIGNATURE_|CUTOVER_|M1_)/u.test(msg)?msg:'ACCOUNT_RELEASE_FAILED');process.exitCode=1;}
}
