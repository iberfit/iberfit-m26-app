import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {
  buildProtectedAccountInstall,
  catalogPredicate,
  ledgerCandidatePredicate
} from './account-lifecycle-activation-evidence.mjs';

const QA='gjztkdwfmunnzhtvxrsu';
const PROD='pjhmrhejsoofmouedavw';

export const V5_PATH='supabase/migrations/20261229223335_account_decommission_assignment_integrity_v5.sql';
export const V5_VERSION='20261229223335';
export const V5_NAME='account_decommission_assignment_integrity_v5';
export const V5_SOURCE='bc4a5e6feab294ecead1fe0e61bb4f13d1ae200c916265253d33a323e720a050';
export const V5_BLOB='e3c8682537795ce512c3344b910a34996d304093';

const V4_BODY='e5efc5bcab9b82647262d8e52c94e263a03211413e3b6f506fc6944062e13036';
const V5_BODY='3f612999818b8955d0bcafd8ad964bd4306b34e435db2709865a885d378ce3c3';

const fail=reason=>{throw Error('ACCOUNT_V5_'+reason);};
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const readDefault=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');

function checkedSource(read){
  const s=read(V5_PATH).replace(/\r\n/gu,'\n');
  if(hash(s)!==V5_SOURCE)fail('SOURCE_DRIFT');
  if(!/^begin;\n/i.test(s)||!/\ncommit;\n$/i.test(s))
    fail('TRANSACTION_BOUNDARY');
  return s;
}

function v5Catalog(){
  const prior=catalogPredicate(true);
  if(prior.split(V4_BODY).length!==2)
    fail('V4_CATALOG_CONTRACT');
  return prior.replace(V4_BODY,V5_BODY);
}

function v5Ledger(){
  return `(SELECT count(*)=1
    FROM supabase_migrations.schema_migrations
    WHERE version=${quote(V5_VERSION)}
    AND name=${quote(V5_NAME)}
    AND cardinality(statements)=1
    AND pg_catalog.encode(
      pg_catalog.sha256(
        pg_catalog.convert_to(statements[1],'UTF8')
      ),'hex'
    )=${quote(V5_SOURCE)})`;
}

function v5Absent(){
  return `NOT EXISTS(
    SELECT 1 FROM supabase_migrations.schema_migrations
    WHERE version=${quote(V5_VERSION)}
  )`;
}

function guard(predicate,reason){
  return `DO $account_v5_guard$
  BEGIN
    IF (${predicate}) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'ACCOUNT_V5_${reason}';
    END IF;
  END $account_v5_guard$;`;
}

function environmentGuard(projectRef){
  const prod=projectRef===PROD;
  return guard(`
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='environment')=${quote(prod?'PRODUCTION':'QA')}
    AND
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='real_data_allowed')=${quote(String(prod))}
    AND
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='production_blocked')=${quote(String(!prod))}
  `,'ENVIRONMENT_DRIFT');
}

export function accountV5ReadbackSql(){
  return `SELECT
    ${catalogPredicate(true)} AS v4_catalog,
    ${v5Catalog()} AS v5_catalog,
    ${ledgerCandidatePredicate()} AS v4_ledger,
    ${v5Absent()} AS v5_absent,
    ${v5Ledger()} AS v5_ledger,
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='environment') AS environment,
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='real_data_allowed') AS real_data,
    (SELECT value#>>'{}'
      FROM public.iberfit_system_settings
      WHERE key='production_blocked') AS production_blocked`;
}

export function classifyAccountV5(raw,environment='PRODUCTION'){
  const rows=Array.isArray(raw)?raw:raw?.result;
  if(!Array.isArray(rows)||rows.length!==1)fail('READBACK_SHAPE');

  const r=rows[0],prod=environment==='PRODUCTION';

  if(!['PRODUCTION','QA'].includes(environment)||
     r.environment!==environment||
     r.real_data!==String(prod)||
     r.production_blocked!==String(!prod))
    fail('ENVIRONMENT_DRIFT');

  if(r.v4_ledger!==true)fail('V4_LEDGER_DRIFT');

  if(r.v4_catalog===true&&r.v5_catalog===false&&
     r.v5_absent===true&&r.v5_ledger===false)return 'v4';

  if(r.v4_catalog===false&&r.v5_catalog===true&&
     r.v5_absent===false&&r.v5_ledger===true)return 'v5';

  fail('CATALOG_OR_LEDGER_UNKNOWN');
}

export function buildAccountV5Install({
  projectRef,dryRun,read=readDefault
}={}){
  if(![QA,PROD].includes(projectRef)||
     typeof dryRun!=='boolean'||
     (projectRef===QA&&!dryRun))
    fail('INSTALL_CONTEXT');

  const source=checkedSource(read);
  const body=source.replace(/^begin;\n/i,'')
    .replace(/\ncommit;\n$/i,'\n');

  const ledgerInsert=`INSERT INTO
    supabase_migrations.schema_migrations(version,name,statements)
    VALUES (${quote(V5_VERSION)},${quote(V5_NAME)},
    ARRAY[pg_catalog.convert_from(
      pg_catalog.decode(
        ${quote(Buffer.from(source,'utf8').toString('hex'))},
        'hex'
      ),
      'UTF8'
    )]::text[]);`;

  return [
    'BEGIN;',
    "SET LOCAL lock_timeout='5s';",
    "SET LOCAL statement_timeout='30s';",
    'SET LOCAL standard_conforming_strings=on;',
    'LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE;',
    environmentGuard(projectRef),
    guard(catalogPredicate(true),'V4_CATALOG_DRIFT'),
    guard(ledgerCandidatePredicate(),'V4_LEDGER_DRIFT'),
    guard(v5Absent(),'ALREADY_REGISTERED'),
    body,
    guard(v5Catalog(),'V5_CATALOG_DRIFT'),
    ledgerInsert,
    guard(ledgerCandidatePredicate(),'V4_LEDGER_CHANGED'),
    guard(v5Ledger(),'V5_LEDGER_DRIFT'),
    "SELECT 'ACCOUNT_V5_"+(dryRun?'DRYRUN':'INSTALL')+"_PASS' AS certification;",
    dryRun?'ROLLBACK;':'COMMIT;',
    ''
  ].join('\n');
}

// Exact QA prior-to-V5 rehearsal; never commits or targets production.
export function buildAccountV5CombinedQa({projectRef,read=readDefault}={}){
  if(projectRef!==QA)fail('COMBINED_QA_CONTEXT');
  const v4=buildProtectedAccountInstall({projectRef:PROD,dryRun:false,read});
  const v5=buildAccountV5Install({projectRef:QA,dryRun:true,read});
  const env=/DO \$account_environment\$ BEGIN[\s\S]*?END \$account_environment\$;/gu;
  if([...v4.matchAll(env)].length!==1||!v4.endsWith('COMMIT;\n')||!v5.startsWith('BEGIN;\n')||!v5.endsWith('ROLLBACK;\n'))fail('COMBINED_BOUNDARY');
  const qaGuard=`DO $account_environment$ BEGIN
 IF (SELECT value#>>'{}'
     FROM public.iberfit_system_settings
     WHERE key='environment') IS DISTINCT FROM 'QA'
 OR (SELECT value#>>'{}'
     FROM public.iberfit_system_settings
     WHERE key='real_data_allowed') IS DISTINCT FROM 'false'
 OR (SELECT value#>>'{}'
     FROM public.iberfit_system_settings
     WHERE key='production_blocked') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'ACCOUNT_QA_ENVIRONMENT_DRIFT';
 END IF;
END $account_environment$;`;
  return v4.replace(env,()=>'\n'+qaGuard+'\n').slice(0,-'COMMIT;\n'.length)+'\n'+
    v5.slice('BEGIN;\n'.length,-'ROLLBACK;\n'.length)+'\n'+
    "SELECT 'ACCOUNT_QA_V4_V5_COMBINED_PASS' AS certification;\nROLLBACK;\n";
}
