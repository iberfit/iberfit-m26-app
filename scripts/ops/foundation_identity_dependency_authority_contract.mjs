import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {validateRuntimeObservation} from './foundation_identity_runtime_contract.mjs';
const read=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
const require=(condition,code)=>{if(!condition)throw Error('FOUNDATION_DEPENDENCY_AUTHORITY_'+code);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const natural=v=>Number.isSafeInteger(v)&&v>=0;
const id=r=>r.schema+'.'+r.name+'('+r.args+')';
const booleanFields=['definer','anon','authenticated','service_role','client_call_hint','assignment_call_hint','canary_call_hint','mutation_or_dynamic_hint','jwt_hint'];
const fields=['schema','name','args','sha','owner','acl_sha','volatility','language',...booleanFields];
const priorFields=['schema','name','args','sha','anon','authenticated','service_role'];
const probeTrue=['read_only','coach_iri_scope','coach_telemetry_scope','admin_iri_scope','privileged_assurance_denied','no_actor_denied'];
const probeFalse=['http_sessions_verified','writes_verified'];
function inventory(value){
 require(exact(value,['version','roots','policy_edges','policy_digest','routines'])&&value.version===1&&natural(value.roots)&&natural(value.policy_edges)&&digest(value.policy_digest)&&Array.isArray(value.routines)&&value.routines.length<=10000,'INVENTORY');
 const rows=new Map();
 for(const r of value.routines){
  require(exact(r,fields)&&['public','private'].includes(r.schema)&&
   typeof r.name==='string'&&r.name.length>0&&typeof r.args==='string'&&
   typeof r.owner==='string'&&r.owner.length>0&&typeof r.language==='string'&&r.language.length>0&&
   ['i','s','v'].includes(r.volatility)&&digest(r.sha)&&digest(r.acl_sha)&&
   booleanFields.every(k=>typeof r[k]==='boolean')&&!rows.has(id(r)),'ROUTINE');
  rows.set(id(r),r);
 }
 return rows;
}
function compare(before,after){
 const a=inventory(before),b=inventory(after),changes=[];
 for(const key of a.keys()){
  if(!b.has(key)){changes.push({signature:key,kind:'removed'});continue;}
  const changed=fields.filter(k=>a.get(key)[k]!==b.get(key)[k]);
  if(changed.length)changes.push({signature:key,kind:'changed',fields:changed});
 }
 for(const key of b.keys())if(!a.has(key))changes.push({signature:key,kind:'added'});
 const policyEdgesMatch=before.policy_edges===after.policy_edges&&before.policy_digest===after.policy_digest;
 const rootsMatch=before.roots===after.roots;
 const anonymousExecutable=after.routines.filter(r=>r.anon).length;
 return {ok:changes.length===0&&policyEdgesMatch&&rootsMatch&&anonymousExecutable===0,
  changes,policyEdgesMatch,rootsMatch,anonymousExecutable,
  routineCount:b.size,authenticatedDefinerCount:after.routines.filter(r=>r.authenticated&&r.definer).length,
  completeCallGraph:false,runtimeAuthorizationVerified:false};
}
export function validateDependencyAuthorityBaseline(b,sql,probeSql,prior,priorProbe,priorSql){
 validateRuntimeObservation(prior,priorProbe,priorSql);
 require(exact(b,['version','observed_on','inventory_sha256','environments','qa_probe_sha256','qa_probe'])&&b.version===1&&/^\d{4}-\d{2}-\d{2}$/u.test(b.observed_on)&&b.inventory_sha256===sha(sql)&&b.qa_probe_sha256===sha(probeSql)&&exact(b.environments,['production','qa']),'BASELINE');
 for(const env of ['production','qa']){
  const snap=b.environments[env],rows=inventory(snap),old=prior[env+'_dependencies'];
  require(snap.roots===old.roots&&snap.policy_edges===old.policies&&snap.policy_digest===old.policy_digest&&rows.size===old.routine_candidates,'PRIOR_SCOPE');
  for(const row of prior[env+'_candidates']){
   const actual=rows.get(id(row));
   require(actual&&priorFields.every(k=>actual[k]===row[k])&&!actual.anon,'PRIOR_ROUTINE_DRIFT');
  }
 }
 const q=b.qa_probe;
 require(exact(q,['version','environment','client_cases','positive_drafts','blocked_cross_drafts','coach_telemetry_positive',...probeTrue,...probeFalse])&&
  q.version===1&&q.environment==='QA'&&q.client_cases===2&&natural(q.positive_drafts)&&q.positive_drafts<=q.client_cases&&q.blocked_cross_drafts===q.client_cases&&
  typeof q.coach_telemetry_positive==='boolean'&&probeTrue.every(k=>q[k]===true)&&probeFalse.every(k=>q[k]===false),'QA_PROBE');
 return b;
}
export const compareDependencyAuthority=compare;
export function readDependencyAuthorityBundle(){
 const sql=read('foundation_identity_dependency_authority_inventory.sql');
 const baseline=validateDependencyAuthorityBaseline(JSON.parse(read('foundation_identity_dependency_authority_baseline.json')),sql,read('foundation_identity_dependency_qa_probe.sql'),
  JSON.parse(read('foundation_identity_runtime_observation.json')),read('foundation_identity_qa_readonly_probe.sql'),read('foundation_identity_dependency_inventory.sql'));
 return {sql,baseline};
}
