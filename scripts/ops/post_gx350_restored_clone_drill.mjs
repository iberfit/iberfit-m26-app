// Isolated rehearsal engine. No Supabase URL, API, archive decryption or hosted SQL.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {loadInventory,verifyInventory} from './verify_post_gx350_cutover_inventory.mjs';
const fail=code=>{throw Error('POST_GX350_CLONE_'+code)};
const DB='iberfit_post_gx350_drill';
const TEMPLATE='iberfit_recovery_acl_test';
const CONTAINER='iberfit-m44-local-restore';
const source='96738afed67fbbb042c79ee7ab40f6734d946cff';
// Adapter is injectable to exercise fault handling without access to backup data.
export function rehearse({steps,adapter}){
 if(!Array.isArray(steps)||steps.length===0||new Set(steps.map(s=>s.install)).size!==steps.length)fail('STEPS_INVALID');
 let made=false,phase='CREATE',index=0;
 try{
  adapter.create();made=true;
  phase='BASELINE';const baseline=adapter.fingerprint();
  phase='PREFLIGHT';adapter.preflight();
  phase='INSTALL';
  for(const step of steps){index++;adapter.apply(step.install);adapter.verifyClosed();}
  phase='CANDIDATE';const installed=adapter.fingerprint();
  if(installed.schema===baseline.schema)fail('NO_SCHEMA_CHANGE');
  phase='INVERSE';index=0;
  for(const step of [...steps].reverse()){index++;adapter.apply(step.rollback);}
  phase='COMPARE';const inverse=adapter.fingerprint();
  if(inverse.schema!==baseline.schema||inverse.data!==baseline.data)fail('INVERSE_DRIFT');
  phase='REINSTALL';index=0;
  for(const step of steps){index++;adapter.apply(step.install);adapter.verifyClosed();}
  phase='REINSTALL_COMPARE';const repeat=adapter.fingerprint();
  if(repeat.schema!==installed.schema||repeat.data!==installed.data)fail('REINSTALL_DRIFT');
  return {install:steps.length,inverse:steps.length,reinstall:steps.length,productionAuthorized:false,hostedRecoveryCertified:false};
 }catch(e){throw Error('POST_GX350_CLONE_FAILED:'+phase+':'+index+':'+(String(e?.message).startsWith('POST_GX350_CLONE_')?String(e.message).split(':')[0]:'PRIVATE_ERROR'));}
 finally{if(made)adapter.destroy();}
}
// Only the already protected M44 local restore can supply the genuine template.
// This entrypoint is intentionally not wired into a secrets-bearing workflow yet.
export function protectedAdapter(){
 const e=process.env;
 if(e.GITHUB_ACTIONS!=='true'||e.RUNNER_OS!=='Linux'||e.GITHUB_REF!=='refs/heads/canary/rc74-4'||e.IBERFIT_POST_GX350_ISOLATED_DRILL!=='YES'||e.PGHOST!=='127.0.0.1'||e.PGPORT!=='5432'||e.PGUSER!=='supabase_admin'||!e.PGPASSWORD)fail('PROTECTED_LOCAL_CONTEXT_REQUIRED');
 for(const key of ['IBERFIT_PROD_DATABASE_URL','SUPABASE_ACCESS_TOKEN','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','SUPABASE_DB_URL','DATABASE_URL','SUPABASE_SERVICE_ROLE_KEY','DOCKER_HOST','DOCKER_CONTEXT'])if(e[key])fail('FORBIDDEN_ENVIRONMENT');
 const env={PATH:'/usr/bin:/bin',HOME:e.HOME,PGPASSWORD:e.PGPASSWORD};
 const docker=(args,input)=>execFileSync('/usr/bin/docker',['--host','unix:///var/run/docker.sock',...args],{env,input,timeout:180000,maxBuffer:128*1024*1024,stdio:['pipe','pipe','pipe']});
 const info=JSON.parse(docker(['inspect',CONTAINER]).toString('utf8'))[0];
 if(!info?.State?.Running||info.Config.Image!=='supabase/postgres:17.6.1.147'||info.NetworkSettings.Ports?.['5432/tcp']?.length!==1||info.NetworkSettings.Ports['5432/tcp'][0].HostIp!=='127.0.0.1')fail('CONTAINER_IDENTITY');
 const local=(args,input)=>docker(['exec','-i','-e','PGPASSWORD',CONTAINER,...args],input);
 const psql=(db,sql)=>local(['psql','-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-h','127.0.0.1','-U','supabase_admin','-d',db],sql).toString('utf8').trim();
 const check=(sql)=>{if(psql(DB,sql)!=='t')fail('ASSERTION');};
 const read=(p)=>execFileSync('/usr/bin/git',['show',source+':'+p],{timeout:15000,maxBuffer:2*1024*1024});
 function digest(args){
  const data=local(['pg_dump','-w','-h','127.0.0.1','-U','supabase_admin','-d',DB,...args,'--restrict-key=IberfitPostGX350DrillFixedKey']);
  return createHash('sha256').update(data).digest('hex');
 }
 return {
  create(){
   // Clone the OWNER+ACL restore, never the live database and never the first-stage data-only restore.
   if(psql('postgres',"SELECT (current_setting('server_version_num')::int/10000=17 AND EXISTS(SELECT 1 FROM pg_database WHERE datname='"+TEMPLATE+"' AND pg_get_userbyid(datdba)='postgres') AND NOT EXISTS(SELECT 1 FROM pg_database WHERE datname='"+DB+"'));")!=='t')fail('TEMPLATE_OR_TARGET');
   psql('postgres','CREATE DATABASE '+DB+' WITH TEMPLATE '+TEMPLATE+' OWNER postgres;');
  },
  destroy(){psql('postgres','DROP DATABASE '+DB+';');},
  fingerprint(){return {schema:digest(['--schema-only']),data:digest(['--data-only'])};},
  preflight(){
   check("SELECT (current_database()='"+DB+"' AND (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment')='PRODUCTION' AND md5(pg_get_functiondef('public.iberfit_occurrence_api_u60_v1(text,jsonb)'::regprocedure))='944aaac897289954a9c589292d8faf87' AND has_function_privilege('authenticated','public.iberfit_occurrence_api_u60_v1(text,jsonb)','EXECUTE') AND NOT has_function_privilege('anon','public.iberfit_occurrence_api_u60_v1(text,jsonb)','EXECUTE'));");
   // An enabled legacy switch is a real operational compatibility conflict. Never close it here,
   // not even on the clone, and never present an artificial baseline as the actual snapshot.
   if(psql(DB,"SELECT CASE WHEN (SELECT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id=true) IS FALSE THEN 'closed' ELSE 'not-closed' END;")!=='closed')fail('LEGACY_SWITCH_REQUIRES_COMPATIBLE_RELEASE');
  },
  apply(p){psql(DB,Buffer.concat([Buffer.from('SET ROLE postgres;\\n'.replace('\\n','\n')),read(p)]));},
  verifyClosed(){
   check("SELECT (EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND enabled=false) AND NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND (p.proname ~ '^m26_wearable_v(48|49|5[0-9]|60)_' OR p.proname ~ '^gx_document_' OR p.proname ~ '^m26_gx_connected360_') AND has_function_privilege('anon',p.oid,'EXECUTE')) AND has_function_privilege('authenticated','public.iberfit_occurrence_api_u60_v1(text,jsonb)','EXECUTE'));");
  }
 };
}
function main(){
 if(process.argv.length!==2)fail('ARGUMENTS');
 const m=loadInventory();verifyInventory(m);
 const o=JSON.parse(readFileSync(new URL('../../docs/ops/POST_GX350_SQL_ORDER_REVIEW.json',import.meta.url),'utf8'));
 assert.equal(o.sourceSha,source);assert.equal(o.productionAuthorized,false);
 assert.deepEqual([...o.installOrder].sort((a,b)=>a<b?-1:a>b?1:0),m.sqlPairs.map(x=>x.install).sort((a,b)=>a<b?-1:a>b?1:0));
 const steps=o.installOrder.map(p=>m.sqlPairs.find(x=>x.install===p));
 console.log('POST_GX350_RESTORED_CLONE_PROOF_ONLY:'+JSON.stringify(rehearse({steps,adapter:protectedAdapter()})));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{main();}catch(e){console.error(String(e?.message).startsWith('POST_GX350_CLONE_')?String(e.message):'POST_GX350_CLONE_FAILED_PRIVATE');process.exitCode=1;}
}
