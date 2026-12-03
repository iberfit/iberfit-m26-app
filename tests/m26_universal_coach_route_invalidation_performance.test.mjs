import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createProductionState} from '../src/m26/production-state.js';

const source=(path)=>readFileSync(new URL(path,import.meta.url),'utf8');
function historyState(){
 const base=createProductionState();
 return {...base,activeArea:'clientes',selectedClientId:'a',
 identity:{id:'coach-a',role:'coach'},hydration:{status:'ready'},
 collections:{...base.collections,
 clients:[{id:'a'},{id:'b'}],
 domainEvents:Array.from({length:1400},(_,i)=>({id:String(i),
  body:{owner:'a',proof:'v'.repeat(1400)}}))}};
}
test('UNIVERSAL: route invalidation and selection observers clone zero historical bytes',()=>{
 const store=createCanonicalStore(historyState());
 const original=globalThis.structuredClone;
 let expensiveClones=0;
 let invalidations=0;
 let selections=[];
 let legacySeen=[];
 const stopInvalidate=store.subscribeInvalidation(()=>{invalidations++;});
 const stopSelection=store.subscribeSelection(id=>{selections.push(id);});
 const stopLegacy=store.subscribe(s=>{legacySeen.push(s);});
 try{
  globalThis.structuredClone=value=>{
   if(value?.collections?.domainEvents?.length>1000)expensiveClones++;
   return original(value);
  };
  assert.equal(store.navigateFast('hoy'),true);
  assert.equal(invalidations,1);
  assert.equal(expensiveClones,1,'only legacy subscriber gets a full defensive clone');
  assert.deepEqual(selections,[],'route-only change must not pretend owner change');
  store.selectClient('b');
  assert.deepEqual(selections,['b']);
  assert.equal(invalidations,2);
  assert.equal(expensiveClones,3,
   'selectClient legacy API preserves one snapshot return and one subscriber clone');
  assert.equal(legacySeen.at(-1).selectedClientId,'b');
  assert.equal(store.getNavigationSnapshot().activeArea,'hoy');
  legacySeen[0].collections.domainEvents.length=0;
  assert.equal(store.getState().collections.domainEvents.length,1400,
   'legacy public observer may never mutate canonical private history');
 }finally{
  globalThis.structuredClone=original;
  stopInvalidate();stopSelection();stopLegacy();
 }
 assert.equal(store.navigateFast('clientes'),true);
 assert.equal(invalidations,2,'destroyed observers never fire');
 assert.deepEqual(selections,['b']);
});
test('UNIVERSAL: selection guard never clones a Coach archive on route changes',()=>{
 const store=createCanonicalStore(historyState());
 const original=globalThis.structuredClone;
 let copies=0,cancelled=false;
 const stop=store.subscribeSelection(id=>{if(id!=='a')cancelled=true;});
 try{
  globalThis.structuredClone=value=>{
   if(value?.collections?.domainEvents?.length>1000)copies++;
   return original(value);
  };
  assert.equal(store.navigateFast('hoy'),true);
  assert.equal(store.navigateFast('agenda'),true);
  assert.equal(copies,0);
  assert.equal(cancelled,false);
  assert.equal(store.selectClient('b').selectedClientId,'b');
  assert.equal(cancelled,true);
  assert.equal(copies,1,'only public selectClient return copies history');
 }finally{globalThis.structuredClone=original;stop();}
});
test('UNIVERSAL: every listener exception is isolated; no full-state or privilege transfer',()=>{
 const errors=[];
 const state=historyState();
 const store=createCanonicalStore(state,{onListenerError:e=>errors.push(e.message)});
 const offI=store.subscribeInvalidation(()=>{throw Error('observer-invalidated');});
 const offS=store.subscribeSelection(()=>{throw Error('selection-invalidated');});
 let legacyCalled=0;
 const offL=store.subscribe(()=>{legacyCalled++;});
 store.navigateFast('hoy');
 store.selectClient('b');
 assert.equal(legacyCalled,2);
 assert.deepEqual(errors,['observer-invalidated','selection-invalidated','observer-invalidated']);
 offI();offS();offL();
 assert.equal(store.getState().selectedClientId,'b');
});
test('UNIVERSAL: shell paints only latest state once per invalidation, strict QA real paint unchanged',()=>{
 const shell=source('../src/m26/shell/shell-controller.js');
 const app=source('../src/m26/app/application.js');
 const qa=source('../qa/signature-u26-authenticated-professional-routes.mjs');
 assert.match(shell,/store\.subscribeInvalidation\(scheduleRender\)/u);
 assert.match(shell,/const next=needsFreshState\?readShellSnapshot\(\):queuedState;/u);
 assert.match(shell,/store\.getRenderSnapshot\(\)/u);
 assert.match(shell,/if\(renderQueued\)return;/u);
 assert.match(shell,/token!==generation/u);
 assert.match(shell,/if\(shellInteractionActive\(\)\)return;/u);
 assert.match(app,/store\.subscribeSelection\(selectedClientId=>/u);
 assert.match(app,/hydrationCoordinator\.cancel\(\)/u);
 assert.match(qa,/event\.isTrusted!==true/u);
 assert.match(qa,/SIGNATURE_U26_SLOW_REAL_PAINT/u);
 assert.match(qa,/\.toBeLessThanOrEqual\(5_000\)/u);
 assert.doesNotMatch(qa,/force:true|dispatchEvent\(/u);
});

test('workspace intent and role projections do not copy the historical archive',()=>{
 const store=createCanonicalStore(historyState());
 const original=globalThis.structuredClone;
 let clones=0;
 try{
  globalThis.structuredClone=value=>{clones++;return original(value);};
  for(let i=0;i<100;i++){
   const scope=store.getWorkspaceScopeSnapshot();
   assert.equal(scope.identity.id,'coach-a');
   assert.equal(scope.identity.role,'coach');
   assert.equal(scope.selectedClientId,'a');
   assert.equal(scope.activeArea,'clientes');
   assert.equal(Object.isFrozen(scope),true);
   assert.equal(Object.isFrozen(scope.identity),true);
   assert.equal('collections' in scope,false);
  }
  assert.equal(clones,0);
 }finally{globalThis.structuredClone=original;}
 store.selectClient('b');
 store.navigateFast('agenda');
 assert.equal(store.getWorkspaceScopeSnapshot().selectedClientId,'b');
 assert.equal(store.getWorkspaceScopeSnapshot().activeArea,'agenda');
 store.reset();
 assert.equal(store.getWorkspaceScopeSnapshot().identity,null);
});

test('bounded identity and application access reads preserve verified role claims across actor resets',()=>{
 const store=createCanonicalStore(historyState());
 for(const role of ['client','coach','admin']){
  const next=historyState();
  next.identity={id:'verified-'+role,role,clientId:role==='client'?'a':null};
  next.applicationAccess={authorizedRoles:['client','coach','admin'],roleChoiceConfirmed:role!=='client'};
  store.reset(next);
  const full=store.getState();
  const actor=store.getSessionActorSnapshot().identity;
  assert.deepEqual(actor,full.identity);
  const access=store.getOnboardingAccessSnapshot();
  assert.equal(access.identity.role,full.identity.role);
  assert.deepEqual(access.applicationAccess,full.applicationAccess);
  access.applicationAccess.authorizedRoles.push('forbidden');
  assert.deepEqual(store.getOnboardingAccessSnapshot().applicationAccess,full.applicationAccess);
  assert.equal('collections' in access,false);
  assert.equal('collections' in store.getWorkspaceScopeSnapshot(),false);
 }
 store.reset();
 assert.equal(store.getSessionActorSnapshot().identity,null);
 assert.deepEqual(store.getOnboardingAccessSnapshot().applicationAccess.authorizedRoles,[]);
});

test('deferred render requests do not clone state while interaction is active and stale tasks cannot clear the next mount queue',()=>{
 const shell=source('../src/m26/shell/shell-controller.js');
 const start=shell.indexOf('  function flushDeferredRender(){');
 const end=shell.indexOf('  function onPointerDown(event){',start);
 assert.ok(start>=0&&end>start);
 const tasks=[],painted=[];
 let reads=0,active=true,latest='first';
 const controller=runInNewContext(
  `let queuedState=null,needsFreshState=false,renderQueued=false,generation=1,interactionPointerTarget=null;
   ${shell.slice(start,end)}
   ({renderSafely,scheduleRender,flushDeferredRender,
     remount:()=>{generation++;renderQueued=false;queuedState=null;needsFreshState=false;},
     isQueued:()=>renderQueued})`,
  {queueMicrotask:fn=>tasks.push(fn),shellInteractionActive:()=>active,
   readShellSnapshot:()=>{reads++;return latest;},renderNow:state=>painted.push(state)},
 );
 for(let i=0;i<100;i++)assert.equal(controller.renderSafely(),false);
 assert.equal(reads,0);
 controller.renderSafely('old');
 active=false;latest='new';
 assert.equal(controller.flushDeferredRender(),true);
 tasks.shift()();
 assert.equal(reads,1);
 assert.deepEqual(painted,['new']);
 controller.scheduleRender();
 controller.remount();
 latest='remounted';
 controller.scheduleRender();
 tasks.shift()();
 assert.equal(controller.isQueued(),true);
 tasks.shift()();
 assert.equal(controller.isQueued(),false);
 assert.deepEqual(painted,['new','remounted']);
 assert.equal(reads,2);
});

test('initial authenticated shell frame reuses one authorized view model',()=>{
 const shell=source('../src/m26/shell/shell-controller.js');
 const mount=shell.slice(shell.indexOf('  function mount({progressive=false}'),shell.indexOf('  function destroy()'));
 const frame=shell.slice(shell.indexOf('  function renderWorkspaceFrame('),shell.indexOf('  function readShellSnapshot('));
 assert.match(mount,/const viewModel=createShellViewModel\(state\);\s*if\(viewModel.mode==='authenticated'\)\{\s*renderWorkspaceFrame\(viewModel\);/u);
 assert.equal((mount.match(/createShellViewModel\(state\)/gu)||[]).length,1);
 assert.doesNotMatch(frame,/createShellViewModel\(|readShellSnapshot\(\)/u);
});
