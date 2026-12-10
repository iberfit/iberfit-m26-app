import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStagedOrdinaryPreparationCommand as build,verifyStagedOrdinaryPreparationReceipt,createStagedOrdinaryRecoveryCoordinator,createStagedOrdinaryReadOnlyRecovery,createStagedOrdinaryStartCoordinator} from '../src/m26/workflows/ordinary-preparation-command.js';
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


function reconciliationFixture({pending,context,lookup,read,closure,lease}={}){
 let stored=pending===undefined?build(options()):pending;
 const calls=[];
 const journal={capability:'encrypted-ordinary-command-journal-staged',
  acquireDispatchLease:()=>({assertCurrent:lease??(()=>{})}),readPending:async()=>structuredClone(stored)};
 const auth=()=>({userId:ackActor,projectRef:coordinatorProject,workspaceClientId:client,clientId:client,sessionId:session,role:'client',epoch:'auth-1',accessToken:'synthetic',authorized:true});
 const receipt=(c,current=c.baseRevision+1)=>({kind:'verified-ordinary-receipt-lookup',operationId:c.operationId,actorUserId:ackActor,clientId:client,sessionId:session,
 commandType:c.type,executionId:c.type==='SESION_INICIAR'?c.payload.executionId:c.entityId,executionRevision:c.type==='SESION_INICIAR'?1:c.baseRevision+1,
 remoteRevision:c.baseRevision+1,currentExecutionRevision:current,fullExecutionVerified:false});
 const transport={
  ordinaryReceiptLookup:async(_token,i)=>{calls.push('receipt');return lookup?lookup(i,receipt):receipt(i.command);},
  ordinaryPreparationPrivateRead:async(_token,s)=>{calls.push('read');return read?read(s):evidence([row],3);},
  ordinaryClosureProof:async(_token,i)=>{calls.push('closure');return closure?closure(i,receipt):({...receipt(i.command),kind:'verified-ordinary-closure-evidence',
   submittedResultsVerified:true,submittedSkippedSetsVerified:true,submittedEventsVerified:true,submittedFeedbackVerified:true,preparationReadValidated:true,
   terminalStateVerified:true,closureSideEffectsVerified:true,submittedPreparationVerified:Object.hasOwn(i.command.payload,'preparationResults'),submittedClockFieldsVerified:false,journalRetirementAllowed:false});}};
 const make=()=>createStagedOrdinaryReadOnlyRecovery({certificationVersion:1,projectRef:coordinatorProject,ownerId:ackActor,journal,transport,getAuthContext:context??auth});
 return {recovery:make(),make,calls,journal,transport,auth,get:()=>structuredClone(stored),replace:v=>{stored=v;}};
}
test('EX93E read-only recovery defaults off and never exposes submit or delete',async()=>{
 await assert.rejects(createStagedOrdinaryReadOnlyRecovery().reconcile(coordTarget),/NOT_CERTIFIED/);
 const f=reconciliationFixture();
 for(const k of ['submit','retry','clearPending','writePending','deletePending'])assert.equal(Object.hasOwn(f.recovery,k),false);
 assert.throws(()=>createStagedOrdinaryReadOnlyRecovery({certificationVersion:1,projectRef:'pjhmrhejsoofmouedavw'}),/DEPENDENCIES_REQUIRED/);
});
test('EX93E missing journal on new device is inconclusive and never permits new submission',async()=>{
 const f=reconciliationFixture({pending:null});
 assert.deepEqual(await f.recovery.reconcile(coordTarget),{state:'local-record-unavailable',journalRetained:false,remoteStateKnown:false,maySubmit:false,journalRetirementAllowed:false});
 assert.deepEqual(f.calls,[]);
});
test('EX93E restart uses original command only, independent read and final receipt; journal unchanged',async()=>{
 const f=reconciliationFixture(),before=f.get();
 const result=await f.make().reconcile(coordTarget);
 assert.deepEqual(f.calls,['receipt','read','receipt']);
 assert.equal(result.state,'current-receipt-evidence');assert.equal(result.submittedPreparationVerified,true);
 assert.equal(result.fullExecutionVerified,false);assert.equal(result.maySubmit,false);assert.equal(result.journalRetirementAllowed,false);
 assert.deepEqual(f.get(),before);
});
test('EX93E historical receipt never proves present results or permits retirement',async()=>{
 const f=reconciliationFixture({lookup:(i,receipt)=>receipt(i.command,4)});
 const result=await f.recovery.reconcile(coordTarget);
 assert.equal(result.state,'historical-receipt-only');assert.equal(result.submittedPreparationVerified,false);
 assert.equal(result.journalRetirementAllowed,false);assert.deepEqual(f.calls,['receipt']);
});
test('EX93E receipt denial or foreign actor does not retry, write or clear',async()=>{
 for(const [lookup,pattern] of [[()=>{throw Error('synthetic private diagnostic');},/REMOTE_EVIDENCE_UNAVAILABLE/],[(i,r)=>({...r(i.command),actorUserId:client}),/EVIDENCE_INVALID/]]){
  const f=reconciliationFixture({lookup}),before=f.get();await assert.rejects(f.recovery.reconcile(coordTarget),pattern);
  assert.deepEqual(f.calls,['receipt']);assert.deepEqual(f.get(),before);
 }
});
test('EX93E exact preparation and final revision required; a race between routes is rejected',async()=>{
 for(const [read,pattern] of [[()=>evidence([{...row,reps:9}],3),/PREPARATION_MISMATCH/],[()=>evidence([row],4),/READBACK_REVISION_CHANGED/]]){
  const f=reconciliationFixture({read});await assert.rejects(f.recovery.reconcile(coordTarget),pattern);assert.deepEqual(f.calls,['receipt','read']);
 }
 let n=0;const f=reconciliationFixture({lookup:(i,r)=>r(i.command,++n===1?3:4)});
 await assert.rejects(f.recovery.reconcile(coordTarget),/READBACK_REVISION_CHANGED/);
 assert.deepEqual(f.calls,['receipt','read','receipt']);
});
test('EX93E omitted preparation never counts as verified even with valid remote rows',async()=>{
 const cmd=build(options({action:'pause',execution:local({status:'paused'}),evidence:evidence([row])}));
 const f=reconciliationFixture({pending:cmd});
 const result=await f.recovery.reconcile(coordTarget);
 assert.equal(result.submittedPreparationVerified,false);assert.equal(result.journalRetirementAllowed,false);
});
test('EX93E closure proof bounded, does not retire even with all submitted rows verified',async()=>{
 const cmd=build(options({action:'complete',execution:local({status:'completed',feedback:{sessionRpe:7,comment:'synthetic',pain:false}}),evidence:evidence([row])}));
 const f=reconciliationFixture({pending:cmd});
 const result=await f.recovery.reconcile(coordTarget);
 assert.equal(result.state,'bounded-closure-evidence');assert.equal(result.closureEvidenceVerified,true);
 assert.equal(result.submittedPreparationVerified,true);assert.equal(result.submittedClockFieldsVerified,false);
 assert.equal(result.fullExecutionVerified,false);assert.equal(result.journalRetirementAllowed,false);
 assert.deepEqual(f.calls,['receipt','read','closure','receipt']);
});
test('EX93E key retirement, token rotation and journal replacement reject late evidence',async()=>{
 let live=true;const f=reconciliationFixture({lease:()=>{if(!live)throw Error('KEY_RETIRED');},lookup:(i,r)=>{live=false;return r(i.command);}});
 await assert.rejects(f.recovery.reconcile(coordTarget),/KEY_RETIRED/);assert.deepEqual(f.calls,['receipt']);
 let epoch='one';const auth=()=>({...f.auth(),epoch});const g=reconciliationFixture({context:auth,lookup:(i,r)=>{epoch='two';return r(i.command);}});
 await assert.rejects(g.recovery.reconcile(coordTarget),/AUTH_CONTEXT_CHANGED/);assert.deepEqual(g.calls,['receipt']);
 const h=reconciliationFixture({lookup:(i,r)=>{h.replace(null);return r(i.command);}});
 await assert.rejects(h.recovery.reconcile(coordTarget),/JOURNAL_CHANGED/);assert.deepEqual(h.calls,['receipt']);
});
test('EX93E invalid target and cancelled request never consult the network',async()=>{
 const f=reconciliationFixture();await assert.rejects(f.recovery.reconcile({...coordTarget,operationId:op}),/SCOPE_INVALID/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(f.recovery.reconcile(coordTarget,{signal:controller.signal}),/CANCELLED/);
 assert.deepEqual(f.calls,[]);
});

const explicitStart=()=>({explicitStart:true,execution:local({revision:0,preparationResults:[]}),baseRevision:7,operationId:op});
function startCoordinatorFixture({send,read,context}={}){
 const records=new Map(),calls=[];
 const journal={capability:'encrypted-ordinary-command-journal-staged',acquireDispatchLease:()=>({assertCurrent:()=>{}}),
  readPending:async t=>records.get(t.sessionId)??null,
  writePending:async(t,c)=>{if(records.has(t.sessionId))return {verified:true,alreadyPresent:true};records.set(t.sessionId,structuredClone(c));calls.push('persist');return {verified:true,alreadyPresent:false};}};
 const auth=()=>({userId:ackActor,projectRef:coordinatorProject,workspaceClientId:client,clientId:client,sessionId:session,role:'client',epoch:'auth-1',accessToken:'synthetic',authorized:true});
 const transport={ordinaryStartAdmission:async(token,input)=>{calls.push('admit');assert.deepEqual(input.command,records.get(session));assert.equal(input.actorUserId,ackActor);assert.equal(input.sessionId,session);return send?send(input):receiptFor(input.command);},
  ordinaryPreparationPrivateRead:async()=>{calls.push('read');return read?read():evidence([],1);},
  ordinaryPreparationCommand:()=>{throw Error('generic fallback forbidden');}};
 const make=()=>createStagedOrdinaryStartCoordinator({certificationVersion:1,projectRef:coordinatorProject,ownerId:ackActor,journal,transport,getAuthContext:context??auth});
 return {coordinator:make(),make,records,calls};
}
test('EX94B coordinator defaults off, only explicit start, no generic transition or retry API',async()=>{
 await assert.rejects(createStagedOrdinaryStartCoordinator().start(explicitStart()),/NOT_CERTIFIED/);
 const f=startCoordinatorFixture();for(const key of ['submit','retry','clearPending','deletePending'])assert.equal(Object.hasOwn(f.coordinator,key),false);
 for(const input of [{...explicitStart(),explicitStart:false},{...explicitStart(),action:'progress'},{...explicitStart(),extra:true}])await assert.rejects(f.coordinator.start(input),/EXPLICIT_START_REQUIRED/);
 assert.deepEqual(f.calls,[]);
});
test('EX94B durable claim precedes admission and exact readback; second start rejected',async()=>{
 const f=startCoordinatorFixture();const result=await f.coordinator.start(explicitStart());
 assert.deepEqual(f.calls,['persist','admit','read']);assert.equal(result.executionRevision,1);assert.equal(result.journalRetained,true);assert.equal(result.fullExecutionVerified,false);
 await assert.rejects(f.make().start(explicitStart()),/RECOVERY_REQUIRED/);assert.deepEqual(f.calls,['persist','admit','read']);
});
test('EX94B unknown admission outcome or readback mismatch retains original journal and never retries',async()=>{
 for(const extra of [{send:()=>{throw Error('unconfirmed');}},{read:()=>evidence([],2)}]){
  const f=startCoordinatorFixture(extra);await assert.rejects(f.coordinator.start(explicitStart()));assert.equal(f.records.size,1);
  const prior=structuredClone(f.calls);await assert.rejects(f.make().start(explicitStart()),/RECOVERY_REQUIRED/);assert.deepEqual(f.calls,prior);
 }
});

test('EX94B invalid wire identities, appointment and revision fail before durable claim',async()=>{
 const f=startCoordinatorFixture();
 for(const patch of [{appointmentId:'invalid'},{appointmentId:''},{operationId:'AAAAAAAA-0000-4000-8000-000000000001'},{baseRevision:Number.MAX_SAFE_INTEGER},{execution:local({id:'AAAAAAAA-0000-4000-8000-000000000001',revision:0,preparationResults:[]})}]){
  await assert.rejects(f.coordinator.start({...explicitStart(),...patch}),/START_INPUT_INVALID/);
 }
 assert.equal(f.records.size,0);assert.deepEqual(f.calls,[]);
});

const transitionCases=[["EJECUCION_GUARDAR_PROGRESO","ordinaryProgressProof","progress","verified-ordinary-progress-evidence",{"submittedSnapshotVerified":true,"projectedFieldsVerified":true,"preparationReadValidated":true,"activeLockVerified":true,"transitionEventVerified":true,"submittedPreparationVerified":true}],["EJECUCION_PAUSAR","ordinaryPauseResumeProof","pause_resume","verified-ordinary-pause-resume-evidence",{"submittedPatchVerified":true,"preparationReadValidated":true,"activeLockVerified":true,"transitionEventVerified":true,"submittedClockFieldsVerified":true,"submittedPreparationVerified":false}],["EJECUCION_REANUDAR","ordinaryPauseResumeProof","pause_resume","verified-ordinary-pause-resume-evidence",{"submittedPatchVerified":true,"preparationReadValidated":true,"activeLockVerified":true,"transitionEventVerified":true,"submittedClockFieldsVerified":true,"submittedPreparationVerified":false}],["EJECUCION_CANCELAR","ordinaryCancellationProof","cancellation","verified-ordinary-cancellation-evidence",{"submittedPatchVerified":true,"normalizedReasonVerified":true,"preparationReadValidated":true,"submittedClockFieldsVerified":true,"terminalStateVerified":true,"cancellationSideEffectsVerified":true,"submittedPreparationVerified":false,"appointmentLinked":false}]];
function transitionRecoveryFixture(type,{mutate,lookup,context}={}){
 const cmd=build(options()),p=cmd.payload;cmd.type=type;
 if(type!=='EJECUCION_GUARDAR_PROGRESO'){p.patch=p.progressSnapshot;delete p.progressSnapshot;delete p.preparationResults;delete p.preparationWriteVersion;}
 const f=reconciliationFixture({pending:cmd,lookup,context});
 const [,method,,kind,fields]=transitionCases.find(x=>x[0]===type);
 const response={kind,operationId:cmd.operationId,actorUserId:ackActor,clientId:client,sessionId:session,commandType:type,executionId:cmd.entityId,executionRevision:3,remoteRevision:3,currentExecutionRevision:3,fullExecutionVerified:false,journalRetirementAllowed:false,...fields};
 if(type==='EJECUCION_CANCELAR')response.appointmentLinked=p.patch.appointmentId!=null;
 for(const m of ['ordinaryProgressProof','ordinaryPauseResumeProof','ordinaryCancellationProof'])f.transport[m]=async()=>{f.calls.push(m);assert.equal(m,method);return mutate?mutate(response,f):response;};
 f.makeTransition=()=>createStagedOrdinaryReadOnlyRecovery({certificationVersion:1,transitionCertificationVersion:1,projectRef:coordinatorProject,ownerId:ackActor,journal:f.journal,transport:f.transport,getAuthContext:context??f.auth});
 return f;
}
for(const [type,method] of transitionCases){
 test('EX94C5 recovery '+type,async()=>{
  const f=transitionRecoveryFixture(type),before=f.get();const result=await f.makeTransition().reconcile(coordTarget);
  assert.equal(result.state,'bounded-transition-evidence');assert.equal(result.transitionEvidenceVerified,true);
  assert.equal(result.journalRetirementAllowed,false);assert.equal(result.maySubmit,false);assert.deepEqual(f.get(),before);
  assert.deepEqual(f.calls,type==='EJECUCION_CANCELAR'?['receipt',method,'receipt']:['receipt','read',method,'receipt']);
 });
 test('EX94C5 divergent proof '+type,async()=>{
  const f=transitionRecoveryFixture(type,{mutate:r=>({...r,journalRetirementAllowed:true})}),before=f.get();
  await assert.rejects(f.makeTransition().reconcile(coordTarget),/EVIDENCE_INVALID/);assert.deepEqual(f.get(),before);
 });
}
test('EX94C5 cancellation cannot settle after journal replacement',async()=>{
 const f=transitionRecoveryFixture('EJECUCION_CANCELAR',{mutate:(r,f)=>{f.replace(null);return r;}});
 await assert.rejects(f.makeTransition().reconcile(coordTarget),/JOURNAL_CHANGED/);
 assert.deepEqual(f.calls,['receipt','ordinaryCancellationProof']);
});
