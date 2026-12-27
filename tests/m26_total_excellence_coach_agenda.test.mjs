import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCoachTodayAgenda} from '../src/m26/experience/coach-today-agenda.js';
import {renderHoyRoute} from '../src/m26/modules/route-render.js';

function appointment(id,clientId='a',overrides={}){
 return Object.freeze({id,clientId,sessionId:'session-'+id,title:'Cita '+id,
  date:'2026-12-27T16:00:00Z',dateLabel:'Hoy, 13:00',revision:1,
  modality:'Presencial',status:'Confirmada',statusRaw:'confirmada',...overrides});
}
const past=Array.from({length:6},(_,i)=>appointment('pasada-'+i));
const next=appointment('siguiente','b');
const later=appointment('posterior','a');
function vm(overrides={}){
 return {role:'coach',clients:[{id:'a',name:'Cliente A',serviceActive:true},
  {id:'b',name:'Cliente B',serviceActive:true}],operations:{},
  coachCockpit:{totalClients:2,attentionCount:0,items:[]},proposals:[],
  appointments:[...past,next,later],upcoming:[next,later],...overrides};
}
test('bounded upcoming projection promotes exact matches while retaining original order of all other records',()=>{
 const today=[...past,next,later];
 const evidence=projectCoachTodayAgenda(today,[{...next},{...later}]);
 assert.equal(evidence.next,next);
 assert.deepEqual(evidence.ordered,[next,later,...past]);
 assert.equal(evidence.ordered.length,today.length);
 assert.equal(evidence.canStart(next),true);
 assert.equal(evidence.canStart(past[0]),false);
 assert.deepEqual(today,[...past,next,later]);
});
test('contradictory occurrence evidence cannot become primary or startable',()=>{
 for(const patch of [{clientId:'a'},{sessionId:'other'},{revision:2},{date:'2026-12-27T17:00:00Z'},{statusRaw:'cancelada'}]){
   const evidence=projectCoachTodayAgenda([next],[{...next,...patch}]);
   assert.equal(evidence.next,null);
   assert.equal(evidence.nextOutsideToday,null);
   assert.equal(evidence.canStart(next),false);
   assert.deepEqual(evidence.ordered,[next]);
 }
});
test('duplicate identities never become startable; unrelated future appointment remains reachable',()=>{
 const tomorrow=appointment('mañana');
 const evidence=projectCoachTodayAgenda([next,{...next}],[next,tomorrow]);
 assert.equal(evidence.next,null);
 assert.equal(evidence.nextOutsideToday,tomorrow);
 assert.equal(evidence.canStart(next),false);
 assert.equal(evidence.ordered.length,2);
 assert.equal(projectCoachTodayAgenda([next],[next,{...next}]).next,null);
});
test('real Coach Hoy shows next session before older records even when there are six earlier appointments',()=>{
 const html=renderHoyRoute(vm());
 const agenda=html.match(/<section class="m26-panel m26-coach-home-section m26-coach-home-agenda">[\s\S]*?<\/section>/u)?.[0]||'';
 assert.ok(agenda);
 assert.ok(agenda.indexOf('Cita siguiente')<agenda.indexOf('Cita pasada-0'));
 assert.ok(agenda.indexOf('Cita posterior')<agenda.indexOf('Cita pasada-0'));
 assert.equal((agenda.match(/data-coach-today-next="true"/g)||[]).length,1);
 assert.match(agenda,/data-workflow-action="start-published-session" data-entity-id="session-siguiente"/);
 assert.doesNotMatch(agenda,/data-entity-id="session-pasada-/);
 for(const record of past)assert.ok(agenda.includes(record.title));
 assert.match(agenda,/data-coach-records-archive="hoy"/);
});
test('mismatched session remains visible without stale Start or misleading primary action',()=>{
 const html=renderHoyRoute(vm({appointments:[next],upcoming:[{...next,sessionId:'different'}]}));
 assert.match(html,/Cita siguiente/);
 assert.doesNotMatch(html,/data-coach-today-next="true"|data-workflow-action="start-published-session"|Preparar sesión/);
});
test('paused client retains appointment and agenda navigation but not session entry',()=>{
 const html=renderHoyRoute(vm({clients:[{id:'b',name:'Cliente B',serviceActive:false}],appointments:[next],upcoming:[next]}));
 assert.match(html,/Cita siguiente/);
 assert.match(html,/class="m26-primary-action" data-m26-area="agenda"/);
 assert.doesNotMatch(html,/data-workflow-action="start-published-session"|Preparar sesión/);
});
test('legacy confirmed display status preserves navigation while raw cancellation wins',()=>{
 const legacy={id:'legacy',clientId:'b',status:'confirmed',title:'Cita histórica',dateLabel:'Hoy'};
 assert.equal(projectCoachTodayAgenda([legacy],[{...legacy}]).next,legacy);
 assert.equal(projectCoachTodayAgenda([legacy],[{...legacy,statusRaw:'cancelada'}]).next,null);
 assert.match(renderHoyRoute(vm({appointments:[legacy],upcoming:[legacy]})),/Preparar sesión/);
});
test('legacy session-only projection preserves direct gateway without accepting one-sided owner or session',()=>{
 const legacy={id:'legacy',sessionId:'s-legacy',statusRaw:'confirmada',title:'Cita histórica',dateLabel:'Hoy'};
 assert.equal(projectCoachTodayAgenda([legacy],[{...legacy}]).canStart(legacy),true);
 assert.match(renderHoyRoute(vm({clients:[],appointments:[legacy],upcoming:[legacy]})),/data-workflow-action="start-published-session" data-entity-id="s-legacy"/);
 for(const patch of [{clientId:'b'},{sessionId:null},{sessionId:'other'}]){
   assert.equal(projectCoachTodayAgenda([legacy],[{...legacy,...patch}]).canStart(legacy),false);
 }
});
