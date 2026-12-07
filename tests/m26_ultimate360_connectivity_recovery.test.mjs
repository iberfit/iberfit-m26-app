import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectivitySync} from '../src/m26/platform/pwa.js';
import {refreshVerificationState} from '../src/m26/engagement/conflict-center.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const syncResult=()=>({online:true,attempted:1,deferred:0,results:[{status:'ack'}]});
test('a presentation error never changes an acknowledged sync result',async()=>{
 const result=syncResult(),errors=[];
 const sync=createConnectivitySync({coordinator:{synchronize:async()=>result},onResult:()=>{throw Error('render');},onError:(error,context)=>errors.push([error.message,context.phase])});
 assert.equal(await sync.sync(),result);assert.deepEqual(errors,[['render','observer']]);
});
test('a rejected async presentation callback preserves acknowledged result',async()=>{
 const result=syncResult();const sync=createConnectivitySync({coordinator:{synchronize:()=>result},onResult:async()=>{throw Error('refresh');}});assert.equal(await sync.sync(),result);
});
test('a diagnostic failure cannot convert a successful sync into a rejection',async()=>{
 const result=syncResult();const sync=createConnectivitySync({coordinator:{synchronize:()=>result},onResult:()=>{throw Error('render');},onError:async()=>{throw Error('diagnostics');}});assert.equal(await sync.sync(),result);
});
test('genuine synchronization failure is distinguished from observer failure',async()=>{
 const errors=[];let observed=false;const sync=createConnectivitySync({navigatorLike:{onLine:false},coordinator:{synchronize:()=>{throw Error('offline');}},onResult:()=>{observed=true;},onError:(error,context)=>errors.push([error.message,context.phase])});
 assert.deepEqual(await sync.sync(),{online:false,attempted:0,deferred:0,results:[],error:'offline'});assert.equal(observed,false);assert.deepEqual(errors,[['offline','synchronize']]);
});
test('diagnostic rejection on genuine sync failure stays contained; next call can recover',async()=>{
 let count=0;const result=syncResult();const sync=createConnectivitySync({coordinator:{synchronize:()=>{if(++count===1)throw Error('temporary');return result;}},onError:()=>{throw Error('diagnostics');}});
 assert.equal((await sync.sync()).error,'temporary');assert.equal(await sync.sync(),result);assert.equal(count,2);
});
test('overlapping sync calls share exactly one coordinator operation',async()=>{
 const gate=deferred();let count=0;const sync=createConnectivitySync({coordinator:{synchronize:()=>{count++;return gate.promise;}}});
 const a=sync.sync(),b=sync.sync();assert.equal(a,b);gate.resolve(syncResult());await a;assert.equal(count,1);
});
test('synchronous reentry also joins the existing operation',async()=>{
 let count=0,reentered;const result=syncResult();let sync;
 sync=createConnectivitySync({coordinator:{synchronize:()=>{count++;if(count===1)reentered=sync.sync();return result;}}});
 const first=sync.sync();await first;assert.equal(reentered,first);assert.equal(count,1);
});
test('a retired owner is rejected before local operation reads',async()=>{
 let reads=0;const result=await refreshVerificationState({repository:{list:async()=>{reads++;return [];}},store:{projectOperations:()=>assert.fail('stale projection')},isCurrent:()=>false});assert.equal(result,null);assert.equal(reads,0);
});
test('a change of owner during local read prevents stale projection',async()=>{
 const gate=deferred();let current=true,projections=0;const result=refreshVerificationState({repository:{list:()=>gate.promise},store:{projectOperations:()=>{projections++;},getState:()=>({})},isCurrent:()=>current});
 current=false;gate.resolve([{operationId:'owner-a'}]);assert.equal(await result,null);assert.equal(projections,0);
});
test('same identity reentry with a new workspace generation rejects stale reads',async()=>{
 const gate=deferred();let generation=1;const captured=generation;const result=refreshVerificationState({repository:{list:()=>gate.promise},store:{projectOperations:()=>assert.fail('old workspace projection')},isCurrent:()=>generation===captured});generation=2;gate.resolve([]);assert.equal(await result,null);
});
test('current owner receives normal projection and center',async()=>{
 const records=[];let projected=null;const center=await refreshVerificationState({repository:{list:async()=>records},store:{projectOperations:value=>{projected=value;},getState:()=>({})},isCurrent:()=>true});assert.equal(projected,records);assert.equal(center.summary.total,0);
});
test('existing callers without guard preserve previous behavior',async()=>{
 let count=0;const center=await refreshVerificationState({repository:{list:async()=>[]},store:{projectOperations:()=>{count++;},getState:()=>({})}});assert.equal(count,1);assert.equal(center.summary.total,0);
});
