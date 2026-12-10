import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStagedOrdinaryPreparationCommand as build,verifyStagedOrdinaryPreparationReceipt,createStagedOrdinaryRecoveryCoordinator} from '../src/m26/workflows/ordinary-preparation-command.js';
import {buildProgressExecutionCommand} from '../src/m26/workflows/session-execution.js';
import {client,session,execution,other,row,fixture} from './helpers/preparation-private-read-fixture.mjs';
const op='60000000-0000-4000-8000-000000000091';
const local=(patch={})=>({id:execution,sessionId:session,clientId:client,status:'active',revision:2,planSnapshot:{...fixture().prescriptionSnapshot,sessionRevision:7},preparationResults:[{...row}],...patch});
const evidence=(rows=[],revision=2)=>({kind:'private-ordinary-preparation',preparationContractVersion:1,executionBody:{id:execution,sessionId:session,clientId:client,revision,preparationResults:structuredClone(rows)}});
const options=(patch={})=>({certificationVersion:1,action:'progress',execution:local(),baseRevision:2,operationId:op,evidence:evidence(),...patch});
test('EX91C ordinary writing remains closed by default and legacy builders reject observations',()=>{
 assert.throws(()=>build(options({certificationVersion:0})),/NOT_CERTIFIED/);
 assert.throws(()=>buildProgressExecutionCommand(local()),/NOT_CERTIFIED/);
});
test('EX91C start negotiates only at original source revision without observations or retroactive enrollment',()=>{
 const e=local({revision:0,preparationResults:[]});
 const o=options({action:'start',execution:e,baseRevision:7,evidence:undefined});
 const cmd=build(o);
 assert.equal(cmd.type,'SESION_INICIAR');assert.equal(cmd.operationId,op);assert.equal(cmd.entityId,session);
 assert.equal(cmd.payload.preparationWriteVersion,1);assert.equal(cmd.payload.executionId,execution);
 for(const patch of [{baseRevision:8},{evidence:evidence()},{execution:local({revision:1,preparationResults:[]})},{execution:local({revision:0})}])assert.throws(()=>build({...o,...patch}),/START_CONTEXT_INVALID/);
});
test('EX91C progress and completion serialize independent observations only at payload root',()=>{
 const e=local(),before=structuredClone(e);
 const p=build(options({execution:e}));
 assert.equal(p.payload.preparationWriteVersion,1);assert.deepEqual(p.payload.preparationResults,[row]);
 assert.equal(Object.hasOwn(p.payload.progressSnapshot,'preparationResults'),false);
 assert.deepEqual(e,before);assert.notEqual(p.payload.preparationResults,e.preparationResults);
 const feedback={sessionRpe:7,comment:'synthetic',pain:false};
 const c=build(options({action:'complete',execution:local({status:'completed',feedback})}));
 assert.equal(c.type,'EJECUCION_COMPLETAR');assert.deepEqual(c.payload.feedback,feedback);
 assert.deepEqual(c.payload.preparationResults,[row]);assert.equal(Object.hasOwn(c.payload.patch,'preparationResults'),false);
});
test('EX91C stale evidence, wrong identity and unsafe source cannot issue a write',()=>{
 for(const e of [evidence([],1),{...evidence(),preparationContractVersion:0},{...evidence(),executionBody:{...evidence().executionBody,clientId:other}},null])assert.throws(()=>build(options({evidence:e})));
 for(const patch of [{execution:local({occurrenceId:other})},{execution:local({preparationSourceV1:{}})},{execution:local({revision:3})},{execution:local({planSnapshot:null})},{operationId:'bad'}])assert.throws(()=>build(options(patch)));
});
test('EX91C existing observations cannot disappear and pause resume cancel require exact confirmed evidence',()=>{
 assert.throws(()=>build(options({execution:local({preparationResults:[]}),evidence:evidence([row])})),/UNCONFIRMED_OBSERVATIONS/);
 for(const [action,status] of [['pause','paused'],['resume','active'],['cancel','cancelled']]){
  const e=local({status,cancellationReason:'synthetic'});
  assert.throws(()=>build(options({action,execution:e})),/UNCONFIRMED_OBSERVATIONS/);
  const c=build(options({action,execution:e,evidence:evidence([row])}));
  assert.equal(Object.hasOwn(c.payload,'preparationResults'),false);
  assert.equal(Object.hasOwn(c.payload,'preparationWriteVersion'),false);
  assert.equal(Object.hasOwn(c.payload.patch,'preparationResults'),false);
 }
});

const ackActor=other;
function receiptFor(cmd,{duplicate=false}={}){
 const start=cmd.type==='SESION_INICIAR',revision=cmd.baseRevision+1;
 return {kind:'ack',operationId:cmd.operationId,remoteRevision:revision,duplicate,receipt:{
  operation_id:cmd.operationId,command_type:cmd.type,entity_type:cmd.entityType,entity_id:cmd.entityId,
  client_id:cmd.clientId,actor_user_id:ackActor,base_revision:cmd.baseRevision,remote_revision:revision,
  response:start?{executionId:cmd.payload.executionId,executionRevision:1,appointmentId:null}:{},
 }};
}
const verify=(command,reply=receiptFor(command),patch={})=>verifyStagedOrdinaryPreparationReceipt({certificationVersion:1,command,reply,actorUserId:ackActor,...patch});
test('EX92B start receipt distinguishes session revision from execution revision',()=>{
 const cmd=build(options({action:'start',execution:local({revision:0,preparationResults:[]}),baseRevision:7,evidence:undefined}));
 const verified=verify(cmd);assert.equal(verified.remoteRevision,8);assert.equal(verified.executionRevision,1);assert.equal(verified.executionId,execution);
 assert.ok(Object.isFrozen(verified));assert.equal(Object.hasOwn(verified,'receipt'),false);
 const duplicate=verify(cmd,receiptFor(cmd,{duplicate:true}));assert.equal(duplicate.duplicate,true);
});
test('EX92B exact ordinary transition receipt and replay preserve CAS without claiming persistence',()=>{
 const cmd=build(options());
 for(const duplicate of [false,true]){
  const ack=verify(cmd,receiptFor(cmd,{duplicate}));assert.equal(ack.executionRevision,3);assert.equal(ack.duplicate,duplicate);
  assert.equal(ack.kind,'verified-ordinary-command-receipt');assert.equal(Object.hasOwn(ack,'preparationResults'),false);
 }
 assert.throws(()=>verify(cmd,receiptFor(cmd),{certificationVersion:0}),/RECEIPT_NOT_CERTIFIED/);
});
test('EX92B stale, foreign, malformed or ambiguous receipt cannot verify a pending command',()=>{
 const cmd=build(options());
 for(const mutate of [r=>r.kind='conflict',r=>r.operationId=other,r=>r.remoteRevision=4,r=>r.remoteRevision='3',
  r=>delete r.duplicate,r=>r.receipt=null,r=>r.receipt.operation_id=other,r=>r.receipt.actor_user_id=client,
  r=>r.receipt.entity_id=other,r=>r.receipt.client_id=other,r=>r.receipt.command_type='EJECUCION_COMPLETAR',
  r=>r.receipt.base_revision=1,r=>r.receipt.remote_revision=2,r=>r.receipt.response=[],
  r=>r.clientId=other,r=>r.executionRevision=4,r=>r.receipt.response.executionId=other]){
  const reply=receiptFor(cmd);mutate(reply);assert.throws(()=>verify(cmd,reply),/RECEIPT_UNVERIFIED|RECEIPT_EXECUTION_MISMATCH/);
 }
});
test('EX92B start without exact related execution receipt cannot prove enrollment',()=>{
 const cmd=build(options({action:'start',execution:local({revision:0,preparationResults:[]}),baseRevision:7,evidence:undefined}));
 for(const change of [r=>delete r.receipt.response.executionId,r=>r.receipt.response.executionId=other,r=>r.receipt.response.executionRevision=8]){
  const reply=receiptFor(cmd);change(reply);assert.throws(()=>verify(cmd,reply),/RECEIPT_EXECUTION_MISMATCH/);
 }
});


test('EX92B progress and completion cannot silently correct an already persisted observation',()=>{
 for(const action of ['progress','complete']){
  const status=action==='complete'?'completed':'active';
  const feedback={sessionRpe:7,comment:'synthetic',pain:false};
  for(const changed of [{...row,reps:row.reps===1?2:1},{...row,load:row.load==='25 kg'?'20 kg':'25 kg'}]){
   const e=local({status,feedback,preparationResults:[changed]});
   const before=structuredClone(e),prior=evidence([row]),priorBefore=structuredClone(prior);
   assert.throws(()=>build(options({action,execution:e,evidence:prior})),/UNCONFIRMED_OBSERVATIONS/);
   assert.deepEqual(e,before);assert.deepEqual(prior,priorBefore);
  }
  const exact=build(options({action,execution:local({status,feedback}),evidence:evidence([row])}));
  assert.deepEqual(exact.payload.preparationResults,[row]);
 }
});
test('EX92B receipt verification covers each supported ordinary transition and rejects a foreign actor',()=>{
 for(const [action,status] of [['progress','active'],['complete','completed'],['pause','paused'],['resume','active'],['cancel','cancelled']]){
  const cmd=build(options({action,execution:local({status,cancellationReason:'synthetic',feedback:{sessionRpe:7,comment:'synthetic',pain:false}}),evidence:evidence([row])}));
  for(const duplicate of [false,true]){
   const reply=receiptFor(cmd,{duplicate});
   assert.equal(verify(cmd,reply).commandType,cmd.type);
   assert.throws(()=>verify(cmd,reply,{actorUserId:client}),/RECEIPT_UNVERIFIED/);
  }
 }
});


const coordinatorProject='gjztkdwfmunnzhtvxrsu';
function coordinatorFixture({journal,context,send,read}={}){
 const values=new Map(),calls=[];
 const store=journal??{capability:'encrypted-ordinary-command-journal-staged',
  acquireDispatchLease:()=>({assertCurrent:()=>{}}),readPending:async t=>values.get(t.sessionId)??null,
  writePending:async(t,c)=>{if(values.has(t.sessionId))return {verified:true,alreadyPresent:true};values.set(t.sessionId,structuredClone(c));return {verified:true,alreadyPresent:false};}};
 const auth=()=>({userId:ackActor,projectRef:coordinatorProject,workspaceClientId:client,clientId:client,sessionId:session,role:'client',epoch:'auth-1',accessToken:'synthetic',authorized:true});
 let dispatched=false;
 const transport={
  ordinaryPreparationCommand:async(token,cmd)=>{calls.push('send');dispatched=true;return send?send(token,cmd):receiptFor(cmd);},
  ordinaryPreparationPrivateRead:async(token,scope)=>{calls.push(dispatched?'readback':'baseline');return read?read(token,scope,dispatched):evidence(dispatched?[row]:[],dispatched?3:2);}};
 const setup=()=>createStagedOrdinaryRecoveryCoordinator({certificationVersion:1,projectRef:coordinatorProject,ownerId:ackActor,journal:store,transport,getAuthContext:context??auth});
 return {coordinator:setup(),setup,store,values,calls,auth};
}
const coordTarget={clientId:client,sessionId:session};
const submitInput=()=>({action:'progress',execution:local(),baseRevision:2,operationId:op});
test('EX92D default off and QA-only dedicated transport; no generic fallback or retry/delete',async()=>{
 const disabled=createStagedOrdinaryRecoveryCoordinator();
 await assert.rejects(disabled.submit(submitInput()),/NOT_CERTIFIED/);
 assert.throws(()=>createStagedOrdinaryRecoveryCoordinator({certificationVersion:1,projectRef:'pjhmrhejsoofmouedavw'}),/DEPENDENCIES_REQUIRED/);
 const {coordinator}=coordinatorFixture();
 for(const method of ['retry','clearPending','deletePending'])assert.equal(Object.hasOwn(coordinator,method),false);
});
test('EX92D fresh baseline then durable claim then exact receipt and independent readback; journal retained',async()=>{
 const f=coordinatorFixture();const result=await f.coordinator.submit(submitInput());
 assert.deepEqual(f.calls,['baseline','send','readback']);
 assert.deepEqual(result,{state:'preparation-evidence-verified',operationId:op,executionRevision:3,journalRetained:true,fullExecutionVerified:false});
 assert.equal(f.values.size,1);
 assert.deepEqual(await f.setup().inspectPending(coordTarget),{state:'recovery-required',journalRetained:true,remoteStateKnown:false});
 await assert.rejects(f.setup().submit({...submitInput(),operationId:other}),/RECOVERY_REQUIRED/);
 assert.deepEqual(f.calls,['baseline','send','readback']);
});
test('EX92D ambiguous loss, conflict or duplicate receipt preserve original and forbid a second dispatch',async()=>{
 for(const send of [()=>{throw Error('synthetic connection lost');},(_t,c)=>({...receiptFor(c),kind:'conflict'}),(_t,c)=>receiptFor(c,{duplicate:true})]){
  const f=coordinatorFixture({send});await assert.rejects(f.coordinator.submit(submitInput()));
  assert.equal(f.values.size,1);assert.deepEqual(f.calls,['baseline','send']);
  await assert.rejects(f.setup().submit(submitInput()),/RECOVERY_REQUIRED/);
  assert.equal(f.calls.filter(c=>c==='send').length,1);
 }
});
test('EX92D ACK without independent exact revision and rows is not a persistence confirmation',async()=>{
 for(const raw of [evidence([row],4),evidence([],3),evidence([{...row,reps:9}],3)]){
  const f=coordinatorFixture({read:(_t,_s,after)=>after?raw:evidence()});
  await assert.rejects(f.coordinator.submit(submitInput()),/READBACK_MISMATCH/);
  assert.equal(f.values.size,1);assert.deepEqual(f.calls,['baseline','send','readback']);
 }
});
test('EX92D changed baseline is refused before local claim or remote write',async()=>{
 const f=coordinatorFixture({read:()=>evidence([{...row,reps:9}])});
 await assert.rejects(f.coordinator.submit(submitInput()),/BASELINE_DIVERGED/);
 assert.equal(f.values.size,0);assert.deepEqual(f.calls,['baseline']);
});
test('EX92D cross-instance concurrent claim permits exactly one first dispatch',async()=>{
 const f=coordinatorFixture(),b=f.setup();
 const outcomes=await Promise.allSettled([f.coordinator.submit(submitInput()),b.submit(submitInput())]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.calls.filter(c=>c==='send').length,1);assert.equal(f.values.size,1);
});
test('EX92D auth epoch changes during remote operation suppress success and preserve original',async()=>{
 let epoch='auth-1';
 const auth=()=>({userId:ackActor,projectRef:coordinatorProject,workspaceClientId:client,clientId:client,sessionId:session,role:'client',epoch,accessToken:'synthetic',authorized:true});
 const f=coordinatorFixture({context:auth,send:(_t,c)=>{epoch='auth-2';return receiptFor(c);}});
 await assert.rejects(f.coordinator.submit(submitInput()),/AUTH_CONTEXT_CHANGED/);
 assert.deepEqual(f.calls,['baseline','send']);assert.equal(f.values.size,1);
});
test('EX92D missing durable readback prevents dispatch and empty local record never proves remote absence',async()=>{
 const journal={capability:'encrypted-ordinary-command-journal-staged',acquireDispatchLease:()=>({assertCurrent:()=>{}}),readPending:async()=>null,writePending:async()=>({verified:true,alreadyPresent:false})};
 const f=coordinatorFixture({journal});await assert.rejects(f.coordinator.submit(submitInput()),/JOURNAL_UNVERIFIED/);
 assert.deepEqual(f.calls,['baseline']);
 assert.deepEqual(await f.coordinator.inspectPending(coordTarget),{state:'no-local-record',journalRetained:false,remoteStateKnown:false});
});
test('EX92D start uses exact new execution revision and independently verifies empty enrollment',async()=>{
 const f=coordinatorFixture({read:()=>evidence([],1)});
 const result=await f.coordinator.submit({action:'start',execution:local({revision:0,preparationResults:[]}),baseRevision:7,operationId:op});
 assert.deepEqual(f.calls,['send','readback']);assert.equal(result.executionRevision,1);assert.equal(f.values.size,1);
});


test('EX93C coordinator rejects original key lease retirement during network request',async()=>{
 let current=true;const values=new Map();
 const journal={capability:'encrypted-ordinary-command-journal-staged',
  acquireDispatchLease:()=>({assertCurrent:()=>{if(!current)throw Error('EX92C_KEY_RETIRED');}}),
  readPending:async t=>values.get(t.sessionId)??null,writePending:async(t,c)=>{values.set(t.sessionId,structuredClone(c));return {verified:true,alreadyPresent:false};}};
 const f=coordinatorFixture({journal,send:(_t,c)=>{current=false;return receiptFor(c);}});
 await assert.rejects(f.coordinator.submit(submitInput()),/KEY_RETIRED/);
 assert.deepEqual(f.calls,['baseline','send']);assert.equal(values.size,1);
});
