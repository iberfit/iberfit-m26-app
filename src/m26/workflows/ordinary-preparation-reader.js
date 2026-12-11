// EX91B: explicit, private evidence read; never settles local recovery or writes.
import {preparationReadbackMatches,validPreparationObservation,validatePreparationObservations} from './strength-preparation.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const fail=reason=>{throw Error('M26_ORDINARY_PREPARATION_'+reason);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&UUID.test(x);
export function ordinaryPreparationScope(query){
 if(!exact(query,['clientId','sessionId','executionId'])||!Object.values(query).every(id))fail('FILTER_INVALID');
 return Object.freeze({...query});
}
export function ordinaryPreparationEnvelope(raw,scope){
 const b=raw?.executionBody;
 if(!exact(raw,['kind','preparationContractVersion','executionBody'])
  ||raw.kind!=='private-ordinary-preparation'||raw.preparationContractVersion!==1
  ||!exact(b,['id','clientId','sessionId','revision','preparationResults'])
  ||b.id!==scope.executionId||b.clientId!==scope.clientId||b.sessionId!==scope.sessionId
  ||!Number.isSafeInteger(b.revision)||b.revision<1
  ||!Array.isArray(b.preparationResults)||b.preparationResults.length>4000
  ||!b.preparationResults.every(validPreparationObservation))
  fail('RESPONSE_INVALID');
 const keys=new Set(b.preparationResults.map(row=>JSON.stringify([row.blockId,row.exerciseId,row.number])));
 if(keys.size!==b.preparationResults.length)fail('RESPONSE_INVALID');
 return raw;
}
function actor(context,scope){
 const role=context?.role;
 if(!['client','cliente','coach'].includes(role)||!id(context?.userId)
  ||typeof context?.accessToken!=='string'||!context.accessToken.trim())fail('AUTH_REQUIRED');
 if(role!=='coach'&&context.clientId!==scope.clientId)fail('CLIENT_SCOPE_FORBIDDEN');
 return {role,userId:context.userId,clientId:context.clientId??null,accessToken:context.accessToken};
}
function unchanged(before,after){
 return Object.keys(before).every(key=>before[key]===after[key]);
}
function freezeBody(b){
 return Object.freeze({...b,preparationResults:Object.freeze(b.preparationResults.map(row=>Object.freeze({...row})))});
}
function localScope(execution){
 return ordinaryPreparationScope({clientId:execution?.clientId,sessionId:execution?.sessionId,executionId:execution?.id});
}
function baselineLocal(execution,expectedRevision){
 return execution?.occurrenceId==null&&Number.isSafeInteger(expectedRevision)&&expectedRevision>0
  &&execution.revision===expectedRevision&&execution.planSnapshot?.sessionId===execution.sessionId
  &&Number.isSafeInteger(execution.planSnapshot.sessionRevision)&&execution.planSnapshot.sessionRevision>0
  &&Array.isArray(execution.planSnapshot.queue)&&execution.planSnapshot.queue.length>0
  &&validatePreparationObservations(execution);
}
function baselineProjection(execution){
 return JSON.stringify([execution.id,execution.clientId,execution.sessionId,execution.occurrenceId,
  execution.revision,execution.status,execution.planSnapshot,execution.preparationResults]);
}
export function createOrdinaryPreparationReader({enabled=false,transport,getAuthContext}={}){
 if(enabled!==true)return Object.freeze({enabled:false,read:async()=>fail('NOT_ENABLED'),readBaseline:async()=>fail('NOT_ENABLED')});
 if(typeof transport?.ordinaryPreparationPrivateRead!=='function'||typeof getAuthContext!=='function')fail('DEPENDENCIES_REQUIRED');
 async function authenticatedRead(scope,signal){
  if(signal?.aborted)fail('CANCELLED');
  const before=actor(await getAuthContext(),scope);
  if(signal?.aborted)fail('CANCELLED');
  const raw=await transport.ordinaryPreparationPrivateRead(before.accessToken,scope,{signal});
  if(signal?.aborted)fail('CANCELLED');
  const after=actor(await getAuthContext(),scope);
  if(!unchanged(before,after))fail('AUTH_CONTEXT_CHANGED');
  if(signal?.aborted)fail('CANCELLED');
  return ordinaryPreparationEnvelope(raw,scope);
 }
 async function read({execution,expectedRevision,signal}={}){
  if(signal?.aborted)fail('CANCELLED');
  const scope=localScope(execution);
  const original=structuredClone(execution);
  if(!preparationReadbackMatches({execution:original,persisted:{...original,revision:expectedRevision},expectedRevision}))fail('LOCAL_EVIDENCE_INVALID');
  const b=(await authenticatedRead(scope,signal)).executionBody;
  if(signal?.aborted)fail('CANCELLED');
  if(!preparationReadbackMatches({execution:original,persisted:b,expectedRevision})
   ||!preparationReadbackMatches({execution,persisted:b,expectedRevision}))fail('EVIDENCE_MISMATCH');
  return freezeBody(b);
 }
 // Pre-write enrollment evidence only; never a persistence confirmation.
 // It may contain fewer observations than the local draft (including zero).
 // Do not replace or retire local observations from this result.
 async function readBaseline({execution,expectedRevision,signal}={}){
  if(signal?.aborted)fail('CANCELLED');
  const scope=localScope(execution);
  const original=structuredClone(execution);
  if(!baselineLocal(original,expectedRevision))fail('LOCAL_BASELINE_INVALID');
  const projection=baselineProjection(original);
  const raw=await authenticatedRead(scope,signal);
  if(signal?.aborted)fail('CANCELLED');
  const b=raw.executionBody;
  if(b.revision!==expectedRevision||baselineProjection(execution)!==projection)fail('BASELINE_CHANGED');
  if(!validatePreparationObservations({...original,preparationResults:b.preparationResults}))fail('SOURCE_MISMATCH');
  const rowKey=row=>JSON.stringify([row.blockId,row.exerciseId,row.number]);
  const targets=new Map((original.preparationResults??[]).map(row=>[rowKey(row),row]));
  for(const stored of b.preparationResults){
   const local=targets.get(rowKey(stored));
   // A changed value is not a safe retry. Explicit correction must bind
   // the previously confirmed value and a new operation; that path is
   // deliberately not activated by this baseline reader.
   if(!local||local.reps!==stored.reps||local.load!==stored.load)fail('BASELINE_DIVERGED');
  }
  return Object.freeze({...raw,executionBody:freezeBody(b)});
 }
 return Object.freeze({enabled:true,read,readBaseline});
}
