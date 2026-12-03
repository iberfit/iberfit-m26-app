// Exact local source proof, derived from the reviewed GX350 test runtime.
// This is not hosted gateway, live rollback or deployment certification.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {instantiate} from './gx350_edge_local_runtime.mjs';
import {createHash} from 'node:crypto';
import {gitBlob} from './gx350_edge_scope.mjs';
import {repositoryReader,verifyModuleGraph} from './gx350_edge_stage_rehearsal.mjs';
import {loadInventory,verifyInventory} from './verify_post_gx350_cutover_inventory.mjs';
const manifest=loadInventory();verifyInventory(manifest);
const read=repositoryReader(fileURLToPath(new URL('../../',import.meta.url)));
const uuid='00000000-0000-4000-8000-000000000001';
const PROD='https://app.iberfit.cl',QA='https://m26-canary.iberfit.cl',BAD='https://untrusted.invalid';
function buildPackage(f,kind){
 const ref=kind==='before'?manifest.previousRecordedLive:manifest.sourceSha;
 const prefix='supabase/functions/'+f.slug+'/';
 const map=new Map();
 const cfg=read(ref,'supabase/config.toml').toString('utf8').split(/\r?\n/u);
 const i=cfg.indexOf('[functions.'+f.slug+']');
 assert.ok(i>=0);assert.equal(cfg[i+1],'verify_jwt = '+String(f.slug.includes('evolution')));
 for(const entry of f.files){
  if(!entry[kind])continue;
  const name=entry.path.slice(prefix.length);
  let bytes=read(ref,entry.path);assert.equal(gitBlob(bytes),entry[kind]);
  if(name==='report-trend-contract.js'&&f.slug.includes('evolution')){
   assert.equal(bytes.toString('utf8'),"// Repository adapter. The deployment stage materializes the canonical source here.\nexport * from '../../../src/m26/workflows/report-trend-contract.js';\n");
   const mirror=manifest.additionalEdgeBuildInputs[0];bytes=read(ref,mirror.path);assert.equal(gitBlob(bytes),mirror[kind]);
  }
  assert.ok(!map.has(name));map.set(name,bytes);
 }
 const graph=verifyModuleGraph(map);
 const digest=createHash('sha256');
 for(const [n,b] of [...map].sort(([a],[b])=>a<b?-1:a>b?1:0)){
  digest.update(JSON.stringify([n,b.length,createHash('sha256').update(b).digest('hex')])+'\n');
 }
 return {files:new Map([...map].map(([n,b])=>[n,b.toString('utf8')])),graph,sourcePackageSha256:digest.digest('hex')};
}
let checks=0,instances=0;const packages=[];
for(const f of manifest.edgeTrees){
 const builds={before:buildPackage(f,'before'),after:buildPackage(f,'after')};
 for(const [kind,b] of Object.entries(builds))packages.push({slug:f.slug,kind,files:b.files.size,...b.graph,sourcePackageSha256:b.sourcePackageSha256});
 const body=f.slug.includes('evolution')?{action:'latest',reportId:uuid}:{action:'health'};
 for(const [project,origin] of [['pjhmrhejsoofmouedavw',PROD],['gjztkdwfmunnzhtvxrsu',QA]]){
  let baseline;
  for(const kind of ['before','after','before']){
   const runtime=await instantiate(builds[kind].files,project);instances++;
   try{
    const observed=[];
    for(const [method,o,token,status] of [['POST',origin,null,401],['POST',BAD,null,403],['GET',origin,null,405],['OPTIONS',origin,null,204],['POST',origin,'Bearer synthetic-invalid',401]]){
     const result=await runtime.call(method,o,body,token);
     assert.equal(result.status,status,f.slug+' '+kind+' '+method+' '+status);
     assert.equal(result.cors,o===BAD?null:o);
     if(status!==204)assert.equal(result.ok,false);
     observed.push(result);checks++;
    }
    assert.deepEqual(runtime.counts(),{authCalls:1,providerCalls:0});
    if(baseline)assert.deepEqual(observed,baseline);else baseline=observed;
   }finally{runtime.cleanup();}
  }
 }
}
console.log('POST_GX350_EDGE_LOCAL_PROOF:'+JSON.stringify({instances,checks,packages,externalPackagesStubbed:true,hostedGatewayVerified:false,hostedRollbackVerified:false,productionAuthorized:false,remoteWrites:0}));
