import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveM26Runtime,createM26Transport,M26_QA_PROJECT_REF,M26_QA_SUPABASE_ORIGIN,M26_PRODUCTION_PROJECT_REF,M26_PRODUCTION_SUPABASE_ORIGIN} from '../src/m26/supabase-transport.js';
import {createOccurrencePrivateReader} from '../src/m26/workflows/occurrence-private-reader.js';
const raw={enabled:true,qaOnly:true,projectRef:M26_QA_PROJECT_REF,url:M26_QA_SUPABASE_ORIGIN,publishableKey:'pk_synthetic_contract_only',preparationReadCertificationEnabled:true};
const cfg=(host='m26-canary.iberfit.cl',patch={})=>resolveM26Runtime({...raw,...patch},{hostname:host});
const [client,session,occurrence,execution]=[1,2,3,4].map(n=>'10000000-0000-4000-8000-00000000010'+n);
const query={clientId:client,occurrenceId:occurrence};
const observation={blockId:'b',exerciseId:'squat',number:1,reps:10,load:'20 kg'};
function response(){const p={clientId:client,sessionId:session,queue:[{blockId:'b',exerciseId:'squat',prescription:{measurementProfile:'strength',plannedWarmupMinutes:'5',prescriptionNotes:'Series de aproximación: 10 × 20 kg.'}}],blocks:[{id:'b'}]};return {kind:'private-occurrence',preparationContractVersion:1,occurrence:{id:occurrence,clientId:client,sessionId:session,appointmentId:null,localDate:'2026-12-09',timeZone:'America/Santiago',status:'completada',revision:3,executionId:execution},prescriptionSnapshot:p,executionBody:{id:execution,clientId:client,sessionId:session,occurrenceId:occurrence,revision:3,status:'completada',sourceSnapshot:structuredClone(p),queue:structuredClone(p.queue),preparationResults:[{...observation}]}};}
const wire=(body,status=200)=>({ok:status===200,status,headers:{get:()=> 'application/json'},json:async()=>body});
test('EX90 certification is default-off, exact Canary-only and cannot enable PROD',async()=>{
 assert.equal(cfg().preparationReadCertificationEnabled,true);
 for(const patch of [{preparationReadCertificationEnabled:false},{preparationReadCertificationEnabled:'true'},{enabled:false},{url:'https://example.invalid'}])assert.equal(cfg('m26-canary.iberfit.cl',patch).preparationReadCertificationEnabled,false);
 assert.equal(cfg('localhost').preparationReadCertificationEnabled,false);
 const prod=cfg('app.iberfit.cl',{qaOnly:false,projectRef:M26_PRODUCTION_PROJECT_REF,url:M26_PRODUCTION_SUPABASE_ORIGIN,datedTrainingProductionReleased:true});
 assert.equal(prod.preparationReadCertificationEnabled,false);
 let calls=0;for(const config of [cfg('m26-canary.iberfit.cl',{preparationReadCertificationEnabled:false}),cfg('localhost'),prod]){
  const t=createM26Transport(config,{fetchImpl:async()=>{calls++;throw Error('unexpected network')}});
  await assert.rejects(t.occurrencePreparationPrivateRead('synthetic',query),/NOT_RELEASED/);
 }
 assert.equal(calls,0);
});
test('EX90 explicit read connects the existing private reader with exact versioned endpoint and no cache',async()=>{
 const log=[];const t=createM26Transport(cfg(),{fetchImpl:async(url,opts)=>{log.push({url,opts});return wire(response())}});
 const reader=createOccurrencePrivateReader({enabled:true,preparationReadVersion:1,transport:t,getAuthContext:async()=>({userId:client,role:'cliente',clientId:client,accessToken:'synthetic_jwt'})});
 assert.equal(log.length,0);
 const r=await reader.read(query);
 assert.deepEqual(r.executionBody.preparationResults,[observation]);
 assert.equal(log.length,1);assert.equal(log[0].url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_occurrence_preparation_read_v1');
 assert.deepEqual(JSON.parse(log[0].opts.body),{p_client_id:client,p_occurrence_id:occurrence,p_version:1});
 assert.equal(log[0].opts.headers.authorization,'Bearer synthetic_jwt');assert.equal(log[0].opts.cache,'no-store');assert.equal(log[0].opts.redirect,'error');
});
test('EX90 invalid requests never go online; failures never downshift to legacy',async()=>{
 let calls=0;let body=response(),status=200;
 const t=createM26Transport(cfg(),{fetchImpl:async()=>{calls++;return wire(body,status)}});
 await assert.rejects(t.occurrencePreparationPrivateRead(null,query),/AUTH_REQUIRED/);
 await assert.rejects(t.occurrencePreparationPrivateRead('jwt',{...query,role:'admin'}),/FILTER_INVALID/);
 await assert.rejects(t.occurrencePreparationPrivateRead('jwt',{...query,occurrenceId:'invalid'}),/FILTER_INVALID/);
 assert.equal(calls,0);
 for(const mutate of [x=>delete x.preparationContractVersion,x=>x.preparationContractVersion='1',x=>x.occurrence.clientId=execution,x=>delete x.executionBody.preparationResults]){
  body=response();mutate(body);await assert.rejects(t.occurrencePreparationPrivateRead('jwt',query),/RESPONSE_INVALID/);
 }
 assert.equal(calls,4);
 status=403;body={message:'denied'};
 await assert.rejects(t.occurrencePreparationPrivateRead('jwt',query),/denied/);
 assert.equal(calls,5);
});
test('EX90 staged gateway has no grant and isolated probe requires closed private and anonymous paths',()=>{
 const sql=readFileSync(new URL('../docs/product/ex90/dated-preparation-read-gateway.sql.txt',import.meta.url),'utf8'),probe=readFileSync(new URL('../qa/ex77/ex90-dated-read-gateway-probe.sql',import.meta.url),'utf8');
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.iberfit_occurrence_preparation_read_v1/);assert.doesNotMatch(sql,/GRANT EXECUTE/);
 for(const marker of ['EX90 gateway closed by default','EX90_REVOKED_READ_ACCEPTED','EX90_FOREIGN_READ_ACCEPTED','EX90_WRONG_VERSION_ACCEPTED','EX90_ANON_READ_ACCEPTED','EX90 legacy response unchanged','DROP FUNCTION public.iberfit_occurrence_preparation_read_v1'])assert.ok(probe.includes(marker),marker);
});

test('EX90 shared scope preserves legacy wire contract and independent release switches',async()=>{
 const calls=[];const payload=response();
 delete payload.preparationContractVersion;delete payload.executionBody.preparationResults;
 const transport=createM26Transport(cfg('m26-canary.iberfit.cl',{preparationReadCertificationEnabled:false}),{fetchImpl:async(url,opts)=>{calls.push({url,opts});return wire(payload)}});
 await assert.rejects(transport.occurrencePreparationPrivateRead('jwt',query),/M26_PREPARATION_READ_NOT_RELEASED/);
 await assert.rejects(transport.occurrencePrivateRead('jwt',{...query,clientId:[client]}),/M26_OCCURRENCE_PRIVATE_READ_FILTER_INVALID/);
 assert.equal(calls.length,0);
 assert.deepEqual(await transport.occurrencePrivateRead('jwt',query),payload);
 assert.equal(calls[0].url,M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/iberfit_occurrence_detail_v1');
 assert.deepEqual(JSON.parse(calls[0].opts.body),{p_client_id:client,p_occurrence_id:occurrence});
 payload.occurrence.id=execution;
 await assert.rejects(transport.occurrencePrivateRead('jwt',query),/M26_OCCURRENCE_PRIVATE_READ_RESPONSE_INVALID/);
 assert.equal(calls.length,2);
});
