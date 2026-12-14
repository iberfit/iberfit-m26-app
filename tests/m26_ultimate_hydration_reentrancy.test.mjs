import test from 'node:test';
import assert from 'node:assert/strict';
import {createHydrationCoordinator} from '../src/m26/app/hydration-coordinator.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
const settle=()=>new Promise(r=>setImmediate(r));

test('owner replacement coalesces reentrant same-owner login without losing its promise',async()=>{
  const a={},b={},hold=deferred(),calls=[];let owner=a,reentrant;
  const coordinator=createHydrationCoordinator(({ownerSession,signal})=>{
    calls.push(ownerSession);
    if(ownerSession===a){signal.addEventListener('abort',()=>{reentrant=coordinator.request({reason:'login'});reentrant.catch(()=>{});},{once:true});return hold.promise;}
    return 'B';
  },{getOwner:()=>owner});
  const old=coordinator.request({reason:'login'});old.catch(()=>{});await settle();
  owner=b;const next=coordinator.request({reason:'login'});next.catch(()=>{});
  assert.equal(reentrant,next);assert.equal(await next,'B');hold.resolve('A');await assert.rejects(old,/CANCELLED/);assert.deepEqual(calls,[a,b]);
});

test('reentrant cancel during owner replacement does not dispatch a cancelled bootstrap',async()=>{
  const a={},b={},hold=deferred(),calls=[];let owner=a,cancelled;
  const coordinator=createHydrationCoordinator(({ownerSession,signal})=>{
    calls.push(ownerSession);
    if(ownerSession===a){signal.addEventListener('abort',()=>{cancelled=coordinator.cancel();},{once:true});return hold.promise;}
    return 'B';
  },{getOwner:()=>owner});
  const old=coordinator.request();old.catch(()=>{});await settle();owner=b;
  const next=coordinator.request();next.catch(()=>{});
  assert.equal(cancelled,true);await assert.rejects(next,/SUPERSEDED|CANCELLED/);hold.resolve('A');await assert.rejects(old,/CANCELLED/);
  assert.deepEqual(calls,[a]);assert.equal(await coordinator.request(),'B');
});

test('a third owner requested synchronously by abort wins over an intermediate owner',async()=>{
  const a={},b={},c={},hold=deferred(),calls=[];let owner=a,newest;
  const coordinator=createHydrationCoordinator(({ownerSession,signal})=>{
    calls.push(ownerSession);
    if(ownerSession===a){signal.addEventListener('abort',()=>{owner=c;newest=coordinator.request();newest.catch(()=>{});},{once:true});return hold.promise;}
    return ownerSession;
  },{getOwner:()=>owner});
  const old=coordinator.request();old.catch(()=>{});await settle();owner=b;
  const intermediate=coordinator.request();intermediate.catch(()=>{});
  await assert.rejects(intermediate,/SUPERSEDED|CANCELLED/);assert.equal(await newest,c);hold.resolve('A');await assert.rejects(old,/CANCELLED/);assert.deepEqual(calls,[a,c]);
});
