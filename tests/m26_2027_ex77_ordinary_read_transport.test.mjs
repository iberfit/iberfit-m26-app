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
