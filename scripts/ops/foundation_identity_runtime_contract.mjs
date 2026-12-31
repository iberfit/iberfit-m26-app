import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const local=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const require=(v,c)=>{if(!v)throw Error('FOUNDATION_RUNTIME_'+c);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const natural=v=>Number.isSafeInteger(v)&&v>=0;
// PostgreSQL jsonb display uses byte length then binary key order and spaces.
function pgJson(v){
 if(Array.isArray(v))return '['+v.map(pgJson).join(', ')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||Buffer.compare(Buffer.from(a),Buffer.from(b))).map(k=>JSON.stringify(k)+': '+pgJson(v[k])).join(', ')+'}';
 return JSON.stringify(v);
}
const id=r=>r.schema+'.'+r.name+'('+r.args+')';
const candidateFields=['schema','name','args','sha','anon','authenticated','service_role'];
const dependencyFields=['version','roots','policies','relations','storage_policies','policy_digest','routine_candidates','candidate_anon','candidate_authenticated','candidate_service_role','candidate_digest'];
const probeTrue=['no_actor','read_only','admin_scope','coach_scope','service_no_actor','anon_execute_denied'];
const probeFalse=['write_verified','http_sessions_verified'];
function validateCandidates(d,rows){
 require(exact(d,dependencyFields)&&d.version===1&&d.roots===3&&hex(d.policy_digest)&&hex(d.candidate_digest),'DEPENDENCIES');
 require(['policies','relations','storage_policies','routine_candidates','candidate_anon','candidate_authenticated','candidate_service_role'].every(k=>natural(d[k]))&&d.policies>=d.relations&&d.policies>=d.storage_policies,'COUNTS');
 require(Array.isArray(rows)&&rows.length===d.routine_candidates&&rows.length>0,'CANDIDATE_COUNT');
 const map=new Map();
 for(const r of rows){
   require(exact(r,candidateFields)&&['public','private'].includes(r.schema)&&typeof r.name==='string'&&r.name.length>0&&typeof r.args==='string'&&hex(r.sha)&&['anon','authenticated','service_role'].every(k=>typeof r[k]==='boolean')&&!map.has(id(r)),'CANDIDATE');
   map.set(id(r),r);
 }
 require(d.candidate_digest===sha(pgJson(rows)),'CANDIDATE_DIGEST');
 for(const role of ['anon','authenticated','service_role'])require(d['candidate_'+role]===rows.filter(r=>r[role]).length,'ROLE_COUNTS');
 return map;
}
export function validateRuntimeObservation(obs,probeSql,depSql){
 require(exact(obs,['version','observed_on','qa_probe','production_dependencies','qa_dependencies','production_candidates','qa_candidates','probe_sha256','dependency_sha256'])&&obs.version===1&&/^\d{4}-\d{2}-\d{2}$/.test(obs.observed_on)&&obs.probe_sha256===sha(probeSql)&&obs.dependency_sha256===sha(depSql),'OBSERVATION');
 const r=obs.qa_probe;
 require(exact(r,['version','environment','client_cases','document_positive_cases',...probeTrue,...probeFalse])&&r.version===1&&r.environment==='QA'&&r.client_cases===2&&natural(r.document_positive_cases)&&r.document_positive_cases>0&&r.document_positive_cases<=r.client_cases&&probeTrue.every(k=>r[k]===true)&&probeFalse.every(k=>r[k]===false),'QA_PROBE');
 const p=validateCandidates(obs.production_dependencies,obs.production_candidates),q=validateCandidates(obs.qa_dependencies,obs.qa_candidates);
 const prodOnly=[],qaOnly=[],changed=[];
 for(const [k,v] of p){if(!q.has(k))prodOnly.push(k);else if(pgJson(v)!==pgJson(q.get(k)))changed.push(k);}
 for(const k of q.keys())if(!p.has(k))qaOnly.push(k);
 return {qaReadOnlyPass:true,qaPositiveDocumentCases:r.document_positive_cases,qaHttpVerified:false,qaWritesVerified:false,policyEdgesMatch:obs.production_dependencies.policy_digest===obs.qa_dependencies.policy_digest,prodOnly,qaOnly,changed,completeCallGraph:false,releaseCertified:false};
}
export function readRuntimeObservation(){return validateRuntimeObservation(JSON.parse(local('foundation_identity_runtime_observation.json')),local('foundation_identity_qa_readonly_probe.sql'),local('foundation_identity_dependency_inventory.sql'));}
