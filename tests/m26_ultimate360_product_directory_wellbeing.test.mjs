import test from 'node:test';
import assert from 'node:assert/strict';
import {rankCoachClientDocuments} from '../src/m26/productivity/coach-productivity.js';
import {projectActivityCheckins} from '../src/m26/modules/route-view-model.js';
import {renderClientsRoute} from '../src/m26/modules/route-render.js';
import {createWorkflowController} from '../src/m26/app/workflow-controller.js';
import {createProductionState} from '../src/m26/production-state.js';

const documents=[{id:'a',name:'Álvaro',text:'alvaro presencial',modality:'presencial',priority:3},{id:'b',name:'Carla',text:'carla online',modality:'online',priority:1},{id:'c',name:'Luis',text:'luis online',modality:'online',priority:1}];
test('single-character search is literal, accent tolerant and still respects filters',()=>{
  assert.deepEqual(rankCoachClientDocuments(documents,{query:'á'}).map(r=>r.id),['a','b']);
  assert.deepEqual(rankCoachClientDocuments(documents,{query:'a',filters:{modality:'online'}}).map(r=>r.id),['b']);
});
test('directory tools retain all rows and actions in native disclosures, results after search, explicit no-match recovery',()=>{
  const clients=Array.from({length:25},(_,i)=>({id:`c${i}`,name:`Persona ${i}`,modality:'Online',experience:{serviceKind:'training'},followUp:{signal:{level:i===0?'critical':'clear',label:'Seguimiento'},plannedSessions:0}}));
  const html=renderClientsRoute({role:'coach',canCreate:false,clients});
  assert.match(html,/<details id="m26-directory-priorities"[^>]*>\s*<summary/u);
  assert.match(html,/<details id="m26-directory-views"[^>]*><summary/u);
  assert.match(html,/Prioritaria<\/span>: 1/u);
  assert.equal((html.match(/class="m26-followup-row /gu)||[]).length,25);
  assert.equal((html.match(/data-client-text=/gu)||[]).length,25);
  assert.ok(html.indexOf('data-client-search')>html.indexOf('id="m26-directory-views"'));
  assert.ok(html.indexOf('data-client-grid')>html.indexOf('data-client-search'));
  assert.match(html,/data-client-search-empty hidden/u);
});
test('search empty state is shown and cleared by the existing workflow controller',()=>{
  const listeners={};const cards=documents.map(item=>({hidden:false,dataset:{clientName:item.name,clientPriority:String(item.priority)},getAttribute:key=>key==='data-client-text'?item.text:key==='data-client-modality'?item.modality:''}));
  const status={textContent:''},empty={hidden:true};
  const root={addEventListener(type,fn){listeners[type]=fn;},removeEventListener(){},querySelectorAll(selector){return selector==='[data-client-text]'?cards:[];},querySelector(selector){return selector==='[data-client-search-status]'?status:selector==='[data-client-search-empty]'?empty:null;},dispatchEvent(){return true;}};
  const state=createProductionState({identity:{id:'coach',role:'coach'},selectedClientId:null});
  const controller=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>({ok:true})},catalog:{list:()=>[],count:367}});controller.mount();
  const search={value:'zzzzzzz',closest(selector){return selector==='[data-client-search]'?this:null;}};
  listeners.input({target:search});assert.equal(empty.hidden,false);assert.ok(cards.every(card=>card.hidden));
  search.value='Á';listeners.input({target:search});assert.equal(empty.hidden,true);assert.equal(cards[0].hidden,false);
  controller.destroy();
});
const row=(id,date,patch={})=>({id,clientId:'c1',revision:1,status:'confirmed',recordedAt:date,energy:6,...patch});
test('activity rejects future and invalid records, respects owner and cancelled revisions',()=>{
  const now=new Date('2026-12-13T14:00:00Z');
  const checkins=[row('valid','2026-12-12T20:00:00Z',{energy:0}),row('future','2026-12-13T15:00:00Z'),row('later-day','2026-12-14'),row('bad-date','2026-02-30'),row('revoked','2026-12-13T12:00:00Z'),row('revoked','2026-12-13T12:00:00Z',{revision:2,status:'cancelled'}),row('wrong-owner','2026-12-13T13:00:00Z',{clientId:'other'}),row('pending','2026-12-13T13:00:00Z',{status:'pending'}),row('invalid-value','2026-12-13T13:00:00Z',{energy:12}),row('civil','2026-12-13',{energy:8}),row('timed','2026-12-13T12:00:00Z',{energy:7})];
  const rows=projectActivityCheckins({collections:{checkins}},'c1',now);
  assert.deepEqual(rows.map(x=>x.id),['timed','civil','valid']);
  assert.equal(rows.at(-1).body.energy,0);
});
