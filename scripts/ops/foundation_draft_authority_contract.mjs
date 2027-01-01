import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readDependencyAuthorityBundle} from './foundation_identity_dependency_authority_contract.mjs';
const local=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8');
const sha=s=>createHash('sha256').update(s).digest('hex');
const must=(v,c)=>{if(!v)throw Error('FOUNDATION_DRAFT_'+c);};
const names=['m26_draft_delete_v431','m26_draft_get_v431','m26_draft_upsert_v431'];
const args=['p_client_id uuid, p_scope text','p_client_id uuid, p_scope text','p_payload jsonb'];
const signature=r=>'public.'+r.name+(r.name===names[2]?'(jsonb)':'(uuid,text)');
const exact=(v,k)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const expectedAcl=['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres'];
function one(s,pattern,replacement){
 const matches=[...s.matchAll(new RegExp(pattern.source,'gu'))];
 must(matches.length===1,'PATCH_ANCHOR');
 return s.replace(pattern,replacement);
}
export function fixDraftSource(row){
 must(names.includes(row.name)&&sha(row.definition)===row.sha,'SOURCE_DIGEST');
 const variable=row.name===names[2]?'v_client_id':'p_client_id';
 const guard=new RegExp(String.raw`if not \((\s*${variable}\s*=\s*public\.iberfit_client_id\(\)\s+or public\.is_assigned_coach\(${variable}\)\s*)\) then`,'u');
 let target=one(row.definition,guard,'if ($1) IS DISTINCT FROM TRUE then');
 if(row.name===names[2]){
  target=one(target,/jsonb_typeof\(p_payload\)\s*<>\s*'object'/u,"jsonb_typeof(p_payload) IS DISTINCT FROM 'object'");
  target=one(target,/jsonb_typeof\(v_draft\)\s*<>\s*'object'/u,"jsonb_typeof(v_draft) IS DISTINCT FROM 'object'");
  target=one(target,/not public\.m26_json_safe_v43\(v_draft\)/u,'public.m26_json_safe_v43(v_draft) IS DISTINCT FROM TRUE');
 }else target=one(target,/p_scope\s*<>\s*'session-builder'/u,"p_scope IS DISTINCT FROM 'session-builder'");
 return {...row,definition:target,sha:sha(target)};
}
export function validateDraftBaseline(b,dependency){
 must(exact(b,['version','observed_on','environments','table'])&&b.version===1&&exact(b.environments,['production','qa']),'BASELINE');
 for(const env of ['production','qa']){
  const rows=b.environments[env];
  must(Array.isArray(rows)&&rows.length===3,'COUNT');
  for(let i=0;i<rows.length;i++){
   const r=rows[i],p=dependency.environments[env].routines.find(x=>x.schema==='public'&&x.name===r.name&&x.args===r.args);
   must(exact(r,['name','args','definition','sha','owner','definer','volatility','config','acl'])&&r.name===names[i]&&r.args===args[i]&&p&&p.sha===r.sha&&sha(r.definition)===r.sha&&r.owner==='postgres'&&!r.definer&&r.definer===false&&r.volatility===(i===1?'s':'v')&&same(r.config,['search_path=""'])&&same(r.acl,expectedAcl),'SOURCE_METADATA');
   fixDraftSource(r);
  }
 }
 const t=b.table;
 must(exact(t,['columns','policies','triggers','constraints'])&&t.columns.length===9&&t.constraints.length===8&&t.triggers.length===2&&t.policies.length===4,'TABLE_SCOPE');
 for(const p of t.policies){
  must(p.schemaname==='public'&&p.tablename==='m26_session_drafts_v431'&&same(p.roles,['authenticated'])&&p.permissive==='PERMISSIVE','POLICY_SCOPE');
  const expr="((owner_user_id = ( SELECT auth.uid() AS uid)) AND ((client_id = iberfit_client_id()) OR is_assigned_coach(client_id)))";
  must(p.qual===(p.cmd==='INSERT'?null:expr)&&p.with_check===(['INSERT','UPDATE'].includes(p.cmd)?expr:null),'POLICY_BODY');
 }
 return b;
}
export function readDraftBundle(){
 const dep=readDependencyAuthorityBundle().baseline;
 return validateDraftBaseline(JSON.parse(local('foundation_draft_authority_baseline.json')),dep);
}
const source=r=>"DO $source$ BEGIN EXECUTE pg_catalog.convert_from(pg_catalog.decode('"+Buffer.from(r.definition,'utf8').toString('hex')+"','hex'),'UTF8'); END $source$;";
const grant=r=>'REVOKE ALL ON FUNCTION '+signature(r)+' FROM PUBLIC,anon,authenticated,service_role;\nGRANT EXECUTE ON FUNCTION '+signature(r)+' TO authenticated,service_role;';
function verify(rows,label){
 const values=rows.map(r=>'('+[quote(signature(r)),quote(r.sha),quote(r.volatility)].join(',')+')').join(',');
 return `DO $verify$ DECLARE r record; a record; BEGIN
 FOR r IN SELECT * FROM (VALUES ${values}) AS v(signature,sha,volatility) LOOP
 SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') sha,
 pg_catalog.pg_get_userbyid(p.proowner) owner,p.prosecdef definer,p.provolatile::text volatility,p.proconfig config,
 ARRAY(SELECT x::text FROM unnest(p.proacl) x ORDER BY x::text) acl INTO a
 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(r.signature);
 IF NOT FOUND OR a.sha IS DISTINCT FROM r.sha OR a.owner IS DISTINCT FROM 'postgres' OR a.definer IS DISTINCT FROM false
 OR a.volatility IS DISTINCT FROM r.volatility OR a.config IS DISTINCT FROM ARRAY['search_path=""']::text[]
 OR a.acl IS DISTINCT FROM ARRAY['authenticated=X/postgres','postgres=X/postgres','service_role=X/postgres']::text[]
 THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_${label}_DIVERGED'; END IF;
 END LOOP; END $verify$;`;
}
export function buildDraftFixture(b,setup,before,after){
 const parts=['\\set ON_ERROR_STOP on',setup];
 for(const env of ['production','qa']){
  const original=b.environments[env],target=original.map(fixDraftSource);
  parts.push('SET LOCAL ROLE postgres;',...original.flatMap(r=>[source(r),grant(r)]),verify(original,'ORIGINAL'),before,
   'SET LOCAL ROLE postgres;',...target.map(source),verify(target,'TARGET'),after,
   'SET LOCAL ROLE postgres;',...original.map(source),verify(original,'ROLLBACK'));
 }
 parts.push("SELECT 'FOUNDATION_DRAFT_EXACT_SOURCE_NULL_SCOPE_MATRIX_PASS';",'RESET ROLE;','ROLLBACK;');
 return parts.join('\n')+'\n';
}
// Actual restored catalog rehearsal; cannot be emitted as a committing migration.
// Full prior restore remains a prerequisite, never use on a hosted database.
export function buildRestoredDraftRehearsal(b){
 const original=b.environments.production,target=original.map(fixDraftSource);
 const expected=Buffer.from(JSON.stringify(b.table),'utf8').toString('hex');
 const guard=`DO $guard$ BEGIN
 IF current_database() IS DISTINCT FROM 'iberfit_foundation_full_rehearsal'
 OR current_user IS DISTINCT FROM 'postgres' OR pg_catalog.inet_server_addr() IS NOT NULL
 OR current_setting('iberfit.foundation_isolated_restore',true) IS DISTINCT FROM 'true'
 OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_FULL_RESTORE_ISOLATION_REQUIRED'; END IF;
 IF (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'PRODUCTION'
 THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_FULL_RESTORE_ENVIRONMENT_REQUIRED'; END IF;
 END $guard$;`;
 const table=`DO $table$ DECLARE actual jsonb; BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.m26_session_drafts_v431'::regclass AND relrowsecurity AND NOT relforcerowsecurity)
 THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_RLS_DRIFT'; END IF;
 SELECT jsonb_build_object(
 'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid='public.m26_session_drafts_v431'::regclass AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(pg_get_constraintdef(oid) ORDER BY conname) FROM pg_catalog.pg_constraint WHERE conrelid='public.m26_session_drafts_v431'::regclass),
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY policyname) FROM pg_catalog.pg_policies p WHERE schemaname='public' AND tablename='m26_session_drafts_v431'),
 'triggers',(SELECT coalesce(jsonb_agg(pg_get_triggerdef(oid) ORDER BY tgname),'[]'::jsonb) FROM pg_catalog.pg_trigger WHERE tgrelid='public.m26_session_drafts_v431'::regclass AND NOT tgisinternal)
 ) INTO actual;
 IF actual IS DISTINCT FROM pg_catalog.convert_from(pg_catalog.decode('${expected}','hex'),'UTF8')::jsonb THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_TABLE_METADATA_DRIFT'; END IF;
 END $table$;`;
 return ['\\set ON_ERROR_STOP on','BEGIN ISOLATION LEVEL REPEATABLE READ;',
 "SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';",guard,table,verify(original,'RESTORED_ORIGINAL'),
 ...target.map(source),verify(target,'RESTORED_TARGET'),table,'ROLLBACK;',
 'BEGIN TRANSACTION READ ONLY;',guard,verify(original,'RESTORED_ROLLBACK'),table,'ROLLBACK;',
 "SELECT 'FOUNDATION_DRAFT_FULL_RESTORED_CATALOG_ROLLBACK_PASS';"].join('\n')+'\n';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  must(process.argv.length===3&&['--generate-isolated-fixture','--generate-full-restored-rehearsal'].includes(process.argv[2]),'USAGE');
  const b=readDraftBundle();
  process.stdout.write(process.argv[2]==='--generate-isolated-fixture'?buildDraftFixture(b,local('foundation_draft_fixture_setup.sql'),local('foundation_draft_fixture_before.sql'),local('foundation_draft_fixture_after.sql')):buildRestoredDraftRehearsal(b));
 }catch(error){console.error(/^FOUNDATION_DRAFT_[A-Z_]+$/u.test(error.message)?error.message:'FOUNDATION_DRAFT_FAILED');process.exitCode=1;}
}
