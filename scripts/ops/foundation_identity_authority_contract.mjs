import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {validateBaseline as validateAccessBaseline,buildLegacyDdlPlan,expectedLegacyDdlRemoval} from './foundation_data_access_inventory.mjs';
// Stable UTF-16 order preserves existing canonical evidence across locales.
const compareCodeUnits=(a,b)=>a===b?0:a<b?-1:1;
const local=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
const canonicalMigration=()=>readFileSync(new URL('../../supabase/migrations/20261005235000_canary_enabled_rpc_scoped_disclosure_v1.sql',import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const key=x=>x.schema+'.'+x.name+'('+x.args+')';
const names=[
 'private.iberfit_client_id()','private.iberfit_role()','private.is_assigned_coach(target_client uuid)',
 'public.iberfit_can_access_client_v26(p_client_id uuid)','public.iberfit_canary_enabled_v26(p_client_id uuid)',
 'public.iberfit_client_id()','public.iberfit_current_role_v26()','public.iberfit_role()','public.is_assigned_coach(target_client uuid)',
];
const changed=new Set([names[0],names[2],names[4]]);
const fields=['schema','name','args','sha','owner','definer','volatility','configuration','acl','grants'];
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const must=(yes,code)=>{if(!yes)throw new Error('FOUNDATION_IDENTITY_'+code);};
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort(compareCodeUnits).map(k=>[k,canonical(v[k])])):v;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const roles=['anon','authenticated','service_role'];
function inventory(snapshot){
 must(exact(snapshot,['version','count','routines'])&&snapshot.version===1&&snapshot.count===names.length&&Array.isArray(snapshot.routines)&&snapshot.routines.length===names.length,'SCOPE');
 const map=new Map();
 for(const row of snapshot.routines){
   must(exact(row,fields)&&names.includes(key(row))&&!map.has(key(row)),'ROUTINE');
   must(digest(row.sha)&&typeof row.owner==='string'&&typeof row.definer==='boolean'&&['s','v','i'].includes(row.volatility)&&Array.isArray(row.configuration)&&row.configuration.every(x=>typeof x==='string')&&Array.isArray(row.acl)&&row.acl.every(x=>typeof x==='string')&&exact(row.grants,roles)&&roles.every(k=>typeof row.grants[k]==='boolean'),'METADATA');
   map.set(key(row),row);
 }
 return map;
}
export function validateIdentityBaseline(baseline,sql,migration){
 must(exact(baseline,['version','observed_on','inventory_sha256','canonical_canary_migration_sha256','production','qa','sources'])&&baseline.version===1&&baseline.inventory_sha256===sha(sql)&&baseline.canonical_canary_migration_sha256===sha(migration),'BASELINE');
 const prod=inventory(baseline.production),qa=inventory(baseline.qa);
 must(Array.isArray(baseline.sources)&&baseline.sources.length===names.length,'SOURCES');
 const seen=new Set();
 for(const row of baseline.sources){
   must(exact(row,['schema','name','args','production','qa'])&&names.includes(key(row))&&!seen.has(key(row)),'SOURCES');
   seen.add(key(row));
   const p=prod.get(key(row)),q=qa.get(key(row));
   must(typeof row.production==='string'&&typeof row.qa==='string'&&sha(row.production)===p.sha&&sha(row.qa)===q.sha,'SOURCE_HASH');
   must((p.sha!==q.sha)===changed.has(key(row))&&fields.filter(k=>k!=='sha').every(k=>same(p[k],q[k])),'UNEXPECTED_DIFF');
   must(p.owner==='postgres'&&p.volatility==='s'&&same(p.configuration,['search_path=""'])&&!p.grants.anon&&p.grants.authenticated&&p.grants.service_role===(p.schema==='public')&&
     same([...p.acl].sort(compareCodeUnits),['authenticated=X/postgres','postgres=X/postgres',...(p.schema==='public'?['service_role=X/postgres']:[])].sort(compareCodeUnits)),'AUTHORITY_METADATA');
 }
 // The repository's already-existing Canary migration must carry the exact
 // same SQL function body as QA (DDL formatting may differ).
 const canary=baseline.sources.find(x=>key(x)===names[4]);
 const getBody=s=>s.match(/\$function\$([\s\S]*?)\$function\$/u)?.[1];
 must(getBody(migration)===getBody(canary.qa),'CANARY_CANONICAL_BODY');
 return baseline;
}
export function compareIdentityAuthority(baseline,environment,observed){
 must(['production','qa'].includes(environment),'ENVIRONMENT');
 const before=inventory(baseline[environment]),target=inventory(baseline.qa),actual=inventory(observed);
 const changes=[],targetDifferences=[];
 for(const id of names){
   const diff=fields.filter(k=>!same(before.get(id)[k],actual.get(id)[k]));
   if(diff.length)changes.push({signature:id,fields:diff});
   if(!fields.every(k=>same(target.get(id)[k],actual.get(id)[k])))targetDifferences.push(id);
 }
 return {ok:changes.length===0,changes,targetReconciled:targetDifferences.length===0,targetDifferences,actualRoleIsolationVerified:false};
}
const sig=row=>row.schema+'.'+row.name+(row.args?'(uuid)':'()');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
function assertSnapshot(snapshot,label){
 const rows=snapshot.routines.map(r=>{
   const acl=r.acl.map(quote).join(',');
   return '('+[quote(sig(r)),quote(r.sha),quote(r.owner),r.definer,quote(r.volatility),'ARRAY['+acl+']::text[]',r.grants.anon,r.grants.authenticated,r.grants.service_role].join(',')+')';
 }).join(',\n');
 return `DO $verify$
 DECLARE r record; actual record;
 BEGIN
 FOR r IN SELECT * FROM (VALUES ${rows}) as x(signature,sha,owner,definer,volatility,acl,anon,authenticated,service_role) LOOP
   SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') AS sha,
     pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer,p.provolatile::text AS volatility,
     p.proconfig AS config,ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl,
     pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon,
     pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
     pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role
   INTO actual FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(r.signature);
   IF NOT FOUND OR actual.sha IS DISTINCT FROM r.sha OR actual.owner IS DISTINCT FROM r.owner OR
       actual.definer IS DISTINCT FROM r.definer OR actual.volatility IS DISTINCT FROM r.volatility OR
       actual.config IS DISTINCT FROM ARRAY['search_path=""']::text[] OR actual.acl IS DISTINCT FROM r.acl OR
       actual.anon IS DISTINCT FROM r.anon OR actual.authenticated IS DISTINCT FROM r.authenticated OR
       actual.service_role IS DISTINCT FROM r.service_role THEN
      RAISE EXCEPTION 'FOUNDATION_IDENTITY_${label}_DIVERGED:%', r.signature;
   END IF;
 END LOOP;
 END
 $verify$;
`;
}
// Hex is only a lossless transport for SHA-verified catalog source, preserving CRLF through psql.
const createSource=(s,env)=>"DO $restore$ BEGIN EXECUTE pg_catalog.convert_from(pg_catalog.decode('"+Buffer.from(s[env],'utf8').toString('hex')+"','hex'),'UTF8'); END $restore$;\n";
const grantSource=r=>`REVOKE ALL ON FUNCTION ${sig(r)} FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION ${sig(r)} TO authenticated${r.schema==='public'?',service_role':''};
`;
const tableKeys=['public.clients','public.client_app_profiles','public.documents','public.m26_training_sessions_v43','storage.objects','public.appointments','public.coach_private_notes_v26','public.command_events_v26'];
const policyRoles={'{authenticated}':'authenticated','{public}':'PUBLIC','{service_role}':'service_role'};
function policyDigest(p){
 // PostgreSQL jsonb canonical key ordering and display for these three fields.
 const roles=p.roles.slice(1,-1).split(',').map(r=>r==='public'?'PUBLIC':r).sort(compareCodeUnits);
 return sha('{"check": '+JSON.stringify(p.with_check)+', "roles": ['+roles.map(r=>JSON.stringify(r)).join(', ')+'], "using": '+JSON.stringify(p.qual)+'}');
}
const commandCode={SELECT:'r',INSERT:'a',UPDATE:'w',DELETE:'d',ALL:'*'};
function policySql(fixture){
 must(exact(fixture,['version','observed_on','policies','tables'])&&fixture.version===1&&fixture.policies.length===22&&fixture.tables.length===8,'POLICY_FIXTURE');
 const observed=JSON.parse(local('foundation_data_access_production.json')).inventory;
 const tables=new Set(),policies=new Set();let sql='';const evidence=[];
 const bits={SELECT:1,INSERT:2,UPDATE:4,DELETE:8};
 for(const t of fixture.tables){
   const id=t.schema+'.'+t.name;
   must(tableKeys.includes(id)&&!tables.has(id)&&t.rls===true&&t.forced===false,'POLICY_TABLE');tables.add(id);
   sql+=`ALTER TABLE ${id} ENABLE ROW LEVEL SECURITY;\n`;
   for(const [role,grants] of [['anon',t.anon_grants],['authenticated',t.auth_grants],['service_role',t.service_grants]]){
      must(Array.isArray(grants)&&grants.every(x=>['SELECT','INSERT','UPDATE','DELETE'].includes(x)),'POLICY_GRANTS');
      const ref=observed.relations.find(r=>r.schema===t.schema&&r.name===t.name);
      must(ref&&ref.rls===t.rls&&ref.forced===t.forced&&grants.reduce((mask,p)=>mask|bits[p],0)===(ref.table_grants[role]&15),'POLICY_GRANT_DRIFT');
      if(grants.length)sql+=`GRANT ${grants.join(',')} ON ${id} TO ${role};\n`;
   }
 }
 for(const p of fixture.policies){
    const id=p.schemaname+'.'+p.tablename,policy=id+'.'+p.policyname;
    must(tables.has(id)&&/^[a-z_][a-z0-9_]*$/u.test(p.policyname)&&!policies.has(policy)&&['PERMISSIVE','RESTRICTIVE'].includes(p.permissive)&&['SELECT','INSERT','UPDATE','DELETE','ALL'].includes(p.cmd)&&Object.hasOwn(policyRoles,p.roles),'POLICY');
    for(const v of [p.qual,p.with_check])must(v===null||typeof v==='string'&&!/[;$]/u.test(v)&&!v.includes('--')&&!v.includes('/*'),'POLICY_EXPRESSION');
    const ref=observed.policies.find(x=>x.schema===p.schemaname&&x.relation===p.tablename&&x.name===p.policyname);
    must(ref&&ref.command===commandCode[p.cmd]&&ref.permissive===(p.permissive==='PERMISSIVE')&&ref.policy_sha256===policyDigest(p),'POLICY_DIGEST');
    policies.add(policy);evidence.push({schema:p.schemaname,table:p.tablename,name:p.policyname,digest:ref.policy_sha256,command:ref.command,permissive:ref.permissive});
    sql+=`CREATE POLICY ${p.policyname} ON ${id} AS ${p.permissive} FOR ${p.cmd} TO ${policyRoles[p.roles]}${p.qual?' USING ('+p.qual+')':''}${p.with_check?' WITH CHECK ('+p.with_check+')':''};\n`;
 }
 for(const r of observed.policies.filter(p=>p.schema==='public'&&tables.has(p.schema+'.'+p.relation))){
   must(policies.has(r.schema+'.'+r.relation+'.'+r.name),'POLICY_FIXTURE_INCOMPLETE');
 }
 return {sql,evidence};
}
function assertPolicySnapshot(evidence){
 const rows=evidence.map(p=>'('+[p.schema,p.table,p.name,p.digest,p.command].map(quote).join(',')+','+p.permissive+')').join(',\n');
 return `DO $verify_policies$
 DECLARE r record; actual record;
 BEGIN
 FOR r IN SELECT * FROM (VALUES ${rows}) AS x(schema_name,table_name,policy_name,digest,command,permissive) LOOP
 SELECT p.polcmd::text AS command,p.polpermissive AS permissive,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
     'roles',(SELECT jsonb_agg(role ORDER BY role) FROM
        (SELECT CASE WHEN pr=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(pr) END AS role FROM unnest(p.polroles) pr) roles),
     'using',pg_catalog.pg_get_expr(p.polqual,p.polrelid),'check',pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid)
 )::text,'UTF8')),'hex') AS digest
 INTO actual FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname=r.schema_name AND c.relname=r.table_name AND p.polname=r.policy_name;
 IF NOT FOUND OR actual.command IS DISTINCT FROM r.command OR actual.permissive IS DISTINCT FROM r.permissive OR actual.digest IS DISTINCT FROM r.digest THEN
    RAISE EXCEPTION 'FOUNDATION_IDENTITY_POLICY_DRIFT:%',r.policy_name;
 END IF;
 END LOOP;
 END
 $verify_policies$;\n`;
}
export function buildIdentityRehearsal(baseline,sql,migration,policyFixture,setup,before,after){
 validateIdentityBaseline(baseline,sql,migration);
 // All DDL is emitted only inside the guarded, disposable fixture transaction.
 const by=new Map(baseline.sources.map(s=>[key(s),s]));
 const order=[names[1],names[0],names[2],names[7],names[5],names[8],names[6],names[3],names[4]];
 const source=order.map(id=>createSource(by.get(id),'production')+grantSource(by.get(id))).join('\n');
 const target=[names[0],names[2]].map(id=>createSource(by.get(id),'qa')).join('\n')+'\n'+migration;
 const rollback=[names[0],names[2],names[4]].map(id=>createSource(by.get(id),'production')).join('\n');
 const policies=policySql(policyFixture),policyGuard=assertPolicySnapshot(policies.evidence);
 return [setup,source,policies.sql,policyGuard,assertSnapshot(baseline.production,'PROD_BASELINE'),before,
  'SET LOCAL ROLE postgres;\n',target,assertSnapshot(baseline.qa,'QA_TARGET'),policyGuard,after,
  'SET LOCAL ROLE postgres;\n',rollback,assertSnapshot(baseline.production,'ROLLBACK'),policyGuard,
  "SELECT 'FOUNDATION_IDENTITY_EXACT_SOURCE_POLICY_MATRIX_PASS';\nRESET ROLE;\nROLLBACK;\n"].join('\n');
}
// Full-restored-catalog rehearsal only. No credentials, no hosted execution,
// no COMMIT, and no canonical migration notification (the exact QA bodies
// are already verified against the canonical migration by validateIdentityBaseline).
export function buildFullRestoredRehearsal(baseline,sql,migration,accessBaseline,accessSql){
 validateIdentityBaseline(baseline,sql,migration);
 const access=validateAccessBaseline(accessBaseline,accessSql,'production');
 const plan=buildLegacyDdlPlan(access),expected=expectedLegacyDdlRemoval(access);
 const ident=s=>'"'+s.replaceAll('"','""')+'"';
 const assertAccess=(snapshot,label)=>{
   const encoded=Buffer.from(JSON.stringify(snapshot),'utf8').toString('hex');
   return `DO $access_guard$
DECLARE actual jsonb;
BEGIN
 SELECT result.inventory INTO STRICT actual FROM (
 ${accessSql.trim().replace(/;$/u,'')}
 ) AS result;
 IF actual IS DISTINCT FROM pg_catalog.convert_from(pg_catalog.decode('${encoded}','hex'),'UTF8')::jsonb THEN
   RAISE EXCEPTION 'FOUNDATION_RESTORE_ACCESS_${label}_DIVERGED';
 END IF;
END $access_guard$;
`;
 };
 const guard=`DO $isolated_guard$
BEGIN
 IF current_database() IS DISTINCT FROM 'iberfit_foundation_full_rehearsal'
    OR current_user IS DISTINCT FROM 'postgres'
    OR pg_catalog.inet_server_addr() IS NOT NULL
    OR current_setting('iberfit.foundation_isolated_restore',true) IS DISTINCT FROM 'true'
    OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
    OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'PRODUCTION'
 THEN RAISE EXCEPTION 'FOUNDATION_FULL_RESTORE_ISOLATION_REQUIRED'; END IF;
END $isolated_guard$;
`;
 const target=baseline.sources.filter(s=>changed.has(key(s))).map(s=>createSource(s,'qa')).join('\n');
 const revokes=plan.map(p=>`REVOKE ${p.privileges.join(', ')} ON TABLE ${ident(p.schema)}.${ident(p.table)} FROM ${ident(p.role)} RESTRICT;`).join('\n');
 return ['\\set ON_ERROR_STOP on','BEGIN ISOLATION LEVEL REPEATABLE READ;',
   "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';",
   guard,assertSnapshot(baseline.production,'PROD_BASELINE'),assertAccess(access,'BASELINE'),
   target,revokes,assertSnapshot(baseline.qa,'QA_TARGET'),assertAccess(expected,'TARGET'),
   'ROLLBACK;', 'BEGIN TRANSACTION READ ONLY;',guard,assertSnapshot(baseline.production,'ROLLBACK'),assertAccess(access,'ROLLBACK'),
   'ROLLBACK;', "SELECT 'FOUNDATION_FULL_RESTORED_CATALOG_ROLLBACK_PASS';"].join('\n')+'\n';
}
export function readIdentityBundle(){
 const baseline=JSON.parse(local('foundation_identity_authority_baseline.json')),sql=local('foundation_identity_authority_inventory.sql'),migration=canonicalMigration();
 validateIdentityBaseline(baseline,sql,migration);
 return {baseline,sql,migration};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   must(process.argv.length===3&&['--generate-isolated-fixture','--generate-full-restored-rehearsal'].includes(process.argv[2]),'USAGE');
   const {baseline,sql,migration}=readIdentityBundle();
   if(process.argv[2]==='--generate-full-restored-rehearsal'){
     process.stdout.write(buildFullRestoredRehearsal(baseline,sql,migration,JSON.parse(local('foundation_data_access_production.json')),local('foundation_data_access_inventory.sql')));
   }else process.stdout.write(buildIdentityRehearsal(baseline,sql,migration,JSON.parse(local('foundation_identity_policy_fixture.json')),
     local('foundation_identity_fixture_setup.sql'),local('foundation_identity_fixture_before.sql'),local('foundation_identity_fixture_after.sql')));
 }catch(error){console.error(/^FOUNDATION_IDENTITY_[A-Z_]+$/u.test(error.message)?error.message:'FOUNDATION_IDENTITY_FAILED');process.exitCode=1;}
}
