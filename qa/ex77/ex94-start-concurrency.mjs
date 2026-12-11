// EX94A: independent authenticated PostgreSQL connections; no real data.
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lit=x=>"'"+String(x).replaceAll("'","''")+"'";
const client='10000000-0000-4000-8000-000000000083',sessionId='20000000-0000-4000-8000-000000000081',actor='50000000-0000-4000-8000-000000000083';
const cmd={clientId:client,entityId:sessionId,entityType:'session',baseRevision:2,type:'SESION_INICIAR',operationId:'60000000-0000-4000-8000-000000000881',payload:{executionId:'40000000-0000-4000-8000-000000000083',preparationWriteVersion:1}};
const rival={...cmd,operationId:'60000000-0000-4000-8000-000000000897',payload:{...cmd.payload,executionId:'40000000-0000-4000-8000-000000000097'}};
const setup=name=>"BEGIN;SET LOCAL ROLE authenticated; SET LOCAL statement_timeout='20s'; SET LOCAL lock_timeout='15s'; SET LOCAL application_name="+lit(name)+";"+Object.entries({'ex77.actor':actor,'ex84.jwt':'{}','ex81.service':'true','ex81.delivery':'true','ex81.assurance':'true'}).map(([k,v])=>"SET LOCAL "+k+"="+lit(v)+";").join('');
// Only the test wrapper catches the deliberately raised refusal, preserving
// the transaction for assertions. Production candidate is unchanged.
export const ex94RaceFixture="UPDATE public.iberfit_system_settings SET value='\"QA\"'::jsonb WHERE key='environment';"+
 "GRANT EXECUTE ON FUNCTION public.iberfit_ordinary_start_admission_v1(uuid,jsonb,integer) TO authenticated;"+
 "CREATE FUNCTION public.ex94_test_admit(s uuid,c jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $$ BEGIN RETURN public.iberfit_ordinary_start_admission_v1(s,c,1); EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'EX94A_RECOVERY_REQUIRED' THEN RAISE; END IF; RETURN jsonb_build_object('kind','rejected','reason',SQLERRM); END $$; REVOKE ALL ON FUNCTION public.ex94_test_admit(uuid,jsonb) FROM PUBLIC,anon,service_role; GRANT EXECUTE ON FUNCTION public.ex94_test_admit(uuid,jsonb) TO authenticated;";
function open(connect){
 const child=connect();let stdout='',stderr='',closed=false,code=null,failure=null;
 child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);
 child.on('error',e=>{failure=e;closed=true});child.stdin.on('error',e=>{failure=e});child.on('close',s=>{closed=true;code=s});
 async function wait(pred){
  for(let i=0;i<250;i++){if(failure)throw failure;if(pred())return;if(closed)throw Error('EX94_EARLY_CLOSE:'+code+':'+stderr.slice(-1200));await sleep(40);}
  throw Error('EX94_CONNECTION_TIMEOUT');
 }
 return {write:s=>child.stdin.write(s+'\n'),end:s=>child.stdin.end(s+'\n'),held:()=>wait(()=>stdout.includes('EX94_HELD\n')),
 async finish(){await wait(()=>closed);assert.equal(code,0,stderr.slice(-1200));const rows=stdout.split('\n').filter(s=>s.startsWith('EX94_RESULT:'));assert.equal(rows.length,1);return JSON.parse(rows[0].slice(12));},
 stop(){if(!closed){child.stdin.destroy();child.kill('SIGKILL');}}};
}
const call=(route,command)=>"SELECT 'EX94_RESULT:'||"+(route==='admission'?"public.ex94_test_admit("+lit(sessionId)+"::uuid,":"public.iberfit_execute_command_v26(")+lit(JSON.stringify(command))+"::jsonb)::text;";
export const ex94StartRaces=Object.freeze([
 {label:'admission_exact_retry',a:'admission',b:'admission',right:cmd,reason:'EX94A_RECOVERY_REQUIRED'},
 {label:'admission_new_ids',a:'admission',b:'admission',right:rival,reason:'EX94A_RECOVERY_REQUIRED'},
 {label:'legacy_then_admission',a:'legacy',b:'admission',right:rival,reason:'EX94A_RECOVERY_REQUIRED'},
 {label:'admission_then_legacy',a:'admission',b:'legacy',right:rival,reason:'REVISION_MISMATCH'}
]);
export async function certifyEx94StartRace({environment,scenario,sql,connect}){
 const first='ex94_'+scenario.label+'_a',second='ex94_'+scenario.label+'_b';
 const a=open(connect),b=open(connect);
 try{
  a.write(setup(first)+call(scenario.a,cmd)+"SELECT 'EX94_HELD';");await a.held();
  b.end(setup(second)+call(scenario.b,scenario.right)+'COMMIT;');
  let blocked=false;
  for(let i=0;i<160;i++){
   const query="SELECT EXISTS(SELECT 1 FROM pg_stat_activity x JOIN pg_stat_activity y ON y.pid=ANY(pg_blocking_pids(x.pid)) WHERE x.application_name="+lit(second)+" AND y.application_name="+lit(first)+" AND x.wait_event_type='Lock' AND x.wait_event='advisory')::text;";
   if(sql(query)==='true'){blocked=true;break;}await sleep(40);
  }
  assert.equal(blocked,true,'EX94_NO_OBSERVED_CONTENTION:'+scenario.label);
  a.end('COMMIT;');
  const [winner,loser]=await Promise.all([a.finish(),b.finish()]);
  assert.equal(winner.kind,'ack');assert.equal(winner.duplicate,false);
  assert.equal(loser.reason,scenario.reason);assert.notEqual(loser.kind,'ack');
  const e=lit(cmd.payload.executionId),s=lit(sessionId),op=lit(cmd.operationId),other=lit(rival.operationId);
  const check="(SELECT count(*)=1 FROM public.session_executions WHERE session_id="+s+") AND "+
   "(SELECT count(*)=1 FROM public.active_execution_locks_v26 WHERE session_id="+s+" AND execution_id="+e+") AND "+
   "(SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id IN ("+op+","+other+")) AND "+
   "(SELECT t.revision=1 AND d.revision=1 AND t.summary=d.body FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_type='session_execution' AND d.entity_id=t.id WHERE t.id="+e+") AND "+
   "(SELECT revision=3 AND body->>'activeExecutionId'="+e+" FROM public.domain_entities_v26 WHERE entity_type='session' AND entity_id="+s+")";
  assert.equal(sql('SELECT ('+check+')::text;'),'true','EX94 single execution, lock, receipt and mirror');
  console.log('EX94A_START_CONTENTION_PASS '+environment+' '+scenario.label);
 }finally{a.stop();b.stop();}
}
