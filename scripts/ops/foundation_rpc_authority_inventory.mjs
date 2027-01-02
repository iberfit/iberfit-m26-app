import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Stable UTF-16 order preserves existing canonical evidence across locales.
const compareCodeUnits=(a,b)=>a===b?0:a<b?-1:1;
const roles=['anon','authenticated','service_role'];
const flags=[...roles,'public_execute','owner_bypasses_rls'];
const fields=['name','args','owner','volatility','search_path','definition_sha256',...flags];
const environments=['production','qa'];
const publicCatalog=new Set([
  'iberfit_exercise_catalog_public_v1(p_limit integer, p_offset integer)',
  'iberfit_exercise_measurement_profiles_public_v1()',
  'iberfit_exercise_media_manifest_v1()',
]);
const sha256=s=>createHash('sha256').update(s).digest('hex');
const signature=r=>r.name+'('+r.args+')';
const exactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const validText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
function requireThat(condition,code){if(!condition)throw new Error(code);}

// JSON is data, not instructions. Never relay function bodies or raw malformed input.
export function validateInventory(snapshot){
  requireThat(exactKeys(snapshot,['version','count','schema_usage','functions'])&&snapshot.version===1,'RPC_INVENTORY_SCHEMA');
  requireThat(Array.isArray(snapshot.functions)&&Number.isSafeInteger(snapshot.count)&&snapshot.count>0&&snapshot.count===snapshot.functions.length,'RPC_INVENTORY_INCOMPLETE');
  requireThat(exactKeys(snapshot.schema_usage,roles)&&roles.every(k=>typeof snapshot.schema_usage[k]==='boolean'),'RPC_SCHEMA_USAGE_INVALID');
  const map=new Map();
  for(const row of snapshot.functions){
    requireThat(exactKeys(row,fields),'RPC_ROW_SCHEMA');
    requireThat(/^[a-z_][a-z0-9_]*$/u.test(row.name)&&typeof row.name==='string'&&validText(row.name,63)&&validText(row.args,2048)&&validText(row.owner,63)&&row.owner.length>0,'RPC_SIGNATURE_INVALID');
    requireThat(flags.every(k=>typeof row[k]==='boolean')&&['i','s','v'].includes(row.volatility),'RPC_AUTHORITY_INVALID');
    requireThat(row.search_path===null||validText(row.search_path,2048)&&row.search_path.startsWith('search_path='),'RPC_PATH_INVALID');
    requireThat(typeof row.definition_sha256==='string'&&/^[a-f0-9]{64}$/u.test(row.definition_sha256),'RPC_DIGEST_INVALID');
    const key=signature(row);
    requireThat(!map.has(key),'RPC_DUPLICATE_SIGNATURE');
    map.set(key,row);
  }
  return map;
}

export function assessExposure(snapshot){
  const map=validateInventory(snapshot);
  const issues=[];
  for(const [key,row] of map){
    if(row.public_execute)issues.push({signature:key,code:'PUBLIC_EXECUTE'});
    if(row.search_path!=='search_path=""')issues.push({signature:key,code:'SEARCH_PATH_NOT_EMPTY'});
    if(row.anon&&!publicCatalog.has(key))issues.push({signature:key,code:'UNREVIEWED_ANON_EXECUTE'});
  }
  return issues;
}

// Compare each environment to its own observed baseline. QA and PROD are not
// required to have identical functions. A changed hash alone is review-needed,
// not evidence of either a vulnerability or functional authorization.
export function compareInventory(expected,observed){
  const before=validateInventory(expected),after=validateInventory(observed);
  const changes=[];
  for(const key of [...new Set([...before.keys(),...after.keys()])].sort(compareCodeUnits)){
    if(!before.has(key)){changes.push({signature:key,kind:'added'});continue;}
    if(!after.has(key)){changes.push({signature:key,kind:'removed'});continue;}
    const changed=fields.filter(f=>before.get(key)[f]!==after.get(key)[f]);
    if(changed.length)changes.push({signature:key,kind:'modified',fields:changed});
  }
  for(const role of roles){
    if(expected.schema_usage[role]!==observed.schema_usage[role])changes.push({kind:'schema_usage',role});
  }
  const exposure=assessExposure(observed);
  return {ok:changes.length===0&&exposure.length===0,expectedCount:before.size,observedCount:after.size,changes,exposure};
}

export function validateBaseline(baseline,sql){
  requireThat(exactKeys(baseline,['version','observed_on','query_sha256','environments'])&&baseline.version===1&&
    typeof baseline.observed_on==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(baseline.observed_on)&&baseline.query_sha256===sha256(sql)&&exactKeys(baseline.environments,environments),'RPC_BASELINE_INVALID');
  for(const env of environments){
    requireThat(assessExposure(baseline.environments[env]).length===0,'RPC_BASELINE_UNREVIEWED_EXPOSURE');
  }
  return baseline;
}
export function compareEnvironment(baseline,sql,environment,observed){
  validateBaseline(baseline,sql);
  requireThat(environments.includes(environment),'RPC_ENVIRONMENT_INVALID');
  return compareInventory(baseline.environments[environment],observed);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    requireThat(process.argv.length===4,'USAGE: foundation_rpc_authority_inventory.mjs production|qa observation.json');
    const [environment,file]=process.argv.slice(2);
    const sql=readFileSync(new URL('./foundation_rpc_authority_inventory.sql',import.meta.url));
    const baseline=JSON.parse(readFileSync(new URL('./foundation_rpc_authority_baseline.json',import.meta.url),'utf8'));
    const observed=JSON.parse(readFileSync(file,'utf8'));
    const result=compareEnvironment(baseline,sql,environment,observed);
    console.log(JSON.stringify({environment,...result},null,2));
    if(!result.ok)process.exitCode=1;
  }catch(error){
    // JSON parser/OS errors can contain untrusted content or credentials in paths.
    const message=String(error?.message||'');
    console.error(/^RPC_[A-Z_]+$/u.test(message)||message.startsWith('USAGE:')?message:'RPC_OBSERVATION_UNREADABLE');
    process.exitCode=1;
  }
}
