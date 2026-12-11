"""EX94C.7: actual isolated SQL wire fixtures plus native IndexedDB/WebCrypto.
No hosted traffic, credentials, writes or journal retirement. The SQL fixture
command is the exact input to the isolated writer, not a rebuilt UI command.
"""
import json
import sys
from pathlib import Path
from uuid import uuid4
from playwright.sync_api import sync_playwright
from verify_ordinary_journal_browser import setup, route_request

STAGE = r"""async row=>{
 const target={clientId:row.receipt.clientId,sessionId:row.receipt.sessionId};
 f.setScope({...target,role:'cliente'});
 const saved=await f.journal.writePending(target,row.command);
 if(!saved.verified||saved.alreadyPresent)throw Error('NATIVE_WRITE_NOT_VERIFIED');
 if(JSON.stringify(await f.journal.readPending(target))!==JSON.stringify(row.command))throw Error('NATIVE_READ_MISMATCH');
 if(!(await f.privacy.inspectPending()).present)throw Error('NATIVE_PENDING_MISSING');
 f.store.close();f.vault.destroy();
}"""
RECOVER = r"""async row=>{
 const {resolveM26Runtime,createM26Transport,M26_QA_PROJECT_REF,M26_QA_SUPABASE_ORIGIN}=await import('/src/m26/supabase-transport.js');
 const {createStagedOrdinaryReadOnlyRecovery}=await import('/src/m26/workflows/ordinary-preparation-command.js');
 const {ordinaryTransitionEvidenceContract}=await import('/src/m26/workflows/ordinary-transition-evidence.js');
 const {command,receipt,proof,readback}=row;
 const target={clientId:receipt.clientId,sessionId:receipt.sessionId},ownerId=receipt.actorUserId;
 f.setScope({...target,role:'cliente'});
 const prior=JSON.stringify(command);
 const assert=(v,m)=>{if(!v)throw Error(m)};
 assert(JSON.stringify(await f.journal.readPending(target))===prior,'RELOAD_LOST_COMMAND');
 const contract=ordinaryTransitionEvidenceContract(command.type);
 const cfg=resolveM26Runtime({enabled:true,qaOnly:true,projectRef:M26_QA_PROJECT_REF,url:M26_QA_SUPABASE_ORIGIN,publishableKey:'synthetic',
  ordinaryReconciliationCertificationEnabled:true,ordinaryPreparationReadCertificationEnabled:true,ordinaryTransitionRecoveryCertificationEnabled:true},{hostname:'m26-canary.iberfit.cl'});
 const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
 const equal=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
 const deps={certificationVersion:1,transitionProofCertificationVersion:1,projectRef:M26_QA_PROJECT_REF,ownerId,journal:f.journal,
  getAuthContext:()=>({userId:ownerId,projectRef:M26_QA_PROJECT_REF,workspaceClientId:target.clientId,clientId:target.clientId,sessionId:target.sessionId,role:f.getScope().role,authorized:f.getScope().authorized,epoch:f.getScope().epoch,accessToken:'synthetic'})};
 for(const mode of ['exact','stale-final','revoked']){
  const calls=[];
  const transport=createM26Transport(cfg,{fetchImpl:async(url,opts)=>{
   assert(url.startsWith(M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/')&&opts.method==='POST'&&opts.headers.authorization==='Bearer synthetic','WIRE_SCOPE');
   const rpc=url.split('/').pop(),params=JSON.parse(opts.body);calls.push(rpc);
   let value;
   if(rpc==='iberfit_execution_preparation_read_v1'){
    assert(readback&&equal(params,{p_client_id:target.clientId,p_session_id:target.sessionId,p_execution_id:receipt.executionId,p_version:1}),'READBACK_SCOPE');
    value=readback;
   }else{
    assert(equal(params,{p_session_id:target.sessionId,p_command:command,p_version:1}),'COMMAND_SCOPE');
    if(rpc===contract.rpc)value=proof;
    else if(rpc==='iberfit_ordinary_preparation_receipt_lookup_v1'){
     value=receipt;
     if(mode==='stale-final'&&calls.length>1)value={...receipt,currentExecutionRevision:receipt.currentExecutionRevision+1};
     if(mode==='revoked')f.setScope({authorized:false});
    }else throw Error('UNEXPECTED_RPC');
   }
   return new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
  }});
  const recovery=createStagedOrdinaryReadOnlyRecovery({...deps,transport});
  let result,error;
  try{result=await recovery.reconcile(target)}catch(e){error=e.message}
  if(mode==='exact'){
   assert(result?.state==='bounded-transition-evidence'&&result.transitionEvidenceKind===proof.kind&&result.submittedPreparationVerified===proof.submittedPreparationVerified&&result.journalRetained===true&&result.journalRetirementAllowed===false&&result.maySubmit===false,'EXACT_EVIDENCE:'+error);
  }else if(mode==='stale-final'){
   assert(!result&&/READBACK_REVISION_CHANGED/.test(error),'STALE_FINAL_ACCEPTED:'+error);
  }else{
   assert(!result&&/ACCESS_RETIRED|AUTH_CONTEXT_CHANGED|AUTH_CONTEXT_INVALID/.test(error)&&calls.length===1,'REVOKED_ACCEPTED:'+error);
   f.setScope({authorized:true});
  }
  const expected=['iberfit_ordinary_preparation_receipt_lookup_v1',...(readback?['iberfit_execution_preparation_read_v1']:[]),contract.rpc,'iberfit_ordinary_preparation_receipt_lookup_v1'];
  assert(mode==='revoked'||equal(calls,expected),'WIRE_SEQUENCE');
  assert(JSON.stringify(await f.journal.readPending(target))===prior,'COMMAND_CHANGED');
  assert((await f.privacy.inspectPending()).present&&(await f.privacy.clearOwner())===false,'JOURNAL_RETIRED');
 }
 return true;
}"""
def run(filename):
    marker='NOTICE:  EX94_WIRE:'
    records=[json.loads(line.split(marker,1)[1]) for line in Path(filename).read_text(encoding='utf-8').splitlines() if marker in line]
    labels=['pause','resume','progress-submitted','progress-omitted','cancel-unlinked','cancel-linked']
    assert sorted((r['environment'],r['case']) for r in records)==sorted((e,l) for e in ('qa','prod') for l in labels)
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        try:
            for row in records:
                ctx=browser.new_context()
                ctx.route('**/*',route_request)
                page=ctx.new_page()
                db='iberfit-occurrence-private-v1-qa-'+uuid4().hex
                actor=row['receipt']['actorUserId']
                setup(page,db,actor)
                page.evaluate(STAGE,row)
                setup(page,db,actor)
                assert page.evaluate(RECOVER,row) is True
                print('EX94_NATIVE_SQL_WIRE_PASS '+row['environment']+' '+row['case']+' exact/stale-final/revoked',flush=True)
                ctx.close()
        finally:
            browser.close()
    print('EX94_NATIVE_SQL_WIRE_MATRIX_PASS 36',flush=True)
if __name__=='__main__':
    run(sys.argv[1])
