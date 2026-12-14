import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createProductionState} from '../src/m26/production-state.js';
import {createShellController} from '../src/m26/shell/shell-controller.js';

function fixture(){
  const base=createProductionState();
  const initial={...base,identity:{id:'coach-a',role:'coach'},hydration:{status:'ready'},activeArea:'clientes',selectedClientId:'a',collections:{...base.collections,clients:['a','b'].map(id=>({id,name:id,trainingServiceStatus:'active'}))}};
  const canonical=createCanonicalStore(initial);
  let restriction=false;
  const store={...canonical,getRouteAuthorizationSnapshot(){const s=canonical.getRouteAuthorizationSnapshot();if(restriction)s.collections.clients[0].trainingServiceStatus='ended';return s;}};
  const handlers=new Map(),tasks=[];
  const root={ownerDocument:{defaultView:{setTimeout:fn=>tasks.push(fn),scheduler:{postTask(fn){tasks.push(fn);return Promise.resolve();}},matchMedia:()=>({matches:false})}},addEventListener(type,fn){if(type==='click'&&fn.name==='onClick')handlers.set(type,fn);},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];},dispatchEvent(){}};
  const shell=createShellController({root,store});shell.mount();
  return {store,initial,shell,tasks,restrict(){restriction=true;},click(area='planificacion'){
    const target={closest(selector){return selector==='[data-m26-area]'?target:null;},getAttribute(key){return key==='data-m26-area'?area:null;}};
    handlers.get('click')({target});
  },commit(){assert.equal(tasks.length,1);tasks.shift()();},area(){return store.getNavigationSnapshot().activeArea;}};
}

test('workspace revision advances across ABA and explicit same-claims reset; ordinary ACK retains the lease',()=>{
  const f=fixture(),{store}=f;
  const revision=()=>store.getWorkspaceScopeSnapshot().workspaceRevision;
  const before=revision(); assert.equal(store.getRouteAuthorizationSnapshot().workspaceRevision,before);
  store.acknowledge({id:'normal'});assert.equal(revision(),before);
  store.selectClient('b');store.selectClient('a');assert.ok(revision()>before);
  const after=revision();store.reset(store.getState());assert.ok(revision()>after);
  f.shell.destroy();
});
test('deferred Coach route still commits after ordinary content refresh',()=>{
  const f=fixture();f.click();f.store.acknowledge({id:'content'});f.commit();assert.equal(f.area(),'planificacion');f.shell.destroy();
});
test('deferred Coach route cannot survive a round trip to another client',()=>{
  const f=fixture();f.click();f.store.selectClient('b');f.store.selectClient('a');f.commit();assert.equal(f.area(),'clientes');f.shell.destroy();
});
test('deferred Coach route cannot survive logout and identical account reset',()=>{
  const f=fixture();f.click();f.store.reset();f.store.reset(f.initial);f.commit();assert.equal(f.area(),'clientes');f.shell.destroy();
});
test('deferred Coach route cannot survive a route round trip',()=>{
  const f=fixture();f.click();f.store.navigateFast('agenda');f.store.navigateFast('clientes');f.commit();assert.equal(f.area(),'clientes');f.shell.destroy();
});
test('deferred Coach route cannot commit after service authorization changes',()=>{
  const f=fixture();f.click();f.restrict();f.commit();assert.equal(f.area(),'clientes');f.shell.destroy();
});
test('fresh click after a scope round trip works normally',()=>{
  const f=fixture();f.click();f.store.selectClient('b');f.store.selectClient('a');f.commit();f.click();f.commit();assert.equal(f.area(),'planificacion');f.shell.destroy();
});
