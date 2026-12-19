/** Dormant dated workout admission. Only the owning private U49 service may
 * compose this lane. No bridge, RPC, account auth or remote ACK is supplied.
 * The offer is a short-lived correlation handle, NOT a credential. */
const fail=code=>{throw new Error('WEAR_GUIDED_'+code)};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const id=v=>typeof v==='string'&&uuid.test(v);
const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const num=(v,min,max,integer=false)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v));
const exactKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v))&&Object.keys(v).every(k=>keys.includes(k));
import {WEAR_GROUPS as groups} from './wear-guided-contracts.js';
const bases=new Set(['total','per-hand','per-side','per-implement','assistance','bodyweight']);
const sides=new Set(['bilateral','left','right','alternating']);
function coordinate(step){
  if(!step||!text(step.blockId,160)||!text(step.exerciseId,160)||!num(step.setNumber,1,100,true)||!num(step.totalSets,step.setNumber,100,true))return null;
  return {blockId:step.blockId,exerciseId:step.exerciseId,setNumber:step.setNumber};
}
const sameCoordinate=(a,b)=>a&&b&&a.blockId===b.blockId&&a.exerciseId===b.exerciseId&&a.setNumber===b.setNumber;
function observed(input,kind){
  if(!exactKeys(input,['reps','seconds','loadKg','loadBasis','rpe','rir','variantId','equipmentId','side']))fail('OBSERVED_INVALID');
  if(!num(input.rpe,1,10)||('rir' in input&&!num(input.rir,0,10,true)))fail('EFFORT_REQUIRED');
  const timed=kind==='isometric';
  if(timed?(!num(input.seconds,1,86400,true)||'reps' in input):(!num(input.reps,1,10000,true)||'seconds' in input))fail('WORK_INVALID');
  const result={rpe:input.rpe,...(timed?{seconds:input.seconds}:{reps:input.reps})};
  if('rir' in input)result.rir=input.rir;
  if('loadKg' in input||'loadBasis' in input){
    if(kind!=='strength'||!num(input.loadKg,0,10000)||!bases.has(input.loadBasis)||(input.loadBasis==='bodyweight'&&input.loadKg!==0))fail('LOAD_INVALID');
    Object.assign(result,{load:String(input.loadKg),loadUnit:'kg',loadBasis:input.loadBasis});
  }
  for(const k of ['variantId','equipmentId','side'])if(k in input){
    if(kind!=='strength'||(k==='side'?!sides.has(input[k]):!text(input[k],160)))fail('CONTEXT_INVALID');
    result[k]=input[k];
  }
  return result;
}
// Shared wire validation runs before the durable operation is reserved.
export function normalizeGuidedInput(request,profile){
  if(!exactKeys(request,['token','operationId','action','observed','reason','confirmed','intentHash'])||
    !id(request.token)||!id(request.operationId)||('intentHash' in request&&!/^[a-f0-9]{64}$/u.test(request.intentHash)))fail('REQUEST_INVALID');
  if(request.action==='RECORD'&&['REPS','TIMED'].includes(profile)&&!('reason' in request)&&!('confirmed' in request))
    return observed(request.observed,profile==='TIMED'?'isometric':'strength');
  if(request.action==='SKIP'&&request.confirmed===true&&!('observed' in request)&&text(request.reason,500)&&request.reason.trim())
    return {reason:request.reason.trim()};
  fail('ACTION_INVALID');
}
export function createWearGuidedStage({read,authority,mutate,domain,createId,elapsedMs}={}){
  if(![read,authority,mutate,createId,elapsedMs,domain?.currentStep,domain?.executionResultForStep,domain?.skippedSetForStep,domain?.profile,domain?.recordSet,domain?.advanceExecution,domain?.skipExecutionSet].every(f=>typeof f==='function'))fail('DEPENDENCIES');
  let offer=null, inFlight=false, generation=0;
  const revoke=()=>{offer=null;generation++;};
  function context(inside=false){
    const c=read(),d=c?.draft,a=authority();
    if(!d||!a||!id(a.bindingId)||!id(a.accountId)||!id(d.clientId)||!id(d.occurrenceId)||!id(d.sessionId)||!id(d.execution?.id)||
      a.clientId!==d.clientId||a.occurrenceId!==d.occurrenceId||a.sessionId!==d.sessionId||a.executionId!==d.execution.id||
      c.pending||c.stale||c.dirty||(!inside&&c.busy)||d.phase!=='active'||d.execution.status!=='active'||d.execution.restUntil!=null||
      !num(d.occurrenceRevision,0,Number.MAX_SAFE_INTEGER,true)||!num(d.executionRevision,1,Number.MAX_SAFE_INTEGER,true))return null;
    const s=domain.currentStep(d.execution,d.session),p=coordinate(s);
    if(!p||domain.executionResultForStep(d.execution,s)||domain.skippedSetForStep(d.execution,s))return null;
    // Only explicitly classified strength/isometric work is exposed to record.
    // A fallback/default strength profile without a name or explicit profile is insufficient.
    const name=s.exercise?.name_es||s.exercise?.name||s.prescription?.name_es||s.prescription?.name;
    const explicit=s.prescription?.measurementProfile||s.exercise?.measurementProfile;
    const kind=domain.profile(s)?.kind;
    const known=Boolean(text(s.exercise?.name_es||s.exercise?.name,100)||['strength','isometric'].includes(explicit));
    const record=known&&['strength','isometric'].includes(kind);
    const group=s.groupType==null?groups.series:Object.hasOwn(groups,s.groupType)?groups[s.groupType]:null;
    if(!group)return null;
    return {d,a,s,p,kind,record,group,name:text(name,100)?name:null};
  }
  function same(c,o){return c&&c.d===o.d&&c.a.bindingId===o.bindingId&&c.a.accountId===o.accountId&&sameCoordinate(c.p,o.p)&&c.d.occurrenceRevision===o.occurrenceRevision&&c.d.executionRevision===o.executionRevision&&c.kind===o.kind&&c.record===o.record;}
  function fresh(o){const n=elapsedMs();return num(n,0,Number.MAX_SAFE_INTEGER,true)&&n>=o.at&&n-o.at<=15000;}
  function issue(){
    if(inFlight)return null;revoke();
    const c=context();const at=elapsedMs();if(!c||!num(at,0,Number.MAX_SAFE_INTEGER,true))return null;
    const token=createId();if(!id(token))fail('TOKEN_INVALID');
    offer={token,at,generation,d:c.d,bindingId:c.a.bindingId,accountId:c.a.accountId,p:c.p,kind:c.kind,record:c.record,occurrenceRevision:c.d.occurrenceRevision,executionRevision:c.d.executionRevision};
    return Object.freeze({token,ttlMs:15000,coordinate:Object.freeze({...c.p}),occurrenceRevision:offer.occurrenceRevision,executionRevision:offer.executionRevision,group:c.group,title:c.name,totalSets:c.s.totalSets,profile:c.record?(c.kind==='isometric'?'TIMED':'REPS'):'OTHER',actions:Object.freeze(c.record?['RECORD','SKIP']:['SKIP'])});
  }
  async function stage(request){
    if(inFlight)fail('BUSY');
    const o=offer;offer=null;
    if(!o||!exactKeys(request,['token','operationId','action','observed','reason','confirmed','intentHash'])||request.token!==o.token||!id(request.operationId)||!fresh(o)||!same(context(),o))fail('OFFER_STALE');
    const operationId=request.operationId,action=request.action;
    const input=normalizeGuidedInput(request,o.record?(o.kind==='isometric'?'TIMED':'REPS'):'OTHER');
    const intentHash=request.intentHash;
    inFlight=true;
    const check=()=>{if(generation!==o.generation||!fresh(o)||!same(context(true),o))fail('AUTHORITY_CHANGED');};
    try{
      await mutate((execution,session,draft)=>{
        check();
        const step=domain.currentStep(execution,session);
        if(!sameCoordinate(coordinate(step),o.p)||domain.executionResultForStep(execution,step)||domain.skippedSetForStep(execution,step))fail('CURSOR_CHANGED');
        if(action==='RECORD'){domain.recordSet(execution,session,input);domain.advanceExecution(execution);}
        else domain.skipExecutionSet(execution,session,input);
        // Local evidence is in the very same U51 ciphertext. U47 progress
        // serializes only canonical results/skips; never leaks this marker.
        draft.wearGuidedStage={operationId,action,coordinate:{...o.p},occurrenceRevision:o.occurrenceRevision,executionRevision:o.executionRevision,...(intentHash?{intentHash}:{})};
      },check);
      // U51 write readback has succeeded. This is NOT a remote applied ACK.
      // Check the current lease again without requiring a clean draft.
      const a=authority();
      if(generation!==o.generation||!a||a.bindingId!==o.bindingId||a.accountId!==o.accountId||a.clientId!==o.d.clientId||a.occurrenceId!==o.d.occurrenceId||a.executionId!==o.d.execution.id||a.sessionId!==o.d.sessionId)return {operationId,outcome:'UNKNOWN'};
      return {operationId,outcome:'STAGED_LOCAL'};
    }finally{inFlight=false;}
  }
  return Object.freeze({issue,stage,revoke});
}
