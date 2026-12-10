import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveM26Runtime,createM26Transport,M26_QA_PROJECT_REF,M26_QA_SUPABASE_ORIGIN,M26_PRODUCTION_PROJECT_REF,M26_PRODUCTION_SUPABASE_ORIGIN} from '../src/m26/supabase-transport.js';
import {createOrdinaryPreparationReader} from '../src/m26/workflows/ordinary-preparation-reader.js';
import {client,session,execution,other,row,fixture} from './helpers/preparation-private-read-fixture.mjs';
const scope={clientId:client,sessionId:session,executionId:execution};
const base={enabled:true,qaOnly:true,projectRef:M26_QA_PROJECT_REF,url:M26_QA_SUPABASE_ORIGIN,publishableKey:'pk_synthetic_contract_only'};
const config=(patch={},host='m26-canary.iberfit.cl')=>resolveM26Runtime({...base,...patch},{hostname:host});
const enabled={ordinaryPreparationReadCertificationEnabled:true};
const context={userId:client,clientId:client,role:'cliente',accessToken:'jwt'};
const local=()=>({id:execution,clientId:client,sessionId:session,planSnapshot:fixture().prescriptionSnapshot,preparationResults:[{...row}]});
const reply=()=>({kind:'private-ordinary-preparation',preparationContractVersion:1,executionBody:{id:execution,clientId:client,sessionId:session,revision:3,preparationResults:[{...row}]}});
function setup({cfg=config(enabled),getAuthContext=async()=>context,fetchImpl,readEnabled=true}={}){
 const calls=[];
 const transport=createM26Transport(cfg,{fetchImpl:async(url,opts)=>{calls.push({url,opts});return fetchImpl?fetchImpl(url,opts):{ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>reply()}}});
 return {transport,calls,reader:createOrdinaryPreparationReader({enabled:readEnabled,transport,getAuthContext})};
}
test('EX91B ordinary read is independently opt-in and exact Canary only',async()=>{
 for(const cfg of [config(),config({preparationReadCertificationEnabled:true}),config({ordinaryPreparationReadCertificationEnabled:'true'}),config(enabled,'localhost'),config({...enabled,qaOnly:false,projectRef:M26_PRODUCTION_PROJECT_REF,url:M26_PRODUCTION_SUPABASE_ORIGIN},'app.iberfit.cl')]){
  const {transport,calls}=setup({cfg});
  await assert.rejects(transport.ordinaryPreparationPrivateRead('jwt',scope),/NOT_RELEASED/);
  assert.equal(calls.length,0);
 }
 const {reader,calls}=setup({readEnabled:false});
 await assert.rejects(reader.read({execution:local(),expectedRevision:3}),/NOT_ENABLED/);
 assert.equal(calls.length,0);
});
test('EX91B verifies exact independent evidence without exposing source or mutating local recovery',async()=>{
 const {reader,calls}=setup(),e=local(),original=structuredClone(e);
 const result=await reader.read({execution:e,expectedRevision:3});
 assert.deepEqual(result,reply().executionBody);assert.deepEqual(e,original);assert.ok(Object.isFrozen(result.preparationResults[0]));
 assert.equal(calls.length,1);
 const [{url,opts}]=calls;
 assert.equal(url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_execution_preparation_read_v1');
 assert.deepEqual(JSON.parse(opts.body),{p_client_id:client,p_session_id:session,p_execution_id:execution,p_version:1});
 assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.equal(opts.headers.authorization,'Bearer jwt');
});
test('EX91B malformed scope and foreign identity never reach the network',async()=>{
 const {transport,calls}=setup();
 for(const query of [{...scope,role:'coach'},{...scope,sessionId:[]},{...scope,executionId:'bad'}])await assert.rejects(transport.ordinaryPreparationPrivateRead('jwt',query),/FILTER_INVALID/);
 await assert.rejects(transport.ordinaryPreparationPrivateRead('',scope),/AUTH_REQUIRED/);
 assert.equal(calls.length,0);
 const foreign=setup({getAuthContext:async()=>({...context,clientId:other})});
 await assert.rejects(foreign.reader.read({execution:local(),expectedRevision:3}),/CLIENT_SCOPE_FORBIDDEN/);
 assert.equal(foreign.calls.length,0);
});
test('EX91B wrong version, scope, revision or observations never certify evidence',async()=>{
 for(const modify of [r=>r.preparationContractVersion=2,r=>r.executionBody.id=other,r=>r.executionBody.extra=true,r=>r.executionBody.revision=4,r=>r.executionBody.preparationResults=[],r=>r.executionBody.preparationResults[0].reps=9]){
  const raw=reply();modify(raw);
  const {reader,calls}=setup({fetchImpl:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>raw})});
  await assert.rejects(reader.read({execution:local(),expectedRevision:3}),/RESPONSE_INVALID|EVIDENCE_MISMATCH/);
  assert.equal(calls.length,1);
 }
});
test('EX91B late responses after session rotation, cancellation or local edits are discarded',async()=>{
 let n=0;const rotated=setup({getAuthContext:async()=>({...context,accessToken:++n===1?'jwt':'rotated'})});
 await assert.rejects(rotated.reader.read({execution:local(),expectedRevision:3}),/AUTH_CONTEXT_CHANGED/);
 const controller=new AbortController();const cancelled=setup({fetchImpl:async()=>{controller.abort();return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>reply()}}});
 await assert.rejects(cancelled.reader.read({execution:local(),expectedRevision:3,signal:controller.signal}),/CANCELLED/);
 const e=local(),changed=setup({fetchImpl:async()=>{e.preparationResults[0].reps=9;return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>reply()}}});
 await assert.rejects(changed.reader.read({execution:e,expectedRevision:3}),/EVIDENCE_MISMATCH/);
});

test('EX91B transport rejects malformed and duplicate observations before delivering evidence',async()=>{
 for(const rows of [[{...row,reps:'10'}],[{...row,load:'<script>'}],[row,row],[{...row,number:0}]]){
  const raw=reply();raw.executionBody.preparationResults=rows;
  const {transport,calls}=setup({fetchImpl:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>raw})});
  await assert.rejects(transport.ordinaryPreparationPrivateRead('jwt',scope),/RESPONSE_INVALID/);
  assert.equal(calls.length,1);
 }
});
test('EX91B an empty local record, dated execution or invalid revision cannot initiate evidence read',async()=>{
 const {reader,calls}=setup();
 for(const [e,expectedRevision] of [[{...local(),preparationResults:[]},3],[{...local(),occurrenceId:other},3],[local(),0],[local(),'3']])
  await assert.rejects(reader.read({execution:e,expectedRevision}),/LOCAL_EVIDENCE_INVALID/);
 assert.equal(calls.length,0);
});
test('EX91B server denial is not retried through legacy or an alternate endpoint',async()=>{
 const {reader,calls}=setup({fetchImpl:async()=>({ok:false,status:403,headers:{get:()=> 'application/json'},json:async()=>({message:'CLIENT_ACCESS_DENIED'})})});
 await assert.rejects(reader.read({execution:local(),expectedRevision:3}),/CLIENT_ACCESS_DENIED/);
 assert.equal(calls.length,1);
 assert.ok(calls[0].url.endsWith('/iberfit_execution_preparation_read_v1'));
});

const baselineLocal=(rows=[{...row}])=>({...local(),revision:3,status:'active',planSnapshot:{...local().planSnapshot,sessionRevision:2},preparationResults:rows});
const baselineReply=(rows=[],revision=3)=>({...reply(),executionBody:{...reply().executionBody,revision,preparationResults:rows}});
const baselineSetup=(raw,extra={})=>setup({fetchImpl:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>raw}),...extra});
test('EX92A enrollment reads an empty persisted baseline without treating it as confirmation',async()=>{
 const {reader,calls}=baselineSetup(baselineReply());
 const e=baselineLocal(),prior=structuredClone(e);
 const result=await reader.readBaseline({execution:e,expectedRevision:3});
 assert.equal(result.kind,'private-ordinary-preparation');assert.deepEqual(result.executionBody.preparationResults,[]);
 assert.ok(Object.isFrozen(result.executionBody.preparationResults));assert.deepEqual(e,prior);
 await assert.rejects(reader.read({execution:e,expectedRevision:3}),/EVIDENCE_MISMATCH/);
 assert.equal(calls.length,2);
});
test('EX92A freshly enrolled execution may read baseline before any local observations',async()=>{
 const {reader,calls}=baselineSetup(baselineReply());
 const e=baselineLocal([]);
 assert.deepEqual((await reader.readBaseline({execution:e,expectedRevision:3})).executionBody.preparationResults,[]);
 await assert.rejects(reader.read({execution:e,expectedRevision:3}),/LOCAL_EVIDENCE_INVALID/);
 assert.equal(calls.length,1);
});
test('EX92A baseline rejects remote rows absent locally and stale revisions',async()=>{
 const missing=baselineSetup(baselineReply([row]));
 await assert.rejects(missing.reader.readBaseline({execution:baselineLocal([]),expectedRevision:3}),/BASELINE_DIVERGED/);
 const stale=baselineSetup(baselineReply([],4));
 await assert.rejects(stale.reader.readBaseline({execution:baselineLocal(),expectedRevision:3}),/BASELINE_CHANGED/);
});
test('EX92A local baseline changes during authorization or fetch fail closed',async()=>{
 const e=baselineLocal();
 const {reader}=baselineSetup(baselineReply(),{fetchImpl:async()=>{e.planSnapshot.sessionRevision=4;return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>baselineReply()}}});
 await assert.rejects(reader.readBaseline({execution:e,expectedRevision:3}),/BASELINE_CHANGED/);
 let n=0;const rotated=baselineSetup(baselineReply(),{getAuthContext:async()=>({...context,accessToken:++n===1?'jwt':'new'})});
 await assert.rejects(rotated.reader.readBaseline({execution:baselineLocal(),expectedRevision:3}),/AUTH_CONTEXT_CHANGED/);
});
test('EX92A baseline remains closed by default and invalid local enrollment does not call the network',async()=>{
 const disabled=baselineSetup(baselineReply(),{readEnabled:false});
 await assert.rejects(disabled.reader.readBaseline({execution:baselineLocal(),expectedRevision:3}),/NOT_ENABLED/);
 const {reader,calls}=baselineSetup(baselineReply());
 for(const e of [{...baselineLocal(),occurrenceId:other},{...baselineLocal(),revision:0},{...baselineLocal(),planSnapshot:null}])
  await assert.rejects(reader.readBaseline({execution:e,expectedRevision:3}),/LOCAL_BASELINE_INVALID/);
 assert.equal(calls.length,0);
});

test('EX92A divergent values at the same observation identity cannot silently overwrite a stored result',async()=>{
 for(const changed of [{...row,reps:9},{...row,load:'25 kg'}]){
  const {reader,calls}=baselineSetup(baselineReply([row]));
  const e=baselineLocal([changed]),prior=structuredClone(e);
  await assert.rejects(reader.readBaseline({execution:e,expectedRevision:3}),/BASELINE_DIVERGED/);
  assert.deepEqual(e,prior);assert.equal(calls.length,1);
 }
 const {reader}=baselineSetup(baselineReply([row]));
 const result=await reader.readBaseline({execution:baselineLocal([row]),expectedRevision:3});
 assert.deepEqual(result.executionBody.preparationResults,[row]);
});


const reconciliationEnabled={ordinaryReconciliationCertificationEnabled:true};
const lookupInput=()=>({sessionId:session,actorUserId:client,command:{
 type:'EJECUCION_GUARDAR_PROGRESO',entityType:'session_execution',entityId:execution,clientId:client,
 operationId:other,baseRevision:2,payload:{progressSnapshot:{id:execution,clientId:client,sessionId:session,revision:2,status:'active'},preparationWriteVersion:1,preparationResults:[row]}}});
const closureInput=()=>{const input=lookupInput();const c=input.command;c.type='EJECUCION_COMPLETAR';c.payload.patch=c.payload.progressSnapshot;delete c.payload.progressSnapshot;return input;};
const lookupReply=(input=lookupInput())=>({kind:'verified-ordinary-receipt-lookup',operationId:input.command.operationId,actorUserId:input.actorUserId,
 clientId:client,sessionId:session,commandType:input.command.type,executionId:execution,executionRevision:3,remoteRevision:3,currentExecutionRevision:3,fullExecutionVerified:false});
const closureReply=()=>({...lookupReply(closureInput()),kind:'verified-ordinary-closure-evidence',submittedResultsVerified:true,submittedSkippedSetsVerified:true,
 submittedEventsVerified:true,submittedFeedbackVerified:true,preparationReadValidated:true,terminalStateVerified:true,closureSideEffectsVerified:true,
 submittedPreparationVerified:false,submittedClockFieldsVerified:false,journalRetirementAllowed:false});
const reconciliationSetup=(raw=lookupReply(),extra={})=>setup({cfg:config(reconciliationEnabled),fetchImpl:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>raw}),...extra});
test('EX93D independent explicit flag, exact QA host and no production or localhost calls',async()=>{
 for(const cfg of [config(),config(enabled),config({ordinaryReconciliationCertificationEnabled:'true'}),config(reconciliationEnabled,'localhost'),
  config({...reconciliationEnabled,qaOnly:false,projectRef:M26_PRODUCTION_PROJECT_REF,url:M26_PRODUCTION_SUPABASE_ORIGIN},'app.iberfit.cl')]){
  const {transport,calls}=reconciliationSetup(lookupReply(),{cfg});
  await assert.rejects(transport.ordinaryReceiptLookup('jwt',lookupInput()),/NOT_RELEASED/);
  await assert.rejects(transport.ordinaryClosureProof('jwt',closureInput()),/NOT_RELEASED/);
  assert.equal(calls.length,0);
 }
});
test('EX93D authenticated exact POST, no cache, redirect, or generic execute',async()=>{
 const {transport,calls}=reconciliationSetup();const input=lookupInput(),prior=structuredClone(input);
 const result=await transport.ordinaryReceiptLookup('jwt',input);
 assert.deepEqual(result,lookupReply());assert.ok(Object.isFrozen(result));assert.deepEqual(input,prior);
 assert.equal(calls.length,1);const [{url,opts}]=calls;
 assert.equal(url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_ordinary_preparation_receipt_lookup_v1');
 assert.deepEqual(JSON.parse(opts.body),{p_session_id:session,p_command:input.command,p_version:1});
 assert.equal(opts.headers.authorization,'Bearer jwt');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
 assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
});
test('EX93D rejects foreign actor, changed identities/revisions and additional private response fields',async()=>{
 for(const mutate of [r=>r.actorUserId=other,r=>r.operationId=client,r=>r.clientId=other,r=>r.sessionId=other,r=>r.executionId=other,
  r=>r.commandType='EJECUCION_COMPLETAR',r=>r.remoteRevision=4,r=>r.executionRevision='3',r=>r.currentExecutionRevision=2,
  r=>r.fullExecutionVerified=true,r=>r.receipt={payload:'private'}]){
  const raw=lookupReply();mutate(raw);const {transport,calls}=reconciliationSetup(raw);
  await assert.rejects(transport.ordinaryReceiptLookup('jwt',lookupInput()),/INVALID/);assert.equal(calls.length,1);
 }
 const {transport}=reconciliationSetup({...lookupReply(),currentExecutionRevision:4});
 assert.equal((await transport.ordinaryReceiptLookup('jwt',lookupInput())).currentExecutionRevision,4);
});
test('EX93D closure proof requires exact current revision, bounded booleans and explicit non-retirement',async()=>{
 const {transport,calls}=reconciliationSetup(closureReply());
 assert.deepEqual(await transport.ordinaryClosureProof('jwt',closureInput()),closureReply());
 assert.ok(calls[0].url.endsWith('/iberfit_ordinary_closure_proof_v1'));
 for(const change of [r=>r.currentExecutionRevision=4,r=>r.journalRetirementAllowed=true,r=>r.submittedResultsVerified=false,
  r=>r.submittedPreparationVerified='false',r=>r.feedback='private']){
  const raw=closureReply();change(raw);const f=reconciliationSetup(raw);
  await assert.rejects(f.transport.ordinaryClosureProof('jwt',closureInput()),/INVALID/);
 }
});
test('EX93D invalid input, dated scope, credentials and cancellation rejected before network',async()=>{
 const {transport,calls}=reconciliationSetup();
 for(const mutate of [i=>i.actorUserId='bad',i=>i.sessionId=other,i=>i.command.payload.progressSnapshot.occurrenceId=other,
  i=>i.command.payload.accessToken='synthetic',i=>i.command.payload.extra=undefined,i=>i.command.baseRevision=0,
  i=>i.command.payload.large='x'.repeat(240001)]){
  const input=lookupInput();mutate(input);await assert.rejects(transport.ordinaryReceiptLookup('jwt',input),/INVALID/);
 }
 await assert.rejects(transport.ordinaryReceiptLookup('',lookupInput()),/AUTH_REQUIRED/);
 await assert.rejects(transport.ordinaryClosureProof('jwt',lookupInput()),/INVALID/);
 const controller=new AbortController();controller.abort();
 await assert.rejects(transport.ordinaryReceiptLookup('jwt',lookupInput(),{signal:controller.signal}),/CANCELLED/);
 assert.equal(calls.length,0);
});
test('EX93D denial or late cancellation never retries or exposes server diagnostic',async()=>{
 const denied=reconciliationSetup(lookupReply(),{fetchImpl:async()=>({ok:false,status:403,headers:{get:()=> 'application/json'},json:async()=>({message:'synthetic sensitive command'})})});
 await assert.rejects(denied.transport.ordinaryReceiptLookup('jwt',lookupInput()),{message:'M26_ORDINARY_RECONCILIATION_UNAVAILABLE'});
 assert.equal(denied.calls.length,1);
 const controller=new AbortController();const cancelled=reconciliationSetup(lookupReply(),{fetchImpl:async()=>{controller.abort();return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>lookupReply()};}});
 await assert.rejects(cancelled.transport.ordinaryReceiptLookup('jwt',lookupInput(),{signal:controller.signal}),/CANCELLED/);
 assert.equal(cancelled.calls.length,1);
});
test('EX93D start receipt distinguishes session revision from new execution revision',async()=>{
 const input=lookupInput();input.command={type:'SESION_INICIAR',entityType:'session',entityId:session,clientId:client,operationId:other,baseRevision:7,payload:{executionId:execution,preparationWriteVersion:1}};
 const raw={...lookupReply(input),executionRevision:1,remoteRevision:8,currentExecutionRevision:1};
 const {transport}=reconciliationSetup(raw);assert.deepEqual(await transport.ordinaryReceiptLookup('jwt',input),raw);
});


test('EX93D lossy JSON objects, sparse arrays and accessors cannot change the pending command on wire',async()=>{
 const {transport,calls}=reconciliationSetup();
 const values=[new Date('2026-12-10T00:00:00Z'),Array(2),{toJSON(){return 'changed';}},Object.create({hidden:true}),Object.defineProperty({},'private',{enumerable:true,get(){throw Error('must not execute');}})];
 for(const value of values){
  const input=lookupInput();input.command.payload.extra=value;
  await assert.rejects(transport.ordinaryReceiptLookup('jwt',input),/INVALID/);
 }
 assert.equal(calls.length,0);
});

const startEnabled={ordinaryStartAdmissionCertificationEnabled:true};
const startInput=()=>({sessionId:session,actorUserId:client,command:{type:'SESION_INICIAR',entityType:'session',entityId:session,clientId:client,operationId:other,baseRevision:7,payload:{executionId:execution,preparationWriteVersion:1,patch:{activeExecutionId:execution}}}});
const startAck=(input=startInput())=>({kind:'ack',operationId:input.command.operationId,remoteRevision:8,duplicate:false,receipt:{operation_id:input.command.operationId,command_type:'SESION_INICIAR',entity_type:'session',entity_id:session,client_id:client,actor_user_id:client,base_revision:7,remote_revision:8,response:{executionId:execution,executionRevision:1,appointmentId:null}}});
const startSetup=(raw=startAck(),extra={})=>setup({cfg:config(startEnabled),fetchImpl:async()=>({ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>raw}),...extra});
test('EX94B first-start opt-in is independent, exact Canary only',async()=>{
 for(const cfg of [config(),config(enabled),config(reconciliationEnabled),config({ordinaryStartAdmissionCertificationEnabled:'true'}),config(startEnabled,'localhost'),config({...startEnabled,qaOnly:false,projectRef:M26_PRODUCTION_PROJECT_REF,url:M26_PRODUCTION_SUPABASE_ORIGIN},'app.iberfit.cl')]){
  const f=startSetup(startAck(),{cfg});await assert.rejects(f.transport.ordinaryStartAdmission('jwt',startInput()),/NOT_RELEASED/);assert.equal(f.calls.length,0);
 }
});
test('EX94B exact dedicated authenticated POST, verified actor and distinct execution revision',async()=>{
 const f=startSetup(),input=startInput(),prior=structuredClone(input);
 assert.deepEqual(await f.transport.ordinaryStartAdmission('jwt',input),startAck());assert.deepEqual(input,prior);
 assert.equal(f.calls.length,1);const [{url,opts}]=f.calls;
 assert.equal(url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_ordinary_start_admission_v1');
 assert.deepEqual(JSON.parse(opts.body),{p_session_id:session,p_command:input.command,p_version:1});
 assert.equal(opts.headers.authorization,'Bearer jwt');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
});
test('EX94B rejects nonstart, forged prescription, accessor, credentials and missing auth before network',async()=>{
 const f=startSetup();for(const mutate of [i=>i.command.type='EJECUCION_GUARDAR_PROGRESO',i=>i.command.payload.patch.blocks=[],i=>i.command.payload.patch.activeExecutionId=other,i=>i.command.payload.appointmentId='bad',i=>i.command.payload.token='synthetic',i=>i.command.payload.large='x'.repeat(15001),i=>Object.defineProperty(i,'command',{enumerable:true,get(){throw Error('must not execute');}})]){
  const input=startInput();mutate(input);await assert.rejects(f.transport.ordinaryStartAdmission('jwt',input),/INVALID/);
 }
 await assert.rejects(f.transport.ordinaryStartAdmission('',startInput()),/AUTH_REQUIRED/);
 const ac=new AbortController();ac.abort();await assert.rejects(f.transport.ordinaryStartAdmission('jwt',startInput(),{signal:ac.signal}),/CANCELLED/);assert.equal(f.calls.length,0);
});
test('EX94B rejects duplicate, foreign actor, wrong appointment or revision, no replay or error echo',async()=>{
 for(const mutate of [r=>r.duplicate=true,r=>r.receipt.actor_user_id=other,r=>r.receipt.response.appointmentId=other,r=>r.receipt.response.executionRevision=8,r=>r.remoteRevision=9,r=>r.kind='conflict']){
  const raw=startAck();mutate(raw);const f=startSetup(raw);await assert.rejects(f.transport.ordinaryStartAdmission('jwt',startInput()),{message:'M26_ORDINARY_START_UNCONFIRMED'});assert.equal(f.calls.length,1);
 }
 const f=startSetup(startAck(),{fetchImpl:async()=>({ok:false,status:403,headers:{get:()=> 'application/json'},json:async()=>({message:'synthetic private diagnostic'})})});
 await assert.rejects(f.transport.ordinaryStartAdmission('jwt',startInput()),{message:'M26_ORDINARY_START_UNCONFIRMED'});assert.equal(f.calls.length,1);
});

const transitionEnabled={ordinaryTransitionRecoveryCertificationEnabled:true};
function transitionCase(type){
 const input=lookupInput(),c=input.command;c.type=type;
 if(type!=='EJECUCION_GUARDAR_PROGRESO'){c.payload={patch:{...c.payload.progressSnapshot,status:type==='EJECUCION_PAUSAR'?'paused':type==='EJECUCION_CANCELAR'?'cancelled':'active'}};}
 const common={...lookupReply(input),journalRetirementAllowed:false,submittedPreparationVerified:type==='EJECUCION_GUARDAR_PROGRESO',submittedClockFieldsVerified:true,preparationReadValidated:true};
 if(type==='EJECUCION_GUARDAR_PROGRESO')return {input,method:'ordinaryProgressProof',rpc:'iberfit_ordinary_progress_proof_v1',raw:{...common,kind:'verified-ordinary-progress-evidence',submittedSnapshotVerified:true,projectedFieldsVerified:true,activeLockVerified:true,transitionEventVerified:true}};
 if(type==='EJECUCION_CANCELAR')return {input,method:'ordinaryCancellationProof',rpc:'iberfit_ordinary_cancellation_proof_v1',raw:{...common,kind:'verified-ordinary-cancellation-evidence',submittedPatchVerified:true,normalizedReasonVerified:true,terminalStateVerified:true,cancellationSideEffectsVerified:true,appointmentLinked:false}};
 return {input,method:'ordinaryPauseResumeProof',rpc:'iberfit_ordinary_pause_resume_proof_v1',raw:{...common,kind:'verified-ordinary-pause-resume-evidence',submittedPatchVerified:true,activeLockVerified:true,transitionEventVerified:true}};
}
const transitionTypes=['EJECUCION_GUARDAR_PROGRESO','EJECUCION_PAUSAR','EJECUCION_REANUDAR','EJECUCION_CANCELAR'];
const transitionSetup=(raw,extra={})=>reconciliationSetup(raw,{cfg:config(transitionEnabled),...extra});
test('EX94C5 transition proof flag independent and only exact QA Canary',async()=>{
 for(const cfg of [config(),config(reconciliationEnabled),config({ordinaryTransitionRecoveryCertificationEnabled:'true'}),config(transitionEnabled,'localhost'),config({...transitionEnabled,qaOnly:false,projectRef:M26_PRODUCTION_PROJECT_REF,url:M26_PRODUCTION_SUPABASE_ORIGIN},'app.iberfit.cl')]){
  const {input,method,raw}=transitionCase(transitionTypes[0]),f=transitionSetup(raw,{cfg});await assert.rejects(f.transport[method]('jwt',input),/NOT_RELEASED/);assert.equal(f.calls.length,0);
 }
});
test('EX94C5 exact four transition types, fixed RPC, authenticated bounded read only',async()=>{
 for(const type of transitionTypes){const {input,method,rpc,raw}=transitionCase(type),f=transitionSetup(raw);assert.deepEqual(await f.transport[method]('jwt',input),raw);
  assert.equal(f.calls.length,1);const [{url,opts}]=f.calls;assert.equal(url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/'+rpc);assert.deepEqual(JSON.parse(opts.body),{p_session_id:session,p_command:input.command,p_version:1});assert.equal(opts.headers.authorization,'Bearer jwt');assert.equal(opts.cache,'no-store');}
});
test('EX94C5 invalid transition evidence never permits retirement or mismatched actor/revision',async()=>{
 for(const type of transitionTypes)for(const mutate of [r=>r.journalRetirementAllowed=true,r=>r.fullExecutionVerified=true,r=>r.actorUserId=other,r=>r.currentExecutionRevision++,r=>r.submittedPreparationVerified=!r.submittedPreparationVerified,r=>r.extra='private']){
  const {input,method,raw}=transitionCase(type);mutate(raw);const f=transitionSetup(raw);await assert.rejects(f.transport[method]('jwt',input),/INVALID/);assert.equal(f.calls.length,1);
 }
});
test('EX94C5 outer accessors rejected without invocation on all reconciliation paths',async()=>{
 let invoked=0;const input=lookupInput();Object.defineProperty(input,'command',{enumerable:true,get(){invoked++;return lookupInput().command;}});
 const f=reconciliationSetup();await assert.rejects(f.transport.ordinaryReceiptLookup('jwt',input),/INVALID/);
 const t=transitionSetup(transitionCase(transitionTypes[0]).raw);await assert.rejects(t.transport.ordinaryProgressProof('jwt',input),/INVALID/);assert.equal(invoked,0);assert.equal(f.calls.length+t.calls.length,0);
});
