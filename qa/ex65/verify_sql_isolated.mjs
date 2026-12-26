// No database URLs, secrets, remote project connections or published ports.
// Actual staged PL/pgSQL runs inside a fresh networkless disposable container;
// the surrounding dependencies are deliberately synthetic.
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {stageActionReceiptBundle} from '../../scripts/ex60_stage_action_receipts.mjs';
const fixture=readFileSync(new URL('./sql-fixture.sql',import.meta.url),'utf8');
const bundle=stageActionReceiptBundle();
const image='supabase/postgres:17.6.1.147';
const name=`iberfit-ex65-${randomUUID()}`;
const db='iberfit_ex65_fixture';
const password=randomUUID();
const specs=[['validator','iberfit_validate_action_outcome_v26'],['preflight','iberfit_command_preflight_v26_pre_training_service_guard_v1'],['execute','iberfit_execute_command_v26_pre_training_service_guard_v1']];
const sha256=s=>createHash('sha256').update(s).digest('hex');
const sqlLiteral=s=>"'"+s.replaceAll("'","''")+"'";
const setupSession=`SET ex65.actor='20000000-0000-4000-8000-000000000001'; SET ex65.role='coach'; SET ex65.access='true'; SET ex65.canary='true'; SET ex65.assurance='true';`;
const op=n=>`'30000000-0000-4000-8000-${String(n).padStart(12,'0')}'`;
const entity=n=>`'40000000-0000-4000-8000-${String(n).padStart(12,'0')}'`;
const call=(o,e,...rest)=>`public.ex65_command(${op(o)},${entity(e)}${rest.length?','+rest.join(','):''})`;
const run=(args,opts={})=>execFileSync('/usr/bin/docker',args,{env:{PATH:'/usr/bin:/bin'},encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,...opts});
const psqlArgs=(database=db)=>['exec','-i','-e',`PGPASSWORD=${password}`,name,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-U','supabase_admin','-d',database];
const sql=(input,database=db)=>run(psqlArgs(database),{input,stdio:['pipe','pipe','inherit']}).trim();
const exec='public.iberfit_execute_command_v26_pre_training_service_guard_v1';
const pre='public.iberfit_command_preflight_v26_pre_training_service_guard_v1';
const val='public.iberfit_validate_action_outcome_v26';
const check=(condition,label)=>`SELECT public.ex65_assert((${condition}),${sqlLiteral(label)});`;
const condition=(fn,c,field,value)=>`${fn}(${c})->>${sqlLiteral(field)}=${sqlLiteral(value)}`;
function definitions(key){return specs.map(([part])=>bundle[part][key]+';').join('\n');}
function acl(){return specs.map(([,fn])=>`REVOKE ALL ON FUNCTION public.${fn}(jsonb) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.${fn}(jsonb) TO ex65_service;`).join('\n');}
function verifyDefinitions(key){return specs.map(([part,fn])=>{
 const expected=key==='rollback'?bundle[part].sourceBodySha256:sha256(bundle[part].definition.split('$function$')[1]);
 return check(`(SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex')=${sqlLiteral(expected)} AND prosecdef AND proconfig=ARRAY['search_path=""'] AND provolatile=${sqlLiteral(part==='validator'?'s':'v')} FROM pg_proc WHERE oid='public.${fn}(jsonb)'::regprocedure) AND has_function_privilege('ex65_service','public.${fn}(jsonb)','EXECUTE') AND NOT has_function_privilege('ex65_unprivileged','public.${fn}(jsonb)','EXECUTE')`,`${key} ${part} body/security/ACL`);
}).join('\n');}
function parallel(query){return new Promise((resolve,reject)=>{
 const child=spawn('/usr/bin/docker',psqlArgs(),{env:{PATH:'/usr/bin:/bin'},stdio:['pipe','pipe','pipe']});let out='',err='';
 const timer=setTimeout(()=>child.kill('SIGKILL'),30000);
 child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
 child.on('error',e=>{clearTimeout(timer);reject(e)});child.on('close',code=>{clearTimeout(timer);code===0?resolve(out.trim()):reject(new Error(`parallel SQL failed: ${err}`))});
 child.stdin.end(setupSession+query);
 });}
let started=false;
try{
 // Docker must be available; do not substitute a simulated success.
 run(['version','--format','{{.Server.Version}}']);
 run(['run','--detach','--name',name,'--network','none','-e','POSTGRES_USER=supabase_admin','-e',`POSTGRES_PASSWORD=${password}`,'-e','POSTGRES_DB=postgres',image]);started=true;
 if(run(['inspect','--format','{{.HostConfig.NetworkMode}}',name]).trim()!=='none'||run(['port',name]).trim())throw Error('EX65_NETWORK_ISOLATION_FAILED');
 let ready=false;for(let i=0;i<60;i++){try{if(sql('SELECT 1;','postgres')==='1'){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,1000))}if(!ready)throw Error('EX65_POSTGRES_NOT_READY');
 sql(`CREATE ROLE ex65_service NOLOGIN; CREATE ROLE ex65_unprivileged NOLOGIN; CREATE DATABASE ${db};`,'postgres');
 sql(fixture+definitions('rollback')+acl()+verifyDefinitions('rollback'));
 sql('BEGIN;'+definitions('definition')+verifyDefinitions('definition')+'COMMIT;');
 const valid=call(1,1);const closure=call(2,1,1);const client="'10000000-0000-4000-8000-000000000001'";
 sql(setupSession+[
 check(condition(pre,valid,'decision','apply'),'fresh preflight'),
 check(condition(exec,valid,'kind','ack'),'fresh tracking'),
 check(condition(exec,valid,'duplicate','true'),'same receipt replay'),
 check(condition(pre,valid,'duplicate','true'),'preflight historical receipt'),
 check(condition(exec,call(1,2),'reason','ACTION_OUTCOME_OPERATION_COLLISION'),'different entity collision'),
 check(`NOT EXISTS(SELECT 1 FROM public.domain_entities_v26 WHERE entity_id=${entity(2)})`,'collision leaves no residual draft'),
 check(`${val}(${call(2,1,1,client,"''")})='INVALID_ACTION_OUTCOME_EVIDENCE'`,'empty evidence rejected'),
 check(`${val}(${call(2,1,1,client,"E' \\t\\n '")})='INVALID_ACTION_OUTCOME_EVIDENCE'`,'whitespace evidence rejected'),
 check(`${val}(${call(2,1,1,client,'NULL',"'not_assessable'")}) IS NULL`,'not assessable without evidence'),
 check(`${val}(${call(2,1,1,client,"'RPE 7'","'stable'","(now() at time zone 'America/Santiago')::date+1")})='INVALID_ACTION_REVIEWED_DATE'`,'future date rejected'),
 check(`${val}(${call(2,1,1,client,"'RPE 7'","'stable'","(now() at time zone 'America/Santiago')::date-1")})='INVALID_ACTION_REVIEWED_DATE'`,'date before creation rejected'),
 check(condition(exec,closure,'kind','ack'),'valid closure'),
 check(condition(exec,call(2,1,1,client,'NULL'),'duplicate','true'),'historical identity survives new evidence requirement'),
 check(`(SELECT revision=2 FROM public.domain_entities_v26 WHERE entity_id=${entity(1)})`,'replay does not increment revision'),
 "SET ex65.actor='20000000-0000-4000-8000-000000000002';",
 check(condition(exec,valid,'reason','ACTION_OUTCOME_OPERATION_COLLISION'),'different actor collision'),
 "SET ex65.actor='20000000-0000-4000-8000-000000000001'; SET ex65.role='client';",
 check(condition(pre,valid,'reason','ACTION_OUTCOME_ACCESS_DENIED'),'client role rejected'),
 "SET ex65.role='coach'; SET ex65.access='false';",
 check(condition(exec,valid,'reason','ACTION_OUTCOME_ACCESS_DENIED'),'revoked access rejected'),
 "SET ex65.access='true'; SET ex65.canary='false';",
 check(condition(exec,valid,'reason','ACTION_OUTCOME_ACCESS_DENIED'),'disabled canary rejected'),
 "SET ex65.canary='true'; SET ex65.assurance='false';",
 `DO $$BEGIN PERFORM ${exec}(${valid}); RAISE EXCEPTION 'EX65_ASSURANCE_NOT_ENFORCED'; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'EX65_PASS: assurance required'; END$$;`
 ].join('\n'));
 // Two independent database connections race for one operation ID. The operation advisory lock in the staged wrapper must serialize them.
 const result=await Promise.all([parallel(`SELECT ${exec}(${call(3,3)})->>'kind';`),parallel(`SELECT ${exec}(${call(3,4)})->>'kind';`)]);
 if(result.sort().join(',')!=='ack,rejected')throw Error(`EX65_CONCURRENT_COLLISION_FAILED:${result}`);
 sql(check(`(SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id=${op(3)}) AND (SELECT count(*)=1 FROM public.domain_entities_v26 WHERE entity_id IN (${entity(3)},${entity(4)}))`,'two connections one receipt one entity'));
 const same=await Promise.all([parallel(`SELECT ${exec}(${call(4,5)})->>'kind';`),parallel(`SELECT ${exec}(${call(4,5)})->>'kind';`)]);
 if(same.some(x=>x!=='ack'))throw Error('EX65_CONCURRENT_REPLAY_FAILED');
 sql(check(`(SELECT revision=1 FROM public.domain_entities_v26 WHERE entity_id=${entity(5)}) AND (SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id=${op(4)})`,'two connections same operation one mutation'));
 sql('BEGIN;'+definitions('rollback')+verifyDefinitions('rollback')+'COMMIT;');

 sql('CREATE DATABASE iberfit_account_fixture;','postgres');
 sql("\nCREATE SCHEMA auth;\nCREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '20000000-0000-4000-8000-000000000001'::uuid $$;\nCREATE TABLE public.clients(id uuid PRIMARY KEY);\nCREATE TABLE public.client_access_v26(client_id uuid,auth_user_id uuid,status text,updated_at timestamptz);\nCREATE TABLE public.iberfit_admin_mutation_receipts(operation_id text,organization_id uuid,actor_user_id uuid,command_type text,result jsonb);\nCREATE TABLE public.qa_service_events(client_id uuid,status text);\nCREATE FUNCTION public.iberfit_require_privileged_assurance_v65d() RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END $$;\nCREATE FUNCTION public.iberfit_admin_require_v14() RETURNS uuid LANGUAGE sql AS $$ SELECT '10000000-0000-4000-8000-000000000001'::uuid $$;\nCREATE FUNCTION public.iberfit_application_context_v14() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;\nCREATE FUNCTION public.iberfit_assert_client_org_scope_v65e(uuid,text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN NULL; END $$;\nCREATE FUNCTION public.iberfit_admin_set_training_service_v1(c jsonb,ctx jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.qa_service_events VALUES ((c#>>'{payload,clientId}')::uuid,c#>>'{payload,status}'); RETURN '{\"kind\":\"ack\"}'; END $$;\nCREATE FUNCTION public.iberfit_admin_decommission_user_v1(c jsonb,ctx jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$\nDECLARE r jsonb; BEGIN\nSELECT result INTO r FROM public.iberfit_admin_mutation_receipts WHERE operation_id=c->>'operationId';\nIF FOUND THEN RETURN r||'{\"kind\":\"duplicate\"}'; END IF;\nUPDATE public.client_access_v26 SET status='revocado',updated_at=now() WHERE auth_user_id=(c->>'target')::uuid AND status<>'revocado';\nr:=jsonb_build_object('kind','ack','targetUserId',c->>'target','operationId',c->>'operationId');\nINSERT INTO public.iberfit_admin_mutation_receipts VALUES(c->>'operationId',public.iberfit_admin_require_v14(),auth.uid(),'ADMIN_USUARIO_ELIMINAR',r);\nRETURN r; END $$;\nINSERT INTO public.clients VALUES ('40000000-0000-4000-8000-000000000001'),('40000000-0000-4000-8000-000000000002');\nINSERT INTO public.client_access_v26 VALUES\n('40000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','activo',now()),\n('40000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','activo',now()),\n('40000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002','activo',now());\n",'iberfit_account_fixture');
 sql(readFileSync(new URL('../../supabase/migrations/20261224040000_account_decommission_service_lifecycle_v1.sql',import.meta.url),'utf8'),'iberfit_account_fixture');
 sql("\nDO $$ DECLARE c jsonb:='{\"operationId\":\"qa-offboard\",\"target\":\"50000000-0000-4000-8000-000000000001\",\"reason\":\"QA isolated offboarding\"}'; r jsonb; BEGIN\nr:=public.iberfit_admin_decommission_user_v1(c,null);\nIF r->>'clientServicesEnded' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'QA_END_COUNT'; END IF;\nIF (SELECT count(*) FROM public.qa_service_events WHERE client_id='40000000-0000-4000-8000-000000000001' AND status='ended')<>1 THEN RAISE EXCEPTION 'QA_END_MISSING'; END IF;\nIF EXISTS(SELECT 1 FROM public.qa_service_events WHERE client_id='40000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'QA_SHARED_ACCESS_LOST'; END IF;\nIF public.iberfit_admin_decommission_user_v1(c,null)->>'kind' IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'QA_REPLAY'; END IF;\nIF (SELECT count(*) FROM public.qa_service_events)<>1 OR (SELECT count(*) FROM public.clients)<>2 THEN RAISE EXCEPTION 'QA_INTEGRITY'; END IF;\nEND $$;\n",'iberfit_account_fixture');
 console.log('ACCOUNT_DECOMMISSION_SYNTHETIC_POSTGRES_PASS');
 sql("CREATE TABLE auth.users(id uuid PRIMARY KEY,deleted_at timestamptz);\nCREATE TABLE public.iberfit_training_service_events_v1(id uuid DEFAULT gen_random_uuid(),organization_id uuid,person_id uuid,status text,reason text,changed_by uuid NOT NULL,effective_at timestamptz DEFAULT clock_timestamp(),created_at timestamptz DEFAULT now());\nCREATE TABLE public.iberfit_client_lifecycle_events(organization_id uuid,client_id text,status text,reason text,changed_by uuid NOT NULL);\nINSERT INTO auth.users VALUES ('50000000-0000-4000-8000-000000000001',now());\nINSERT INTO public.iberfit_training_service_events_v1(organization_id,person_id,status,changed_by,effective_at)\nSELECT '10000000-0000-4000-8000-000000000001',id,'active','20000000-0000-4000-8000-000000000001',now()-interval '1 day' FROM public.clients;",'iberfit_account_fixture');
 sql(readFileSync(new URL('../../supabase/migrations/20261225150000_reconcile_confirmed_account_decommission_v1.sql',import.meta.url),'utf8'),'iberfit_account_fixture');
 sql(readFileSync(new URL('../../supabase/migrations/20261225190000_account_reconciliation_concurrency_guard_v2.sql',import.meta.url),'utf8'),'iberfit_account_fixture');
 sql("DO $$ BEGIN\nIF public.iberfit_reconcile_confirmed_account_decommission_v1()<>1 THEN RAISE EXCEPTION 'QA_RECONCILE_COUNT'; END IF;\nIF public.iberfit_reconcile_confirmed_account_decommission_v1()<>0 THEN RAISE EXCEPTION 'QA_RECONCILE_REPLAY'; END IF;\nIF (SELECT count(*) FROM public.iberfit_client_lifecycle_events WHERE status='inactive' AND client_id='40000000-0000-4000-8000-000000000001')<>1 THEN RAISE EXCEPTION 'QA_RECONCILE_LIFECYCLE'; END IF;\nIF (SELECT count(*) FROM public.iberfit_training_service_events_v1 WHERE status='ended')<>1 OR (SELECT count(*) FROM public.clients)<>2 THEN RAISE EXCEPTION 'QA_RECONCILE_INTEGRITY'; END IF;\nIF has_function_privilege('authenticated','public.iberfit_reconcile_confirmed_account_decommission_v1()','EXECUTE') OR has_function_privilege('service_role','public.iberfit_reconcile_confirmed_account_decommission_v1()','EXECUTE') THEN RAISE EXCEPTION 'QA_RECONCILE_ACL'; END IF;\nEND $$;",'iberfit_account_fixture');
 console.log('ACCOUNT_HISTORICAL_RECONCILIATION_SYNTHETIC_POSTGRES_PASS');
 // Separate rollback fixture: no business operations after installation.
 sql('CREATE DATABASE iberfit_account_rollback;','postgres');
 sql("CREATE FUNCTION public.iberfit_admin_decommission_user_v1(c jsonb,ctx jsonb) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT c $$; REVOKE ALL ON FUNCTION public.iberfit_admin_decommission_user_v1(jsonb,jsonb) FROM public,anon,authenticated; GRANT EXECUTE ON FUNCTION public.iberfit_admin_decommission_user_v1(jsonb,jsonb) TO service_role;",'iberfit_account_rollback');
 const fingerprint="SELECT md5(pg_get_functiondef(oid)||proacl::text) FROM pg_proc WHERE oid='public.iberfit_admin_decommission_user_v1(jsonb,jsonb)'::regprocedure;";
 const original=sql(fingerprint,'iberfit_account_rollback');
 sql(readFileSync(new URL('../../supabase/migrations/20261224040000_account_decommission_service_lifecycle_v1.sql',import.meta.url),'utf8'),'iberfit_account_rollback');
 sql(readFileSync(new URL('../../supabase/migrations/20261225150000_reconcile_confirmed_account_decommission_v1.sql',import.meta.url),'utf8'),'iberfit_account_rollback');
 sql(readFileSync(new URL('../../supabase/migrations/20261225190000_account_reconciliation_concurrency_guard_v2.sql',import.meta.url),'utf8'),'iberfit_account_rollback');
 sql(readFileSync(new URL('../sql/account_lifecycle_activation_rollback.sql',import.meta.url),'utf8'),'iberfit_account_rollback');
 if(sql(fingerprint,'iberfit_account_rollback')!==original)throw Error('ACCOUNT_ROLLBACK_FINGERPRINT_MISMATCH');
 if(sql("SELECT (to_regprocedure('public.iberfit_admin_decommission_user_v1_pre_lifecycle(jsonb,jsonb)') IS NULL AND to_regprocedure('public.iberfit_reconcile_confirmed_account_decommission_v1()') IS NULL)::text;",'iberfit_account_rollback')!=='true')throw Error('ACCOUNT_ROLLBACK_RESIDUAL_FUNCTION');
 console.log('ACCOUNT_PREUSE_ROLLBACK_SYNTHETIC_POSTGRES_PASS');
 console.log('EX65_POSTGRES_SYNTHETIC_WRAPPERS_PASS; full deployed chain, RLS, auth and production activation remain uncertified.');
}finally{if(started)run(['rm','-f',name]);}
