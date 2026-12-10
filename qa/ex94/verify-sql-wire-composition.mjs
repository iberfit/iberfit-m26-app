// Consume actual JSON notices emitted by the networkless PostgreSQL probes.
// No fabricated server responses, no hosted RPC, no secrets or user data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveM26Runtime,createM26Transport,M26_QA_PROJECT_REF,M26_QA_SUPABASE_ORIGIN} from '../../src/m26/supabase-transport.js';
import {createStagedOrdinaryReadOnlyRecovery} from '../../src/m26/workflows/ordinary-preparation-command.js';
import {ordinaryTransitionEvidenceContract} from '../../src/m26/workflows/ordinary-transition-evidence.js';
const records=readFileSync(process.argv[2],'utf8').split(/\r?\n/).filter(line=>line.includes('NOTICE:  EX94_WIRE:')).map(line=>JSON.parse(line.split('NOTICE:  EX94_WIRE:')[1]));
const labels=['pause','resume','progress-submitted','progress-omitted','cancel-unlinked','cancel-linked'];
assert.equal(records.length,12,'all SQL response cases, both pinned chains');
assert.deepEqual(records.map(r=>r.environment+':'+r.case).sort(),['qa','prod'].flatMap(e=>labels.map(l=>e+':'+l)).sort());
const cfg=resolveM26Runtime({enabled:true,qaOnly:true,projectRef:M26_QA_PROJECT_REF,url:M26_QA_SUPABASE_ORIGIN,publishableKey:'synthetic',ordinaryReconciliationCertificationEnabled:true,ordinaryPreparationReadCertificationEnabled:true,ordinaryTransitionRecoveryCertificationEnabled:true},{hostname:'m26-canary.iberfit.cl'});
for(const row of records){
 const {command,proof,receipt,readback}=row;
 const contract=ordinaryTransitionEvidenceContract(command.type),target={clientId:receipt.clientId,sessionId:receipt.sessionId},ownerId=receipt.actorUserId;
 const wire=[],prior=JSON.stringify(command);
 const transport=createM26Transport(cfg,{fetchImpl:async(url,opts)=>{
  assert.ok(url.startsWith(M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/'));assert.equal(opts.method,'POST');assert.equal(opts.headers.authorization,'Bearer synthetic');
  const rpc=url.split('/').pop(),params=JSON.parse(opts.body);wire.push(rpc);
  let value;
  if(rpc==='iberfit_execution_preparation_read_v1'){assert.ok(readback);assert.deepEqual(params,{p_client_id:target.clientId,p_session_id:target.sessionId,p_execution_id:receipt.executionId,p_version:1});value=readback;}
  else{assert.deepEqual(params,{p_session_id:target.sessionId,p_command:command,p_version:1});if(rpc===contract.rpc)value=proof;else if(rpc==='iberfit_ordinary_preparation_receipt_lookup_v1')value=receipt;else throw Error('UNEXPECTED_RPC');}
  return new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
 }});
 const journal={capability:'encrypted-ordinary-command-journal-staged',acquireDispatchLease:()=>({assertCurrent(){}}),readPending:async()=>structuredClone(command)};
 const recovery=createStagedOrdinaryReadOnlyRecovery({certificationVersion:1,transitionProofCertificationVersion:1,projectRef:M26_QA_PROJECT_REF,ownerId,journal,transport,getAuthContext:()=>({userId:ownerId,projectRef:M26_QA_PROJECT_REF,workspaceClientId:target.clientId,clientId:target.clientId,sessionId:target.sessionId,role:'cliente',authorized:true,epoch:'synthetic',accessToken:'synthetic'})});
 const result=await recovery.reconcile(target);
 assert.equal(result.state,'bounded-transition-evidence');assert.equal(result.transitionEvidenceKind,proof.kind);assert.equal(result.submittedPreparationVerified,proof.submittedPreparationVerified);assert.equal(result.journalRetirementAllowed,false);assert.equal(result.maySubmit,false);assert.equal(JSON.stringify(command),prior);
 assert.deepEqual(wire,['iberfit_ordinary_preparation_receipt_lookup_v1',...(readback?['iberfit_execution_preparation_read_v1']:[]),contract.rpc,'iberfit_ordinary_preparation_receipt_lookup_v1']);
 console.log('EX94_SQL_WIRE_COMPOSITION_PASS '+row.environment+' '+row.case);
}
console.log('EX94_SQL_WIRE_COMPOSITION_MATRIX_PASS '+records.length);
