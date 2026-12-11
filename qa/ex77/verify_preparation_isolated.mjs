import {stageCancelledPreparationReadback,cancelledReadSignature} from '../../scripts/ex94_stage_cancelled_preparation_readback.mjs';
// EX77: no remote connections. Actual candidate DDL and private reader in a synthetic, networkless PostgreSQL.
import {execFileSync,spawn} from 'node:child_process';
import {certifyConcurrentPreparation} from './ex83-concurrency.mjs';
import {ex94RaceFixture,ex94StartRaces,certifyEx94StartRace} from './ex94-start-concurrency.mjs';
import {buildAuthorizationCatalog} from './ex84-authorization.mjs';
import {buildRevocationTransition} from '../../scripts/ex87_stage_revocation_transition.mjs';
import {installWriterGateway} from './ex88-writer-authorization.mjs';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {stageDatedPreparation} from '../../scripts/ex43_stage_dated_preparation.mjs';
import {stagePreparationReader} from '../../scripts/ex44_stage_preparation_reader.mjs';
import {stageOrdinaryReadback,ordinaryReadSignature} from '../../scripts/ex91_stage_ordinary_readback.mjs';
import {stageOrdinaryPreparation} from '../../scripts/ex45_stage_ordinary_preparation.mjs';
import {buildPreparationSqlProbe,preparationSqlCoreSha256,preparationSqlFixtures} from '../../scripts/ex42_preparation_sql_probe.mjs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const history=read('../../supabase/migrations/20261013162700_m37_start_patch_integrity.sql');
const queueMigration=read('../../supabase/migrations/20261025203500_signature_u32_private_coach_occurrence_batch_v1.sql');
const queueBody=queueMigration.split('AS $queue$')[1].split('$queue$;')[0];
const queueDefinition="CREATE OR REPLACE FUNCTION private.iberfit_u32_build_execution_queue_v1(p_blocks jsonb)\n RETURNS jsonb\n LANGUAGE plpgsql\n IMMUTABLE\n SET search_path TO ''\nAS $function$"+queueBody+'$function$\n';
const dated=stageDatedPreparation(read('../../docs/product/ex43/u31-reviewed-definition.sql.txt'));
const readerSource=read('../../docs/product/ex44/u60-reviewed-definition.sql.txt');
const reader=stagePreparationReader(readerSource);
const ordinary=stageOrdinaryPreparation(history.slice(history.indexOf('CREATE OR REPLACE FUNCTION ')),{queueDefinition});
const ordinaryRead=stageOrdinaryReadback();
const cancelledRead=stageCancelledPreparationReadback();
const specs=[
 ['private.iberfit_u31_occurrence_transition_v1(jsonb)',dated],
 ['public.iberfit_execute_command_v26_rc29(jsonb)',ordinary]
];
const legacy='private.iberfit_u60_occurrence_detail_v1(uuid,uuid)';
const next='private.iberfit_u60_occurrence_preparation_detail_v1(uuid,uuid)';
const queue='private.iberfit_u32_build_execution_queue_v1(jsonb)';
const sha=s=>createHash('sha256').update(s).digest('hex');
const lit=s=>"'"+s.replaceAll("'","''")+"'";
const assertSql=(condition,label)=>'DO $$BEGIN IF ('+condition+') IS NOT TRUE THEN RAISE EXCEPTION '+lit(label)+'; END IF; END$$;';
const bodyHash=s=>sha(s.split('$function$')[1]);
const bodyMatches=(fn,source)=>"(SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex')="+lit(bodyHash(source))+" FROM pg_proc WHERE oid="+lit(fn)+"::regprocedure)";
const definitionMatches=(fn,source)=>"encode(sha256(convert_to(pg_get_functiondef("+lit(fn)+"::regprocedure),'UTF8')),'hex')="+lit(sha(source));
const denied=fn=>['anon','authenticated','service_role'].map(role=>"NOT has_function_privilege("+lit(role)+","+lit(fn)+",'EXECUTE')").join(' AND ');
const revoke=fn=>'REVOKE ALL ON FUNCTION '+fn+' FROM PUBLIC,anon,authenticated,service_role;';
const statements=s=>s.map(x=>x+';').join('\n');
const name='iberfit-ex77-'+randomUUID(),password=randomUUID(),db='iberfit_ex77_fixture';
const run=(args,opts={})=>{
 try{return execFileSync('/usr/bin/docker',args,{env:{PATH:'/usr/bin:/bin'},encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,...opts});}
 catch(error){throw new Error('EX77_DOCKER_COMMAND_FAILED:'+args[0]+':'+(error.status??error.code??'unknown'));}
};
const psqlArgs=database=>['exec','-i','-e',`PGPASSWORD=${password}`,name,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','supabase_admin','-d',database];
const sql=(input,database=db)=>run(psqlArgs(database),{input,stdio:['pipe','pipe','inherit']}).trim();
const connect=database=>spawn('/usr/bin/docker',psqlArgs(database),{env:{PATH:'/usr/bin:/bin'},stdio:['pipe','pipe','pipe']});
let started=false;
try {
 run(['version','--format','{{.Server.Version}}']);
 run(['run','--detach','--name',name,'--network','none','-e','POSTGRES_USER=supabase_admin','-e',`POSTGRES_PASSWORD=${password}`,'-e','POSTGRES_DB=postgres','supabase/postgres:17.6.1.147']);started=true;
 if(run(['inspect','--format','{{.HostConfig.NetworkMode}}',name]).trim()!=='none'||run(['port',name]).trim())throw Error('EX77_NETWORK_ISOLATION_FAILED');
 let ready=false;
 for(let i=0;i<60;i++){try{if(sql('SELECT 1;','postgres')==='1'){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,1000))}
 if(!ready)throw Error('EX77_POSTGRES_NOT_READY');
 sql("DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END$$; CREATE DATABASE "+db+";",'postgres');
 sql('SET check_function_bodies=on;'+read('./rowtype-fixture.sql')+statements([queueDefinition,readerSource,...specs.map(([,s])=>s.rollback)])+[queue,legacy,...specs.map(([fn])=>fn)].map(revoke).join('\n'));
 sql([assertSql(definitionMatches(queue,queueDefinition),'EX77_QUEUE_SOURCE'),assertSql(definitionMatches(legacy,readerSource),'EX77_READER_SOURCE'),...specs.map(([fn,s])=>assertSql(definitionMatches(fn,s.rollback),'EX77_SOURCE'))].join('\n'));
 console.log('EX77_PHASE: candidate compilation');
 sql('BEGIN;SET LOCAL check_function_bodies=on;'+statements([...specs.map(([,s])=>s.definition),reader.definition])+reader.requiredRevocation+specs.map(([fn,s])=>assertSql(bodyMatches(fn,s.definition),'EX77_WRITE_COMPILE')).join('\n')+assertSql(bodyMatches(next,reader.definition)+' AND '+denied(next),'EX77_PRIVATE_READER_ACL')+'COMMIT;');
 console.log('EX77_PHASE: preparation core matrix');
 const probe=JSON.parse(sql('SELECT row_to_json(x)::text FROM ('+buildPreparationSqlProbe()+') x;'));
 if(probe.core_sha256!==preparationSqlCoreSha256()||probe.cases!==preparationSqlFixtures().length||probe.passed!==probe.cases||probe.failed!==null)throw Error('EX77_SQL_CORE_PROBE_FAILED:'+JSON.stringify(probe));
 console.log('EX77_PHASE: private reader');
 sql(read('./private-reader-probe.sql'));
 for(const [environment,expected] of [['qa','38bb7f704e6ba20648e1906366f4e3d69a371b5770c45b4a0534ddff8f1ffa30'],['prod','b16ff8767e5f1efd421569c0d53ebcdd7a6460db2b9d937b50ae6ec0a8f7a637']]){
  console.log('EX79_PHASE: dated writer transactions '+environment);
  const source=read('./completion-validator-'+environment+'.sql.txt');
  const fn='public.iberfit_validate_execution_completion_v26(jsonb)';
  if(sha(source)!==expected)throw Error('EX79_COMPLETION_SOURCE_DRIFT');
  sql('BEGIN;'+statements([source])+revoke(fn)+assertSql(definitionMatches(fn,source),'EX79_COMPLETION_SOURCE')+read('./dated-writer-probe.sql')+'ROLLBACK;');
 }
 console.log('EX80_PHASE: ordinary inner writer with modeled persistence');
 sql('BEGIN;'+read('./ordinary-writer-probe.sql')+'ROLLBACK;');
 const catalog=JSON.parse(read('./ex81-live-chain.json'));
 const authorization=JSON.parse(read('./ex84-authorization-catalog.json'));
 const writerGateway=JSON.parse(read('./ex88-writer-gateway-catalog.json'));
 const cancellation=JSON.parse(read('./ex94-cancellation-catalog.json'));
 const cancelFn='private.iberfit_finalize_execution_cancel_v26(jsonb)';
 if(cancellation.finalizer.sha256!=='ed4b2c113fa470537b702c2a081cec43920e6249b1967d597808331989f3a8ef'||sha(cancellation.finalizer.definition)!==cancellation.finalizer.sha256||cancellation.registry.length!==3||cancellation.transitions.length!==5)throw Error('EX94_CANCEL_CATALOG_DRIFT');
 const cancelInstall=statements([cancellation.finalizer.definition])+revoke(cancelFn)+assertSql(definitionMatches(cancelFn,cancellation.finalizer.definition)+' AND '+denied(cancelFn),'EX94_CANCEL_FINALIZER_PIN')+
  'INSERT INTO public.domain_command_registry_v26(command_type,entity_type,event_name,allowed_roles,requires_reason,requires_preview,snapshot_on_apply,conflict_sensitive,bootstrap_allowed,enabled) VALUES '+cancellation.registry.map(x=>'('+[lit(x.command_type),lit(x.entity_type),lit(x.event_name),'ARRAY['+x.allowed_roles.map(lit).join(',')+']',x.requires_reason,x.requires_preview,x.snapshot_on_apply,x.conflict_sensitive,x.bootstrap_allowed,x.enabled].join(',')+')').join(',')+';'+
  'INSERT INTO public.domain_transitions_v26(entity_type,from_status,event_name,to_status) VALUES '+cancellation.transitions.map(x=>'('+[x.entity_type,x.from_status,x.event_name,x.to_status].map(lit).join(',')+')').join(',')+';';

 for(const environment of ['qa','prod']){
  console.log('EX81_PHASE: exact outer execution and mirror persistence '+environment);
  const entries=catalog[environment];
  if(entries.length!==13||new Set(entries.map(x=>x.name)).size!==13)throw Error('EX81_CATALOG_INCOMPLETE');
  const install=entries.map(x=>{
   if(sha(x.definition)!==x.sha256)throw Error('EX81_SOURCE_DRIFT:'+x.name);
   // JSON escaping retains CRLF source bytes even across psql input processing.
   return 'DO $ex81$ BEGIN EXECUTE ('+lit(JSON.stringify({definition:x.definition}))+"::jsonb->>'definition'); END $ex81$;";
  }).join('\n');
  const identities=entries.map(x=>x.schema+'.'+x.name+'('+x.arguments.split(', ').map(a=>a.slice(a.indexOf(' ')+1)).join(',')+')');
  const attest=entries.map((x,i)=>assertSql(definitionMatches(identities[i],x.definition),'EX81_CATALOG_PIN_'+x.name)).join('\n');
  const completion=read('./completion-validator-'+environment+'.sql.txt');
  sql('BEGIN;'+read('./ex81-boundary-fixture.sql')+statements([completion]) +install+attest+"SELECT set_config('ex82.catalog_environment',"+lit(environment)+",true);"+read('./ex81-outer-writer-probe.sql')+'ROLLBACK;');
  // Clone only the synthetic baseline; commit fixture data to allow independent connections.
  console.log('EX88_PHASE: actual gateway authorization and RLS '+environment);
  const variant=environment==='prod'?'prod-hardened':'qa';
  sql('BEGIN;'+read('./ex81-boundary-fixture.sql')+statements([completion])+install+attest+read('./ex83-concurrency-fixture.sql')+read('./ex88-writer-authorization-fixture.sql')+buildAuthorizationCatalog(authorization,{variant,sha,assertSql,definitionMatches})+(environment==='prod'?buildRevocationTransition(authorization,{fixture:true}):'')+installWriterGateway(writerGateway,{sha,assertSql,definitionMatches})+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('../../docs/product/ex94/ordinary-start-admission.sql.txt')+read('./ex94-ordinary-start-admission-probe.sql')+assertSql("to_regprocedure('public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer)') IS NULL AND to_regprocedure('public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)') IS NULL",'EX94A_ROLLBACK')+read('./ex88-writer-authorization-probe.sql')+read('../../docs/product/ex90/dated-preparation-read-gateway.sql.txt')+read('./ex90-dated-read-gateway-probe.sql')+assertSql("to_regprocedure('public.iberfit_occurrence_preparation_read_v1(uuid,uuid,integer)') IS NULL",'EX90_GATEWAY_ROLLBACK')+ordinaryRead.definition+ordinaryRead.requiredRevocation+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('../../docs/product/ex94/ordinary-pause-resume-proof.sql.txt')+"SET LOCAL ex94.fixture_environment="+lit(environment)+";"+read('./ex94-pause-resume-proof-probe.sql')+assertSql("to_regprocedure('public.iberfit_ordinary_pause_resume_proof_v1(uuid,jsonb,integer)') IS NULL AND to_regprocedure('public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)') IS NULL",'EX94C_ROLLBACK')+cancelInstall+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+cancelledRead.definition+cancelledRead.requiredRevocation+read('../../docs/product/ex94/ordinary-cancellation-proof.sql.txt')+read('./ex94-cancellation-probe.sql')+'DROP FUNCTION public.iberfit_ordinary_cancellation_proof_v1(uuid,jsonb,integer); DROP FUNCTION public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer);'+cancelledRead.rollback+assertSql("to_regprocedure('public.iberfit_ordinary_cancellation_proof_v1(uuid,jsonb,integer)') IS NULL AND to_regprocedure("+lit(cancelledReadSignature)+") IS NULL",'EX94C3_ROLLBACK')+assertSql("to_regprocedure('private.iberfit_finalize_execution_cancel_v26(jsonb)') IS NULL",'EX94_CANCEL_ROLLBACK')+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('../../docs/product/ex94/ordinary-progress-proof.sql.txt')+read('./ex94-progress-proof-probe.sql')+assertSql("to_regprocedure('public.iberfit_ordinary_progress_proof_v1(uuid,jsonb,integer)') IS NULL AND to_regprocedure('public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)') IS NULL",'EX94_PROGRESS_ROLLBACK')+read('./ex91-ordinary-readback-probe.sql')+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('./ex93-ordinary-receipt-lookup-probe.sql')+assertSql("to_regprocedure('public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)') IS NULL",'EX93_LOOKUP_ROLLBACK')+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('../../docs/product/ex93/ordinary-closure-proof.sql.txt')+read('./ex93-ordinary-closure-proof-probe.sql')+assertSql("to_regprocedure('public.iberfit_ordinary_closure_proof_v1(uuid,jsonb,integer)') IS NULL AND to_regprocedure('public.iberfit_ordinary_preparation_receipt_lookup_v1(uuid,jsonb,integer)') IS NULL",'EX93B_CLOSURE_ROLLBACK')+ordinaryRead.rollback+assertSql("to_regprocedure("+lit(ordinaryReadSignature)+") IS NULL",'EX91_GATEWAY_ROLLBACK')+'ROLLBACK;');
  console.log('EX94C4_PROGRESS_RECOVERY_PROOF_PASS '+environment);
  console.log('EX94C3_CANCEL_RECOVERY_PROOF_PASS '+environment);
  console.log('EX94C_CANCEL_CASCADE_PASS '+environment);
  console.log('EX94C_ORDINARY_PAUSE_RESUME_PROOF_PASS '+environment);
  console.log('EX94A_ORDINARY_START_ADMISSION_PASS '+environment);
  console.log('EX91_ORDINARY_READBACK_PASS '+environment);
  console.log('EX93_ORDINARY_RECEIPT_LOOKUP_PASS '+environment);
  console.log('EX93B_ORDINARY_CLOSURE_PROOF_PASS '+environment);
  console.log('EX88_WRITER_AUTHORIZATION_PASS '+environment);
  console.log('EX90_DATED_READ_GATEWAY_PASS '+environment);
  const concurrencyDb='iberfit_ex83_'+environment;
  sql('CREATE DATABASE '+concurrencyDb+' TEMPLATE '+db+';','postgres');
  try{
   sql('BEGIN;'+read('./ex81-boundary-fixture.sql')+statements([completion])+install+attest+read('./ex83-concurrency-fixture.sql')+'COMMIT;',concurrencyDb);
   await certifyConcurrentPreparation({environment,sql:input=>sql(input,concurrencyDb),connect:()=>connect(concurrencyDb)});
  }finally{sql('DROP DATABASE '+concurrencyDb+' WITH (FORCE);','postgres');}
  // Each race gets a pristine clone. All writer and authorization definitions
  // are attested exactly as above; no hosted services or persisted fixtures.
  for(const [index,scenario] of ex94StartRaces.entries()){
   const raceDb='iberfit_ex94_'+environment+'_'+index;
   sql('CREATE DATABASE '+raceDb+' TEMPLATE '+db+';','postgres');
   try{
    sql('BEGIN;'+read('./ex81-boundary-fixture.sql')+statements([completion])+install+attest+read('./ex83-concurrency-fixture.sql')+read('./ex88-writer-authorization-fixture.sql')+buildAuthorizationCatalog(authorization,{variant,sha,assertSql,definitionMatches})+(environment==='prod'?buildRevocationTransition(authorization,{fixture:true}):'')+installWriterGateway(writerGateway,{sha,assertSql,definitionMatches})+read('../../docs/product/ex93/ordinary-receipt-lookup.sql.txt')+read('../../docs/product/ex94/ordinary-start-admission.sql.txt')+ex94RaceFixture+'COMMIT;',raceDb);
    await certifyEx94StartRace({environment,scenario,sql:input=>sql(input,raceDb),connect:()=>connect(raceDb)});
   }finally{sql('DROP DATABASE '+raceDb+' WITH (FORCE);','postgres');}
  }
  console.log('EX94A_START_CONTENTION_MATRIX_PASS '+environment+' '+ex94StartRaces.length);

 }
 for(const variant of ['qa','prod','prod-hardened']){
  console.log('EX84_PHASE: actual RLS and authorization predicates '+variant);
  const apply=variant==='prod-hardened'?buildRevocationTransition(authorization,{fixture:true}):'';
  const rollback=variant==='prod-hardened'?buildRevocationTransition(authorization,{direction:'rollback',fixture:true}):'';
  const rejectRepeat=apply?"DO $repeat$ BEGIN BEGIN EXECUTE "+lit(apply)+"; RAISE EXCEPTION 'EX87_REPEAT_ACCEPTED'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM NOT LIKE 'EX87_PRECONDITION_FAILED:%' THEN RAISE; END IF; END; END $repeat$;":'';
  sql('BEGIN;'+read('./ex84-authorization-fixture.sql')+buildAuthorizationCatalog(authorization,{variant,sha,assertSql,definitionMatches})+apply+rejectRepeat+read('./ex84-authorization-probe.sql')+rollback+apply+rollback+'ROLLBACK;');
  if(apply)console.log('EX87_REVOCATION_TRANSITION_ROUNDTRIP_PASS');
  console.log('EX84_RLS_DIFFERENTIAL_PASS '+variant);
 }
 console.log('EX77_PHASE: rollback');
 sql('BEGIN;'+statements(specs.map(([,s])=>s.rollback))+reader.rollback+specs.map(([fn,s])=>assertSql(definitionMatches(fn,s.rollback),'EX77_ROLLBACK')).join('\n')+assertSql(definitionMatches(legacy,readerSource)+" AND to_regprocedure("+lit(next)+") IS NULL",'EX77_READER_ROLLBACK')+'COMMIT;');
 console.log('EX77_ISOLATED_DDL_READER_ROLLBACK_PASS '+JSON.stringify({coreCases:probe.cases,compiledCandidates:3,scope:'synthetic rowtypes; dated writer transactions against both exact completion validators; ordinary inner and exact outer execution/persistence tested with modeled boundary functions; independent connections and observed advisory contention; actual authorization/RLS predicates integrated into selected writer paths; hosted authentication, full dependencies and activation remain NO_GO'}));
} finally {if(started)run(['rm','-f',name]);}
