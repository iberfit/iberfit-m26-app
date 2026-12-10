// EX83: deterministic cross-connection tests, no remote access, no wall-clock guesses.
import assert from 'node:assert/strict';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lit=x=>"'"+String(x).replaceAll("'","''")+"'";
const id=(prefix,n)=>prefix+'0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const c=id('1',83),c2=id('1',84),s=id('2',81),o2=id('3',82),o3=id('3',83),e=id('4',83),e2=id('4',84),e3=id('4',85),actor=id('5',83);
const operation=n=>id('6',n);
const observations=reps=>[{blockId:'b83',exerciseId:'squat',number:1,reps,load:'20 kg'}];
const ordinary='public.iberfit_execute_command_v26',dated='private.iberfit_u31_occurrence_transition_v1';
const start={clientId:c,entityId:s,entityType:'session',baseRevision:2,type:'SESION_INICIAR',operationId:operation(831),payload:{executionId:e,preparationWriteVersion:1}};
const datedStart=(clientId,entityId,executionId,op)=>({clientId,entityId,baseRevision:1,type:'OCURRENCIA_INICIAR',operationId:operation(op),payload:{executionId}});
const progress=(base,op,reps)=>({clientId:c,entityId:e,entityType:'session_execution',baseRevision:base,type:'EJECUCION_GUARDAR_PROGRESO',operationId:operation(op),payload:{preparationWriteVersion:1,preparationResults:observations(reps),progressSnapshot:{results:{},skippedSets:{}}}});
const dp=(base,op,reps)=>({clientId:c2,entityId:o3,baseRevision:2,type:'OCURRENCIA_GUARDAR_PROGRESO',operationId:operation(op),payload:{executionId:e3,executionBaseRevision:base,results:{},skippedSets:{},preparationResults:observations(reps)}});
const setup=(name,client,who)=>"BEGIN; SET LOCAL statement_timeout='20s'; SET LOCAL lock_timeout='15s'; SET LOCAL application_name="+lit(name)+";"+Object.entries({'ex77.actor':who,'ex77.client':client,'ex77.role':'cliente','ex77.enabled':'true','ex81.service':'true','ex81.delivery':'true','ex81.assurance':'true'}).map(([key,value])=>"SET LOCAL "+key+'='+lit(value)+';').join('');
const result=(fn,command)=>"SELECT 'EX83_RESULT:'||"+fn+"("+lit(JSON.stringify(command))+"::jsonb)::text;";
function session(connect){
 const child=connect();let stdout='',stderr='',closed=false,code=null,failure=null;
 child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);
 child.on('error',error=>{failure=error;closed=true});
 child.stdin.on('error',error=>{failure=error});
 child.on('close',status=>{code=status;closed=true});
 const wait=async predicate=>{for(let i=0;i<250;i++){if(failure)throw Error('EX83_CONNECTION_FAILURE');if(predicate())return;if(closed)throw Error('EX83_EARLY_CLOSE:'+code+':'+stderr.slice(-1000));await sleep(40)}throw Error('EX83_CONNECTION_TIMEOUT')};
 return {
  write:sql=>child.stdin.write(sql+'\n'),end:sql=>child.stdin.end(sql+'\n'),
  waitHeld:()=>wait(()=>stdout.includes('EX83_HELD\n')),
  async finish(){await wait(()=>closed);if(code!==0)throw Error('EX83_SQL_FAILED:'+code+':'+stderr.slice(-1000));const lines=stdout.split('\n').filter(x=>x.startsWith('EX83_RESULT:'));assert.equal(lines.length,1);return JSON.parse(lines[0].slice('EX83_RESULT:'.length));},
  stop(){if(!closed){child.stdin.destroy();child.kill('SIGKILL')}}
 };
}
export async function certifyConcurrentPreparation({environment,sql,connect}){
 let proven=0;
 const check=(condition,label)=>assert.equal(sql('SELECT ('+condition+')::text;'),'true',label);
 async function race(label,leftFn,left,rightFn,right,rightActor=actor){
  const first='ex83_'+label+'_a',second='ex83_'+label+'_b';
  const a=session(connect),b=session(connect);
  try{
   a.write(setup(first,left.clientId,actor)+result(leftFn,left)+"SELECT 'EX83_HELD';");
   await a.waitHeld();
   b.end(setup(second,right.clientId,rightActor)+result(rightFn,right)+'COMMIT;');
   let blocked=false;
   for(let i=0;i<160;i++){
    const query="SELECT EXISTS(SELECT 1 FROM pg_stat_activity x JOIN pg_stat_activity y ON y.pid=ANY(pg_blocking_pids(x.pid)) WHERE x.application_name="+lit(second)+" AND y.application_name="+lit(first)+" AND x.wait_event_type='Lock' AND x.wait_event='advisory')::text;";
    if(sql(query)==='true'){blocked=true;break}await sleep(40);
   }
   assert.equal(blocked,true,'EX83_NO_OBSERVED_ADVISORY_CONTENTION:'+label);
   a.end('COMMIT;');
   const replies=await Promise.all([a.finish(),b.finish()]);
   proven++;
   console.log('EX83_CONTENTION_PASS '+environment+' '+label);
   return replies;
  }finally{a.stop();b.stop()}
 }
 const [a,b]=await race('mixed_start',ordinary,start,dated,datedStart(c,o2,e2,832));
 assert.equal(a.kind,'ack');assert.equal(b.reason,'ACTIVE_EXECUTION_EXISTS');
 check("EXISTS(SELECT 1 FROM public.active_execution_locks_v26 WHERE client_id="+lit(c)+" AND execution_id="+lit(e)+") AND NOT EXISTS(SELECT 1 FROM public.session_executions WHERE id="+lit(e2)+")",'mixed start single lock and no orphan execution');
 const p1=progress(1,833,10);
 const [p1a,p1b]=await race('same_operation',ordinary,p1,ordinary,p1);
 assert.equal(p1a.kind,'ack');assert.equal(p1b.kind,'ack');assert.equal(p1b.duplicate,true);
 check("(SELECT count(*)=1 FROM public.command_receipts_v26 WHERE operation_id="+lit(p1.operationId)+") AND (SELECT revision=2 FROM public.session_executions WHERE id="+lit(e)+")",'identical retry applied once');
 const p2=progress(2,834,9);
 const [p2a,p2b]=await race('changed_payload',ordinary,p2,ordinary,progress(2,834,8));
 assert.equal(p2a.kind,'ack');assert.equal(p2b.reason,'OPERATION_ID_COLLISION');
 const p3=progress(3,835,8);
 const [p3a,p3b]=await race('changed_actor',ordinary,p3,ordinary,p3,id('5',84));
 assert.equal(p3a.kind,'ack');assert.equal(p3b.reason,'OPERATION_ID_COLLISION');
 const p4=progress(4,836,7);
 const [p4a,p4b]=await race('stale_revision',ordinary,p4,ordinary,progress(4,837,6));
 assert.equal(p4a.kind,'ack');assert.equal(p4b.reason,'REVISION_MISMATCH');
 check("(SELECT t.revision=5 AND d.revision=5 AND t.summary=d.body AND d.body#>>'{preparationResults,0,reps}'='7' FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_id=t.id AND d.entity_type='session_execution' WHERE t.id="+lit(e)+") AND NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id="+lit(operation(837))+")",'ordinary mirror and stale writer rejected');
 const dstart=datedStart(c2,o3,e3,838);
 const [dsa,dsb]=await race('dated_start_retry',dated,dstart,dated,dstart);
 assert.equal(dsa.kind,'ack');assert.equal(dsb.duplicate,true);
 const d1=dp(1,839,10);
 const [d1a,d1b]=await race('dated_progress_retry',dated,d1,dated,d1);
 assert.equal(d1a.kind,'ack');assert.equal(d1b.duplicate,true);
 const d2=dp(2,840,9);
 const [d2a,d2b]=await race('dated_payload_collision',dated,d2,dated,dp(2,840,8));
 assert.equal(d2a.kind,'ack');assert.equal(d2b.reason,'OPERATION_ID_REUSED');
 const d3=dp(3,841,8);
 const [d3a,d3b]=await race('dated_stale_revision',dated,d3,dated,dp(3,842,7));
 assert.equal(d3a.kind,'ack');assert.equal(d3b.reason,'EXECUTION_REVISION_MISMATCH');
 check("(SELECT t.revision=4 AND d.revision=4 AND t.summary=d.body AND d.body#>>'{preparationResults,0,reps}'='8' FROM public.session_executions t JOIN public.domain_entities_v26 d ON d.entity_id=t.id AND d.entity_type='session_execution' WHERE t.id="+lit(e3)+") AND NOT EXISTS(SELECT 1 FROM public.command_receipts_v26 WHERE operation_id="+lit(operation(842))+")",'dated mirror and stale writer rejected');
 assert.equal(proven,9);
 console.log('EX83_CONCURRENT_PREPARATION_PASS '+environment+' '+JSON.stringify({observedContention:proven,scope:'actual writer chains, modeled identity/service/assurance, partial constraints'}));
}
