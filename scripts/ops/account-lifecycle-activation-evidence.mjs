// Exact account lifecycle activation evidence builder. Offline only: no DB or network access.
// The CLI remains read-only/rollback-only. The protected release runner imports the exact atomic installer.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const QA='gjztkdwfmunnzhtvxrsu', PROD='pjhmrhejsoofmouedavw';
const root=new URL('../../',import.meta.url);
const readDefault=p=>readFileSync(new URL(p,root),'utf8');
const migrations=Object.freeze({
 '20261224040000_account_decommission_service_lifecycle_v1.sql':'3856dec581e6cd6c9d3bd70e2d2f9e34a4d5a49c316eb54484b31c4e7aea2c89',
 '20261225150000_reconcile_confirmed_account_decommission_v1.sql':'f5d31d5cd5e958d909144f4c224a17d689914695b0bcf2eed212c08edcac1699',
 '20261225190000_account_reconciliation_concurrency_guard_v2.sql':'f09855afaf5c5cf41cd3fde566795cb9098f59263d50347cb4337386cb0cf3e6',
 '20261225235959_account_decommission_exact_capture_v3.sql':'a4c2b16942d959fcd05ed1077084e16220ae7fca9179394a13471661fa8516a2',
 '20261226033746_account_invitation_decommission_guard_v4.sql':'81a36a844db500011d9b96ddbdeaaacaacf0e9ce6ea664a83c0ad426ab0584ab',
});
const rollbackPath='qa/sql/account_lifecycle_v4_preuse_rollback.sql';
const rollbackHash='4620d48b5e52fce1d7cbae825ea7629cbf82a057670955ceb1319e477bab4305';
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const normalize=s=>s.replace(/\r\n/gu,'\n');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const fail=reason=>{throw Error('ACCOUNT_ACTIVATION_'+reason);};
const signatures=Object.freeze([
 ['iberfit_admin_decommission_user_v1(jsonb,jsonb)','5f9ccab68639f062d14e16b24de8b083','e5efc5bcab9b82647262d8e52c94e263a03211413e3b6f506fc6944062e13036',true,false,true,'v'],
 ['iberfit_admin_set_training_service_v1(jsonb,jsonb)','158b20c28a8043a34d1abd91c2e5e2f1','bb9ee57a7c9a1620b7415532795773001f58c6f2c0d73ab07fbe582735a292b2',true,false,true,'v'],
 ['iberfit_admin_client_invitation_bind_v26(uuid,uuid)','c8bbd63ace0634a4b1ad5f444fdd0d98','668163936675cc44d4eb77a273606107592097843593c2cb69aeb25858a36798',true,true,true,'v'],
 ['iberfit_admin_client_invitation_prepare_v26(uuid,text)','c6ce72f2333fbc369b66792b735dc8ef','b0fe397f5204495015470f2972b68f436b276c6502d9228c56346b7af5fd32c3',true,true,true,'v'],
 ['iberfit_admin_client_invitation_finalize_v26(uuid,text,text,text)','168dc6bd262169a58a6d9ff12558078d','83b9a88572fd94df12a3ad13ef74863b5342a3e8d5a45b0c646a1d873cacd34d',true,true,true,'v'],
 ['iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)',null,'226dd0e03174c66f417878514e21df693455cfd33167b31edf747a3c9c2a2043',true,false,false,'v'],
 ['iberfit_reconcile_confirmed_account_decommission_v1()',null,'42767e8293c7b6d609baeaa59cd8fba89775fbfe000b0e2e9fa8551e0314188b',false,false,false,'v'],
 ['iberfit_account_invitation_v4_preflight()',null,'80c06207e6393c797655536e0e7ad55181d2e6de09ef9c8e1995e4b6d2b13f57',false,false,false,'v'],
 ['iberfit_account_invitation_identity_retired_v1(uuid)',null,'ac0a800bf29da9b859700e8ef47d00f97e9cc463da1660b7a8fc8153cb0f81b7',false,false,false,'s'],
]);
export const accountInvitationBodyHashes=Object.freeze(Object.fromEntries(signatures.filter(([sig])=>sig.includes('admin_client_invitation_')).map(([sig,,after])=>[sig,after])));
function checkedSource(read,path,digest){
 const source=normalize(read(path));if(hash(source)!==digest)fail('SOURCE_DRIFT:'+path);return source;
}
function unwrap(source){
 const start=[...source.matchAll(/^begin;[ \t]*$/gmi)],end=[...source.matchAll(/^commit;[ \t]*$/gmi)];
 if(start.length!==1||end.length!==1||start[0].index>=end[0].index||!/^[\s]*$/u.test(source.slice(end[0].index+end[0][0].length)))fail('TRANSACTION_BOUNDARY');
 return source.replace(start[0][0],'').replace(/^commit;[ \t]*$/mi,'');
}
export function catalogGuard(candidate=false){
 const rows=signatures.map(([sig,prior,after,definer,authenticated,service,volatility])=>{
  const digest=candidate?after:prior;
  return '('+['public.'+sig,digest].map(s=>s===null?'NULL':quote(s)).join(',')+','+[definer,authenticated,service].map(String).join(',')+','+quote(volatility)+')';
 }).join(',\n');
 return `DO $account_catalog$
 DECLARE r record; p pg_catalog.pg_proc%ROWTYPE; fn_oid oid; public_execute boolean;
 BEGIN
 FOR r IN SELECT * FROM (VALUES ${rows}) v(signature,digest,definer,auth_exec,service_exec,volatility) LOOP
  fn_oid:=pg_catalog.to_regprocedure(r.signature);
  IF r.digest IS NULL THEN
   IF fn_oid IS NOT NULL THEN RAISE EXCEPTION 'ACCOUNT_UNEXPECTED_FUNCTION: %',r.signature; END IF;
   CONTINUE;
  END IF;
  IF fn_oid IS NULL THEN RAISE EXCEPTION 'ACCOUNT_FUNCTION_MISSING: %',r.signature; END IF;
  SELECT * INTO STRICT p FROM pg_catalog.pg_proc WHERE oid=fn_oid;
  SELECT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') INTO public_execute;
  IF ${candidate?"pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')":"pg_catalog.md5(pg_catalog.pg_get_functiondef(fn_oid))"} IS DISTINCT FROM r.digest
    OR p.prosecdef IS DISTINCT FROM r.definer OR p.provolatile::text IS DISTINCT FROM r.volatility
    OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
    OR pg_catalog.pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
    OR public_execute OR pg_catalog.has_function_privilege('anon',fn_oid,'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated',fn_oid,'EXECUTE') IS DISTINCT FROM r.auth_exec
    OR pg_catalog.has_function_privilege('service_role',fn_oid,'EXECUTE') IS DISTINCT FROM r.service_exec
  THEN RAISE EXCEPTION 'ACCOUNT_CATALOG_DRIFT: %',r.signature; END IF;
 END LOOP;
 END $account_catalog$;`;
}
function ledgerGuard(){
 return `DO $account_ledger$ BEGIN
 IF EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version IN (${Object.keys(migrations).map(p=>quote(p.slice(0,14))).join(',')}))
 THEN RAISE EXCEPTION 'ACCOUNT_LEDGER_NOT_BASELINE'; END IF;
 END $account_ledger$;`;
}
export function buildAccountActivationEvidence({mode,projectRef,read=readDefault}={}){
 if(!['prod-preflight','qa-preflight','qa-rollback'].includes(mode))fail('MODE_FORBIDDEN');
 if(projectRef!==(mode==='prod-preflight'?PROD:QA))fail('PROJECT_MISMATCH');
 const install=Object.entries(migrations).map(([p,h])=>unwrap(checkedSource(read,'supabase/migrations/'+p,h)));
 const restore=unwrap(checkedSource(read,rollbackPath,rollbackHash));
 const prefix=["SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='30s';",catalogGuard(),ledgerGuard()];
 const suffix=["SELECT 'ACCOUNT_ACTIVATION_"+(mode==='qa-rollback'?'QA_EXACT_CATALOG_ROLLBACK_PASS':'BASELINE_PREFLIGHT_PASS')+"' AS certification;",'ROLLBACK;',''];
 if(mode!=='qa-rollback')return ['BEGIN TRANSACTION READ ONLY;',...prefix,...suffix].join('\n');
 return ['BEGIN;',...prefix,...install,catalogGuard(true),restore,catalogGuard(),ledgerGuard(),...suffix].join('\n');
}

// The installer never executes historical reconciliation or account deletion.
// Record each exact immutable source in the existing Supabase ledger atomically.
const versions=Object.keys(migrations).map(p=>p.slice(0,14));
export function ledgerCandidatePredicate(){
 const values=Object.entries(migrations).map(([p,h])=>'('+[p.slice(0,14),p.slice(15,-4),h].map(quote).join(',')+')').join(',');
 return `(SELECT count(*)=5 FROM (VALUES ${values}) e(version,name,digest)
 JOIN supabase_migrations.schema_migrations m ON m.version=e.version
 WHERE m.name=e.name AND cardinality(m.statements)=1
 AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(m.statements[1],'UTF8')),'hex')=e.digest)`;
}
export function catalogPredicate(candidate){
 const values=signatures.map(([sig,prior,after,definer,authenticated,service,volatility])=>
  '('+['public.'+sig,candidate?after:prior].map(x=>x===null?'NULL':quote(x)).join(',')+','+
  [definer,authenticated,service].map(String).join(',')+','+quote(volatility)+')').join(',');
 return `(SELECT coalesce(bool_and(CASE WHEN e.digest IS NULL THEN p.oid IS NULL ELSE
 p.oid IS NOT NULL AND ${candidate?"pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')":"pg_catalog.md5(pg_catalog.pg_get_functiondef(p.oid))"}=e.digest
 AND p.prosecdef=e.definer AND p.provolatile::text=e.volatility AND p.proconfig=ARRAY['search_path=""']::text[]
 AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')
 AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
 AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=e.auth_exec
 AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')=e.service_exec END IS TRUE),false)
 FROM (VALUES ${values}) e(signature,digest,definer,auth_exec,service_exec,volatility)
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature))`;
}
export function accountCatalogReadbackSql(){
 return `SELECT ${catalogPredicate(false)} AS baseline_ok,${catalogPredicate(true)} AS candidate_ok,
 NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version IN (${versions.map(quote).join(',')})) AS ledger_baseline,
 ${ledgerCandidatePredicate()} AS ledger_candidate,
 (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') AS environment,
 (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='real_data_allowed') AS real_data,
 (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='production_blocked') AS production_blocked`;
}
export function classifyAccountCatalog(raw,environment='PRODUCTION'){
 const a=Array.isArray(raw)?raw:raw?.result;
 if(!Array.isArray(a)||a.length!==1)fail('READBACK_SHAPE');
 const r=a[0],prod=environment==='PRODUCTION';
 if(!['PRODUCTION','QA'].includes(environment)||r.environment!==environment||r.real_data!==String(prod)||r.production_blocked!==String(!prod))fail('ENVIRONMENT_DRIFT');
 if(r.baseline_ok===true&&r.candidate_ok===false&&r.ledger_baseline===true&&r.ledger_candidate===false)return 'prior';
 if(r.baseline_ok===false&&r.candidate_ok===true&&r.ledger_baseline===false&&r.ledger_candidate===true)return 'candidate';
 fail('CATALOG_OR_LEDGER_UNKNOWN');
}
export function buildProtectedAccountInstall({projectRef,dryRun,read=readDefault}={}){
 if(projectRef!==PROD||typeof dryRun!=='boolean')fail('PROTECTED_INSTALL_CONTEXT');
 const sources=Object.entries(migrations).map(([p,h])=>[p,checkedSource(read,'supabase/migrations/'+p,h)]);
 const restore=unwrap(checkedSource(read,rollbackPath,rollbackHash));
 const rows=sources.map(([p,source])=>'('+[p.slice(0,14),p.slice(15,-4)].map(quote).join(',')+',ARRAY['+quote(source)+']::text[])').join(',\n');
 const environmentGuard=`DO $account_environment$ BEGIN
 IF (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'PRODUCTION'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='real_data_allowed') IS DISTINCT FROM 'true'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='production_blocked') IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'ACCOUNT_PRODUCTION_ENVIRONMENT_DRIFT'; END IF; END $account_environment$;`;
 const ledgerInsert='INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES '+rows+';';
 const candidateLedgerGuard=`DO $account_candidate_ledger$ BEGIN IF NOT ${ledgerCandidatePredicate()} THEN RAISE EXCEPTION 'ACCOUNT_LEDGER_CANDIDATE_DRIFT'; END IF; END $account_candidate_ledger$;`;
 return ['BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='30s';","SET LOCAL standard_conforming_strings=on;",
 'LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE;',environmentGuard,catalogGuard(),ledgerGuard(),
 ...sources.map(([,source])=>unwrap(source)),catalogGuard(true),ledgerInsert,candidateLedgerGuard,
 ...(dryRun?[restore,catalogGuard(),"SELECT 'ACCOUNT_PROD_PREUSE_ROLLBACK_PASS' AS certification;",'ROLLBACK;']:
 ["SELECT 'ACCOUNT_PROD_INSTALL_PASS' AS certification;",'COMMIT;']),''].join('\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,flag,projectRef,...extra]=process.argv.slice(2);
 if(flag!=='--project-ref'||extra.length)fail('CLI_ARGUMENTS');
 process.stdout.write(buildAccountActivationEvidence({mode,projectRef}));
}
