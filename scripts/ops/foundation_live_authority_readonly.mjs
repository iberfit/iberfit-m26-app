import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateBaseline as validateRpc,compareInventory as compareRpc} from './foundation_rpc_authority_inventory.mjs';
import {validateBaseline as validateData,compareAccess} from './foundation_data_access_inventory.mjs';

import {readIdentityBundle,compareIdentityAuthority} from './foundation_identity_authority_contract.mjs';

import {readDependencyAuthorityBundle,compareDependencyAuthority} from './foundation_identity_dependency_authority_contract.mjs';

const trustedRef='refs/heads/canary/rc74-4';
const projects=Object.freeze({production:'pjhmrhejsoofmouedavw',qa:'gjztkdwfmunnzhtvxrsu'});
const read=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
const must=(condition,code)=>{if(!condition)throw new Error('FOUNDATION_LIVE_'+code);};
const maxBytes=4*1024*1024;
async function readInventory(response){
  must(response.status===201&&response.ok,'HTTP');
  const declared=response.headers.get('content-length');
  must(declared===null||/^\d+$/u.test(declared)&&Number(declared)<=maxBytes,'SIZE');
  must(response.body&&typeof response.body.getReader==='function','BODY');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let n=0,body='';
  try{
    while(true){
      const part=await reader.read();if(part.done)break;
      n+=part.value.byteLength;must(n<=maxBytes,'SIZE');
      body+=decoder.decode(part.value,{stream:true});
    }
    body+=decoder.decode();
  }finally{await reader.cancel().catch(()=>{});}
  const json=JSON.parse(body);
  must(Array.isArray(json)&&json.length===1&&json[0]&&Object.keys(json[0]).length===1&&Object.hasOwn(json[0],'inventory'),'RESPONSE');
  return typeof json[0].inventory==='string'?JSON.parse(json[0].inventory):json[0].inventory;
}
export async function auditLiveAuthority({token,ref,protectedRef,fetchImpl=globalThis.fetch}){
  must(ref===trustedRef&&protectedRef==='true','PROTECTED_REF_REQUIRED');
  must(typeof token==='string'&&token.length>=20&&!/[\r\n]/u.test(token),'TOKEN_REQUIRED');
  const rpcSql=read('foundation_rpc_authority_inventory.sql'),rpc=JSON.parse(read('foundation_rpc_authority_baseline.json'));
  const dataSql=read('foundation_data_access_inventory.sql');
  // Validate all trusted baselines before making a single network request.
  validateRpc(rpc,rpcSql);
  const data=Object.fromEntries(Object.keys(projects).map(env=>[env,validateData(JSON.parse(read('foundation_data_access_'+env+'.json')),dataSql,env)]));
  const identity=readIdentityBundle(),dependency=readDependencyAuthorityBundle();
  const evidence=[];
  for(const [env,project] of Object.entries(projects)){
    for(const [category,query,baseline,compare] of [
      ['rpc',rpcSql,rpc.environments[env],compareRpc],
      ['data',dataSql,data[env],compareAccess],
      ['identity',identity.sql,identity.baseline,(base,observed)=>compareIdentityAuthority(base,env,observed)],
      ['dependency',dependency.sql,dependency.baseline.environments[env],compareDependencyAuthority],
    ]){
      // Supabase read-only endpoint. No general query API, redirects, arbitrary
      // project, retry with privileged credentials, body logging or write fallback.
      const response=await fetchImpl('https://api.supabase.com/v1/projects/'+project+'/database/query/read-only',{
        method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({query}),redirect:'error',signal:AbortSignal.timeout(40000),
      });
      const observation=await readInventory(response),result=compare(baseline,observation);
      evidence.push({environment:env,category,ok:result.ok,changes:result.changes.length,
        critical:category==='rpc'?result.exposure.length:category==='data'?result.critical.length:undefined,
        targetReconciled:category==='identity'?result.targetReconciled:undefined,
        targetDifferences:category==='identity'?result.targetDifferences.length:undefined,
        dependencyRoutineCount:category==='dependency'?result.routineCount:undefined,
        dependencyPolicyEdgesMatch:category==='dependency'?result.policyEdgesMatch:undefined,
        dependencyAnonymousExecutable:category==='dependency'?result.anonymousExecutable:undefined,
        legacyDdl:category==='data'?result.legacyDdl.length:undefined,
        leastPrivilegeComplete:category==='data'?result.leastPrivilegeComplete:undefined});
    }
  }
  return {ok:evidence.every(e=>e.ok),evidence,runtimeAuthorizationVerified:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const result=await auditLiveAuthority({token:process.env.SUPABASE_ACCESS_TOKEN,ref:process.env.GITHUB_REF,protectedRef:process.env.GITHUB_REF_PROTECTED});
    console.log(JSON.stringify(result,null,2));
    if(!result.ok)process.exitCode=1;
  }catch(error){
    const message=String(error?.message||'');
    console.error(/^FOUNDATION_LIVE_[A-Z_]+$/u.test(message)?message:'FOUNDATION_LIVE_OBSERVATION_FAILED');
    process.exitCode=1;
  }
}
