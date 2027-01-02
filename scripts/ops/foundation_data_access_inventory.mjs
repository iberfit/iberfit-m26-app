import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Stable UTF-16 order preserves existing canonical evidence across locales.
const compareCodeUnits=(a,b)=>a===b?0:a<b?-1:1;
const categories=['relations','policies','roles','buckets'];
const schemas=['public','auth','storage'];
const roles=['anon','authenticated','service_role'];
const webRoles=roles.slice(0,2);
const privilegeFlags={select:1,insert:2,update:4,delete:8,truncate:16,references:32,trigger:64,maintain:128};
const roleFlags=['superuser','bypass_rls','create_role','create_db','replication'];
const fields={
  relations:['schema','name','kind','rls','forced','owner','invoker','view_sha256','table_grants','any_column_grants','column_acl_sha256','table_acl_sha256','retained_acl_sha256','direct_ddl'],
  policies:['schema','relation','name','command','permissive','anon','authenticated','using_unconditional','check_unconditional','legacy_auth_hint','policy_sha256'],
  roles:['name','schemas',...roleFlags],
  buckets:['name','public','file_size_limit','mime_types','mime_unrestricted'],
};
const key=(kind,row)=>kind==='relations'?row.schema+'.'+row.name:kind==='policies'?row.schema+'.'+row.relation+'.'+row.name:row.name;
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const name=v=>typeof v==='string'&&/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/u.test(v);
const bucketName=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/u.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const bools=(v,keys)=>keys.every(k=>typeof v[k]==='boolean');
const hash=v=>createHash('sha256').update(v).digest('hex');
const must=(condition,code)=>{if(!condition)throw new Error('DATA_ACCESS_'+code);};
const grantMask=(v,allowed)=>exact(v,roles)&&roles.every(k=>Number.isInteger(v[k])&&v[k]>=0&&v[k]<=255&&(v[k]&~allowed)===0);
const tableKind=r=>['r','p'].includes(r.kind);
const safePublicBucket='iberfit-exercise-media';
const broadReadExceptions=new Set([
  'public.domain_transitions_v26.domain_transitions_v26_select',
  'public.feature_flags_v18.feature_flags_read',
]);
function canonical(v){
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort(compareCodeUnits).map(k=>[k,canonical(v[k])]));
  return v;
}
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));

export function validateInventory(snapshot){
  must(exact(snapshot,['version','counts',...categories])&&snapshot.version===1&&exact(snapshot.counts,categories),'SCHEMA');
  const maps={};
  for(const category of categories){
    const list=snapshot[category],n=snapshot.counts[category];
    must(Array.isArray(list)&&Number.isSafeInteger(n)&&n>0&&n===list.length,'INCOMPLETE');
    const map=new Map();
    for(const row of list){
      must(exact(row,fields[category]),'ROW_SCHEMA');
      must((category==='buckets'?bucketName:name)(row.name),'ROW_NAME');
      if(category==='relations'){
        must(schemas.includes(row.schema)&&['r','p','v','m','f'].includes(row.kind)&&name(row.owner)&&bools(row,['rls','forced','invoker']),'RELATION');
        must((['v','m'].includes(row.kind)?digest(row.view_sha256):row.view_sha256===null)&&digest(row.table_acl_sha256)&&digest(row.retained_acl_sha256)&&digest(row.column_acl_sha256),'RELATION_DIGEST');
        must(grantMask(row.table_grants,255)&&grantMask(row.any_column_grants,39),'GRANTS');
        for(const role of roles)must((row.table_grants[role]&39&~row.any_column_grants[role])===0,'COLUMN_GRANT_INCONSISTENT');
        must(exact(row.direct_ddl,webRoles)&&webRoles.every(role=>exact(row.direct_ddl[role],['direct','unsafe_grant','column_references'])&&[0,32,64,96,128,160,192,224].includes(row.direct_ddl[role].direct)&&bools(row.direct_ddl[role],['unsafe_grant','column_references'])&&
          (row.direct_ddl[role].direct&~row.table_grants[role])===0&&(!row.direct_ddl[role].column_references||(row.any_column_grants[role]&32)!==0)),'DIRECT_DDL');
      }else if(category==='policies'){
        must(schemas.includes(row.schema)&&name(row.relation)&&['r','a','w','d','*'].includes(row.command)&&bools(row,['permissive','anon','authenticated','using_unconditional','check_unconditional','legacy_auth_hint'])&&digest(row.policy_sha256),'POLICY');
      }else if(category==='roles'){
        must(roles.includes(row.name)&&bools(row,roleFlags)&&exact(row.schemas,schemas)&&schemas.every(s=>exact(row.schemas[s],['usage','create'])&&bools(row.schemas[s],['usage','create'])),'ROLE');
      }else {
        must(bools(row,['public','mime_unrestricted'])&&(row.file_size_limit===null||Number.isSafeInteger(row.file_size_limit)&&row.file_size_limit>=0)&&Array.isArray(row.mime_types)&&row.mime_types.every(m=>typeof m==='string'&&/^[a-zA-Z0-9.+*-]+\/[a-zA-Z0-9.+*-]+$/u.test(m))&&new Set(row.mime_types).size===row.mime_types.length&&(!row.mime_unrestricted||row.mime_types.length===0),'BUCKET');
      }
      const id=key(category,row);
      must(!map.has(id),'DUPLICATE');
      map.set(id,row);
    }
    maps[category]=map;
  }
  must(maps.roles.size===roles.length&&roles.every(r=>maps.roles.has(r)),'MISSING_ROLES');
  must(schemas.every(s=>snapshot.relations.some(r=>r.schema===s)),'MISSING_SCHEMA');
  for(const p of snapshot.policies)must(tableKind(maps.relations.get(p.schema+'.'+p.relation)||{}),'ORPHAN_POLICY');
  return maps;
}

// Findings distinguish structural safety exceptions from already-observed
// legacy grants; neither a matching baseline nor a clean scan certifies BOLA/RLS.
export function assessAccess(snapshot){
  validateInventory(snapshot);
  const critical=[],legacyDdl=[];
  const issue=(kind,id,code)=>critical.push({kind,id,code});
  for(const r of snapshot.relations){
    const id=key('relations',r);
    const webAccess=webRoles.some(role=>r.table_grants[role]||r.any_column_grants[role]);
    if(tableKind(r)&&!r.rls&&(r.schema==='public'||webAccess))issue('relations',id,'RLS_DISABLED');
    if(webRoles.some(role=>r.table_grants[role]&privilegeFlags.truncate))issue('relations',id,'TRUNCATE');
    if(r.kind==='v'&&webAccess&&!r.invoker)issue('relations',id,'OWNER_VIEW');
    if(['m','f'].includes(r.kind)&&webAccess)issue('relations',id,'UNREVIEWED_NON_RLS_RELATION');
    for(const role of webRoles){
      const bits=(r.table_grants[role]&(privilegeFlags.trigger|privilegeFlags.references|privilegeFlags.maintain))|(r.any_column_grants[role]&privilegeFlags.references);
      if(bits)legacyDdl.push({id,role,references:!!(bits&32),trigger:!!(bits&64),maintain:!!(bits&128)});
    }
  }
  for(const r of snapshot.roles.filter(r=>webRoles.includes(r.name))){
    if(roleFlags.some(k=>r[k])||schemas.some(s=>r.schemas[s].create))issue('roles',r.name,'ROLE_ESCALATION');
  }
  for(const p of snapshot.policies){
    const id=key('policies',p);
    if(!(p.anon||p.authenticated))continue;
    if(p.legacy_auth_hint)issue('policies',id,'LEGACY_AUTH_HINT');
    if(!p.permissive)continue;
    const broadUsing=['r','w','d','*'].includes(p.command)&&p.using_unconditional;
    const broadCheck=['a','w','*'].includes(p.command)&&p.check_unconditional;
    const reviewed=p.command==='r'&&!p.anon&&p.authenticated&&broadReadExceptions.has(id);
    if((broadUsing||broadCheck)&&!reviewed)issue('policies',id,'UNREVIEWED_UNCONDITIONAL_POLICY');
  }
  for(const b of snapshot.buckets){
    if(b.public&&b.name!==safePublicBucket)issue('buckets',b.name,'UNREVIEWED_PUBLIC_BUCKET');
    if(b.mime_unrestricted||b.mime_types.length===0||b.mime_types.includes('*/*')||!b.file_size_limit)issue('buckets',b.name,'UNBOUNDED_UPLOAD');
  }
  return {structuralPass:critical.length===0,leastPrivilegeComplete:critical.length===0&&legacyDdl.length===0,critical,legacyDdl,runtimeAuthorizationVerified:false};
}
export function compareAccess(baseline,observed){
  const before=validateInventory(baseline),after=validateInventory(observed),changes=[];
  for(const category of categories){
    for(const id of [...new Set([...before[category].keys(),...after[category].keys()])].sort(compareCodeUnits)){
      const prior=before[category].get(id),next=after[category].get(id);
      if(!prior||!next){changes.push({category,id,kind:prior?'removed':'added'});continue;}
      const changed=fields[category].filter(k=>!same(prior[k],next[k]));
      if(changed.length)changes.push({category,id,kind:'modified',fields:changed});
    }
  }
  const exposure=assessAccess(observed);
  return {ok:changes.length===0&&exposure.structuralPass,counts:observed.counts,changes,...exposure};
}
// Plan only: no SQL execution, no database credentials. Reject inherited,
// column-level or delegated privilege cases instead of broadening a revoke.
export function buildLegacyDdlPlan(snapshot){
  validateInventory(snapshot);
  must(assessAccess(snapshot).structuralPass,'REHEARSAL_UNSAFE_BASE');
  const plan=[];
  for(const row of snapshot.relations){
    for(const role of webRoles){
      const direct=row.direct_ddl[role];
      const effective=(row.table_grants[role]&224)|(row.any_column_grants[role]&32);
      if(!effective)continue;
      must(row.schema==='public'&&tableKind(row)&&!direct.unsafe_grant&&!direct.column_references&&direct.direct===effective,'REHEARSAL_UNSUPPORTED_GRANT');
      plan.push({schema:row.schema,table:row.name,role,privileges:[...(effective&32?['REFERENCES']:[]),...(effective&64?['TRIGGER']:[]),...(effective&128?['MAINTAIN']:[])]});
    }
  }
  return plan;
}

// Expected result in an isolated restored DB, deliberately NOT automatically
// applied: all non-targeted ACLs (including other roles), columns, policies,
// view definitions, buckets and role properties must remain byte-equivalent.
export function expectedLegacyDdlRemoval(snapshot){
  const plan=buildLegacyDdlPlan(snapshot),result=structuredClone(snapshot);
  const map=new Map(result.relations.map(r=>[r.schema+'.'+r.name,r]));
  for(const item of plan){
    const row=map.get(item.schema+'.'+item.table),role=item.role;
    row.table_grants[role]&=~224;
    row.any_column_grants[role]&=~32;
    row.direct_ddl[role]={direct:0,unsafe_grant:false,column_references:false};
    row.table_acl_sha256=row.retained_acl_sha256;
  }
  return result;
}
export function verifyLegacyDdlRemoval(before,after){
  const expected=expectedLegacyDdlRemoval(before);
  const result=compareAccess(expected,after);
  return {...result,ok:result.ok&&result.leastPrivilegeComplete};
}

export function validateBaseline(baseline,sql,environment){
  must(['production','qa'].includes(environment)&&exact(baseline,['version','environment','observed_on','query_sha256','inventory'])&&baseline.version===1&&baseline.environment===environment&&
    typeof baseline.observed_on==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(baseline.observed_on)&&baseline.query_sha256===hash(sql),'BASELINE');
  must(assessAccess(baseline.inventory).structuralPass,'BASELINE_EXPOSURE');
  return baseline.inventory;
}
function boundedJson(file){
  const stat=lstatSync(file);must(stat.isFile()&&stat.size>0&&stat.size<=4*1024*1024,'INPUT_FILE');
  return JSON.parse(readFileSync(file,'utf8'));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    must(process.argv.length===4,'USAGE');
    const [environment,observation]=process.argv.slice(2);
    must(['production','qa'].includes(environment),'ENVIRONMENT');
    const sql=readFileSync(new URL('./foundation_data_access_inventory.sql',import.meta.url));
    const raw=JSON.parse(readFileSync(new URL('./foundation_data_access_'+environment+'.json',import.meta.url),'utf8'));
    const baseline=validateBaseline(raw,sql,environment);
    const result=compareAccess(baseline,boundedJson(observation));
    console.log(JSON.stringify({environment,...result},null,2));
    if(!result.ok)process.exitCode=1;
  }catch(error){
    const message=String(error?.message||'');
    console.error(/^DATA_ACCESS_[A-Z_]+$/u.test(message)?message:'DATA_ACCESS_INPUT_INVALID');
    process.exitCode=1;
  }
}
