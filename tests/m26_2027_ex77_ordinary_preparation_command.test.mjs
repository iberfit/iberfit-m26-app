import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStagedOrdinaryPreparationCommand as build} from '../src/m26/workflows/ordinary-preparation-command.js';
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
