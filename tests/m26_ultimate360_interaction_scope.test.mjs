import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createProductionState} from '../src/m26/production-state.js';
import {createShellController} from '../src/m26/shell/shell-controller.js';

// Real store and controller; minimal DOM adapter models native focus and removal.
function fixture(){
  const base=createProductionState();
  const initial=createProductionState({...base,identity:{id:'coach-a',role:'coach'},hydration:{status:'ready'},activeArea:'expediente',selectedClientId:'a',collections:{...base.collections,clients:['a','b'].map(id=>({id,name:id,trainingServiceStatus:'active'}))}});
  const canonical=createCanonicalStore(initial);
  let markup='',writes=0,reads=0,control=null;
  const doc={activeElement:null,body:{},defaultView:{matchMedia:()=>({matches:false})}};doc.activeElement=doc.body;
  const root={ownerDocument:doc,dataset:{},addEventListener(){},removeEventListener(){},dispatchEvent(){},querySelector(){return null;},querySelectorAll(){return [];},contains(node){return node===control;},set innerHTML(value){markup=value;writes++;doc.activeElement=doc.body;control={matches:()=>true,value:'private draft'};},get innerHTML(){return markup;}};
  const store={...canonical,getRenderSnapshot(){reads++;return canonical.getRenderSnapshot();}};
  const shell=createShellController({root,store,renderRoute:(_,state)=>`<section><p>owner=${state.identity.id};client=${state.selectedClientId};route=${state.activeArea};ack=${state.lastAck?.id||''}</p><input value="initial"></section>`});shell.mount();
  return {store,shell,initial,root,doc,get writes(){return writes;},get reads(){return reads;},focus(){doc.activeElement=control;return control;},settle:()=>new Promise(r=>setImmediate(r))};
}

test('ordinary ACK preserves focused edit without reading full render snapshot',async()=>{const f=fixture();const field=f.focus(),writes=f.writes,reads=f.reads;f.store.acknowledge({id:'content'});await f.settle();assert.equal(f.doc.activeElement,field);assert.equal(f.writes,writes);assert.equal(f.reads,reads);f.doc.activeElement=f.doc.body;f.shell.render();assert.equal(f.writes,writes+1);f.shell.destroy();});
test('external Client selection retires focused old record instead of deferring indefinitely',async()=>{const f=fixture();const field=f.focus();f.store.selectClient('b');await f.settle();assert.match(f.root.innerHTML,/client=b/);assert.notEqual(f.doc.activeElement,field);f.shell.destroy();});
test('external navigation replaces focused old route',async()=>{const f=fixture();f.focus();f.store.navigateFast('iri');await f.settle();assert.match(f.root.innerHTML,/route=iri/);f.shell.destroy();});
test('authorization loss replaces focused private workspace',async()=>{const f=fixture();f.focus();f.store.setHydrationFast('error',new Error('M26_SESSION_EXPIRED'));await f.settle();assert.doesNotMatch(f.root.innerHTML,/owner=coach-a/);f.shell.destroy();});
test('Client roundtrip cannot preserve old DOM or editable focus even with identical final markup',async()=>{const f=fixture();const field=f.focus(),writes=f.writes;f.store.selectClient('b');f.store.selectClient('a');await f.settle();assert.equal(f.writes,writes+1);assert.notEqual(f.doc.activeElement,field);f.shell.destroy();});
test('explicit identical-account reset invalidates the old editable DOM',async()=>{const f=fixture();const field=f.focus(),writes=f.writes;f.store.reset(f.store.getState());await f.settle();assert.equal(f.writes,writes+1);assert.notEqual(f.doc.activeElement,field);f.shell.destroy();});

test('a synchronous render consuming a queued invalidation never repaints the access screen',async()=>{const f=fixture();f.store.acknowledge({id:'ready'});f.shell.render();const writes=f.writes,reads=f.reads;await f.settle();assert.match(f.root.innerHTML,/owner=coach-a;client=a;route=expediente;ack=ready/);assert.equal(f.writes,writes);assert.equal(f.reads,reads);f.shell.destroy();});
test('a queued callback still processes a new invalidation arriving after a synchronous render',async()=>{const f=fixture();f.store.acknowledge({id:'first'});f.shell.render();const reads=f.reads;f.store.acknowledge({id:'second'});await f.settle();assert.match(f.root.innerHTML,/ack=second/);assert.equal(f.reads,reads+1);f.shell.destroy();});
test('synchronously rendered context switch cannot be undone by the previous queued callback',async()=>{const f=fixture();f.focus();f.store.selectClient('b');f.shell.render();const writes=f.writes;await f.settle();assert.match(f.root.innerHTML,/client=b/);assert.equal(f.writes,writes);f.shell.destroy();});
