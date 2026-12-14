import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionState} from '../src/m26/production-state.js';
import {createShellController} from '../src/m26/shell/shell-controller.js';

// Real controller and renderer, deliberately minimal DOM adapter. All route
// disclosures have identical IDs/labels so identity, not markup, must isolate.
function fixture({role='coach',area='expediente',defaultOpen=false}={}){
  const base=createProductionState();
  const clients=[{id:'a',name:'Same client',modality:'hibrido',serviceKind:'training',trainingServiceStatus:'active'},
    {id:'b',name:'Same client',modality:'hibrido',serviceKind:'training',trainingServiceStatus:'active'}];
  let state=createProductionState({...base,identity:{id:'actor-a',role,name:'Same actor',clientId:role==='client'?'a':null},hydration:{status:'ready'},activeArea:area,selectedClientId:'a',collections:{...base.collections,clients}});
  let detail,markup='',writes=0,revision=0,listener;
  const node=(open)=>{const attrs=new Map(),summary={setAttribute:(k,v)=>attrs.set(k,v),textContent:'Same detail'};return {id:'same-detail',open,attributes:[],classList:[],querySelector:()=>summary,hasAttribute:k=>k==='open'&&open,setAttribute(k,v){if(k==='open')this.open=true;},matches:()=>false,summaryAttrs:attrs};};
  const root={addEventListener(){},removeEventListener(){},dispatchEvent(){},querySelector(){return null;},querySelectorAll(sel){return sel==='details'&&detail?[detail]:[];},set innerHTML(value){markup=value;writes++;detail=value.includes('id="same-detail"')?node(value.includes('id="same-detail" open')):null;},get innerHTML(){return markup;}};
  const store={getState:()=>state,subscribe(fn){listener=fn;return ()=>{};},navigate(){},selectClient(){}};
  const shell=createShellController({root,store,renderRoute:()=>`<section><details id="same-detail"${defaultOpen?' open':''}><summary>Same detail</summary><p>Revision ${revision}</p></details></section>`});
  shell.mount();
  return {shell,get detail(){return detail;},get writes(){return writes;},get markup(){return markup;},refresh(){revision++;shell.render();},change(patch,{changeMarkup=true}={}){state={...state,...patch};if(changeMarkup)revision++;shell.render();},get state(){return state;},setDefault(open){defaultOpen=open;},async emit(patch){state={...state,...patch};revision++;listener(state);await new Promise(r=>setImmediate(r));}};
}

test('same workspace preserves opened disclosure and aria state on data refresh',()=>{const f=fixture();f.detail.open=true;f.refresh();assert.equal(f.detail.open,true);assert.equal(f.detail.summaryAttrs.get('aria-expanded'),'true');f.shell.destroy();});
test('same workspace identical markup still avoids DOM replacement',()=>{const f=fixture();const before=f.writes;f.shell.render();assert.equal(f.writes,before);f.shell.destroy();});
test('selected Client change never opens a matching detail in the new record',()=>{const f=fixture();f.detail.open=true;f.change({selectedClientId:'b'});assert.equal(f.detail.open,false);f.shell.destroy();});
test('external route change does not inherit open detail even with matching ID',async()=>{const f=fixture();f.detail.open=true;await f.emit({activeArea:'iri'});assert.equal(f.detail.open,false);f.shell.destroy();});
test('new account with identical visible markup receives a fresh DOM',()=>{const f=fixture();f.detail.open=true;const old=f.markup,before=f.writes;f.change({identity:{...f.state.identity,id:'actor-b'}},{changeMarkup:false});assert.equal(f.markup,old,'visible markup intentionally identical');assert.equal(f.writes,before+1);assert.equal(f.detail.open,false);f.shell.destroy();});
test('Client own record identity is part of continuity even if selectedClientId stays fixed',()=>{const f=fixture({role:'client',area:'informes'});f.detail.open=true;f.change({identity:{...f.state.identity,clientId:'b'}});assert.equal(f.detail.open,false);f.shell.destroy();});
test('new workspace keeps its own renderer default-open state',()=>{const f=fixture();f.setDefault(true);f.change({selectedClientId:'b'});assert.equal(f.detail.open,true);f.shell.destroy();});
test('role changes do not restore matching disclosures',()=>{const f=fixture();f.detail.open=true;f.change({identity:{...f.state.identity,role:'client',clientId:'a'},activeArea:'informes'});assert.equal(f.detail.open,false);f.shell.destroy();});
