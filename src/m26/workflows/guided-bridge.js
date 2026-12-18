/** Private host composition only. The transport never supplies authority, a
 * checkpoint, canonical save callback, or proof. Operation outcome is not a
 * substitute for the separately authenticated, refreshed watch snapshot. */
import {normalizeGuidedInput} from './wear-guided-stage.js';
import {fail,uid,scopeOf,sameScope,sha256,canonicalIntent,coordinateOf} from './guided-journal.js';
const stable=JSON.stringify;
const terminal=s=>s==='APPLIED'||s==='REJECTED';
export function createGuidedBridge({lane,journal,authority,elapsedMs,checkpoint,canonical}={}){
  if(!['issue','stage','revoke'].every(k=>typeof lane?.[k]==='function')||
    !['reserve','transition','seal','inspect','pending'].every(k=>typeof journal?.[k]==='function')||
    typeof authority!=='function'||typeof elapsedMs!=='function'||checkpoint?.capability!=='encrypted-owner-bound-cas'||typeof checkpoint?.readCheckpoint!=='function'||
    !['saveOnce','readVerifiedReceipt'].every(k=>typeof canonical?.[k]==='function'))fail('BRIDGE_DEPENDENCIES');
  const scope=scopeOf(journal.scope);
  let offer=null,generation=0;
  const revoke=()=>{offer=null;generation++;lane.revoke()};
  function lease(){
    const a=authority(),bindingId=uid(a?.bindingId);
    if(!sameScope(a,scope))fail('AUTHORITY_SCOPE');
    return {bindingId,generation};
  }
  function check(l){const a=lease();if(a.bindingId!==l.bindingId||a.generation!==l.generation)fail('AUTHORITY_CHANGED')}
  const fresh=o=>{const n=elapsedMs();return Number.isSafeInteger(n)&&n>=o.issuedAt&&n-o.issuedAt<=o.value.ttlMs};
  const unknown=operationId=>({operationId,outcome:'UNKNOWN'});
  function publicReceipt(e){
    if(!e)return null;
    return terminal(e.state)?{operationId:e.intent.operationId,outcome:e.state,receiptHash:e.proof.receiptHash,occurrenceRevision:e.proof.occurrenceRevision,executionRevision:e.proof.executionRevision}
      :{operationId:e.intent.operationId,outcome:e.state==='STAGED_LOCAL'?'STAGED_LOCAL':'UNKNOWN'};
  }
  async function issue(){
    revoke();
    const l=lease();if(await journal.pending()){check(l);return null;}check(l);
    const value=lane.issue(),issuedAt=elapsedMs();if(!value||!Number.isSafeInteger(issuedAt)||issuedAt<0||value.ttlMs!==15000){lane.revoke();return null;}
    offer={value,issuedAt,l};
    return {...value,scope};
  }
  async function submit(request){
    // Validate before acquiring a durable reservation; an invalid input cannot
    // consume capacity or block further workouts. Capture immutable wire bytes.
    const o=offer;offer=null;
    if(!o||!fresh(o)||request?.token!==o.value.token||!o.value.actions.includes(request.action)||Object.hasOwn(request,'intentHash'))fail('OFFER_STALE');
    check(o.l);
    normalizeGuidedInput(request,o.value.profile);
    const captured=structuredClone(request);
    const input=normalizeGuidedInput(captured,o.value.profile);
    const bare={operationId:uid(captured.operationId),action:captured.action,coordinate:coordinateOf(o.value.coordinate),occurrenceRevision:o.value.occurrenceRevision,executionRevision:o.value.executionRevision};
    // Hash the normalized *observations* together with exact stable identity and
    // source revisions. Never persist training observations a second time.
    const intent=canonicalIntent({...bare,intentHash:await sha256({scope,...bare,input})});
    check(o.l);if(!fresh(o))fail('OFFER_STALE');
    try{
      const reserved=await journal.reserve(intent);
      if(!reserved.fresh){check(o.l);return unknown(intent.operationId);}
      check(o.l);if(!fresh(o))return unknown(intent.operationId);
      const result=await lane.stage({...captured,intentHash:intent.intentHash});
      if(result?.operationId!==intent.operationId||result.outcome!=='STAGED_LOCAL')return unknown(intent.operationId);
      check(o.l);
      if(!await journal.transition(intent.operationId,'RESERVED','STAGED_LOCAL'))return unknown(intent.operationId);
      check(o.l);return {operationId:intent.operationId,outcome:'STAGED_LOCAL'};
    }catch{return unknown(intent.operationId);}
  }
  async function verifyLocal(e,l){
    const saved=await checkpoint.readCheckpoint({clientId:scope.clientId,occurrenceId:scope.occurrenceId});check(l);
    const d=saved?.snapshot,m=d?.wearGuidedStage,i=e.intent;
    return !!(saved?.etag&&d?.kind==='iberfit.occurrence-workout-draft.v1'&&d.clientId===scope.clientId&&d.occurrenceId===scope.occurrenceId&&
      d.sessionId===scope.sessionId&&d.execution?.id===scope.executionId&&d.occurrenceRevision===i.occurrenceRevision&&d.executionRevision===i.executionRevision&&
      m?.operationId===i.operationId&&m.intentHash===i.intentHash&&m.action===i.action&&
      stable(coordinateOf(m.coordinate))===stable(i.coordinate)&&m.occurrenceRevision===i.occurrenceRevision&&m.executionRevision===i.executionRevision);
  }
  async function inspect(operationId){
    uid(operationId);const l=lease();let e=await journal.inspect(operationId);check(l);
    if(!e)return null;
    if(terminal(e.state))return publicReceipt(e);
    // Only an operation-specific terminal receipt read from the canonical
    // authority can settle it. No cursor position, timeout or lost ACK inference.
    const proof=await canonical.readVerifiedReceipt({scope,intent:structuredClone(e.intent)});check(l);
    if(proof!==null&&proof!==undefined){e=await journal.seal(operationId,proof);check(l);return publicReceipt(e);}
    if(e.state==='RESERVED'&&await verifyLocal(e,l)){
      check(l);await journal.transition(operationId,'RESERVED','STAGED_LOCAL');e=await journal.inspect(operationId);check(l);
    }
    return publicReceipt(e);
  }
  async function commit(operationId){
    // Called by trusted phone host, not a watch command. Never resend a
    // COMMITTING operation; after lost response, inspect only.
    uid(operationId);const l=lease();const e=await journal.inspect(operationId);check(l);
    if(!e)return null;if(terminal(e.state))return publicReceipt(e);
    if(e.state!=='STAGED_LOCAL')return unknown(operationId);
    if(!await verifyLocal(e,l))return unknown(operationId);
    check(l);
    try{
      if(!await journal.transition(operationId,'STAGED_LOCAL','COMMITTING'))return unknown(operationId);
      check(l);
      if(!await verifyLocal(e,l))return unknown(operationId);
      if((await journal.inspect(operationId))?.state!=='COMMITTING')return unknown(operationId);
      check(l);
      // Adapter MUST use the exact existing canonical progress command ID,
      // original U47 payload and authenticated service. Return is not an ACK.
      await canonical.saveOnce({scope,intent:structuredClone(e.intent)});
      check(l);return await inspect(operationId)??unknown(operationId);
    }catch{return unknown(operationId);}
  }
  return Object.freeze({issue,submit,inspect,commit,revoke});
}
