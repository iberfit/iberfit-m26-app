"""EX94B real browser module composition; simulated RPC, native encrypted storage."""
from uuid import uuid4
from playwright.sync_api import sync_playwright
from verify_ordinary_journal_browser import ORIGIN, ACTOR, setup, route_request
COMPOSE = r"""async ({mode})=>{
 const {resolveM26Runtime,createM26Transport,M26_QA_SUPABASE_ORIGIN}=await import('/src/m26/supabase-transport.js');
 const {createStagedOrdinaryStartCoordinator,createStagedOrdinaryReadOnlyRecovery}=await import('/src/m26/workflows/ordinary-preparation-command.js');
 f.setScope({role:'cliente'});
 const scope=f.getScope(),{ownerId,projectRef,clientId,sessionId}=scope;
 const inputCommand=f.command(3),executionId=inputCommand.payload.executionId;
 let accepted=null,attempts=[];
 const auth=async()=>({userId:ownerId,projectRef,workspaceClientId:clientId,clientId,sessionId,role:f.getScope().role,epoch:f.getScope().epoch,authorized:f.getScope().authorized,accessToken:'synthetic'});
 const cfg=resolveM26Runtime({enabled:true,qaOnly:true,projectRef,url:M26_QA_SUPABASE_ORIGIN,publishableKey:'synthetic-only',
  ordinaryStartAdmissionCertificationEnabled:true,ordinaryPreparationReadCertificationEnabled:true,ordinaryReconciliationCertificationEnabled:true},{hostname:'m26-canary.iberfit.cl'});
 const transport=createM26Transport(cfg,{fetchImpl:async(url,options)=>{
  if(!url.startsWith(M26_QA_SUPABASE_ORIGIN+'/rest/v1/rpc/')||options.method!=='POST'||options.headers.authorization!=='Bearer synthetic')throw Error('UNEXPECTED_WIRE');
  const method=url.split('/').pop(),params=JSON.parse(options.body);
  attempts.push(method);
  if(method==='iberfit_ordinary_start_admission_v1'){
   if(accepted!==null)throw Error('DUPLICATE_SEND');
   const pending=await f.journal.readPending(f.target);
   if(JSON.stringify(pending)!==JSON.stringify(params.p_command)||params.p_session_id!==sessionId||params.p_version!==1)throw Error('DURABILITY_OR_SCOPE');
   accepted=params.p_command;
   if(mode==='lost')throw Error('synthetic lost acknowledgement');
   return new Response(JSON.stringify({kind:'ack',operationId:accepted.operationId,remoteRevision:8,duplicate:false,receipt:{operation_id:accepted.operationId,command_type:accepted.type,entity_type:accepted.entityType,entity_id:sessionId,client_id:clientId,actor_user_id:ownerId,base_revision:7,remote_revision:8,response:{executionId,executionRevision:1,appointmentId:null}}}),{headers:{'content-type':'application/json'}});
  }
  if(!accepted)throw Error('NO_COMMITTED_START');
  if(method==='iberfit_execution_preparation_read_v1'){
   if(params.p_client_id!==clientId||params.p_session_id!==sessionId||params.p_execution_id!==executionId||params.p_version!==1)throw Error('READ_SCOPE');
   return new Response(JSON.stringify({kind:'private-ordinary-preparation',preparationContractVersion:1,executionBody:{id:executionId,clientId,sessionId,revision:1,preparationResults:[]}}),{headers:{'content-type':'application/json'}});
  }
  if(method==='iberfit_ordinary_preparation_receipt_lookup_v1'){
   if(JSON.stringify(params.p_command)!==JSON.stringify(accepted)||params.p_session_id!==sessionId||params.p_version!==1)throw Error('LOOKUP_SCOPE');
   return new Response(JSON.stringify({kind:'verified-ordinary-receipt-lookup',operationId:accepted.operationId,actorUserId:ownerId,clientId,sessionId,commandType:accepted.type,executionId,executionRevision:1,remoteRevision:8,currentExecutionRevision:1,fullExecutionVerified:false}),{headers:{'content-type':'application/json'}});
  }
  throw Error('UNEXPECTED_RPC');
 }});
 const deps={certificationVersion:1,projectRef,ownerId,journal:f.journal,transport,getAuthContext:auth};
 const make=()=>createStagedOrdinaryStartCoordinator(deps);
 const execution={id:executionId,clientId,sessionId,status:'ready',revision:0,preparationResults:[],planSnapshot:{sessionId,sessionRevision:7,queue:[{blockId:'b',exerciseId:'squat',prescription:{measurementProfile:'strength',plannedWarmupMinutes:'5',prescriptionNotes:'Series de aproximación: 10 × 20 kg.'}}]}};
 const input={explicitStart:true,execution,baseRevision:7,operationId:inputCommand.operationId};
 let outcome;
 try{outcome=await make().start(input);}catch(e){outcome={error:e.message};}
 const retained=await f.journal.readPending(f.target);
 let refused=false;try{await make().start(input)}catch(e){refused=/RECOVERY_REQUIRED/.test(e.message);}
 const recovered=await createStagedOrdinaryReadOnlyRecovery(deps).reconcile(f.target);
 const preserved=JSON.stringify(retained)===JSON.stringify(await f.journal.readPending(f.target))&&JSON.stringify(retained)===JSON.stringify(accepted);
 return {outcome,refused,preserved,recovered,attempts};
}"""
def run():
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        try:
            for mode in ('success','lost'):
                ctx=browser.new_context()
                ctx.route('**/*',route_request)
                page=ctx.new_page()
                setup(page,'iberfit-occurrence-private-v1-qa-'+uuid4().hex,ACTOR)
                result=page.evaluate(COMPOSE,{'mode':mode})
                assert result['refused'] and result['preserved'],result
                assert result['recovered']['state']=='current-receipt-evidence',result
                assert result['recovered']['journalRetirementAllowed'] is False,result
                assert result['recovered']['maySubmit'] is False,result
                expected=['iberfit_ordinary_start_admission_v1']
                if mode=='success':
                    assert result['outcome']['state']=='preparation-evidence-verified',result
                    expected+=['iberfit_execution_preparation_read_v1']
                else:
                    assert result['outcome']['error']=='M26_ORDINARY_START_UNCONFIRMED',result
                expected+=['iberfit_ordinary_preparation_receipt_lookup_v1','iberfit_execution_preparation_read_v1','iberfit_ordinary_preparation_receipt_lookup_v1']
                assert result['attempts']==expected,result
                print('EX94B_NATIVE_COMPOSITION_PASS '+mode,flush=True)
                ctx.close()
        finally:
            browser.close()
if __name__=='__main__':
    run()
